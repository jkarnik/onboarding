import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { initialAccount } from '../data/initialState'
import {
  NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateAccount, updateState,
} from '../data/networkAgentStore'
import { ACCOUNTS, JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import {
  CONNECT_AFTER_TICKS, PREFLIGHT_CHECKS, connectAgentNow, markCopied,
} from '../logic/install'
import { REPLACEMENT_TOKEN, failMachine, startReplacement } from '../logic/recovery'
import { advance } from '../logic/simulation'
import { startSetup } from '../logic/setup'
import { startNewSetup } from '../logic/setups'
import { running } from '../logic/testStates'
import { StepInstall } from './StepInstall'

beforeEach(() => localStorage.clear())

// userEvent.setup() puts a clipboard stub on navigator, and the tests that refuse the copy swap in their
// own. Each test ends by putting navigator back the way it started: jsdom has no clipboard.
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

function setClipboard(clipboard: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
}

afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

const WAITING = 'Waiting for the agent to connect…'
// What the footer says beside Continue while it is off. The first is not the panel's line above: it
// does not repeat it, and it is there before the panel is.
const NOT_CONNECTED = "The agent hasn't connected yet."
const CHECKS_RUNNING = 'The checks are still running.'
const NAME_MISSING = 'Give the setup a name.'
const SUMMARY = 'nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected'
const ALL_PASSED = 'All checks passed.'
const ONE_WARNING = '1 warning. You can continue, but fix it before you rely on flow data.'

// Ticks for the whole checklist: one tick to show "Checking…", one for the result, per check.
const ALL_CHECKS_TICKS = PREFLIGHT_CHECKS.length * 2

function renderStep(onContinue: () => void = () => {}, onBack: () => void = () => {}) {
  return render(<StepInstall onBack={onBack} onContinue={onContinue} />)
}

// Step 1 as the setup page shows it, inside the notes layout that numbers its pins. jsdom does no layout
// and the layout counts a width it cannot measure as wide, so the notes are listed in its rail.
function renderNoted() {
  return render(
    <NotesLayout>
      <StepInstall onBack={() => {}} onContinue={() => {}} />
    </NotesLayout>,
  )
}

const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
// The box a `Noted` puts round a block: the pin is in a corner span, inside the box.
const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!
// The cards, found by their labels ("Note 1: Copy") and not by a role, which is not what these tests are about.
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// Applies `n` ticks of the real simulation, the way the runtime's ticker does.
function tick(n: number) {
  act(() => {
    for (let i = 0; i < n; i++) updateState(advance)
  })
}

// A reload: what the store saved is read again, as it is when the page opens. Resetting first drops
// the copy the store keeps in memory, so the next read is a real load of the saved string. This is
// StepDiscover.test.tsx's helper of the same name.
function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

const continueButton = () => screen.getByRole('button', { name: 'Continue' })
const copyButton = () => screen.getByRole('button', { name: 'Copy' })

const checksHeading = () => screen.queryByRole('heading', { name: 'Preflight checks' })

// Whether `a` comes before `b` in the page.
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

test('shows prerequisites, the preselected account, no region picked, and the masked command', () => {
  const { container } = renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Install the agent' })).toBeInTheDocument()
  expect(screen.getByText('Before you start')).toBeInTheDocument()
  // The prerequisites are the list in the "Before you start" panel, which is the heading's parent. Notes
  // are on and the Copy note's card is shown on the page too, so the query stays inside the panel and
  // does not take every list on the page.
  const panel = screen.getByText('Before you start').parentElement!
  // With no region the two general network lines give way to the line that asks for one.
  expect(within(panel).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'A machine that runs Docker',
    'Choose a data region to see the exact firewall rules.',
  ])
  expect(screen.getByLabelText('Account')).toHaveValue(ACCOUNTS[0])
  // No region is picked: the list shows its placeholder, and the four regions follow it.
  expect(screen.getByLabelText('Data region')).toHaveValue('')
  expect(within(screen.getByLabelText('Data region')).getAllByRole('option').map((o) => o.textContent)).toEqual([
    'Choose a region', 'US', 'US FedRAMP', 'EU', 'JP',
  ])

  expect(screen.getByText('Run this command on the machine')).toBeInTheDocument()
  // Exactly the masked command, line breaks and indentation included.
  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
  expect(
    screen.getByText(
      'Registration token expires in 24 hours. Use the same command for every machine you add.',
    ),
  ).toBeInTheDocument()
  expect(
    screen.getByText("That's the only command. Everything after it happens here, with no config files."),
  ).toBeInTheDocument()
})

