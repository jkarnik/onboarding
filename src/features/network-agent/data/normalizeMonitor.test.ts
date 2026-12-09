import { beforeEach, expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'

// The repairs of the monitor slice that belong to the answers of step 2 about traps. The rest of the
// slice is covered where the store loads a whole save (networkAgentStore.test.ts).

beforeEach(() => localStorage.clear())

test('a saved traps answer is kept', () => {
  expect(normalizeNetworkAgent({ monitor: { traps: true } }, initialState()).monitor.traps).toBe(true)
})
