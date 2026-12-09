import { expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { collectorKey } from './collectorKeys'
import { CONTAINER_START_TICKS, startRoles } from './containers'
import { collectorStatuses } from './golive'
import type { CollectorStatus } from './golive'
import { addMachine } from './machines'
import { collectorPlan } from './plan'
import { advance } from './simulation'
import { discovered, settle } from './testStates'

// What is left of step 6's go-live in round 1's terms: a stand-in that tells round 1's collector rows
// how far a collector has come, from the container of the machine it is placed on. The start and the
// ticks of the containers are tested in containers.test.ts.

// `count` ticks of the whole demo.
function tick(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advance(now)
  return now
}

// The ids of collectors `first` to `last`.
const ids = (first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, i) => `collector-${first + i}`)

// The status of every collector of the plan, in the order of the plan.
const statusList = (s: NetworkAgentState): CollectorStatus[] => Object.values(collectorStatuses(s))

// A list of statuses written as runs: `runs(['ready', 3], ['waiting', 9])` is three 'ready' and
// then nine 'waiting'.
const runs = (...parts: Array<[CollectorStatus, number]>): CollectorStatus[] =>
  parts.flatMap(([status, count]) => Array.from({ length: count }, () => status))

test("a collector's key is its ranges and the machine it runs on", () => {
  const { collectors } = collectorPlan(discovered())
  expect(collectorKey(collectors[0], 'nyc-netagent-01')).toBe('10.10.0.0/21@nyc-netagent-01')
  // Collector 4 takes two ranges: they are joined by a comma, in address order.
  expect(collectorKey(collectors[3], 'nyc-netagent-02')).toBe(
    '10.10.24.0/22,10.64.60.0/24@nyc-netagent-02',
  )
  // The same ranges on another machine are another collector.
  expect(collectorKey(collectors[0], 'nyc-netagent-03')).toBe('10.10.0.0/21@nyc-netagent-03')
})

test('before the start the collectors on a machine are ready and the others wait', () => {
  const s = discovered()
  expect(Object.keys(collectorStatuses(s))).toEqual(ids(1, 12))
  expect(statusList(s)).toEqual(runs(['ready', 3], ['waiting', 9]))
  // Nothing has started, so nothing is saved of the collectors.
  expect(s.golive).toEqual({ started: false, collectors: {}, baseline: null })
})

// What an audience sees at the ticker's pace: "Starting" while the container of the machine comes up,
// then "Running". The numbers are written out here and not taken from CONTAINER_START_TICKS, so a
// change to it has to change this test too.
test("a collector is starting while its machine's container comes up, and running after 6 ticks", () => {
  const started = startRoles(discovered())
  expect(statusList(started)).toEqual(runs(['starting', 3], ['waiting', 9]))
  expect(statusList(tick(started, 5))).toEqual(runs(['starting', 3], ['waiting', 9]))
  expect(statusList(tick(started, 6))).toEqual(runs(['running', 3], ['waiting', 9]))
  expect(CONTAINER_START_TICKS).toBe(6)
  // The start saves no collector, and neither do the ticks after it.
  expect(started.golive.collectors).toEqual({})
  expect(tick(started, 6).golive.collectors).toEqual({})
  const up = settle(started)
  expect(advance(up)).toBe(up)
})

test('the statuses of a state are worked out once, and a new state has its own', () => {
  const s = discovered()
  expect(collectorStatuses(s)).toBe(collectorStatuses(s))
  const next = addMachine(s)
  expect(collectorStatuses(next)).not.toBe(collectorStatuses(s))
  const readyIn = (state: NetworkAgentState) =>
    statusList(state).filter((status) => status === 'ready').length
  expect(readyIn(s)).toBe(3)
  expect(readyIn(next)).toBe(8)
})
