import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import { setSetupMode } from '../logic/setup'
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
  expect(within(group).getByRole('radio', { name: /Simple/ })).toHaveAccessibleName(/recommended/)
  expect(within(group).getByRole('radio', { name: /Advanced/ })).not.toHaveAccessibleName(/recommended/)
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

test('the mode is saved as it is picked', async () => {
  const { unmount } = renderStep()
  await userEvent.click(screen.getByRole('radio', { name: /Advanced/ }))
  // Unmounted first: a reload resets the store, which a screen still on the page would hear about.
  unmount()
  expect(reload().mode).toBe('advanced')
})

test('a setup that is already advanced opens with Advanced picked', () => {
  updateState((s) => setSetupMode(s, 'advanced'))
  renderStep()
  expect(screen.getByRole('radio', { name: /Advanced/ })).toBeChecked()
  expect(screen.getByRole('radio', { name: /Simple/ })).not.toBeChecked()
})
