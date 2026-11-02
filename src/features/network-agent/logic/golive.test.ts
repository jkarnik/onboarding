import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeGoLive } from '../data/normalizeGoLive'
import type { NetworkAgentState } from '../types'
import { setMonitorMode } from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  STARTING_TICKS, advanceGoLive, canStartMonitoring, collectorKey, collectorStatuses,
  startMonitoring,
} from './golive'
import type { CollectorStatus } from './golive'
import { connectAgentNow } from './install'
import { addMachine } from './machines'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { collectorPlan } from './plan'
import { setProfilePolling } from './profiles'
import { startSetup } from './setup'
import { advance } from './simulation'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 9,870 devices are found, in 12 collectors.
// The install and the drafts are still to tick.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// Ticks the whole demo until a tick changes nothing, so that only the go-live ticks change it
// after. The cap is for a demo that never settles, which fails the test and does not hang it.
function settle(s: NetworkAgentState): NetworkAgentState {
  let now = s
  for (let i = 0; i < 500; i++) {
    const next = advance(now)
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}

// The sample with discovery done, one machine joined and nothing else left to tick.
const settled = (): NetworkAgentState => settle(discovered())

// `more` machines joined beside the ones the state has.
function withMachines(s: NetworkAgentState, more: number): NetworkAgentState {
  let joined = s
  for (let i = 0; i < more; i++) joined = addMachine(joined)
  return joined
}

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
  expect(collectorStatuses(s)['collector-3']).toBe('ready')
  expect(collectorStatuses(s)['collector-4']).toBe('waiting')
  expect(canStartMonitoring(s)).toBe(true)
  // Nothing has started, so nothing is saved.
  expect(s.golive).toEqual({ started: false, collectors: {} })
})

test("monitoring can't be started before discovery is done", () => {
  // Discovery not started, and just started with no device found yet.
  const idle = sampleReady()
  expect(canStartMonitoring(idle)).toBe(false)
  expect(startMonitoring(idle)).toBe(idle)
  const begun = startDiscovery(idle)
  expect(begun.discovery.status).toBe('running')
  expect(canStartMonitoring(begun)).toBe(false)
  expect(startMonitoring(begun)).toBe(begun)

  // Half way through, devices are found and some collectors have a machine, but the scan is not
  // over.
  let part = begun
  for (let i = 0; i < 30; i++) part = advanceDiscovery(part)
  expect(part.discovery.status).toBe('running')
  expect(statusList(part)).toContain('ready')
  expect(canStartMonitoring(part)).toBe(false)
  expect(startMonitoring(part)).toBe(part)
  // Once it is done, it can.
  expect(canStartMonitoring(skipDiscovery(part))).toBe(true)
})

test("monitoring can't be started with no collector on a machine", () => {
  const base = discovered()
  // Every device is ignored, so the plan has no collector.
  const ignored = setMonitorMode(base, foundDevices(base).map(({ id }) => id), 'ignored')
  expect(ignored.discovery.status).toBe('done')
  expect(collectorPlan(ignored).collectors).toEqual([])
  expect(canStartMonitoring(ignored)).toBe(false)
  expect(startMonitoring(ignored)).toBe(ignored)

  // No machine has joined, so every collector waits for one.
  const noMachine: NetworkAgentState = { ...base, machines: [] }
  expect(statusList(noMachine)).toEqual(runs(['waiting', 12]))
  expect(canStartMonitoring(noMachine)).toBe(false)
  expect(startMonitoring(noMachine)).toBe(noMachine)
})

