import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { initialNmState, nmStore } from './data/networkManagementStore'
import { TOPOLOGY_RUN_TICKS, advanceTopology, runTopologyNow } from './logic/topology'
import { NetworkManagementDemoControls } from './NetworkManagementDemoControls'
import type { NetworkManagementState } from './types'

beforeEach(() => localStorage.clear())

const runButton = () => screen.getByRole('button', { name: 'Run the topology job' })

// Plays the ticker for as many ticks as a whole run needs, which is more than enough to finish
// one that has already started.
function tickToTheEnd() {
  act(() => {
    for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) nmStore.update(advanceTopology)
  })
}

test('the demo button starts the job and is disabled while it runs', async () => {
  const user = userEvent.setup()
  render(<NetworkManagementDemoControls />)
  expect(runButton()).toBeEnabled()

  await user.click(runButton())

  expect(nmStore.get().topology).toEqual({ status: 'running', runTicks: 0, runs: 0 })
  expect(runButton()).toBeDisabled()

  // A tick part-way through leaves it disabled.
  act(() => nmStore.update(advanceTopology))
  expect(runButton()).toBeDisabled()

  // The last tick finishes the run, and a finished job can be run again.
  tickToTheEnd()
  expect(nmStore.get().topology.status).toBe('done')
  expect(runButton()).toBeEnabled()
})

// The button follows its reducer: it is off exactly when starting a run would change nothing, so
// a change to the reducer's guard can't leave the button behind. Reducers hand back the same state
// when they have nothing to do, which is how a no-op shows.
const never = initialNmState()
const running = runTopologyNow(never)

// A run played through to its last tick.
function finished(s: NetworkManagementState): NetworkManagementState {
  let next = runTopologyNow(s)
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) next = advanceTopology(next)
  return next
}

test.each<[string, NetworkManagementState]>([
  ['the job has never run', never],
  ['a run that has just started', running],
  ['a run part-way through', advanceTopology(running)],
  ['a finished run', finished(never)],
])('the run button is disabled exactly when starting a run changes nothing: %s', (_name, state) => {
  nmStore.update(() => state)
  render(<NetworkManagementDemoControls />)

  expect(runButton()).toHaveProperty('disabled', runTopologyNow(state) === state)
})
