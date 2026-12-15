import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TestRouter } from '../../../test/router'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { setNotesOn } from '../../../components/notes/notesStore'
import { initialAccount } from '../data/initialState'
import { getState, updateAccount, updateState } from '../data/networkAgentStore'
import {
  ACCOUNTS, JOIN_TOKEN, MASKED_JOIN_TOKEN, PROXY_EXAMPLE, installCommand,
} from '../data/sampleData'
import { failMachine } from '../logic/failover'
import { setupHistory } from '../logic/history'
import {
  CONNECT_AFTER_TICKS, PREFLIGHT_CHECKS, REGION_FIRST, REGISTRY_ADDRESS_FIRST, connectAgentNow, markCopied,
  setInstallProxy, setInstallRegion, setRegistrySource,
} from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { advance } from '../logic/simulation'
import { SETUP_SUMMARY_PATH, setSetupMode, startSetup } from '../logic/setup'
import { startNewSetup } from '../logic/setups'
import { connectInRegion, running } from '../logic/testStates'
import { boxOfPin, pin, reload, restoreClipboard, setClipboard } from '../testing'
import { REGION_LOCKED, REGION_NEEDED, REGISTRY_NEEDED, StepInstall } from './StepInstall'

beforeEach(() => localStorage.clear())

// The tests that refuse the copy swap in their own clipboard (`setClipboard`). Each test ends by putting
// navigator back the way it started.
afterEach(restoreClipboard)

const WAITING = 'Waiting for the agent to connect…'
// What the footer says beside Continue while it is off. The first is not the panel's line above: it
// does not repeat it, and it is there before the panel is.
const NOT_CONNECTED = "The agent hasn't connected yet."
const CHECKS_RUNNING = 'The checks are still running.'
const NAME_MISSING = 'Give the setup a name.'
const SUMMARY = 'nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected'
const ALL_PASSED = 'All checks passed.'
const ONE_WARNING = '1 warning. You can continue, but fix it before you rely on flow data.'

// Ticks for the whole checklist: one tick to show "Checking…", one for the result, per check. A setup with
// New Relic's registry runs every check but the registry one, which is the company's.
const ALL_CHECKS_TICKS = PREFLIGHT_CHECKS.filter(({ id }) => id !== 'registry').length * 2

// The region is picked first (US, when none is yet): the command, Copy and the wait for the agent all
// need one, and most of this file is about them. The tests about the region itself, in their own block
// at the end, render the step with none.
function pickRegion() {
  updateState((s) => (s.install.region === null ? setInstallRegion(s, 'US') : s))
}

// In a router, which the name's link to the setup summary needs once the setup is live.
function renderStep(onContinue: () => void = () => {}, onBack: () => void = () => {}) {
  pickRegion()
  return render(
    <TestRouter>
      <StepInstall onBack={onBack} onContinue={onContinue} />
    </TestRouter>,
  )
}

// Step 1 as the setup page shows it, inside the notes layout that numbers its pins. jsdom does no layout
// and the layout counts a width it cannot measure as wide, so the notes are listed in its rail.
function renderNoted() {
  pickRegion()
  return render(
    <TestRouter>
      <NotesLayout>
        <StepInstall onBack={() => {}} onContinue={() => {}} />
      </NotesLayout>
    </TestRouter>,
  )
}

// The cards, found by their labels ("Note 1: Copy") and not by a role, which is not what these tests are about.
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))
// The same cards by their titles alone, and a note's pin and box found by its card's title: step 1 has up to
// ten notes, whose numbers move with the setup's mode, so the tests that are about one of them name it.
const cardTitles = () => cardNames().map((name) => name!.replace(/^Note \d+: /, ''))
const numberOf = (title: string) =>
  Number(cardNames().find((name) => name!.endsWith(`: ${title}`))!.match(/^Note (\d+)/)![1])
const pinOf = (title: string) => pin(numberOf(title))
const boxOf = (title: string) => boxOfPin(numberOf(title))

// Applies `n` ticks of the real simulation, the way the runtime's ticker does.
function tick(n: number) {
  act(() => {
    for (let i = 0; i < n; i++) updateState(advance)
  })
}

const continueButton = () => screen.getByRole('button', { name: 'Continue' })
const copyButton = () => screen.getByRole('button', { name: 'Copy' })

