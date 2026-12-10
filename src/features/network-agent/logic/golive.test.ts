import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeGoLive } from '../data/normalizeGoLive'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { collectorKey } from './collectorKeys'
import {
  advanceDiscovery, applyLiveMonitor, foundDevices, liveMonitorAction, skipDiscovery, snapshotOfStep2,
  startDiscovery,
} from './discovery'
import { excludeDevices } from './exclusions'
import { listenerRows } from './fleet'
import {
  STARTING_TICKS, advanceGoLive, canStartMonitoring, collectorStatuses, startMonitoring,
} from './golive'
import type { CollectorStatus } from './golive'
import { setupHistory } from './history'
import { connectAgentNow } from './install'
import { addMachine, placement } from './machines'
import {
  addCredential, fillSampleMonitor, replaceCredential, setExtraFlowListener, setNeverScanText,
  setSyslog, setTargetsText,
} from './monitor'
import { collectorPlan } from './plan'
import { planHeader } from './planText'
import { setOverride } from './polling'
import { profileRows } from './profiles'
import { startSetup } from './setup'
import { setupSummary } from './setupSummary'
import { TICK_MS, advance } from './simulation'
import { readyToStart, recorded, settle, withMachines } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found, 9,870 of them monitored,
// in 12 collectors.
// The install and the drafts are still to tick.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The sample with discovery done, one machine joined and nothing else left to tick, so that only the
// go-live ticks change it after.
const settled = (): NetworkAgentState => settle(discovered())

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

// Monitoring started on this state, and ticked until every collector that has a machine is running.
const comeUp = (s: NetworkAgentState): NetworkAgentState => tick(startMonitoring(s), STARTING_TICKS)

// Three machines have joined and monitoring has started: the twelve collectors are placed 3 / 5 / 4
// and every one of them is up.
function runningOnThree(): NetworkAgentState {
  const running = comeUp(withMachines(settled(), 2))
  expect(statusList(running)).toEqual(runs(['running', 12]))
  return running
}

// The status of each collector that has a machine, by its key: its ranges and its machine.
function statusesByKey(s: NetworkAgentState): Record<string, CollectorStatus> {
  const { machineOf } = placement(s)
  const statuses = collectorStatuses(s)
  return Object.fromEntries(
    collectorPlan(s).collectors.flatMap((collector) => {
      const machine = machineOf[collector.id]
      if (typeof machine !== 'string') return []
      return [[collectorKey(collector, machine), statuses[collector.id]]]
    }),
  )
}

// The keys saved before a re-size whose ranges a collector of the plan after it still has: the
// collectors the re-size did not touch. The ranges are what comes before the `@` of a key.
function untouchedKeys(before: NetworkAgentState, after: NetworkAgentState): string[] {
  const rangesNow = new Set(collectorPlan(after).collectors.map((c) => collectorKey(c, '')))
  return Object.keys(before.golive.collectors).filter((key) =>
    rangesNow.has(`${key.slice(0, key.lastIndexOf('@'))}@`))
}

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
  expect(s.golive).toEqual({ started: false, collectors: {}, baseline: null })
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
  // Every device is excluded, so the plan has no collector.
  const excluded = excludeDevices(base, foundDevices(base).map(({ id }) => id))
  expect(excluded.discovery.status).toBe('done')
  expect(collectorPlan(excluded).collectors).toEqual([])
  expect(canStartMonitoring(excluded)).toBe(false)
  expect(startMonitoring(excluded)).toBe(excluded)

  // No machine has joined, so every collector waits for one.
  const noMachine: NetworkAgentState = { ...base, machines: [] }
  expect(statusList(noMachine)).toEqual(runs(['waiting', 12]))
  expect(canStartMonitoring(noMachine)).toBe(false)
  expect(startMonitoring(noMachine)).toBe(noMachine)
})

// What an audience sees at the ticker's pace: "Starting" for 3 s, then "Running". The numbers are
// written out here and not taken from STARTING_TICKS, so a change to it has to change this test too.
test('a collector is still starting after 5 ticks and running after 6, which is 3 s', () => {
  const started = startMonitoring(settled())
  expect(statusList(tick(started, 5))).toEqual(runs(['starting', 3], ['waiting', 9]))
  expect(statusList(tick(started, 6))).toEqual(runs(['running', 3], ['waiting', 9]))
  expect(STARTING_TICKS).toBe(6)
  expect(STARTING_TICKS * TICK_MS).toBe(3000)
})