test('starting monitoring starts the collectors on a machine, which come up in two ticks', () => {
  expect(STARTING_TICKS).toBe(2)
  const before = settled()
  const started = startMonitoring(before)
  expect(started).toMatchObject({ status: 'live', golive: { started: true } })
  expect(statusList(started)).toEqual(runs(['starting', 3], ['waiting', 9]))
  // Only the collectors that have a machine start, and they start at no ticks.
  expect(started.golive.collectors).toEqual({
    '10.10.0.0/21@nyc-netagent-01': 0,
    '10.10.8.0/21@nyc-netagent-01': 0,
    '10.10.16.0/21@nyc-netagent-01': 0,
  })
  // The state it was given is as it was, and nothing else changed.
  expect(before).toMatchObject({ status: 'setup', golive: { started: false, collectors: {} } })
  expect({ ...started, status: before.status, golive: before.golive }).toEqual(before)

  // Still starting after one tick, running after the second, and the third has nothing to do.
  const one = advance(started)
  expect(statusList(one)).toEqual(runs(['starting', 3], ['waiting', 9]))
  const two = advance(one)
  expect(statusList(two)).toEqual(runs(['running', 3], ['waiting', 9]))
  expect(Object.values(two.golive.collectors)).toEqual([2, 2, 2])
  expect(advance(two)).toBe(two)
})

test('pressing start again changes nothing', () => {
  const started = startMonitoring(settled())
  expect(canStartMonitoring(started)).toBe(false)
  expect(startMonitoring(started)).toBe(started)
  // Not even when it has come up, or when a machine has joined since: the collectors that are
  // running are not started again.
  const up = tick(started, 2)
  expect(startMonitoring(up)).toBe(up)
  const more = addMachine(up)
  expect(startMonitoring(more)).toBe(more)
})

test("a started collector's status follows its own ticks", () => {
  // Collector 1 has had two ticks, collector 2 one, and collector 3 has no entry yet.
  const loaded: NetworkAgentState = {
    ...settled(),
    status: 'live',
    golive: {
      started: true,
      collectors: { '10.10.0.0/21@nyc-netagent-01': 2, '10.10.8.0/21@nyc-netagent-01': 1 },
    },
  }
  expect(statusList(loaded)).toEqual(runs(['running', 1], ['starting', 2], ['waiting', 9]))
  // The ticks of a key that no collector has are not anyone's.
  const stale: NetworkAgentState = {
    ...loaded,
    golive: { started: true, collectors: { '10.99.0.0/24@nyc-netagent-01': 2 } },
  }
  expect(statusList(stale)).toEqual(runs(['starting', 3], ['waiting', 9]))
})

test('a machine that joins after the start brings its collectors up on its own', () => {
  // Collectors 1 to 3 are up on the first machine.
  const running = tick(startMonitoring(settled()), 2)
  expect(statusList(running)).toEqual(runs(['running', 3], ['waiting', 9]))

  // The second machine takes 4 to 8, which start as soon as it has joined. 9 to 12 wait for a
  // third.
  const joined = addMachine(running)
  expect(statusList(joined)).toEqual(runs(['running', 3], ['starting', 5], ['waiting', 4]))
  const one = advance(joined)
  expect(statusList(one)).toEqual(runs(['running', 3], ['starting', 5], ['waiting', 4]))
  const two = advance(one)
  expect(statusList(two)).toEqual(runs(['running', 8], ['waiting', 4]))
  expect(advance(two)).toBe(two)

  // Only the collectors with a machine are kept: eight, the running three still at two ticks.
  expect(Object.keys(two.golive.collectors)).toHaveLength(8)
  expect(two.golive.collectors['10.10.0.0/21@nyc-netagent-01']).toBe(2)
  expect(two.golive.collectors['10.64.0.0/22@nyc-netagent-02']).toBe(2)
})

