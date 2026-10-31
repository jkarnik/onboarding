import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { NETWORK_AGENT_KEY, getState, updateState } from './data/networkAgentStore'
import { CONNECT_AFTER_TICKS } from './logic/install'
import { startSetup } from './logic/setup'
import { TICK_MS } from './logic/simulation'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'

beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

// Lets the fake clock run for `ms`, inside act so React sees the store change.
function pass(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

test('ticks the simulation while mounted', () => {
  vi.useFakeTimers()
  updateState(startSetup)
  const { unmount } = render(<NetworkAgentRuntime />)

  // One tick short of the connect: the wait has been counted, and no machine has appeared.
  pass(TICK_MS * (CONNECT_AFTER_TICKS - 1))
  expect(getState().install.waitTicks).toBe(CONNECT_AFTER_TICKS - 1)
  expect(getState().machines).toEqual([])

  // The last tick connects the first machine.
  pass(TICK_MS)
  expect(getState().machines[0].name).toBe('nyc-netagent-01')

  // Unmounting stops the ticker: more time passes and the saved state stays the same object.
  const connected = getState()
  unmount()
  pass(TICK_MS * 4)
  expect(getState()).toBe(connected)
})

test('an empty demo ticks without writing anything', () => {
  vi.useFakeTimers()
  render(<NetworkAgentRuntime />)

  pass(TICK_MS * 4)

  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})