test('starting monitoring starts the collectors on a machine, which come up in time', () => {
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

  // Still starting one tick short of STARTING_TICKS, running at it, and the next tick has nothing
  // to do.
  const almost = tick(started, STARTING_TICKS - 1)
  expect(statusList(almost)).toEqual(runs(['starting', 3], ['waiting', 9]))
  const up = advance(almost)
  expect(statusList(up)).toEqual(runs(['running', 3], ['waiting', 9]))
  expect(Object.values(up.golive.collectors)).toEqual(Array(3).fill(STARTING_TICKS))
  expect(advance(up)).toBe(up)
})

// The baseline is the step 2 answers monitoring started with: the snapshot the discovery ran over. The
// setup history (step 8) works out what the customer has changed since by comparing the snapshot in
// force with it, so editing step 2 after the start moves the snapshot on and leaves the baseline.
test('starting monitoring saves the snapshot it started with as the baseline', () => {
  const before = settled()
  expect(before.golive.baseline).toBeNull() // nothing has started, so nothing is kept
  const started = startMonitoring(before)

  expect(started.golive.baseline).toEqual({
    targetsText: SAMPLE_TARGETS_TEXT,
    neverScanText: '',
    credentialIds: ['cred-1', 'cred-2'],
    flow: true,
    syslog: true,
    credentialsFingerprint: expect.stringMatching(/^[0-9a-f]{1,8}$/),
    extraFlowListener: false,
    flowRate: '12,000',
    syslogRate: '3,000',
    clusters: [],
    credentialMatches: { 'cred-1': 'acme-community', 'cred-2': 'nr-poller' },
  })
  expect(started.golive.baseline).toEqual(before.discovery.snapshot)
  // The collectors ticking leave it alone, and so does a change saved to step 2 after the start.
  const up = tick(started, STARTING_TICKS)
  expect(up.golive.baseline).toEqual(started.golive.baseline)
  const edited = applyLiveMonitor(setSyslog(up, false))
  expect(edited.discovery.snapshot).toMatchObject({ syslog: false })
  expect(edited.golive.baseline).toEqual(started.golive.baseline)
  // Monitoring that can't be started keeps no baseline.
  const idle = sampleReady()
  expect(startMonitoring(idle).golive.baseline).toBeNull()
})

test('pressing start again changes nothing', () => {
  const started = startMonitoring(settled())
  expect(canStartMonitoring(started)).toBe(false)
  expect(startMonitoring(started)).toBe(started)
  // Not even when it has come up, or when a machine has joined since: the collectors that are
  // running are not started again.
  const up = tick(started, STARTING_TICKS)
  expect(startMonitoring(up)).toBe(up)
  const more = addMachine(up)
  expect(startMonitoring(more)).toBe(more)
})

test("a started collector's status follows its own ticks", () => {
  // Collector 1 has had all its ticks, collector 2 one short of them, and collector 3 has no entry
  // yet.
  const loaded: NetworkAgentState = {
    ...settled(),
    status: 'live',
    golive: {
      started: true,
      collectors: {
        '10.10.0.0/21@nyc-netagent-01': STARTING_TICKS,
        '10.10.8.0/21@nyc-netagent-01': STARTING_TICKS - 1,
      },
      baseline: null,
    },
  }
  expect(statusList(loaded)).toEqual(runs(['running', 1], ['starting', 2], ['waiting', 9]))
  // The ticks of a key that no collector has are not anyone's.
  const stale: NetworkAgentState = {
    ...loaded,
    golive: {
      started: true,
      collectors: { '10.99.0.0/24@nyc-netagent-01': STARTING_TICKS },
      baseline: null,
    },
  }
  expect(statusList(stale)).toEqual(runs(['starting', 3], ['waiting', 9]))
})