const checksHeading = () => screen.queryByRole('heading', { name: 'Preflight checks' })

// Whether `a` comes before `b` in the page.
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

test('shows prerequisites, the preselected account and the masked command', () => {
  const { container } = renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Install the agent' })).toBeInTheDocument()
  expect(screen.getByText('Before you start')).toBeInTheDocument()
  // The prerequisites are the list in the "Before you start" panel, which is the heading's parent. Notes
  // are on and the Copy note's card is shown on the page too, so the query stays inside the panel and
  // does not take every list on the page.
  const panel = screen.getByText('Before you start').parentElement!
  // The two general network lines give way to the firewall rules for the chosen region: US, which
  // renderStep picks. With no region the list asks for one, in the firewall block at the end.
  expect(within(panel).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'A machine that runs Docker',
    'Outbound TCP 443 to metric-api.newrelic.com, insights-collector.newrelic.com, log-api.newrelic.com',
    'Outbound TCP 443 to network-agent.service.newrelic.com',
    'Outbound TCP 443 to Docker Hub',
    'Outbound UDP 161 and ICMP echo (ping) to the devices',
    'Inbound UDP 162 from the devices (traps)',
  ])
  expect(screen.getByLabelText('Account')).toHaveValue(ACCOUNTS[0])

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

// Every change of a live setup's name is a version of its history, so step 1, which saves the name at each
// key it is typed, cannot be where a live setup is renamed: it would save a version for each letter. Once
// the setup is live step 1 shows the name as text and sends the change to the setup summary, whose Save
// makes one version.
test('once the setup is live the name is read-only, and the change goes to the setup summary', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderStep()
  const versions = setupHistory(getState()).length

  expect(screen.queryByLabelText('Setup name')).not.toBeInTheDocument()
  // The step's proxy is a field too, so what is checked is that no field is the name.
  expect(screen.queryByRole('textbox', { name: /setup name/i })).not.toBeInTheDocument()
  // The name stands under its label, in the place of the field.
  const name = within(screen.getByText('Setup name').parentElement as HTMLElement)
  expect(name.getByText('Acme Retail – Production')).toBeInTheDocument()
  const link = screen.getByRole('link', { name: 'setup summary' })
  expect(link).toHaveAttribute('href', SETUP_SUMMARY_PATH)
  expect(link.parentElement).toHaveTextContent('Change the name in the setup summary.')
  // The link takes the app's link colour, as the other links in the text do, and not the browser's.
  expect(link).toHaveStyle({ color: 'var(--blue)' })

  // Nothing typed reaches the name, so no version is saved.
  await user.click(name.getByText('Acme Retail – Production'))
  await user.keyboard('Plant 7')

  expect(getState().name).toBe('Acme Retail – Production')
  expect(setupHistory(getState())).toHaveLength(versions)
})

// Before go live nothing is recorded, so the name stays a field that saves as it is typed.
test('before go live the name is still a field', () => {
  updateState(startSetup)
  renderStep()

  expect(screen.getByLabelText('Setup name')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'setup summary' })).not.toBeInTheDocument()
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

  // The status region is there but holds nothing.
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
  expect(checksHeading()).not.toBeInTheDocument()
  // Continue still says why it is off, with no panel to say it.
  expect(continueButton()).toBeDisabled()
  expect(continueButton()).toHaveAccessibleDescription(NOT_CONNECTED)

  tick(CONNECT_AFTER_TICKS * 2)

  expect(screen.getByRole('status')).toBeEmptyDOMElement()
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
  // The region stays, empty, for the next time the agent is waited for.
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

