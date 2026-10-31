import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, getState, initialState, updateState } from './data/networkAgentStore'
import { skipDiscovery, startDiscovery } from './logic/discovery'
import { connectAgentNow } from './logic/install'
import { fillSampleMonitor, setTargetsText } from './logic/monitor'
import { startSetup } from './logic/setup'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import type { NetworkAgentState } from './types'

beforeEach(() => localStorage.clear())

const connectButton = () => screen.getByRole('button', { name: 'Connect the agent now' })
const fillButton = () =>
  screen.getByRole('button', { name: "Fill in Acme Retail's ranges and credentials" })
const skipButton = () => screen.getByRole('button', { name: 'Skip discovery to the end' })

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

test('fills step 2 with the sample during setup', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  // An empty demo has no step 2 to fill.
  expect(fillButton()).toBeDisabled()

  // Starting setup elsewhere in the app turns the button on.
  act(() => updateState(startSetup))
  expect(fillButton()).toBeEnabled()

  await user.click(fillButton())

  const { monitor } = getState()
  expect(monitor.targetsText.split('\n')).toEqual(['10.10.0.0/16', '10.64.0.0/16', '10.200.0.0/16'])
  expect(monitor.credentials.map((c) => c.version)).toEqual(['v2c', 'v3'])
  expect(monitor).toMatchObject({ flow: true, syslog: true })
  // Nothing left to fill once the sample is in.
  expect(fillButton()).toBeDisabled()
})

// The fill button follows its reducer the same way: off exactly when filling would change nothing.
// A step 2 that is only part-way typed still gets filled, and a live demo has no step 2 to fill.
test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, step 2 empty', setupState],
  ['setup, step 2 part-way typed', setTargetsText(setupState, '10.10.0.0/16')],
  ['setup, step 2 filled in', fillSampleMonitor(setupState)],
  ['a live demo', { ...initialState(), status: 'live' }],
])('fill in is disabled exactly when filling changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(fillButton()).toHaveProperty('disabled', fillSampleMonitor(state) === state)
})

// Only a demo in setup looks at its monitor slice, so that is the save that could throw. Repaired
// on load, it is an empty step 2, and filling an empty step 2 is a real change, so the button is on.
test.each<[string, string, boolean]>([
  ['an empty demo', '{"monitor":null}', true],
  ['a demo in setup', '{"status":"setup","monitor":null}', false],
])('renders with a monitor:null save: %s', (_name, saved, disabled) => {
  localStorage.setItem(NETWORK_AGENT_KEY, saved)
  render(<NetworkAgentDemoControls />)

  expect(fillButton()).toHaveProperty('disabled', disabled)
})

test('skip discovery is disabled until discovery runs, and ends it', async () => {
  const user = userEvent.setup()
  render(<NetworkAgentDemoControls />)
  // An empty demo has no discovery to skip.
  expect(skipButton()).toBeDisabled()

  // A filled-in step 2 is not enough: the button waits for Start discovery.
  act(() => {
    updateState(startSetup)
    updateState(connectAgentNow)
    updateState(fillSampleMonitor)
  })
  expect(skipButton()).toBeDisabled()

  // Starting discovery elsewhere in the app turns the button on.
  act(() => updateState(startDiscovery))
  expect(skipButton()).toBeEnabled()

  await user.click(skipButton())

  expect(getState().discovery.status).toBe('done')
  // Nothing left to skip once discovery is done.
  expect(skipButton()).toBeDisabled()
})

// The skip button follows its reducer the same way: off exactly when skipping would change nothing.
// Only a discovery that is running has an end to jump to.
const filledState = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
const runningState = startDiscovery(filledState)

test.each<[string, NetworkAgentState]>([
  ['an empty demo', initialState()],
  ['setup, step 2 filled in, discovery not started', filledState],
  ['discovery running', runningState],
  ['discovery done', skipDiscovery(runningState)],
])('skip discovery is disabled exactly when skipping changes nothing: %s', (_name, state) => {
  updateState(() => state)
  render(<NetworkAgentDemoControls />)

  expect(skipButton()).toHaveProperty('disabled', skipDiscovery(state) === state)
})
