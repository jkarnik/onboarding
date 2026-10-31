import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { NETWORK_MANAGEMENT_KEY, nmStore } from './data/networkManagementStore'
import { runTopologyNow } from './logic/topology'
import { NetworkManagementRuntime } from './NetworkManagementRuntime'

beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

// The topology job ticks every 500 ms, so a run of four ticks takes 2 seconds. The number is
// spelled out here on purpose: a change to the period should fail a test, not slip through.
const TICK_MS = 500

// Lets the fake clock run for `ms`, inside act so React sees the store change.
function pass(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

const topology = () => nmStore.get().topology

test('ticks the topology job while mounted', () => {
  vi.useFakeTimers()
  render(<NetworkManagementRuntime />)
  act(() => nmStore.update(runTopologyNow))

  // The first tick lands at 500 ms, not before.
  pass(TICK_MS - 1)
  expect(topology()).toEqual({ status: 'running', runTicks: 0, runs: 0 })
  pass(1)
  expect(topology()).toEqual({ status: 'running', runTicks: 1, runs: 0 })

  // Four ticks in all: one short of the end the job is still running, and the fourth finishes it.
  pass(TICK_MS * 2)
  expect(topology()).toEqual({ status: 'running', runTicks: 3, runs: 0 })
  pass(TICK_MS)
  expect(topology()).toEqual({ status: 'done', runTicks: 4, runs: 1 })

  // A finished job has nothing to tick: more time leaves the saved state the very same object.
  const finished = nmStore.get()
  pass(TICK_MS * 4)
  expect(nmStore.get()).toBe(finished)
})

test('stops ticking when unmounted', () => {
  vi.useFakeTimers()
  const { unmount } = render(<NetworkManagementRuntime />)
  unmount()

  // A run that starts after the unmount never moves.
  act(() => nmStore.update(runTopologyNow))
  const started = nmStore.get()
  pass(TICK_MS * 4)

  expect(nmStore.get()).toBe(started)
})

test('an idle demo ticks without writing anything', () => {
  vi.useFakeTimers()
  render(<NetworkManagementRuntime />)

  pass(TICK_MS * 4)

  expect(localStorage.getItem(NETWORK_MANAGEMENT_KEY)).toBeNull()
})
