import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import { setSetupMode } from '../logic/setup'
import { secretLive, testCluster, withCluster } from '../logic/testStates'
import { SetupModeChoice } from './SetupModeChoice'
import { StepInstall } from './StepInstall'

beforeEach(() => localStorage.clear())

const HEADING = 'How do you want to set this up?'
const SIMPLE_TEXT =
  'One list of SNMP credentials for all your devices. New Relic decides which machine does what, and every machine runs the same command.'
const ADVANCED_TEXT =
  "For sites or teams with their own credentials and machines, your company's image registry, and profiles and polling tuned your way."
const SWITCH_LINE = "You can switch a simple setup to advanced at any time, and nothing you've set up is lost."

function renderStep() {
  return render(<StepInstall onBack={() => {}} onContinue={() => {}} />)
}

// A reload: what the store saved is read again, as it is when the page opens (StepInstall.test.tsx's
// helper of the same name).
function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

test('the choice comes first, with Simple picked for a new setup', () => {
  renderStep()
  const group = screen.getByRole('radiogroup', { name: HEADING })
  expect(within(group).getByRole('radio', { name: /Simple/ })).toBeChecked()
  expect(within(group).getByRole('radio', { name: /Advanced/ })).not.toBeChecked()
  expect(within(group).getByText(SIMPLE_TEXT)).toBeInTheDocument()
  expect(within(group).getByText(ADVANCED_TEXT)).toBeInTheDocument()
  expect(screen.getByText(SWITCH_LINE)).toBeInTheDocument()
  expect(screen.getByText('(recommended)')).toBeInTheDocument()
})

