import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, getState, initialState, updateState } from './data/networkAgentStore'
import { connectAgentNow } from './logic/install'
import { startSetup } from './logic/setup'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import type { NetworkAgentState } from './types'

beforeEach(() => localStorage.clear())

const connectButton = () => screen.getByRole('button', { name: 'Connect the agent now' })

test('connect the agent now is disabled before setup and connects during setup', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  expect(connectButton()).toBeDisabled()

  // Starting setup elsewhere in the app turns the button on.
  act(() => updateState(startSetup))
  expect(connectButton()).toBeEnabled()

  await user.click(connectButton())

  expect(getState().machines[0].name).toBe('nyc-netagent-01')
  // Nothing left to skip once the agent is connected.
  expect(connectButton()).toBeDisabled()
})

test('connect the agent now stays disabled once the demo is live', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toBeDisabled()
})

// The button follows its reducer: it is off exactly when connecting would change nothing, so a
// change to the reducer's guard can't leave the button behind. Reducers hand back the same state
// when they have nothing to do, which is how a no-op shows.
const setupState: NetworkAgentState = { ...initialState(), status: 'setup' }

test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, still waiting for the agent', setupState],
  ['setup, part-way through the wait', { ...setupState, install: { ...setupState.install, waitTicks: 5 } }],
  ['setup, agent connected', connectAgentNow(setupState)],
  ['a live demo', { ...initialState(), status: 'live' }],
])('connect the agent now is disabled exactly when connecting changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toHaveProperty('disabled', connectAgentNow(state) === state)
})

// A save from an older version or a hand edit can hold a slice of the wrong shape. The store
// repairs it on load, so the panel renders instead of throwing. Only a demo in setup looks at its
// machines, so that is the save that used to throw. Repaired, it is a demo still waiting for the
// agent, and connecting the agent is a real change, so the button is on.
test.each<[string, string, boolean]>([
  ['an empty demo', '{"machines":null}', true],
  ['a demo in setup', '{"status":"setup","machines":null}', false],
])('renders with a machines:null save: %s', (_name, saved, disabled) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(connectButton()).toHaveProperty('disabled', disabled)
})