// The setup's name is the first thing on the step, with the one the setup has already filled in. What
// is typed is saved as typed, spaces and all, as soon as it is a name the setup may have.
test('the setup name is prefilled and saved as typed', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderStep()
  const field = screen.getByLabelText('Setup name')

  expect(field).toHaveValue('Acme Retail – Production')
  expect(isBefore(screen.getByRole('heading', { level: 2, name: 'Install the agent' }), field)).toBe(true)
  expect(isBefore(field, screen.getByText('Before you start'))).toBe(true)

  await user.clear(field)
  await user.type(field, ' Lab bench ')

  expect(field).toHaveValue(' Lab bench ')
  expect(getState().name).toBe(' Lab bench ')
  expect(field.closest('label')).not.toHaveTextContent(NAME_MISSING)
})

// A name the setup may not have is not saved, because a save of it would load back as another name. The
// problem is under the field, and Continue waits for it before it waits for anything else.
test('a name with nothing in it is not saved, and Continue says why', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderStep()
  const field = screen.getByLabelText('Setup name')

  await user.clear(field)

  expect(field.closest('label')).toHaveTextContent(NAME_MISSING)
  expect(continueButton()).toBeDisabled()
  expect(continueButton()).toHaveAccessibleDescription(NAME_MISSING)
  expect(screen.queryByText(NOT_CONNECTED)).not.toBeInTheDocument() // the agent has not connected either
  expect(getState().name).toBe('Acme Retail – Production') // the setup keeps the name it had

  await user.type(field, 'Plant 7')

  expect(getState().name).toBe('Plant 7')
  expect(field.closest('label')).not.toHaveTextContent(NAME_MISSING)
  expect(continueButton()).toHaveAccessibleDescription(NOT_CONNECTED)
})

test('a name that another setup has is not saved either', () => {
  // The second setup is the one picked, and the first is Acme Retail – Production.
  updateAccount(() => startNewSetup(startNewSetup(initialAccount())))
  expect(getState().id).toBe('setup-2')
  renderStep()
  const field = screen.getByLabelText('Setup name')
  expect(field).toHaveValue('Acme Retail – Lab')

  fireEvent.change(field, { target: { value: 'acme retail – production' } })

  const problem = 'Another setup is already called acme retail – production.'
  expect(field.closest('label')).toHaveTextContent(problem)
  expect(continueButton()).toHaveAccessibleDescription(problem)
  expect(getState().name).toBe('Acme Retail – Lab')
})

test('account and region are kept after a reload', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  const first = renderStep()

  await user.selectOptions(screen.getByLabelText('Account'), 'Acme Retail – Staging')
  await user.selectOptions(screen.getByLabelText('Data region'), 'EU')

  expect(screen.getByLabelText('Account')).toHaveValue('Acme Retail – Staging')
  expect(screen.getByLabelText('Data region')).toHaveValue('EU')
  expect(getState().install).toMatchObject({ account: 'Acme Retail – Staging', region: 'EU' })

  first.unmount()
  reload()
  renderStep()

  expect(screen.getByLabelText('Account')).toHaveValue('Acme Retail – Staging')
  expect(screen.getByLabelText('Data region')).toHaveValue('EU')
})

// Nothing waits for the agent until the command has been copied: it has not been run, so there is no
// panel, no machine card and no checks, and the wait is not being counted.
test('nothing waits for the agent before Copy', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderStep()

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
  expect(checksHeading()).not.toBeInTheDocument()
  // Continue still says why it is off, with no panel to say it.
  expect(continueButton()).toBeDisabled()
  expect(continueButton()).toHaveAccessibleDescription(NOT_CONNECTED)

  tick(CONNECT_AFTER_TICKS * 2)

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(getState().machines).toEqual([])

  await user.click(copyButton())

  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  // The machine card and the checks come when the agent does.
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
  expect(checksHeading()).not.toBeInTheDocument()
  expect(continueButton()).toHaveAccessibleDescription(NOT_CONNECTED)
})