// A screen reader announces a status region's change only when the region was on the page before the words
// arrived, so the waiting line is one region that is there, empty, from the start: Copy puts the words in
// that same element and the agent's connection takes them out again. Empty, it takes no room.
test('the waiting line fills a status region that was on the page before Copy', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderStep()
  const region = screen.getByRole('status')

  expect(region).toBeEmptyDOMElement()
  expect(region).toHaveStyle({ margin: '0px' })

  await user.click(copyButton())

  expect(region).toBeInTheDocument()
  expect(screen.getByRole('status')).toBe(region)
  expect(region).toHaveTextContent(WAITING)
  expect(region).toHaveStyle({ margin: '20px 0 0' })

  tick(CONNECT_AFTER_TICKS)

  expect(region).toBeInTheDocument()
  expect(screen.getByRole('status')).toBe(region)
  expect(region).toBeEmptyDOMElement()
  expect(region).toHaveStyle({ margin: '0px' })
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
  updateState(connectInRegion)
  renderStep()

  expect(getState().install.copied).toBe(false)
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(checksHeading()).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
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

  act(() => updateState(connectInRegion))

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
  act(() => updateState(connectInRegion))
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

  act(() => updateState(connectInRegion))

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
  updateState(connectInRegion)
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
  updateState(connectInRegion)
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

// A simple setup's notes, in the order they stand on the page: the choice, the firewall rules, the region,
// the proxy, the command's box (the control plane's), and the Copy button. The connection panel's note joins
// them once it is there. An advanced setup adds the two registry notes, between the proxy and the command.
const SIMPLE_NOTES = [
  'Simple or advanced', 'Firewall rules', 'Data region', 'Proxy', 'Config from the control plane', 'Copy',
]
const ADVANCED_NOTES = [
  'Simple or advanced', 'Firewall rules', 'Data region', 'Proxy', 'Company image registry',
  'The company registry', 'Config from the control plane', 'Copy',
]

// The Copy note is on the Copy button, which is there from the start, and the connection note is on the
// connection panel, which comes with the press. Copy's pin is the button's next sibling, and the panel's is
// on the box that holds the waiting line.
test('step 1 pins its notes, the Copy button and the connection panel among them', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderNoted()
  const copy = copyButton()

  await user.click(copy)

  expect(copy.nextElementSibling).toBe(pinOf('Copy'))
  expect(boxOf('Waiting to connect')).toContainElement(screen.getByRole('status'))
  expect(cardTitles()).toEqual([...SIMPLE_NOTES, 'Waiting to connect'])
})

// The connection panel is on the page before the press, for the waiting line's region to be there, but it
// shows nothing yet for its note to be pinned to: the note is not there, and the notes above the Copy
// button, the Copy note too, are all there are.
test('before Copy the connection note is not there', () => {
  updateState(startSetup)
  renderNoted()

  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(pinOf('Copy')).toBeInTheDocument()
  expect(cardTitles()).toEqual(SIMPLE_NOTES)
})

// The panel is one box from the waiting line to the checks, so its note stays on it while the waiting line
// gives way to the machine card and the checks fill in under it.
test('the connection note stays on the panel from the waiting line to the last check', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderNoted()
  await user.click(copyButton())
  const panel = boxOf('Waiting to connect')
  expect(panel).toContainElement(screen.getByRole('status'))

  tick(CONNECT_AFTER_TICKS)

  // The same box holds the note, with the machine card where the waiting line was and the checks under it,
  // and the waiting line's region, empty, at its top.
  expect(panel).toContainElement(screen.getByRole('status'))
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(boxOf('Waiting to connect')).toBe(panel)
  expect(panel).toContainElement(screen.getByText(SUMMARY))
  expect(panel).toContainElement(screen.getByRole('heading', { level: 3, name: 'Preflight checks' }))
  expect(cardTitles()).toEqual([...SIMPLE_NOTES, 'Waiting to connect'])

  tick(ALL_CHECKS_TICKS)

  expect(boxOf('Waiting to connect')).toBe(panel)
  expect(panel).toContainElement(screen.getByText(ONE_WARNING))
  expect(cardTitles()).toEqual([...SIMPLE_NOTES, 'Waiting to connect'])
})

// A machine that connected with nobody pressing Copy (the Demo can do that) brings the panel, and so its note.
test('a connected machine brings the connection note without Copy', () => {
  updateState(startSetup)
  updateState(connectInRegion)
  renderNoted()

  expect(getState().install.copied).toBe(false)
  expect(boxOf('Waiting to connect')).toContainElement(screen.getByText(SUMMARY))
  expect(cardTitles()).toEqual([...SIMPLE_NOTES, 'Waiting to connect'])
})

// Notes off takes every pin and every card off the page and leaves the step as it was: the panel is still
// there, still waiting for the agent, and the Copy button is the one that was there, not a new one.
test('notes off hides every pin and card', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  renderNoted()
  const copy = copyButton()
  await user.click(copy)
  expect(cardTitles()).toEqual([...SIMPLE_NOTES, 'Waiting to connect'])

  act(() => setNotesOn(false))

  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(0)
  expect(cardNames()).toEqual([])
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(copy).toBeInTheDocument()
})