test('a machine that joins after the start brings its collectors up on its own', () => {
  // Collectors 1 to 3 are up on the first machine.
  const running = comeUp(settled())
  expect(statusList(running)).toEqual(runs(['running', 3], ['waiting', 9]))

  // The second machine takes 4 to 8, which start as soon as it has joined. 9 to 12 wait for a
  // third. They are starting until they have had STARTING_TICKS ticks of their own.
  const joined = addMachine(running)
  expect(statusList(joined)).toEqual(runs(['running', 3], ['starting', 5], ['waiting', 4]))
  const almost = tick(joined, STARTING_TICKS - 1)
  expect(statusList(almost)).toEqual(runs(['running', 3], ['starting', 5], ['waiting', 4]))
  const up = advance(almost)
  expect(statusList(up)).toEqual(runs(['running', 8], ['waiting', 4]))
  expect(advance(up)).toBe(up)

  // Only the collectors with a machine are kept: eight, all at the last tick.
  expect(Object.keys(up.golive.collectors)).toHaveLength(8)
  expect(up.golive.collectors['10.10.0.0/21@nyc-netagent-01']).toBe(STARTING_TICKS)
  expect(up.golive.collectors['10.64.0.0/22@nyc-netagent-02']).toBe(STARTING_TICKS)
})

test('the rebalance restarts the collectors that moved to another machine', () => {
  // Three machines hold all twelve, 3 / 5 / 4, and every collector is up.
  const running = runningOnThree()
  const oldKeys = Object.keys(running.golive.collectors)
  expect(oldKeys).toHaveLength(12)

  // The fourth machine makes it 3 / 3 / 3 / 3. The second machine keeps 4 to 6 and the third
  // keeps 9 to 11, and the fourth takes what they had too many of: 7 and 8 from the second and 12
  // from the third. The other nine stay where they were.
  const four = addMachine(running)
  expect(statusList(four)).toEqual(
    runs(['running', 6], ['starting', 2], ['running', 3], ['starting', 1]),
  )
  const moved = [
    '10.64.8.0/22@nyc-netagent-02', '10.64.12.0/22@nyc-netagent-02',
    '10.64.28.0/22@nyc-netagent-03',
  ]
  // The old keys are still saved until the next tick drops them, and the others carry on.
  expect(Object.keys(four.golive.collectors)).toEqual(oldKeys)
  const one = advance(four)
  const keys = Object.keys(one.golive.collectors)
  expect(keys).toHaveLength(12)
  for (const key of moved) expect(keys).not.toContain(key)
  expect(one.golive.collectors).toMatchObject({
    '10.64.8.0/22@nyc-netagent-04': 1,
    '10.64.12.0/22@nyc-netagent-04': 1,
    '10.64.28.0/22@nyc-netagent-04': 1,
    '10.64.0.0/22@nyc-netagent-02': STARTING_TICKS,
    '10.64.16.0/22@nyc-netagent-03': STARTING_TICKS,
    '10.64.20.0/22@nyc-netagent-03': STARTING_TICKS,
    '10.64.24.0/22@nyc-netagent-03': STARTING_TICKS,
  })
  expect(statusList(one)).toEqual(
    runs(['running', 6], ['starting', 2], ['running', 3], ['starting', 1]),
  )
  // The three that moved come up once they have had STARTING_TICKS ticks, one of which they have.
  expect(statusList(tick(one, STARTING_TICKS - 2))).toEqual(
    runs(['running', 6], ['starting', 2], ['running', 3], ['starting', 1]),
  )
  expect(statusList(tick(one, STARTING_TICKS - 1))).toEqual(runs(['running', 12]))
})

test('a re-size in step 4 restarts the collectors whose ranges changed', () => {
  const running = runningOnThree()

  // The Poly VVX phones polled every 120 s load half as much. Collector 1 now takes the 4 stores'
  // range too, and collector 4 is the HQ's alone. The other ten have the ranges they had.
  const resized = setOverride(running, 'poly-vvx', 'snmp', 120)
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
  expect(statusList(tick(one, STARTING_TICKS - 1))).toEqual(runs(['running', 12]))
})