test('it sits at the top of step 1, above the setup name', () => {
  renderStep()
  const group = screen.getByRole('radiogroup', { name: HEADING })
  const name = screen.getByLabelText('Setup name')
  expect(Boolean(group.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
})

test('only Simple says it is recommended, and the switch line sits under the cards', () => {
  render(<SetupModeChoice />)
  const group = screen.getByRole('radiogroup', { name: HEADING })
  expect(within(group).getAllByText('(recommended)')).toHaveLength(1)
  // The words are read out with a space between them, not run together. jsdom adds one when it builds the
  // name, a screen reader may not, so the title the name is built from has the space in its own text.
  const simple = within(group).getByRole('radio', { name: /Simple/ })
  expect(simple).toHaveAccessibleName('Simple (recommended)')
  expect(document.getElementById(simple.getAttribute('aria-labelledby')!)!.textContent).toBe('Simple (recommended)')
  expect(within(group).getByRole('radio', { name: /Advanced/ })).toHaveAccessibleName('Advanced')
  expect(within(group).queryByText(SWITCH_LINE)).not.toBeInTheDocument()
  expect(
    Boolean(group.compareDocumentPosition(screen.getByText(SWITCH_LINE)) & Node.DOCUMENT_POSITION_FOLLOWING),
  ).toBe(true)
})

test('each card is read out with its description', () => {
  render(<SetupModeChoice />)
  expect(screen.getByRole('radio', { name: /Simple/ })).toHaveAccessibleDescription(SIMPLE_TEXT)
  expect(screen.getByRole('radio', { name: /Advanced/ })).toHaveAccessibleDescription(ADVANCED_TEXT)
})

test('picking Advanced sets the mode', async () => {
  renderStep()
  await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
  expect(getState().mode).toBe('advanced')
  expect(screen.getByRole('radio', { name: /Advanced/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: /Simple/ })).not.toBeChecked()
})

test('clicking a card\'s words picks it, and Simple can be picked again', async () => {
  render(<SetupModeChoice />)
  await userEvent.click(screen.getByText(ADVANCED_TEXT))
  expect(getState().mode).toBe('advanced')
  await userEvent.click(screen.getByText(SIMPLE_TEXT))
  expect(getState().mode).toBe('simple')
  expect(screen.getByRole('radio', { name: /Simple/ })).toBeChecked()
})

test('the picked card has the accent border and the other has the plain one', async () => {
  render(<SetupModeChoice />)
  const card = (name: RegExp) => screen.getByRole('radio', { name }).closest('label')!
  expect(card(/Simple/).style.border).toBe('1px solid var(--blue)')
  expect(card(/Advanced/).style.border).toBe('1px solid var(--border)')
  await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
  expect(card(/Advanced/).style.border).toBe('1px solid var(--blue)')
  expect(card(/Simple/).style.border).toBe('1px solid var(--border)')
})

// It starts from advanced and picks Simple. A save with no mode loads as advanced, so a test that picked
// Advanced would pass even if the pick were never saved: 'simple' after the reload can only be the pick.
test('the mode is saved as it is picked', async () => {
  updateState((s) => setSetupMode(s, 'advanced'))
  const { unmount } = renderStep()
  expect(screen.getByRole('radio', { name: /Advanced/ })).toBeChecked()

  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
  // Unmounted first: a reload resets the store, which a screen still on the page would hear about.
  unmount()

  expect(reload().mode).toBe('simple')
})

test('a setup that is already advanced opens with Advanced picked', () => {
  updateState((s) => setSetupMode(s, 'advanced'))
  renderStep()
  expect(screen.getByRole('radio', { name: /Advanced/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: /Simple/ })).not.toBeChecked()
})

// Picking Simple while something advanced is in use (simpleRefusal): Advanced stays picked and the reason
// shows under the cards, in the words the setup summary gives beside Switch to simple.

const REFUSAL = 'Remove the cluster first.'

// An advanced setup with one cluster, mode last as a builder that means advanced ends with it.
const advancedWithCluster = () => {
  updateState((s) =>
    setSetupMode(withCluster(s, testCluster('west-stores', 'West stores', '10.20.0.0/16')), 'advanced'))
}

test('picking Simple while a cluster is in the setup leaves Advanced picked and says why under the cards', async () => {
  advancedWithCluster()
  render(<SetupModeChoice />)
  const group = screen.getByRole('radiogroup', { name: HEADING })
  expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))

  expect(getState().mode).toBe('advanced')
  expect(screen.getByRole('radio', { name: /Advanced/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: /Simple/ })).not.toBeChecked()
  const refusal = screen.getByText(REFUSAL)
  expect(within(group).queryByText(REFUSAL)).not.toBeInTheDocument()
  expect(Boolean(group.compareDocumentPosition(refusal) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  expect(Boolean(refusal.compareDocumentPosition(screen.getByText(SWITCH_LINE)) & Node.DOCUMENT_POSITION_FOLLOWING))
    .toBe(true)
  // It is an alert, so that a screen reader's user hears it as it appears.
  expect(screen.getByRole('alert')).toBe(refusal)
  // Small text takes the red made for it: --red is below the contrast text needs (theme.css).
  expect(refusal.style.color).toBe('var(--red-text)')
})

test('the reason follows the setup, and goes once Simple is allowed or Advanced is picked', async () => {
  advancedWithCluster()
  render(<SetupModeChoice />)
  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
  expect(screen.getByText(REFUSAL)).toBeInTheDocument()

  // The cluster is removed: the reason has nothing to name, and Simple can be picked.
  act(() => updateState((s) => ({ ...s, monitor: { ...s.monitor, clusters: [] } })))
  expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
  expect(getState().mode).toBe('simple')

  // Back to advanced with a cluster again: the earlier refusal is not said again until Simple is tried.
  await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
  act(() => updateState((s) => withCluster(s, testCluster('east-stores', 'East stores', '10.30.0.0/16'))))
  expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))
  expect(screen.getByText(REFUSAL)).toBeInTheDocument()
})

test('picking Simple while a credential is kept in the secret manager says what to do with it', async () => {
  updateState(() => secretLive())
  render(<SetupModeChoice />)

  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))

  expect(getState().mode).toBe('advanced')
  expect(screen.getByRole('alert')).toHaveTextContent('Keep every SNMPv3 credential in New Relic first.')
})

test('Simple is picked as before when nothing advanced is in use, with no reason shown', async () => {
  updateState((s) => setSetupMode(s, 'advanced'))
  render(<SetupModeChoice />)

  await userEvent.click(screen.getByRole('radio', { name: /Simple/ }))

  expect(getState().mode).toBe('simple')
  expect(screen.queryByText(/first\.$/)).not.toBeInTheDocument()
})
