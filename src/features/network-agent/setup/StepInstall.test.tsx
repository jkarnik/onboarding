import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, updateState } from '../data/networkAgentStore'
import { ACCOUNTS, JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { PREFLIGHT_CHECKS, connectAgentNow } from '../logic/install'
import { REPLACEMENT_TOKEN, failMachine, startReplacement } from '../logic/recovery'
import { advance } from '../logic/simulation'
import { startSetup } from '../logic/setup'
import { running } from '../logic/testStates'
import { StepInstall } from './StepInstall'

beforeEach(() => localStorage.clear())

const WAITING = 'Waiting for the agent to connect…'
// What the footer says beside Continue while it is off. The first is not the panel's line above, which
// has the dots and not the full stop.
const NOT_CONNECTED = 'Waiting for the agent to connect.'
const CHECKS_RUNNING = 'The checks are still running.'
const SUMMARY = 'nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected'
const ALL_PASSED = 'All checks passed.'
const ONE_WARNING = '1 warning. You can continue, but fix it before you rely on flow data.'

// Ticks for the whole checklist: one tick to show "Checking…", one for the result, per check.
const ALL_CHECKS_TICKS = PREFLIGHT_CHECKS.length * 2

function renderStep(onContinue: () => void = () => {}, onBack: () => void = () => {}) {
  return render(<StepInstall onBack={onBack} onContinue={onContinue} />)
}

// Applies `n` ticks of the real simulation, the way the runtime's ticker does.
function tick(n: number) {
  act(() => {
    for (let i = 0; i < n; i++) updateState(advance)
  })
}

const continueButton = () => screen.getByRole('button', { name: 'Continue' })

test('shows prerequisites, the preselected account and region, and the masked command', () => {
  const { container } = renderStep()

  expect(screen.getByRole('heading', { level: 2, name: 'Install the agent' })).toBeInTheDocument()
  expect(screen.getByText('Before you start')).toBeInTheDocument()
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'A machine that runs Docker',
    'Outbound HTTPS to New Relic',
    'Network reach to the devices you want to monitor',
  ])
  expect(screen.getByLabelText('Account')).toHaveValue(ACCOUNTS[0])
  expect(screen.getByLabelText('Data region')).toHaveValue('US')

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

test('account and region can be changed, and the choice is not saved', async () => {
  const user = userEvent.setup()
  renderStep()

  await user.selectOptions(screen.getByLabelText('Account'), 'Acme Retail – Staging')
  await user.selectOptions(screen.getByLabelText('Data region'), 'EU')

  expect(screen.getByLabelText('Account')).toHaveValue('Acme Retail – Staging')
  expect(screen.getByLabelText('Data region')).toHaveValue('EU')
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

test('waits for the agent, then shows the machine card', () => {
  updateState(startSetup)
  renderStep()

  expect(screen.getByRole('status')).toHaveTextContent(WAITING)
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()

  act(() => updateState(connectAgentNow))

  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('shows the machine card straight away when the agent has already connected', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  renderStep()

  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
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
  expect(screen.queryByRole('heading', { name: 'Preflight checks' })).not.toBeInTheDocument()

  act(() => updateState(connectAgentNow))

  // Document order: machine card, then the checklist, then the Continue button.
  const isBefore = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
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

// Continue says why it is off, beside the button: first that the agent has not connected, then that
// the checks have not all run. With every check run it has nothing to say.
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
  updateState((s) => ({ ...s, machines: [] }))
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