test('a re-size keeps untouched collectors where they run', () => {
  // The first machine runs collectors 1 to 3: 10.10.0.0/21, 10.10.8.0/21 and 10.10.16.0/21.
  const running = comeUp(settled())
  expect(statusList(running)).toEqual(runs(['running', 3], ['waiting', 9]))

  // The Arista switches polled every 30 s load twice as much. 10.10.0.0/21 splits in two and the
  // plan has 13 collectors. The first machine still takes 3: 10.10.8.0/21 and 10.10.16.0/21 are as
  // they were, so they stay and keep running, and the first of the new ones takes the third place.
  const resized = setOverride(running, 'arista-7050', 'snmp', 30)
  expect(collectorPlan(resized).collectors).toHaveLength(13)
  expect(statusesByKey(resized)).toEqual({
    '10.10.0.0/24@nyc-netagent-01': 'starting',
    '10.10.8.0/21@nyc-netagent-01': 'running',
    '10.10.16.0/21@nyc-netagent-01': 'running',
  })
  expect(statusList(resized)).toEqual(
    runs(['starting', 1], ['waiting', 1], ['running', 2], ['waiting', 9]),
  )

  // The 1,570 devices on the two that run are not lost: they and the 255 on the new one can start.
  expect(placement(resized).startNow).toBe(1570 + 255)

  // The new one comes up in STARTING_TICKS ticks, and the other two are never started again.
  const almost = tick(resized, STARTING_TICKS - 1)
  expect(statusList(almost)).toEqual(statusList(resized))
  const up = advance(almost)
  expect(statusList(up)).toEqual(
    runs(['running', 1], ['waiting', 1], ['running', 2], ['waiting', 9]),
  )
  expect(Object.keys(up.golive.collectors).sort()).toEqual([
    '10.10.0.0/24@nyc-netagent-01', '10.10.16.0/21@nyc-netagent-01', '10.10.8.0/21@nyc-netagent-01',
  ])
  expect(advance(up)).toBe(up)
})

test('nothing unchanged restarts', () => {
  // Three machines hold the twelve collectors 3 / 5 / 4, and every one is up.
  const running = runningOnThree()

  // The Cisco ASA firewalls polled every 30 s load more, and 10.10.16.0/21 splits in two. That is
  // 13 collectors, which the machines take 3 / 5 / 5. The other eleven have the ranges they had, so
  // each stays on its machine and keeps running. The two halves take the places that are left, one
  // on the first machine and one on the third.
  const resized = setOverride(running, 'cisco-asa', 'snmp', 30)
  expect(collectorPlan(resized).collectors).toHaveLength(13)
  const untouched = untouchedKeys(running, resized)
  expect(untouched).toHaveLength(11)
  for (const key of untouched) expect(statusesByKey(resized)[key]).toBe('running')
  expect(statusList(resized)).toEqual(runs(['running', 2], ['starting', 2], ['running', 9]))
  expect(statusesByKey(resized)).toMatchObject({
    '10.10.16.0/23@nyc-netagent-01': 'starting',
    '10.10.18.0/23@nyc-netagent-03': 'starting',
  })
  expect(placement(resized).startNow).toBe(9870)

  // The two halves come up in STARTING_TICKS ticks, and then nothing is left to change.
  const up = tick(resized, STARTING_TICKS)
  expect(statusList(up)).toEqual(runs(['running', 13]))
  expect(advance(up)).toBe(up)
})

test.each([1, 3])(
  'with %s machines, no profile set to 30 s or 120 s restarts a collector it did not change',
  (machines) => {
    const running = comeUp(withMachines(settled(), machines - 1))
    expect(statusList(running)).not.toContain('starting')
    for (const seconds of [30, 120] as const) {
      for (const { id } of profileRows(running)) {
        const resized = setOverride(running, id, 'snmp', seconds)
        const now = statusesByKey(resized)
        const stopped = untouchedKeys(running, resized).filter((key) => now[key] !== 'running')
        expect(stopped, `${id} at ${seconds} s`).toEqual([])
      }
    }
  },
)

test('a re-size to more collectors starts those with a machine and leaves the rest waiting', () => {
  const running = runningOnThree()
  // The phones polled every 30 s load twice as much: 21 collectors, 13 of which the three machines
  // hold. Three of those have the ranges they had, and the other ten are new.
  const resized = setOverride(running, 'poly-vvx', 'snmp', 30)
  const count = (status: CollectorStatus) => statusList(resized).filter((s) => s === status).length
  expect(statusList(resized)).toHaveLength(21)
  expect([count('running'), count('starting'), count('waiting')]).toEqual([3, 10, 8])

  // Of the twelve keys that were saved, nine have no collector now and go on the next tick.
  const one = advance(resized)
  expect(Object.keys(one.golive.collectors)).toHaveLength(13)
  expect(tick(one, STARTING_TICKS - 1).golive.collectors).toEqual(
    Object.fromEntries(Object.keys(one.golive.collectors).map((key) => [key, STARTING_TICKS])),
  )
})