// The notes of phase 02's additions (task 6). Every one of them is on the page for an advanced setup with a
// region picked, in the order they stand, with the control plane's on the command's box.
describe("step 1's notes for the additions", () => {
  beforeEach(() => setNotesOn(true))

  const advancedWithRegion = () =>
    updateState((s) => setInstallRegion(setSetupMode(startSetup(s), 'advanced'), 'US'))

  test('each of the seven is shown, in the order they stand on the page', () => {
    advancedWithRegion()
    renderNoted()

    expect(cardTitles()).toEqual(ADVANCED_NOTES)
  })

  test('a simple setup shows the notes of what it has, and neither registry note', () => {
    updateState((s) => setInstallRegion(startSetup(s), 'US'))
    renderNoted()

    expect(cardTitles()).toEqual(SIMPLE_NOTES)
  })

  test("the control plane's pin is on the command's box, which holds the command and not Copy", () => {
    advancedWithRegion()
    renderNoted()

    const box = boxOf('Config from the control plane')
    expect(box).toHaveTextContent(/NR_JOIN_TOKEN=/)
    expect(box.querySelector('pre')).not.toBeNull()
    expect(box).not.toContainElement(copyButton())
    // The Copy button's own note is the next one on the page.
    expect(numberOf('Copy')).toBe(numberOf('Config from the control plane') + 1)
  })

  test('before a region is picked the same box holds the words that ask for one', () => {
    updateState((s) => setSetupMode(startSetup(s), 'advanced'))
    render(<NotesLayout><StepInstall onBack={() => {}} onContinue={() => {}} /></NotesLayout>)

    const box = boxOf('Config from the control plane')
    expect(box).toHaveTextContent(REGION_NEEDED)
    expect(box).not.toHaveTextContent(/NR_JOIN_TOKEN=/)
    expect(cardTitles()).not.toContain('Copy') // there is no button to pin the Copy note on
  })

  test("the company's registry with no address keeps the pin, on the words that ask for it", () => {
    advancedWithRegion()
    updateState((s) => setRegistrySource(s, 'company'))
    renderNoted()

    expect(boxOf('Config from the control plane')).toHaveTextContent(REGISTRY_NEEDED)
    expect(cardTitles()).toEqual(ADVANCED_NOTES.filter((title) => title !== 'Copy'))
  })

  test('each of the others is on its own element', () => {
    advancedWithRegion()
    renderNoted()

    expect(boxOf('Simple or advanced')).toContainElement(screen.getByRole('radiogroup', { name: /set this up/ }))
    expect(boxOf('Firewall rules')).toContainElement(screen.getByRole('button', { name: 'Copy rules' }))
    expect(boxOf('Data region')).toContainElement(screen.getByLabelText('Data region'))
    expect(boxOf('Proxy')).toContainElement(screen.getByLabelText('Send data through a proxy (optional)'))
    expect(boxOf('Company image registry')).toContainElement(
      screen.getByRole('heading', { name: "Where machines get the agent's images" }),
    )
    expect(boxOf('The company registry')).toContainElement(
      screen.getByRole('radiogroup', { name: "Where machines get the agent's images" }),
    )
  })
})