// The wait is counted from Copy, so the agent connects CONNECT_AFTER_TICKS ticks after it, and the machine
// card and the checks take the waiting line's place.
test('the agent connects the ticks after Copy have passed, then the card replaces the waiting line', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderStep()
  await user.click(copyButton())

  tick(CONNECT_AFTER_TICKS - 1)

  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()

  tick(1)

  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(checksHeading()).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('Copy is remembered', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  const first = renderStep()

  await user.click(copyButton())
  expect(getState().install.copied).toBe(true)

  // Leaving the step and coming back finds the waiting line, and so does a reload of the page.
  first.unmount()
  const second = renderStep()
  expect(screen.getByRole('status')).toHaveTextContent(WAITING)

  second.unmount()
  reload()
  renderStep()
  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
})

// The Demo's "Connect the agent now" puts a machine there with nobody having copied anything, and the
// panel follows the machine.
test('a connected machine shows the panel without Copy', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  renderStep()

  expect(getState().install.copied).toBe(false)
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(checksHeading()).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
})

// A browser can refuse the clipboard, or have none (a page served over plain http has none). Copy was
// pressed all the same, and the customer is not left with nothing happening.
test.each<[string, unknown]>([
  ['the browser refuses the copy', { writeText: vi.fn().mockRejectedValue(new Error('denied')) }],
  ['there is no clipboard API', undefined],
])('Copy counts even when %s', async (_case, clipboard) => {
  setClipboard(clipboard)
  updateState(startSetup)
  renderStep()

  await act(async () => { fireEvent.click(copyButton()) })

  expect(getState().install.copied).toBe(true)
  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
})

test('copy puts the full command on the clipboard', async () => {
  const user = userEvent.setup()
  const { container } = renderStep()

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  // The full token goes to the clipboard and stays off the screen.
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// Once a replacement for a failed machine has been asked for the first token no longer works, so the
// command offered here is the replacement's (joinToken), as everywhere else the command is shown.
test('copy puts the replacement\'s token in the command once a replacement has started', async () => {
  const user = userEvent.setup()
  updateState(() => startReplacement(failMachine(running(), 'nyc-netagent-02'), 'nyc-netagent-02'))
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(REPLACEMENT_TOKEN))
})

test('lists the preflight checks under the machine card once the agent has connected', () => {
  updateState(startSetup)
  renderStep()
  expect(checksHeading()).not.toBeInTheDocument()

  act(() => updateState(connectAgentNow))

  // Document order: machine card, then the checklist, then the Continue button.
  const heading = screen.getByRole('heading', { level: 3, name: 'Preflight checks' })
  expect(isBefore(screen.getByText(SUMMARY), heading)).toBe(true)
  expect(isBefore(heading, continueButton())).toBe(true)
})

test('continue unlocks once every check has run', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  updateState(startSetup)
  renderStep(onContinue)

  // Locked while the agent connects, and through the checks, even with the last one running.
  expect(continueButton()).toBeDisabled()
  act(() => updateState(connectAgentNow))
  expect(continueButton()).toBeDisabled()
  tick(ALL_CHECKS_TICKS - 1)
  expect(continueButton()).toBeDisabled()

  // The last result unlocks it. The clock warns, and a warning does not hold Continue back.
  tick(1)
  expect(continueButton()).toBeEnabled()
  expect(onContinue).not.toHaveBeenCalled()

  await user.click(continueButton())

  expect(onContinue).toHaveBeenCalledTimes(1)
})