test('machines that join before the start leave the collectors ready', () => {
  // The two new machines have no roles yet, which the collectors know nothing of, so the go-live
  // tick leaves the state as it is. The whole tick gives them their roles (settleRoles).
  const joined = withMachines(settled(), 2)
  expect(advanceGoLive(joined)).toBe(joined)
  const two = settle(joined)
  expect(statusList(two)).toEqual(runs(['ready', 12]))
  expect(canStartMonitoring(two)).toBe(true)

  // All twelve start together.
  const started = startMonitoring(two)
  expect(statusList(started)).toEqual(runs(['starting', 12]))
  expect(Object.keys(started.golive.collectors)).toHaveLength(12)
  expect(statusList(tick(started, STARTING_TICKS))).toEqual(runs(['running', 12]))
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
  // One tick at a time, the three collectors go 0, 1, … up to STARTING_TICKS, and one more tick
  // changes nothing.
  const seen = [started]
  for (let i = 0; i < STARTING_TICKS + 1; i++) seen.push(advanceGoLive(seen[i]))
  expect(seen.map(ticksOf)).toEqual(seen.map((_, n) => Array(3).fill(Math.min(n, STARTING_TICKS))))
  expect(seen[STARTING_TICKS + 1]).toBe(seen[STARTING_TICKS])
  // Only the go-live part of the state changes.
  expect({ ...seen[1], golive: started.golive }).toEqual(started)
})

test('advanceGoLive drops the keys of collectors that are no longer placed', () => {
  const running = comeUp(settled())
  expect(Object.keys(running.golive.collectors)).toHaveLength(3)
  // With every device excluded the plan has no collector: the keys go, and monitoring stays started.
  const excluded = excludeDevices(running, foundDevices(running).map(({ id }) => id))
  expect(statusList(excluded)).toEqual([])
  const next = advanceGoLive(excluded)
  expect(next.golive).toEqual({ started: true, collectors: {}, baseline: running.golive.baseline })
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
  const up = tick(started, STARTING_TICKS)
  const resized = setOverride(up, 'poly-vvx', 'snmp', 30)
  // Fresh keys, keys partway, keys at the last tick, and the keys of a re-sized plan, which has
  // ranges of other sizes: each is saved as JSON and loaded again.
  const states = [started, tick(started, 1), up, advance(resized), tick(resized, STARTING_TICKS)]
  for (const s of states) {
    const saved: unknown = JSON.parse(JSON.stringify(s.golive))
    expect(normalizeGoLive(saved, initialState().golive)).toEqual(s.golive)
  }
  // A collector with two ranges is among them, and so is a key with the fourth machine's name.
  const keys = Object.keys(up.golive.collectors)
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
  const up = tick(started, STARTING_TICKS)
  expect(statusList(up)).toEqual(['running'])
  // A machine that joins later has nothing to take, and the running collector is not restarted.
  const spare = tick(addMachine(up), 1)
  expect(statusList(spare)).toEqual(['running'])
  expect(spare.golive.collectors).toEqual({ '10.64.0.0/22@nyc-netagent-01': STARTING_TICKS })
})

// Step 2 can change after Start discovery without pressing it again: the stepper reaches step 6 from a
// step 2 that was edited, and an answer that scans nothing (flow, syslog, the extra flow listener, a
// credential edited in place) needs no new discovery. So Start monitoring takes those answers into the
// snapshot first, as Start discovery would have, and keeps that as the baseline. Otherwise it would go
// live with the answers the customer had taken back, and step 2 would offer to save at once.

// The sample journey with two more machines, ready to start, and step 6 the step it has reached.
const atStepSix = (): NetworkAgentState => ({ ...withMachines(readyToStart(), 2), currentStep: 'go-live' })

const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

test('starting monitoring takes a listener answer changed in setup, so nothing is left to save', () => {
  const edited = setSyslog(atStepSix(), false)
  expect(edited.discovery.snapshot).toMatchObject({ flow: true, syslog: true })
  const live = recorded(edited, startMonitoring)

  expect(live.status).toBe('live')
  expect(live.golive.baseline).toMatchObject({ flow: true, syslog: false })
  expect(live.discovery.snapshot).toEqual(live.golive.baseline)
  expect(liveMonitorAction(live)).toBe('none')
  // The syslog listener was never on while monitoring, so there is no version to say it stopped.
  expect(whats(live).filter((what) => /listener/.test(what))).toEqual([])
  // The collectors that started are the ones placed on the answers now in force: the next tick keeps
  // every one of them, and starts no other.
  expect(Object.keys(advance(live).golive.collectors)).toEqual(Object.keys(live.golive.collectors))

  // What runs, and what is said about it, is flow alone.
  const up = settle(live)
  expect(listenerRows(up).map(({ kind }) => kind)).toEqual(['flow'])
  expect(planHeader(up)).toContain('SNMP collectors + flow ·')
  const monitor = setupSummary(up).find(({ id }) => id === 'monitor')
  expect(monitor?.lines).toContain('Flow listener on')
  expect(monitor?.notes).toEqual([])
})