// The note on the list of machines that run the command again (phase 16, Task 13). The list is there once a
// credential is kept in a secret manager and a machine ran its command before: an advanced setup whose
// first machine joined, then step 2's fill, which keeps the sample's secret in AWS Secrets Manager.
describe('the note on the machines that run the command again', () => {
  beforeEach(() => setNotesOn(true))

  const RERUN_TITLE = 'Machines to run the command again'
  const listed = () => {
    updateState((s) => connectInRegion(setSetupMode(startSetup(s), 'advanced')))
    updateState(fillSampleMonitor)
  }

  test('is pinned on the list with -01 in it, after the Copy note and before the connection panel', () => {
    listed()
    renderNoted()

    expect(cardTitles()).toEqual([...ADVANCED_NOTES, RERUN_TITLE, 'Waiting to connect'])
    const box = boxOf(RERUN_TITLE)
    expect(box).toContainElement(screen.getByText(/^Run the install command again on/))
    expect(box).toContainElement(screen.getByRole('button', { name: 'Copy the command' }))
    expect(box).not.toContainElement(copyButton())
  })

  test('is not there while no machine must run the command again', () => {
    updateState((s) => connectInRegion(setSetupMode(startSetup(s), 'advanced')))
    renderNoted()

    expect(cardTitles()).not.toContain(RERUN_TITLE)
    expect(screen.queryByRole('button', { name: 'Copy the command' })).not.toBeInTheDocument()
  })

  test('with notes off the list has no pin and no card, and is still there', () => {
    listed()
    setNotesOn(false)
    renderNoted()

    expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(0)
    expect(screen.getByText(/^Run the install command again on/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy the command' })).toBeInTheDocument()
  })
})

// The data region (phase 02 task 1). A setup starts with none picked, and the command, Copy and the wait
// for the agent all wait for one: a machine that joined first would lock the region empty. These render
// the step as it is, not through renderStep, which picks a region.
describe('the data region', () => {
  const stepWithNoRegion = () => render(<StepInstall onBack={() => {}} onContinue={() => {}} />)

  test('no region is picked, and the command waits for one', () => {
    stepWithNoRegion()
    expect(screen.getByLabelText('Data region')).toHaveValue('')
    expect(screen.getByText(REGION_NEEDED)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
  })

  test('the four regions are offered in order', () => {
    stepWithNoRegion()
    const options = within(screen.getByLabelText('Data region')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Choose a region', 'US', 'US FedRAMP', 'EU', 'JP'])
  })

  test('picking a region shows the command', async () => {
    stepWithNoRegion()
    await userEvent.selectOptions(screen.getByLabelText('Data region'), 'EU')
    expect(getState().install.region).toBe('EU')
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    expect(screen.queryByText(REGION_NEEDED)).not.toBeInTheDocument()
  })

  test('once a machine has connected the region is locked, and says why', () => {
    // The Demo's button only connects a demo that is in setup.
    updateState(startSetup)
    updateState((s) => connectAgentNow(setInstallRegion(markCopied(s), 'US')))
    stepWithNoRegion()
    expect(screen.getByLabelText('Data region')).toBeDisabled()
    expect(screen.getByText(REGION_LOCKED)).toBeInTheDocument()
  })

  test('the region can be changed until a machine connects, and the placeholder is not a choice', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    stepWithNoRegion()
    expect(screen.getByLabelText('Data region')).toBeEnabled()
    expect(screen.queryByText(REGION_LOCKED)).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Data region'), 'EU')
    await user.selectOptions(screen.getByLabelText('Data region'), 'JP')
    expect(getState().install.region).toBe('JP')
    // Going back to "Choose a region" saves nothing: a region stays picked once it is.
    await user.selectOptions(screen.getByLabelText('Data region'), '')
    expect(getState().install.region).toBe('JP')
    expect(screen.getByLabelText('Data region')).toHaveValue('JP')
  })

  // Continue says to choose a region before anything else, in words that do not repeat the command's
  // place, and the page shows no panel for an agent that nothing is waiting for.
  test('Continue says to choose a region first, ahead of a name that will not do', async () => {
    const user = userEvent.setup()
    stepWithNoRegion()
    expect(continueButton()).toBeDisabled()
    expect(continueButton()).toHaveAccessibleDescription(REGION_FIRST)
    expect(screen.queryByText(NOT_CONNECTED)).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Setup name'))
    expect(screen.getByText(NAME_MISSING)).toBeInTheDocument()
    expect(continueButton()).toHaveAccessibleDescription(REGION_FIRST)

    await user.selectOptions(screen.getByLabelText('Data region'), 'US')
    expect(continueButton()).toHaveAccessibleDescription(NAME_MISSING)
    expect(screen.queryByText(REGION_FIRST)).not.toBeInTheDocument()
  })

  test('no machine joins while no region is picked, whatever waits for it', () => {
    updateState(startSetup)
    updateState(markCopied) // a Copy remembered from a save that had no region
    stepWithNoRegion()

    expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
    tick(CONNECT_AFTER_TICKS * 2)
    act(() => updateState(connectAgentNow)) // the Demo's button
    expect(getState().machines).toEqual([])
    expect(getState().install.waitTicks).toBe(0)

    // Picking a region starts the wait, from the first tick.
    act(() => updateState((s) => setInstallRegion(s, 'US')))
    expect(screen.getByText(WAITING)).toBeInTheDocument()
    tick(CONNECT_AFTER_TICKS)
    expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  })
})

// The proxy (phase 02 task 3): one optional address, after the region, that goes into the command as
// HTTPS_PROXY and that the outbound check reaches New Relic through.
describe('the proxy', () => {
  const PROXY = 'http://proxy.acme.com:3128'
  const proxyField = () => screen.getByLabelText('Send data through a proxy (optional)')

  test('a typed proxy goes into the command', async () => {
    updateState((s) => setInstallRegion(s, 'US'))
    render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
    await userEvent.type(proxyField(), PROXY)
    expect(screen.getByText(/-e HTTPS_PROXY=http:\/\/proxy\.acme\.com:3128/)).toBeInTheDocument()
    expect(getState().install.proxy).toBe(PROXY)
  })

  test('the field is after the region, shows an example, and is empty to begin with', () => {
    const { container } = renderStep()
    expect(proxyField()).toHaveValue('')
    expect(proxyField()).toHaveAttribute('placeholder', PROXY_EXAMPLE)
    expect(isBefore(screen.getByLabelText('Data region'), proxyField())).toBe(true)
    expect(container.querySelector('pre')?.textContent).not.toContain('HTTPS_PROXY')
  })

  test('Copy puts the proxy in the real command, and the box masks only the token', async () => {
    const user = userEvent.setup()
    updateState((s) => setInstallProxy(s, PROXY))
    const { container } = renderStep()
    expect(container.querySelector('pre')?.textContent)
      .toBe(installCommand(MASKED_JOIN_TOKEN, { proxy: PROXY }))
    await user.click(copyButton())
    expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN, { proxy: PROXY }))
  })

  test('the proxy is kept, and can still change once a machine has connected', async () => {
    updateState(startSetup) // the Demo's button only connects a demo that is in setup
    updateState((s) => connectAgentNow(setInstallRegion(markCopied(s), 'US')))
    render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
    expect(getState().machines).toHaveLength(1)
    expect(proxyField()).toBeEnabled()
    await userEvent.type(proxyField(), PROXY)
    // The reload resets the store, and the step on the page hears of it: inside act, so that its six
    // screens that read the store re-render in it and not outside it.
    let saved = ''
    act(() => { saved = reload().install.proxy })
    expect(saved).toBe(PROXY)
  })

  // Step 1 stays open once the setup is live, and each save of the proxy is a version of the history, so
  // the field keeps what is typed and saves it when it is left or Enter is pressed: one edit, one version.
  // Before go live nothing is recorded, and it saves at each key, as the tests above have it.
  test('once live, a proxy typed a key at a time is saved once, when the field is left', async () => {
    const user = userEvent.setup()
    updateState(() => running())
    const { container } = renderStep()
    const versions = setupHistory(getState()).length

    await user.type(proxyField(), PROXY)

    // The field shows what is typed, and nothing is saved or put in the command yet.
    expect(proxyField()).toHaveValue(PROXY)
    expect(getState().install.proxy).toBe('')
    expect(setupHistory(getState())).toHaveLength(versions)
    expect(container.querySelector('pre')?.textContent).not.toContain('HTTPS_PROXY')

    await user.tab()

    expect(getState().install.proxy).toBe(PROXY)
    expect(proxyField()).toHaveValue(PROXY)
    expect(screen.getByText(/-e HTTPS_PROXY=http:\/\/proxy\.acme\.com:3128/)).toBeInTheDocument()
    const history = setupHistory(getState())
    expect(history).toHaveLength(versions + 1)
    expect(history[versions]).toMatchObject({ what: 'Set the proxy', when: 'today' })
  })

  test('once live, Enter saves the proxy, and a change after it is one more version', async () => {
    const user = userEvent.setup()
    updateState(() => running())
    renderStep()
    const versions = setupHistory(getState()).length

    await user.type(proxyField(), `${PROXY}{Enter}`)
    expect(getState().install.proxy).toBe(PROXY)
    expect(setupHistory(getState()).slice(versions).map(({ what }) => what)).toEqual(['Set the proxy'])

    await user.type(proxyField(), '/x{Enter}')
    expect(getState().install.proxy).toBe(`${PROXY}/x`)
    // Leaving the field after Enter, with nothing typed since, saves nothing more.
    await user.tab()
    expect(setupHistory(getState()).slice(versions).map(({ what }) => what)).toEqual([
      'Set the proxy', 'Changed the proxy',
    ])
  })

  test('once live, text typed and put back as it was, and a field left alone, save nothing', async () => {
    const user = userEvent.setup()
    updateState(() => running())
    renderStep()
    const { history } = getState()

    await user.click(proxyField())
    await user.tab()
    await user.type(proxyField(), 'x{Backspace}')
    await user.tab()

    expect(getState().history).toBe(history)
    expect(getState().install.proxy).toBe('')
  })

  test('the outbound check says it went through the proxy once there is one', () => {
    updateState(startSetup)
    updateState((s) => connectAgentNow(setInstallRegion(markCopied(s), 'US')))
    const { unmount } = render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
    tick(ALL_CHECKS_TICKS)
    expect(screen.getByText('Reached New Relic over HTTPS')).toBeInTheDocument()
    unmount()

    updateState((s) => setInstallProxy(s, PROXY))
    render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
    expect(screen.getByText('Reached New Relic over HTTPS through the proxy')).toBeInTheDocument()
    expect(screen.queryByText('Reached New Relic over HTTPS')).not.toBeInTheDocument()
  })
})

// "Before you start": the firewall rules for the chosen region, in place of the two general network
// lines (setup/FirewallRules.tsx). Queries stay inside the panel, the heading's parent.
describe('the firewall rules in "Before you start"', () => {
  const NEEDS_REGION = 'Choose a data region to see the exact firewall rules.'
  const panel = () => screen.getByText('Before you start').parentElement!
  const rulesCopy = () => within(panel()).queryByRole('button', { name: 'Copy rules' })
  // The step as it is, with no region picked (renderStep picks one): the rules start by asking for it.
  const stepWithNoRegion = () => render(<StepInstall onBack={() => {}} onContinue={() => {}} />)

  test('picking JP shows its first rule, and the line that asked for a region is gone', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    stepWithNoRegion()
    expect(within(panel()).getByText(NEEDS_REGION)).toBeInTheDocument()
    expect(rulesCopy()).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Data region'), 'JP')

    expect(within(panel()).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'A machine that runs Docker',
      'Outbound TCP 443 to metric-api.jp.nr-data.net, insights-collector.jp.nr-data.net, log-api.jp.nr-data.net',
      'Outbound TCP 443 to network-agent.service.jp.nr-data.net',
      'Outbound TCP 443 to Docker Hub',
      'Outbound UDP 161 and ICMP echo (ping) to the devices',
      'Inbound UDP 162 from the devices (traps)',
    ])
    expect(within(panel()).queryByText(NEEDS_REGION)).not.toBeInTheDocument()
  })

  test('one Copy puts every rule on the clipboard, a line each, apart from the command\'s own Copy', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    stepWithNoRegion()
    await user.selectOptions(screen.getByLabelText('Data region'), 'EU')

    await user.click(rulesCopy()!)

    expect((await navigator.clipboard.readText()).split('\n')).toEqual([
      'Outbound TCP 443 to metric-api.eu.newrelic.com, insights-collector.eu01.nr-data.net, log-api.eu.newrelic.com',
      'Outbound TCP 443 to network-agent.service.eu.newrelic.com',
      'Outbound TCP 443 to Docker Hub',
      'Outbound UDP 161 and ICMP echo (ping) to the devices',
      'Inbound UDP 162 from the devices (traps)',
    ])
    // The command's Copy is its own button and has not been pressed.
    expect(getState().install.copied).toBe(false)
    expect(copyButton()).toBeInTheDocument()
  })

  test('the rules follow the region when it changes', async () => {
    const user = userEvent.setup()
    updateState(startSetup)
    stepWithNoRegion()
    await user.selectOptions(screen.getByLabelText('Data region'), 'US')
    expect(within(panel()).getByText(/^Outbound TCP 443 to metric-api\.newrelic\.com/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Data region'), 'US FedRAMP')

    expect(
      within(panel()).getByText('Outbound TCP 443 to gov-metric-api.newrelic.com, gov-log-api.newrelic.com'),
    ).toBeInTheDocument()
    expect(within(panel()).queryByText(/^Outbound TCP 443 to metric-api\.newrelic\.com/)).not.toBeInTheDocument()
  })
})

