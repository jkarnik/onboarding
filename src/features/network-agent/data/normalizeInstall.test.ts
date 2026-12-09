import { beforeEach, expect, test } from 'vitest'
import { normalizeNetworkAgent } from './normalize'
import { initialState } from './initialState'
import { FIRST_MACHINE } from './sampleData'

beforeEach(() => localStorage.clear())

// The machines part of a save, loaded with the defaults, as the store does. The rest of what a save
// does to a machine is in networkAgentStore.test.ts.

test('a saved machine without clusters loads with none, and only strings are kept', () => {
  const machines = [{ ...FIRST_MACHINE, clusters: undefined }, { ...FIRST_MACHINE, name: 'b', clusters: ['dc', 3] }]
  expect(normalizeNetworkAgent({ machines }, initialState()).machines.map((m) => m.clusters)).toEqual([[], ['dc']])
})