// Continue says why it is off, beside the button: first a name that will not do (above), then that
// the agent has not connected, then that the checks have not all run. With every check run it has
// nothing to say.
test('Continue waits for the connection, then for the checks', () => {
  updateState(startSetup)
  renderStep()

  expect(continueButton()).toBeDisabled()
  expect(screen.getByText(NOT_CONNECTED)).toBeInTheDocument()
  expect(continueButton()).toHaveAccessibleDescription(NOT_CONNECTED)

  act(() => updateState(connectAgentNow))

  expect(continueButton()).toBeDisabled()
  expect(screen.queryByText(NOT_CONNECTED)).not.toBeInTheDocument()
  expect(screen.getByText(CHECKS_RUNNING)).toBeInTheDocument()
  expect(continueButton()).toHaveAccessibleDescription(CHECKS_RUNNING)

  tick(ALL_CHECKS_TICKS)

  expect(continueButton()).toBeEnabled()
  expect(screen.queryByText(CHECKS_RUNNING)).not.toBeInTheDocument()
  expect(screen.queryByText(NOT_CONNECTED)).not.toBeInTheDocument()
})

// Going back is never held back, whatever Continue is waiting for.
test('Back is there from the start and goes back', async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  updateState(startSetup)
  renderStep(() => {}, onBack)

  expect(continueButton()).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(onBack).toHaveBeenCalledTimes(1)
})

test('continue stays locked without a connected agent, whatever the saved checks say', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  tick(ALL_CHECKS_TICKS)
  // Copy was pressed, so the panel is there to say the agent is being waited for.
  updateState((s) => markCopied({ ...s, machines: [] }))
  renderStep()

  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(screen.queryByText(ONE_WARNING)).not.toBeInTheDocument()
  expect(continueButton()).toBeDisabled()
})

test('says how the checks ended once they have all run', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  updateState(connectAgentNow)
  renderStep()

  tick(ALL_CHECKS_TICKS - 1)
  expect(screen.queryByText(ALL_PASSED)).not.toBeInTheDocument()
  expect(screen.queryByText(ONE_WARNING)).not.toBeInTheDocument()

  tick(1)
  expect(screen.getByText(ONE_WARNING)).toBeInTheDocument()
  expect(screen.queryByText(ALL_PASSED)).not.toBeInTheDocument()

  // Re-checking the clock reopens the list for a tick, so neither line shows and Continue waits.
  await user.click(screen.getByRole('button', { name: 'Re-check' }))
  expect(screen.queryByText(ONE_WARNING)).not.toBeInTheDocument()
  expect(screen.queryByText(ALL_PASSED)).not.toBeInTheDocument()
  expect(continueButton()).toBeDisabled()

  tick(1)
  expect(screen.getByText(ALL_PASSED)).toBeInTheDocument()
  expect(screen.queryByText(ONE_WARNING)).not.toBeInTheDocument()
  expect(continueButton()).toBeEnabled()
})

// The first note is on the Copy button, which is there from the start, and the second is on the connection
// panel, which comes with the press. Copy's pin is the button's next sibling, and the panel's is on the box
// that holds the waiting line.
test('step 1 pins its two notes', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderNoted()
  const copy = copyButton()

  await user.click(copy)

  expect(copy.nextElementSibling).toBe(pin(1))
  expect(boxOfPin(2)).toContainElement(screen.getByRole('status'))
  expect(cardNames()).toEqual(['Note 1: Copy', 'Note 2: Waiting to connect'])
})

// There is no connection panel before the press, so there is nothing for its note to be pinned to: it is
// not mounted, and Copy's note is number 1 and alone.
test('before Copy only the Copy note shows', () => {
  updateState(startSetup)
  renderNoted()

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(pin(1)).toBeInTheDocument()
  expect(pin(2)).not.toBeInTheDocument()
  expect(cardNames()).toEqual(['Note 1: Copy'])
})

// The panel is one box from the waiting line to the checks, so its note stays on it while the waiting line
// gives way to the machine card and the checks fill in under it.
test('the connection note stays on the panel from the waiting line to the last check', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderNoted()
  await user.click(copyButton())
  const panel = boxOfPin(2)
  expect(panel).toContainElement(screen.getByRole('status'))

  tick(CONNECT_AFTER_TICKS)

  // The same box holds Note 2, with the machine card where the waiting line was and the checks under it.
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(boxOfPin(2)).toBe(panel)
  expect(panel).toContainElement(screen.getByText(SUMMARY))
  expect(panel).toContainElement(screen.getByRole('heading', { level: 3, name: 'Preflight checks' }))
  expect(cardNames()).toEqual(['Note 1: Copy', 'Note 2: Waiting to connect'])

  tick(ALL_CHECKS_TICKS)

  expect(boxOfPin(2)).toBe(panel)
  expect(panel).toContainElement(screen.getByText(ONE_WARNING))
  expect(cardNames()).toEqual(['Note 1: Copy', 'Note 2: Waiting to connect'])
})