// Step 1 stays open from the setup summary once monitoring has started. A registry picked there has its
// check to run like any other, or Continue would wait on a check that never runs.
test("a company registry picked after go live is checked, and Continue stays on", async () => {
  const user = userEvent.setup()
  // A setup whose checks all ran during setup, and that has since gone live.
  updateState(startSetup)
  updateState(connectInRegion)
  tick(ALL_CHECKS_TICKS)
  updateState((s) => ({ ...s, status: 'live' as const, mode: 'advanced' as const }))
  render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
  expect(continueButton()).toBeEnabled()

  await user.click(screen.getByLabelText("Your company's registry"))
  await user.type(screen.getByLabelText('Registry address'), 'artifactory.acme.com/netops-mirror')

  expect(screen.getByText('Images found in your registry')).toBeInTheDocument()
  expect(screen.getByText('Waiting')).toBeInTheDocument()
  expect(continueButton()).toBeDisabled()

  tick(2)

  expect(screen.getByText('Network Agent 2.4.0 found')).toBeInTheDocument()
  expect(continueButton()).toBeEnabled()
})

// The company's registry with no address typed: the command has nothing to show (REGISTRY_NEEDED) and the
// registry check has nowhere to look, so Continue says to enter the address, ahead of the connection and
// the checks, and stays off through them until it is typed.
describe("the company registry's address", () => {
  const ADDRESS = 'artifactory.acme.com/netops-mirror'
  const blankAddress = () => {
    updateState(startSetup)
    updateState((s) => setSetupMode(s, 'advanced'))
    updateState((s) => setRegistrySource(s, 'company'))
  }

  test('Continue says to enter it before the wait for the agent, and again once the agent has connected', () => {
    blankAddress()
    renderStep()
    expect(REGISTRY_ADDRESS_FIRST).toBe("Enter your registry's address first.")
    expect(continueButton()).toBeDisabled()
    expect(continueButton()).toHaveAccessibleDescription(REGISTRY_ADDRESS_FIRST)
    expect(screen.queryByText(NOT_CONNECTED)).not.toBeInTheDocument()

    act(() => updateState(connectInRegion))
    expect(continueButton()).toHaveAccessibleDescription(REGISTRY_ADDRESS_FIRST)
    expect(screen.queryByText(CHECKS_RUNNING)).not.toBeInTheDocument()
  })

  test('the registry check stays waiting, and Continue stays off, however long the other checks have run', () => {
    blankAddress()
    renderStep()
    act(() => updateState(connectInRegion))
    tick(ALL_CHECKS_TICKS + 10)

    expect(screen.getByText('Images found in your registry')).toBeInTheDocument()
    expect(screen.getByText('Waiting')).toBeInTheDocument()
    expect(screen.queryByText(/Network Agent 2\.4\.0 found/)).not.toBeInTheDocument()
    expect(screen.queryByText(ALL_PASSED)).not.toBeInTheDocument()
    expect(screen.queryByText(ONE_WARNING)).not.toBeInTheDocument()
    expect(continueButton()).toBeDisabled()
    expect(continueButton()).toHaveAccessibleDescription(REGISTRY_ADDRESS_FIRST)
  })

  test('typing the address runs the registry check, and Continue unlocks when it passes', async () => {
    const user = userEvent.setup()
    blankAddress()
    renderStep()
    act(() => updateState(connectInRegion))
    tick(ALL_CHECKS_TICKS + 4)

    await user.type(screen.getByLabelText('Registry address'), ADDRESS)
    // The address is there, so the reason is the checks'.
    expect(continueButton()).toHaveAccessibleDescription(CHECKS_RUNNING)
    tick(2)

    expect(screen.getByText('Network Agent 2.4.0 found')).toBeInTheDocument()
    expect(continueButton()).toBeEnabled()
  })

  test("the region still comes first: with none picked the reason is the region's", () => {
    blankAddress()
    render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
    expect(continueButton()).toHaveAccessibleDescription(REGION_FIRST)
  })
})