test('the rebalance restarts the collectors that moved to another machine', () => {
  // Three machines hold all twelve, 3 / 5 / 4, and every collector is up.
  const running = tick(startMonitoring(withMachines(settled(), 2)), 2)
  expect(statusList(running)).toEqual(runs(['running', 12]))
  const oldKeys = Object.keys(running.golive.collectors)
  expect(oldKeys).toHaveLength(12)

  // The fourth machine makes it 3 / 3 / 3 / 3. Collectors 7 and 8 go from the second machine to the
  // third, and 10 to 12 from the third to the fourth. The other seven stay where they were.
  const four = addMachine(running)
  expect(statusList(four)).toEqual(
    runs(['running', 6], ['starting', 2], ['running', 1], ['starting', 3]),
  )
  const moved = [
    '10.64.8.0/22@nyc-netagent-02', '10.64.12.0/22@nyc-netagent-02',
    '10.64.20.0/22@nyc-netagent-03', '10.64.24.0/22@nyc-netagent-03',
    '10.64.28.0/22@nyc-netagent-03',
  ]
  // The old keys are still saved until the next tick drops them, and the others carry on.
  expect(Object.keys(four.golive.collectors)).toEqual(oldKeys)
  const one = advance(four)
  const keys = Object.keys(one.golive.collectors)
  expect(keys).toHaveLength(12)
  for (const key of moved) expect(keys).not.toContain(key)
  expect(one.golive.collectors).toMatchObject({
    '10.64.8.0/22@nyc-netagent-03': 1,
    '10.64.12.0/22@nyc-netagent-03': 1,
    '10.64.20.0/22@nyc-netagent-04': 1,
    '10.64.24.0/22@nyc-netagent-04': 1,
    '10.64.28.0/22@nyc-netagent-04': 1,
    '10.64.0.0/22@nyc-netagent-02': 2,
    '10.64.16.0/22@nyc-netagent-03': 2,
  })
  expect(statusList(one)).toEqual(
    runs(['running', 6], ['starting', 2], ['running', 1], ['starting', 3]),
  )
  expect(statusList(advance(one))).toEqual(runs(['running', 12]))
})

test('a re-size in step 4 restarts the collectors whose ranges changed', () => {
  const running = tick(startMonitoring(withMachines(settled(), 2)), 2)
  expect(statusList(running)).toEqual(runs(['running', 12]))

  // The Poly VVX phones polled every 120 s load half as much. Collector 1 now takes the 4 stores'
  // range too, and collector 4 is the HQ's alone. The other ten have the ranges they had.
  const resized = setProfilePolling(running, 'poly-vvx', 120)
  expect(collectorPlan(resized).collectors).toHaveLength(12)
  expect(statusList(resized)).toEqual(
    runs(['starting', 1], ['running', 2], ['starting', 1], ['running', 8]),
  )
  const one = advance(resized)
  const keys = Object.keys(one.golive.collectors)
  expect(keys).toHaveLength(12)
  expect(keys).toContain('10.10.0.0/21,10.64.60.0/24@nyc-netagent-01')
  expect(keys).toContain('10.10.24.0/22@nyc-netagent-02')
  expect(keys).not.toContain('10.10.0.0/21@nyc-netagent-01')
  expect(keys).not.toContain('10.10.24.0/22,10.64.60.0/24@nyc-netagent-02')
  expect(one.golive.collectors['10.10.24.0/22@nyc-netagent-02']).toBe(1)
  expect(statusList(advance(one))).toEqual(runs(['running', 12]))
})

test('a re-size to more collectors starts those with a machine and leaves the rest waiting', () => {
  const running = tick(startMonitoring(withMachines(settled(), 2)), 2)
  // The phones polled every 30 s load twice as much: 21 collectors, 13 of which the three machines
  // hold. Three of those have the ranges they had, and the other ten are new.
  const resized = setProfilePolling(running, 'poly-vvx', 30)
  const count = (status: CollectorStatus) => statusList(resized).filter((s) => s === status).length
  expect(statusList(resized)).toHaveLength(21)
  expect([count('running'), count('starting'), count('waiting')]).toEqual([3, 10, 8])

  // Of the twelve keys that were saved, nine have no collector now and go on the next tick.
  const one = advance(resized)
  expect(Object.keys(one.golive.collectors)).toHaveLength(13)
  expect(tick(one, 1).golive.collectors).toEqual(
    Object.fromEntries(Object.keys(one.golive.collectors).map((key) => [key, STARTING_TICKS])),
  )
})