test('starting monitoring takes every answer that scans nothing: the listeners and the credentials', () => {
  const edited = replaceCredential(setExtraFlowListener(atStepSix(), true), {
    id: 'cred-1', version: 'v2c', community: 'a-new-community',
  })
  const before = edited.discovery.snapshot
  const live = startMonitoring(edited)

  const expected = snapshotOfStep2(edited)
  expect(expected.credentialsFingerprint).not.toBe(before?.credentialsFingerprint)
  expect(live.golive.baseline).toEqual(expected)
  expect(live.golive.baseline).toMatchObject({ flow: true, syslog: true, extraFlowListener: true })
  expect(live.discovery.snapshot).toEqual(expected)
  expect(liveMonitorAction(live)).toBe('none')
  // The discovery that ran is as it was.
  expect(live.discovery).toEqual({ ...edited.discovery, snapshot: expected })
})

test('starting monitoring with step 2 as the snapshot has it changes nothing in the snapshot', () => {
  const ready = atStepSix()
  const live = startMonitoring(ready)
  expect(live.discovery.snapshot).toBe(ready.discovery.snapshot)
  expect(live.golive.baseline).toBe(ready.discovery.snapshot)
})

// A step 2 that scans something else is not this discovery's. It does not belong to the snapshot, which
// is what the collectors were sized from, so nothing is taken (the setup's stepper keeps a customer
// from going live on it).
test.each([
  ['a range is added', (s: NetworkAgentState) => setTargetsText(s, `${s.monitor.targetsText}\n10.20.0.0/16`)],
  ['an address is never scanned', (s: NetworkAgentState) => setNeverScanText(s, '10.10.5.0/24')],
  ['a credential is added', (s: NetworkAgentState) => replaceCredential(addCredential(s, 'v2c'), {
    id: `cred-${s.monitor.nextCredentialSeq}`, version: 'v2c', community: 'a-third-community',
  })],
])('starting monitoring takes nothing from a step 2 where %s', (_what, edit) => {
  const ready = atStepSix()
  const live = startMonitoring(setSyslog(edit(ready), false))

  expect(live.status).toBe('live')
  expect(live.discovery.snapshot).toBe(ready.discovery.snapshot)
  expect(live.golive.baseline).toBe(ready.discovery.snapshot)
  expect(live.golive.baseline).toMatchObject({ flow: true, syslog: true })
  expect(liveMonitorAction(live)).not.toBe('none')
})

// The same lines in another form are the same scan. Step 2 holds its ranges and its never-scan list as
// sets of lines (live step 2 compares them so), so the ranges in another order, a blank line at the end
// and spaces in a box are no difference, and the listener answers are taken all the same.
test.each([
  ['the ranges are in another order', (s: NetworkAgentState) =>
    setTargetsText(s, '10.200.0.0/16\n10.10.0.0/16\n10.64.0.0/16')],
  ['a blank line is left at the end of the ranges', (s: NetworkAgentState) =>
    setTargetsText(s, `${SAMPLE_TARGETS_TEXT}\n`)],
  ['there are spaces in the never-scan box', (s: NetworkAgentState) => setNeverScanText(s, '  ')],
])('starting monitoring takes the listener answers of a step 2 where %s', (_what, edit) => {
  const ready = atStepSix()
  const live = startMonitoring(setSyslog(edit(ready), false))

  expect(live.status).toBe('live')
  // Only the answer that scans nothing is taken: the discovery's ranges stay as it had them.
  expect(live.golive.baseline).toEqual({ ...ready.discovery.snapshot, syslog: false })
  expect(live.discovery.snapshot).toEqual(live.golive.baseline)
  expect(liveMonitorAction(live)).toBe('none')
})