// A machine that connected with nobody pressing Copy (the Demo can do that) brings the panel, and so its note.
test('a connected machine brings the connection note without Copy', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  renderNoted()

  expect(getState().install.copied).toBe(false)
  expect(boxOfPin(2)).toContainElement(screen.getByText(SUMMARY))
  expect(cardNames()).toEqual(['Note 1: Copy', 'Note 2: Waiting to connect'])
})

// Notes off takes both pins and both cards off the page and leaves the step as it was: the panel is still
// there, still waiting for the agent, and the Copy button is the one that was there, not a new one.
test('notes off hides both', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderNoted()
  const copy = copyButton()
  await user.click(copy)
  expect(cardNames()).toEqual(['Note 1: Copy', 'Note 2: Waiting to connect'])

  act(() => setNotesOn(false))

  expect(pin(1)).not.toBeInTheDocument()
  expect(pin(2)).not.toBeInTheDocument()
  expect(cardNames()).toEqual([])
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(copy).toBeInTheDocument()
})

// "Before you start": the firewall rules for the chosen region, in place of the two general network
// lines (setup/FirewallRules.tsx). Queries stay inside the panel, the heading's parent.
describe('the firewall rules in "Before you start"', () => {
  const NEEDS_REGION = 'Choose a data region to see the exact firewall rules.'
  const panel = () => screen.getByText('Before you start').parentElement!
  const rulesCopy = () => within(panel()).queryByRole('button', { name: 'Copy rules' })

  test('picking JP shows its first rule, and the line that asked for a region is gone', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    renderStep()
    expect(within(panel()).getByText(NEEDS_REGION)).toBeInTheDocument()
    expect(rulesCopy()).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Data region'), 'JP')

    expect(within(panel()).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'A machine that runs Docker',
      'Outbound TCP 443 to metric-api.jp.nr-data.net, insights-collector.jp.nr-data.net, log-api.jp.nr-data.net',
      'Outbound TCP 443 to network-agent.service.jp.nr-data.net',
      'Outbound TCP 443 to Docker Hub and Quay.io',
      'Outbound UDP 161 and ICMP echo (ping) to the devices',
    ])
    expect(within(panel()).queryByText(NEEDS_REGION)).not.toBeInTheDocument()
  })

  test('one Copy puts every rule on the clipboard, a line each, apart from the command\'s own Copy', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    renderStep()
    await user.selectOptions(screen.getByLabelText('Data region'), 'EU')

    await user.click(rulesCopy()!)

    expect((await navigator.clipboard.readText()).split('\n')).toEqual([
      'Outbound TCP 443 to metric-api.eu.newrelic.com, insights-collector.eu01.nr-data.net, log-api.eu.newrelic.com',
      'Outbound TCP 443 to network-agent.service.eu.newrelic.com',
      'Outbound TCP 443 to Docker Hub and Quay.io',
      'Outbound UDP 161 and ICMP echo (ping) to the devices',
    ])
    // The command's Copy is its own button and has not been pressed.
    expect(getState().install.copied).toBe(false)
    expect(copyButton()).toBeInTheDocument()
  })

  test('the rules follow the region when it changes', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    renderStep()
    await user.selectOptions(screen.getByLabelText('Data region'), 'US')
    expect(within(panel()).getByText(/^Outbound TCP 443 to metric-api\.newrelic\.com/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Data region'), 'US FedRAMP')

    expect(
      within(panel()).getByText('Outbound TCP 443 to gov-metric-api.newrelic.com, gov-log-api.newrelic.com'),
    ).toBeInTheDocument()
    expect(within(panel()).queryByText(/^Outbound TCP 443 to metric-api\.newrelic\.com/)).not.toBeInTheDocument()
  })
})