test('machines that join before the start leave the collectors ready', () => {
  const two = withMachines(settled(), 2)
  expect(statusList(two)).toEqual(runs(['ready', 12]))
  expect(advance(two)).toBe(two)
  expect(advanceGoLive(two)).toBe(two)
  expect(canStartMonitoring(two)).toBe(true)

  // All twelve start together.
  const started = startMonitoring(two)
  expect(statusList(started)).toEqual(runs(['starting', 12]))
  expect(Object.keys(started.golive.collectors)).toHaveLength(12)
  expect(statusList(tick(started, 2))).toEqual(runs(['running', 12]))
})

test('advanceGoLive does nothing until monitoring has started', () => {
  const s = discovered()
  expect(advanceGoLive(s)).toBe(s)
  const idle = sampleReady()
  expect(advanceGoLive(idle)).toBe(idle)
})

test('advanceGoLive moves each collector up one tick, to the last and no further', () => {
  const started = startMonitoring(settled())
  const ticksOf = (s: NetworkAgentState) => Object.values(s.golive.collectors)
  const one = advanceGoLive(started)
  const two = advanceGoLive(one)
  expect([ticksOf(started), ticksOf(one), ticksOf(two)]).toEqual([[0, 0, 0], [1, 1, 1], [2, 2, 2]])
  // Only the go-live part of the state changes.
  expect({ ...one, golive: started.golive }).toEqual(started)
  expect(advanceGoLive(two)).toBe(two)
})

test('advanceGoLive drops the keys of collectors that are no longer placed', () => {
  const running = tick(startMonitoring(settled()), 2)
  expect(Object.keys(running.golive.collectors)).toHaveLength(3)
  // With every device ignored the plan has no collector: the keys go, and monitoring stays started.
  const ignored = setMonitorMode(running, foundDevices(running).map(({ id }) => id), 'ignored')
  expect(statusList(ignored)).toEqual([])
  const next = advanceGoLive(ignored)
  expect(next.golive).toEqual({ started: true, collectors: {} })
  expect(next.status).toBe('live')
  expect(advanceGoLive(next)).toBe(next)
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

test('the keys that are saved load back unchanged', () => {
  const four = withMachines(settled(), 3)
  const started = startMonitoring(four)
  const resized = setProfilePolling(tick(started, 2), 'poly-vvx', 30)
  // Fresh keys, keys partway, keys at the last tick, and the keys of a re-sized plan, which has
  // ranges of other sizes: each is saved as JSON and loaded again.
  const states = [started, tick(started, 1), tick(started, 2), advance(resized), tick(resized, 2)]
  for (const s of states) {
    const saved: unknown = JSON.parse(JSON.stringify(s.golive))
    expect(normalizeGoLive(saved, initialState().golive)).toEqual(s.golive)
  }
  // A collector with two ranges is among them, and so is a key with the fourth machine's name.
  const keys = Object.keys(tick(started, 2).golive.collectors)
  expect(keys).toContain('10.10.24.0/22,10.64.60.0/24@nyc-netagent-02')
  expect(keys).toContain('10.64.28.0/22@nyc-netagent-04')
})

test('a narrower scan has one collector to start, and it needs no more machines', () => {
  // One block of stores is one collector, which the first machine holds.
  const narrow = setTargetsText(sampleReady(), '10.64.0.0/22')
  const scanned = settle(skipDiscovery(startDiscovery(narrow)))
  expect(statusList(scanned)).toEqual(['ready'])
  expect(canStartMonitoring(scanned)).toBe(true)
  const started = startMonitoring(scanned)
  expect(started.golive.collectors).toEqual({ '10.64.0.0/22@nyc-netagent-01': 0 })
  expect(statusList(tick(started, 2))).toEqual(['running'])
  // A machine that joins later has nothing to take, and the running collector is not restarted.
  const spare = tick(addMachine(tick(started, 2)), 1)
  expect(statusList(spare)).toEqual(['running'])
  expect(spare.golive.collectors).toEqual({ '10.64.0.0/22@nyc-netagent-01': 2 })
})
