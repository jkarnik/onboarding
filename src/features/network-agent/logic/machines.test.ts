import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { collectorKey } from './collectorKeys'
import { setMonitorMode } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { STARTING_TICKS, advanceGoLive, collectorStatuses, startMonitoring } from './golive'
import { connectAgentNow } from './install'
import {
  COLLECTOR_SIZE, MAX_MACHINES, NEW_MACHINE_SIZE, addMachine, collectorsHeld, isMachineAvailable,
  isMachineFailed, listenerSize, movedFrom, placement, plannedLoadsWith, uncoveredFailures,
} from './machines'
import type { Placement } from './machines'
import {
  fillSampleMonitor, setExtraFlowListener, setFlow, setSyslog, setTargetsText,
} from './monitor'
import { collectorPlan } from './plan'
import { startSetup } from './setup'
import { joined, liveOver, upgrading, withMachines } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 9,870 devices are found, in 12 collectors.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The ids of collectors `first` to `last`, the way a machine lists what it holds.
const ids = (first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, i) => `collector-${first + i}`)

// Each machine of a placement, whether it has joined, and the collectors it holds.
const holdings = (p: Placement) =>
  p.machines.map(({ name, joined, collectorIds }) => [name, joined, collectorIds])

// No listener on, so nothing is set aside on a machine.
const NO_LISTENERS = { vcpu: 0, memoryGb: 0 }

// The same demo with that upgrade over: nobody is upgrading now, and `name` is on the new version.
const upgraded = (s: NetworkAgentState, name: string): NetworkAgentState => ({
  ...s,
  upgrade: { ...s.upgrade, current: null, ticks: 0, done: [...s.upgrade.done, name] },
})

// The same demo with these machines having stopped responding, in the order given: the machines of
// recovery.failed, as the Demo's "Fail a machine" leaves them.
const failedAt = (s: NetworkAgentState, ...names: string[]): NetworkAgentState => ({
  ...s,
  recovery: { ...s.recovery, failed: names },
})

// The devices on these collectors of the plan.
const devicesOn = (s: NetworkAgentState, collectorIds: ReadonlyArray<string>): number =>
  collectorPlan(s).collectors
    .filter(({ id }) => collectorIds.includes(id))
    .reduce((sum, { devices }) => sum + devices, 0)

// The key Collector `n` of the plan is saved under when it runs on `machine`.
const keyOf = (s: NetworkAgentState, n: number, machine: string): string =>
  collectorKey(collectorPlan(s).collectors[n - 1], machine)

// The keys of Collectors `first` to `last` of the plan when they run on `machine`.
const keysOn = (s: NetworkAgentState, machine: string, first: number, last: number): string[] =>
  ids(first, last).map((_, i) => keyOf(s, first + i, machine))

// The same demo with monitoring started and these keys saved as up, whatever the plan would give.
const startedWith = (s: NetworkAgentState, keys: ReadonlyArray<string>): NetworkAgentState => ({
  ...s,
  status: 'live',
  golive: {
    started: true,
    collectors: Object.fromEntries(keys.map((key) => [key, STARTING_TICKS])),
    baseline: null,
  },
})

// The go-live part of the demo ticked `count` times: only the collectors tick here.
function goLiveTicks(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceGoLive(now)
  return now
}

// Three machines have joined, monitoring has started and all twelve collectors are up: 3 / 5 / 4.
const runningOnThree = (): NetworkAgentState =>
  goLiveTicks(startMonitoring(withMachines(discovered(), 2)), STARTING_TICKS)

// The number in a collector's id, to put ids in the order of the plan.
const numberOf = (id: string): number => Number(id.replace('collector-', ''))

test('the sizes the plan counts with', () => {
  expect(COLLECTOR_SIZE).toEqual({ vcpu: 0.75, memoryGb: 1.5 })
  expect(NEW_MACHINE_SIZE).toEqual({ vcpu: 4, memoryGb: 8 })
  expect(MAX_MACHINES).toBe(9)
})

test.each([
  [false, false, false, 0, 0],
  [true, false, false, 0.75, 1],
  [false, true, false, 0.5, 1],
  [true, true, false, 1.25, 2],
  [true, false, true, 1.25, 2],
  [true, true, true, 1.75, 3],
  // The extra flow listener runs beside the flow one, so it takes nothing while flow is off.
  [false, false, true, 0, 0],
  [false, true, true, 0.5, 1],
])(
  'flow %s, syslog %s and extra flow listener %s take %s vCPU and %s GB',
  (flow, syslog, extraFlowListener, vcpu, memoryGb) => {
    expect(listenerSize({ flow, syslog, extraFlowListener })).toEqual({ vcpu, memoryGb })
  },
)

test('the listeners of the sample take 1.25 vCPU and 2 GB of the first machine', () => {
  expect(listenerSize(discovered().monitor)).toEqual({ vcpu: 1.25, memoryGb: 2 })
})

test('a machine holds the collectors that fit beside the listeners', () => {
  // A new machine alone: 4 ÷ 0.75 and 8 ÷ 1.5 both come to 5 and a bit.
  expect(collectorsHeld(NEW_MACHINE_SIZE, NO_LISTENERS)).toBe(5)
  // Beside flow and syslog the CPU holds 3 (2.75 ÷ 0.75) and the memory 4 (6 ÷ 1.5).
  expect(collectorsHeld(NEW_MACHINE_SIZE, { vcpu: 1.25, memoryGb: 2 })).toBe(3)
  // Beside flow alone: 4 by CPU and 4 by memory. Beside all three listeners, the extra flow one
  // too: 3 by CPU (exactly) and 3 by memory.
  expect(collectorsHeld(NEW_MACHINE_SIZE, { vcpu: 0.75, memoryGb: 1 })).toBe(4)
  expect(collectorsHeld(NEW_MACHINE_SIZE, { vcpu: 1.75, memoryGb: 3 })).toBe(3)
})

test('a machine holds a collector only when both CPU and memory have room for it', () => {
  // Exactly three collectors' worth of each.
  expect(collectorsHeld({ vcpu: 2.25, memoryGb: 4.5 }, NO_LISTENERS)).toBe(3)
  // A little short of the third on CPU, and then a little short on memory.
  expect(collectorsHeld({ vcpu: 2.24, memoryGb: 4.5 }, NO_LISTENERS)).toBe(2)
  expect(collectorsHeld({ vcpu: 2.25, memoryGb: 4.4 }, NO_LISTENERS)).toBe(2)
  // Listeners that take more than the machine have leave no room, never less than none.
  expect(collectorsHeld({ vcpu: 1, memoryGb: 8 }, { vcpu: 1.25, memoryGb: 2 })).toBe(0)
  expect(collectorsHeld({ vcpu: 0, memoryGb: 0 }, NO_LISTENERS)).toBe(0)
})

test('a machine with room for exactly one collector holds it, whatever a computer adds', () => {
  // 1.15 - 0.4 is 0.7499999999999999 in a computer, a hair under the 0.75 one collector needs.
  expect(collectorsHeld({ vcpu: 1.15, memoryGb: 1.5 }, { vcpu: 0.4, memoryGb: 0 })).toBe(1)
})

test('one machine', () => {
  // The plan needs 3 machines of 4 vCPU. The first has joined: it runs the first 3 collectors
  // beside the listeners, and the rest wait for the two machines still needed.
  const p = placement(discovered())
  expect(p).toMatchObject({ needed: 3, neededVcpu: 12, startNow: 2280, recommendFailover: true })
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['Machine 2', false, ids(4, 8)],
    ['Machine 3', false, ids(9, 12)],
  ])
  expect(p.machines.map(({ vcpu, memoryGb, listeners, loadPercent }) =>
    [vcpu, memoryGb, listeners, loadPercent],
  )).toEqual([[4, 8, true, 88], [4, 8, false, 94], [4, 8, false, 75]])
  expect(p.machineOf).toEqual(
    Object.fromEntries(ids(1, 12).map((id, i) => [id, i < 3 ? 'nyc-netagent-01' : null])),
  )
})

test('machines joining', () => {
  // The second machine takes collectors 4 to 8, so 6,558 devices can start.
  const two = placement(withMachines(discovered(), 1))
  expect(holdings(two)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['nyc-netagent-02', true, ids(4, 8)],
    ['Machine 3', false, ids(9, 12)],
  ])
  expect(two).toMatchObject({ needed: 3, neededVcpu: 12, startNow: 6558, recommendFailover: true })
  expect(two.machineOf['collector-4']).toBe('nyc-netagent-02')
  expect(two.machineOf['collector-8']).toBe('nyc-netagent-02')
  expect(two.machineOf['collector-9']).toBeNull()

  // The third machine gives every collector a machine, and one more is still recommended.
  const three = placement(withMachines(discovered(), 2))
  expect(holdings(three)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['nyc-netagent-02', true, ids(4, 8)],
    ['nyc-netagent-03', true, ids(9, 12)],
  ])
  expect(three).toMatchObject({
    needed: 3, neededVcpu: 12, startNow: 9870, recommendFailover: true,
  })
  expect(Object.values(three.machineOf)).not.toContain(null)
})

test('the failover machine rebalances', () => {
  // A fourth machine is more than the plan needs, and all four share the work.
  const four = placement(withMachines(discovered(), 3))
  expect(holdings(four)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['nyc-netagent-02', true, ids(4, 6)],
    ['nyc-netagent-03', true, ids(7, 9)],
    ['nyc-netagent-04', true, ids(10, 12)],
  ])
  // The header still counts the machines the plan needs, and not the one for failover.
  expect(four).toMatchObject({
    needed: 3, neededVcpu: 12, startNow: 9870, recommendFailover: false,
  })
  expect(four.machines.map(({ loadPercent }) => loadPercent)).toEqual([88, 56, 56, 56])
  expect(four.machineOf['collector-7']).toBe('nyc-netagent-03')
})

// How full the machines would be with some other number of collectors uses the plan's own rule, so
// with the collectors the plan has now it gives the loads that the cards show.
test.each([1, 2, 3, 4])("the loads at the plan's collectors are the cards' (%s machines)", (n) => {
  const s = withMachines(discovered(), n - 1)
  const cards = placement(s).machines.slice(0, n).map(({ loadPercent }) => loadPercent)
  expect(plannedLoadsWith(s, collectorPlan(s).collectors.length)).toEqual(cards)
})

test('the loads with other collectors: machines that have joined, shared as the plan does', () => {
  // Polling half as often needs 6 collectors, and three machines share them 2 / 2 / 2. The first
  // one also runs the listeners: 2.75 of its 4 vCPU and 5 of its 8 GB. The others take 1.5 and 3.
  const three = withMachines(discovered(), 2)
  expect(plannedLoadsWith(three, 6)).toEqual([69, 38, 38])
  // With no collector at all the listeners are alone on the first machine, as in 'nothing
  // monitored'.
  expect(plannedLoadsWith(three, 0)).toEqual([31, 0, 0])
  // Only the first machine has joined: the two the plan still needs are not in the answer.
  expect(plannedLoadsWith(discovered(), 12)).toEqual([88])
})

test('listeners off', () => {
  // Flow and syslog off set nothing aside: the first machine holds 5 collectors, so 4,020 devices
  // can start, and the two machines still needed share the other 7.
  const p = placement(setSyslog(setFlow(discovered(), false), false))
  expect(p).toMatchObject({ needed: 3, neededVcpu: 12, startNow: 4020, recommendFailover: true })
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(1, 5)],
    ['Machine 2', false, ids(6, 9)],
    ['Machine 3', false, ids(10, 12)],
  ])
  expect(p.machines.map(({ listeners, loadPercent }) => [listeners, loadPercent]))
    .toEqual([[false, 94], [false, 75], [false, 56]])
})

test('the extra flow listener fills the first machine', () => {
  // 3 collectors and the three listeners come to 4 vCPU: the whole of the machine.
  const p = placement(setExtraFlowListener(discovered(), true))
  expect(holdings(p)[0]).toEqual(['nyc-netagent-01', true, ids(1, 3)])
  expect(p.machines[0]).toMatchObject({ listeners: true, loadPercent: 100 })
})

test('a narrower scan', () => {
  // One block of stores is one collector, which the first machine holds with room to spare. The
  // plan needs no machine beyond the one that has joined.
  const scanned = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/22')))
  const p = placement(scanned)
  expect(p).toMatchObject({ needed: 1, neededVcpu: 4, startNow: 868, recommendFailover: true })
  expect(holdings(p)).toEqual([['nyc-netagent-01', true, ['collector-1']]])
  expect(p.machines[0].loadPercent).toBe(50)
  expect(p.machineOf).toEqual({ 'collector-1': 'nyc-netagent-01' })

  // A second machine is the one for failover: the plan shares nothing with it.
  const withSpare = placement(addMachine(scanned))
  expect(holdings(withSpare)).toEqual([
    ['nyc-netagent-01', true, ['collector-1']],
    ['nyc-netagent-02', true, []],
  ])
  expect(withSpare.machines[1].loadPercent).toBe(0)
  expect(withSpare).toMatchObject({ needed: 1, neededVcpu: 4, recommendFailover: false })
})

test('nothing monitored', () => {
  // With every device ignored there are no collectors, but the listeners still run on the first
  // machine, so the plan still needs that one.
  const base = discovered()
  const ignored = setMonitorMode(base, foundDevices(base).map(({ id }) => id), 'ignored')
  const p = placement(ignored)
  expect(p).toMatchObject({ needed: 1, neededVcpu: 4, startNow: 0, recommendFailover: true })
  expect(holdings(p)).toEqual([['nyc-netagent-01', true, []]])
  expect(p.machines[0]).toMatchObject({ listeners: true, loadPercent: 31 })
  expect(p.machineOf).toEqual({})
})

test('before the first machine has joined', () => {
  // The plan still says what it needs. Each machine is named by its place, and the first would run
  // the listeners. Nothing can start.
  const p = placement({ ...discovered(), machines: [] })
  expect(p).toMatchObject({ needed: 3, neededVcpu: 12, startNow: 0, recommendFailover: true })
  expect(holdings(p)).toEqual([
    ['Machine 1', false, ids(1, 3)],
    ['Machine 2', false, ids(4, 8)],
    ['Machine 3', false, ids(9, 12)],
  ])
  expect(p.machines[0].listeners).toBe(true)
  expect(Object.values(p.machineOf).every((machine) => machine === null)).toBe(true)
})

test('a first machine of another size', () => {
  // 8 vCPU and 16 GB hold 9 collectors beside the listeners, so two machines do, and the 9 that fit
  // can start now: 7,390 devices.
  const base = discovered()
  const big = { ...base, machines: [{ ...base.machines[0], vcpu: 8, memoryGb: 16 }] }
  const p = placement(big)
  expect(p).toMatchObject({ needed: 2, neededVcpu: 12, startNow: 7390, recommendFailover: true })
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(1, 9)],
    ['Machine 2', false, ids(10, 12)],
  ])
  expect(p.machines[0]).toMatchObject({ vcpu: 8, memoryGb: 16, loadPercent: 100 })
})

test('machines that differ in size never leave a collector without a place', () => {
  // The first machine holds 3, the second 5, and four small ones 1 each: 12 in all. Sharing the 12
  // evenly would leave the small ones short, so the first two take all they hold.
  const base = discovered()
  const small = (n: number) => ({
    ...base.machines[0], name: `small-${n}`, vcpu: 0.75, memoryGb: 1.5,
  })
  const two = withMachines(base, 1)
  const p = placement({ ...two, machines: [...two.machines, ...[1, 2, 3, 4].map(small)] })
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['nyc-netagent-02', true, ids(4, 8)],
    ['small-1', true, ids(9, 9)],
    ['small-2', true, ids(10, 10)],
    ['small-3', true, ids(11, 11)],
    ['small-4', true, ids(12, 12)],
  ])
  expect(p).toMatchObject({ needed: 6, neededVcpu: 11, startNow: 9870, recommendFailover: true })
})

test('a machine with no CPU or memory holds nothing, and is full only with listeners', () => {
  const base = discovered()
  const empty = { ...base.machines[0], name: 'empty', vcpu: 0, memoryGb: 0 }
  const p = placement({ ...base, machines: [empty, { ...empty, name: 'empty-2' }] })
  // The first has the listeners to run and no room for them; the second is asked for nothing.
  expect(p.machines.slice(0, 2).map(({ collectorIds, loadPercent }) => [collectorIds, loadPercent]))
    .toEqual([[[], 100], [[], 0]])
  // The machines still needed take all 12 collectors between them, and are named by their place.
  expect(p.machines.slice(2).map(({ name, collectorIds }) => [name, collectorIds.length]))
    .toEqual([['Machine 3', 4], ['Machine 4', 4], ['Machine 5', 4]])
})

test.each([0, 1, 2, 3, 8])('with %s more machines, every collector has one place', (more) => {
  const s = withMachines(discovered(), more)
  const p = placement(s)
  // The machines hold the collectors of the plan once each, in order.
  expect(p.machines.flatMap(({ collectorIds }) => collectorIds)).toEqual(ids(1, 12))
  // The map names the machine of each one if it has joined, and nothing if it has not.
  expect(p.machineOf).toEqual(
    Object.fromEntries(
      p.machines.flatMap(({ name, joined, collectorIds }) =>
        collectorIds.map((id) => [id, joined ? name : null])),
    ),
  )
  // What can start now is the devices on the collectors that have a machine.
  const placed = collectorPlan(s).collectors.filter(({ id }) => p.machineOf[id] !== null)
  expect(p.startNow).toBe(placed.reduce((sum, { devices }) => sum + devices, 0))
})

test('what is saved counts only once monitoring has started', () => {
  // Collector 12 is saved as running on the first machine, which takes 3 of the 12.
  const three = withMachines(discovered(), 2)
  const saved = keysOn(three, 'nyc-netagent-01', 12, 12)
  const notStarted = {
    ...three,
    golive: { started: false, collectors: { [saved[0]]: STARTING_TICKS }, baseline: null },
  }
  expect(holdings(placement(notStarted))).toEqual(holdings(placement(three)))

  // Once started the first machine keeps it, and the places it has left go in plan order.
  expect(holdings(placement(startedWith(three, saved)))).toEqual([
    ['nyc-netagent-01', true, ['collector-1', 'collector-2', 'collector-12']],
    ['nyc-netagent-02', true, ids(3, 7)],
    ['nyc-netagent-03', true, ids(8, 11)],
  ])
})

test('each machine keeps the collectors saved under its name, wherever they are', () => {
  // The collectors run the other way round: 10 to 12 on the first machine, 1 to 5 on the second and
  // 6 to 9 on the third. Each machine takes as many as before, and they are the ones it runs.
  const three = withMachines(discovered(), 2)
  const p = placement(startedWith(three, [
    ...keysOn(three, 'nyc-netagent-01', 10, 12),
    ...keysOn(three, 'nyc-netagent-02', 1, 5),
    ...keysOn(three, 'nyc-netagent-03', 6, 9),
  ]))
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(10, 12)],
    ['nyc-netagent-02', true, ids(1, 5)],
    ['nyc-netagent-03', true, ids(6, 9)],
  ])
  expect(p).toMatchObject({ needed: 3, startNow: 9870 })
  expect(p.machineOf['collector-12']).toBe('nyc-netagent-01')
})

test('a machine keeps no more than it takes, the ones the plan gives it first', () => {
  // Collectors 2 to 6 are saved on the first machine, which takes 3. It keeps 2 and 3, which the
  // plan gives it, and then 4, the first of the others. The rest go where there is room, in order.
  const three = withMachines(discovered(), 2)
  const p = placement(startedWith(three, keysOn(three, 'nyc-netagent-01', 2, 6)))
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(2, 4)],
    ['nyc-netagent-02', true, [...ids(1, 1), ...ids(5, 8)]],
    ['nyc-netagent-03', true, ids(9, 12)],
  ])

  // Collectors 3 to 8 are saved on the second machine, which takes 5. Collector 3 comes first in
  // the plan, but 4 to 8 are the ones the plan gives the second machine, so they stay and 3 is
  // left over: it takes a place on the first machine, which has three.
  const q = placement(startedWith(three, keysOn(three, 'nyc-netagent-02', 3, 8)))
  expect(holdings(q)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['nyc-netagent-02', true, ids(4, 8)],
    ['nyc-netagent-03', true, ids(9, 12)],
  ])
})

test('keys for ranges that are gone or machines that are not there count for nothing', () => {
  // Two machines have joined and the plan still needs a third.
  const two = withMachines(discovered(), 1)
  const stray = [
    '10.99.0.0/24@nyc-netagent-01',
    ...keysOn(two, 'nyc-netagent-07', 11, 11),
    ...keysOn(two, 'Machine 3', 12, 12),
  ]
  const p = placement(startedWith(two, stray))
  expect(p.machines).toEqual(placement(two).machines)
  expect(p.machineOf).toEqual(placement(two).machineOf)
})

test.each([0, 1, 2, 3, 8])(
  'with %s more machines, whatever is saved, each machine takes within one of its count',
  (more) => {
    const s = withMachines(discovered(), more)
    const before = placement(s)
    const names = s.machines.map(({ name }) => name)
    const listeners = listenerSize(s.monitor)
    // What each machine holds beside the listeners, which only the first one runs.
    const holds = s.machines.map((machine, i) =>
      collectorsHeld(machine, i === 0 ? listeners : NO_LISTENERS))
    // Four ways the twelve could have been running: all on the first machine, all on the last, one
    // after the other along the machines, and one after the other the other way.
    const machineOf: Array<(n: number) => string> = [
      () => names[0],
      () => names[names.length - 1],
      (n) => names[n % names.length],
      (n) => names[names.length - 1 - (n % names.length)],
    ]
    const sizes = (p: Placement) => p.machines.map(({ collectorIds }) => collectorIds.length)
    const counts = sizes(before) // how many each machine is meant to take, as before the start
    for (const machineFor of machineOf) {
      const saved = ids(1, 12).map((_, i) => keyOf(s, i + 1, machineFor(i + 1)))
      const p = placement(startedWith(s, saved))
      // A saved state is close to the counts when no machine runs more than one above its count,
      // counting only as many as it holds. Then every machine takes within one of its count. When
      // one runs more than that the saved state is far off, and each machine takes exactly its count.
      const over = names.map((name, i) => Math.min(
        ids(1, 12).filter((_, k) => machineFor(k + 1) === name).length, holds[i]) - counts[i])
      if (Math.max(...over) > 1) expect(sizes(p)).toEqual(counts)
      sizes(p).forEach((size, i) => expect(Math.abs(size - counts[i])).toBeLessThanOrEqual(1))
      // The same machines, each as full as the collectors it takes make it, and the same needs.
      const machineOnly = (plan: Placement) => plan.machines.map(
        ({ name, vcpu, memoryGb, joined, listeners: runs }) => [name, vcpu, memoryGb, joined, runs])
      expect(machineOnly(p)).toEqual(machineOnly(before))
      p.machines.forEach(({ loadPercent }, i) => {
        expect(Math.sign(loadPercent - before.machines[i].loadPercent))
          .toBe(Math.sign(sizes(p)[i] - counts[i]))
      })
      expect(p).toMatchObject({
        needed: before.needed,
        neededVcpu: before.neededVcpu,
        recommendFailover: before.recommendFailover,
      })
      // Every collector has one place, and a machine lists its own in the order of the plan.
      const placed = p.machines.flatMap(({ collectorIds }) => collectorIds)
      expect([...placed].sort((a, b) => numberOf(a) - numberOf(b))).toEqual(ids(1, 12))
      for (const { collectorIds } of p.machines) {
        expect(collectorIds).toEqual([...collectorIds].sort((a, b) => numberOf(a) - numberOf(b)))
      }
      // The map names the machine of each one if it has joined, and nothing if it has not.
      expect(p.machineOf).toEqual(Object.fromEntries(
        p.machines.flatMap(({ name, joined, collectorIds }) =>
          collectorIds.map((id) => [id, joined ? name : null])),
      ))
      // What can start now is the devices on the collectors that have a machine.
      expect(p.startNow).toBe(devicesOn(s, ids(1, 12).filter((id) => p.machineOf[id] !== null)))
    }
  },
)

// Once monitoring has started, a machine keeps every collector it runs, up to what it holds, unless
// that leaves a machine more than one above or below the number it is meant to take (shareOut). So
// a small shift in the counts moves nothing, and a machine that is far below its share gets it, and
// so does a saved state that is far from the counts.

// How many collectors each machine of a placement runs, in the order the machines joined.
const sizesOf = (p: Placement): number[] => p.machines.map(({ collectorIds }) => collectorIds.length)

test('a shift of one in the counts moves nothing, and the machine that runs more keeps them', () => {
  // The first machine runs the flow and syslog listeners and holds three. With flow off it holds
  // four, and the three machines are meant to take 4 / 4 / 4. They run 3 / 5 / 4: the second machine
  // keeps Collector 4, which it runs, and the first is one below its share.
  const three = setFlow(withMachines(discovered(), 2), false)
  const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)
  const saved = [...keysOn(three, ONE, 1, 3), ...keysOn(three, TWO, 4, 8), ...keysOn(three, THREE, 9, 12)]
  const p = placement(startedWith(three, saved))
  expect(holdings(p)).toEqual([[ONE, true, ids(1, 3)], [TWO, true, ids(4, 8)], [THREE, true, ids(9, 12)]])
  // Before monitoring starts the same machines share the twelve 4 / 4 / 4.
  expect(sizesOf(placement(three))).toEqual([4, 4, 4])
})

test('a machine that joins after monitoring started takes its even share of the running collectors', () => {
  // Three machines run 3 / 5 / 4 and the fourth runs nothing, three below its share of 3 / 3 / 3 / 3.
  // That is not a small shift: the second and the third machine give it theirs.
  const running = runningOnThree()
  const four = goLiveTicks(addMachine(running), STARTING_TICKS)
  expect(sizesOf(placement(four))).toEqual([3, 3, 3, 3])
  expect(placement(four).machines[0].collectorIds).toEqual(ids(1, 3))
  expect(Object.values(placement(four).machineOf)).not.toContain(null)
  // Nothing moves again once they have come up.
  expect(placement(goLiveTicks(four, STARTING_TICKS)).machineOf).toEqual(placement(four).machineOf)
})

// With seven machines and more, a machine is meant to take one collector or two of the twelve. A
// machine that joins and runs none is one below a count of one, which is within one of it, but a
// machine meant to take any runs some: the 7th to the 9th machine take their collector when they
// join, and the machine that ran two against its one gives it up.
test.each([7, 8, 9])('the %sth machine that joins the running sample takes its collector', (count) => {
  const before = goLiveTicks(startMonitoring(withMachines(discovered(), count - 2)), STARTING_TICKS)
  const after = goLiveTicks(addMachine(before), STARTING_TICKS)
  const meant = sizesOf(placement(withMachines(discovered(), count - 1)))

  expect(meant[count - 1]).toBe(1)
  expect(sizesOf(placement(after))).toEqual(meant)
  expect(Object.values(placement(after).machineOf)).not.toContain(null)
  // Nothing moves again once they have come up.
  expect(placement(goLiveTicks(after, STARTING_TICKS)).machineOf).toEqual(placement(after).machineOf)
})

test('a machine whose collectors went elsewhere for an upgrade gets its full share back', () => {
  // Four machines run 3 / 3 / 3 / 3. While the second upgrades, its three go to the third and the
  // fourth, which hold five each. When it is back it is three below its share, so they come home.
  const four = goLiveTicks(startMonitoring(withMachines(discovered(), 3)), STARTING_TICKS)
  const home = placement(four).machines
  expect(home.map(({ collectorIds }) => collectorIds)).toEqual([ids(1, 3), ids(4, 6), ids(7, 9), ids(10, 12)])

  const away = goLiveTicks(upgrading(four, 'nyc-netagent-02'), STARTING_TICKS)
  expect(sizesOf(placement(away))).toEqual([3, 3, 3, 3]) // the machines of the plan stay as they were
  expect(Object.values(placement(away).machineOf)).not.toContain('nyc-netagent-02')
  const back = upgraded(away, 'nyc-netagent-02')
  expect(placement(back).machines).toEqual(home)
  // The three start again on it, and nothing else does.
  const starting = Object.entries(collectorStatuses(back)).filter(([, status]) => status === 'starting')
  expect(starting.map(([id]) => id)).toEqual(ids(4, 6))
})

test('a replacement for a failed machine takes over the collectors that went elsewhere', () => {
  // The same four machines, with the second one down and its three collectors running on the third
  // and the fourth, which have room for them (headroom). A new machine joins in its place under
  // another name, so nothing is saved under it: it is three below its share and takes over the
  // same three collectors, and the third and the fourth machine give theirs up.
  const four = goLiveTicks(startMonitoring(withMachines(discovered(), 3)), STARTING_TICKS)
  const away = goLiveTicks(upgrading(four, 'nyc-netagent-02'), STARTING_TICKS)
  const replacement = 'nyc-netagent-05'
  const renamed = away.machines.map((machine, i) => (i === 1 ? { ...machine, name: replacement } : machine))
  const p = placement(upgraded({ ...away, machines: renamed }, replacement))
  expect(p.machines.map(({ name, collectorIds }) => [name, collectorIds])).toEqual([
    ['nyc-netagent-01', ids(1, 3)], [replacement, ids(4, 6)],
    ['nyc-netagent-03', ids(7, 9)], ['nyc-netagent-04', ids(10, 12)],
  ])
  expect(ids(4, 6).map((id) => p.machineOf[id])).toEqual([replacement, replacement, replacement])
})

test('a saved state close to the counts keeps what runs, one above and one below', () => {
  // Three machines are meant to take 3 / 5 / 4 of the twelve, and all twelve were saved as running
  // on the last one, which holds five. It keeps five, one above its four: the four that are its own
  // by place and Collector 1, the first of the others. The second machine takes the other four, one
  // below its five, and the first takes its three. Every machine is within one of its count.
  const three = withMachines(discovered(), 2)
  const last = three.machines[2].name
  const p = placement(startedWith(three, ids(1, 12).map((_, i) => keyOf(three, i + 1, last))))
  expect(sizesOf(placement(three))).toEqual([3, 5, 4])
  expect(sizesOf(p)).toEqual([3, 4, 5])
  expect(p.machines[2].collectorIds).toEqual([...ids(1, 1), ...ids(9, 12)])
})

test.each([
  [3, [3, 3, 3, 3]],
  [8, [2, 2, 2, 1, 1, 1, 1, 1, 1]],
])('a saved state far from the counts goes back to the even sharing (%s more machines)', (more, counts) => {
  // The machines are meant to take `counts` of the twelve, and all twelve were saved as running on
  // the last one, which holds five. Keeping its five would put it two or more above its count (with
  // nine machines it would leave four machines empty, each only one below its count, and the last
  // with five against one). That is not within one of its count, so the steady sharing is refused:
  // the last keeps the ones the plan gives it and the others take the rest, as before the start.
  const s = withMachines(discovered(), more)
  const last = s.machines[more].name
  const p = placement(startedWith(s, ids(1, 12).map((_, i) => keyOf(s, i + 1, last))))
  expect(sizesOf(placement(s))).toEqual(counts)
  expect(sizesOf(p)).toEqual(counts)
  expect(p.machines[more].collectorIds).toEqual(placement(s).machines[more].collectorIds)
})

test('a machine is available unless it is upgrading now', () => {
  const three = withMachines(discovered(), 2)
  const names = three.machines.map(({ name }) => name)
  expect(names.map((name) => isMachineAvailable(three, name))).toEqual([true, true, true])

  // Only the one upgrading now can't run collectors. The ones queued behind it, and the ones that
  // are done, can.
  const during = upgrading(three, 'nyc-netagent-02')
  const queued = { ...during, upgrade: { ...during.upgrade, queue: ['nyc-netagent-03'] } }
  const done = upgraded(queued, 'nyc-netagent-01')
  expect(names.map((name) => isMachineAvailable(during, name))).toEqual([true, false, true])
  expect(names.map((name) => isMachineAvailable(queued, name))).toEqual([true, false, true])
  expect(names.map((name) => isMachineAvailable(done, name))).toEqual([true, true, true])
})

test("an upgrading machine's collectors move", () => {
  // Three machines hold 3 / 5 / 4 collectors. While the second upgrades, the first is full and the
  // third has room for one of the second's five: Collector 4. Collectors 5 to 8 wait.
  const three = withMachines(discovered(), 2)
  const p = placement(upgrading(three, 'nyc-netagent-02'))
  expect(p.machineOf['collector-4']).toBe('nyc-netagent-03')
  expect(ids(5, 8).map((id) => p.machineOf[id])).toEqual([null, null, null, null])
  expect(p.moved['collector-4']).toEqual({ from: 'nyc-netagent-02', to: 'nyc-netagent-03' })
  expect(p.moved).toEqual({
    'collector-4': { from: 'nyc-netagent-02', to: 'nyc-netagent-03' },
    ...Object.fromEntries(ids(5, 8).map((id) => [id, { from: 'nyc-netagent-02', to: null }])),
  })

  // Every other collector stays where it was.
  const before = placement(three)
  for (const id of [...ids(1, 3), ...ids(9, 12)]) expect(p.machineOf[id]).toBe(before.machineOf[id])
  expect(p.machineOf['collector-1']).toBe('nyc-netagent-01')
  expect(p.machineOf['collector-9']).toBe('nyc-netagent-03')

  // Collectors 5 to 8 wait, so their devices are not among the ones that can start now.
  expect(p.startNow).toBe(9870 - devicesOn(three, ids(5, 8)))
})

test('with failover room nothing waits', () => {
  // Four machines share the collectors 3 / 3 / 3 / 3, and the third and the fourth could hold five
  // each. The second one's three go to the third machine (two of them fill it to five) and the
  // fourth.
  const four = withMachines(discovered(), 3)
  const p = placement(upgrading(four, 'nyc-netagent-02'))
  expect(p.moved).toEqual({
    'collector-4': { from: 'nyc-netagent-02', to: 'nyc-netagent-03' },
    'collector-5': { from: 'nyc-netagent-02', to: 'nyc-netagent-03' },
    'collector-6': { from: 'nyc-netagent-02', to: 'nyc-netagent-04' },
  })
  expect(['collector-4', 'collector-5', 'collector-6'].map((id) => p.machineOf[id]))
    .toEqual(['nyc-netagent-03', 'nyc-netagent-03', 'nyc-netagent-04'])
  expect(Object.values(p.machineOf)).not.toContain(null)
  expect(p.startNow).toBe(9870)
})

test('they come back when the upgrade is over', () => {
  const three = withMachines(discovered(), 2)
  const during = upgrading(three, 'nyc-netagent-02')
  expect(Object.keys(placement(during).moved)).toEqual(ids(4, 8))

  // The machine is done and nobody upgrades: the placement is the one of three machines, 3 / 5 / 4.
  const p = placement(upgraded(during, 'nyc-netagent-02'))
  expect(p.moved).toEqual({})
  expect(holdings(p)).toEqual([
    ['nyc-netagent-01', true, ids(1, 3)],
    ['nyc-netagent-02', true, ids(4, 8)],
    ['nyc-netagent-03', true, ids(9, 12)],
  ])
  expect(p.machineOf).toEqual(
    Object.fromEntries(ids(1, 12).map((id, i) =>
      [id, i < 3 ? 'nyc-netagent-01' : i < 8 ? 'nyc-netagent-02' : 'nyc-netagent-03'])),
  )
  expect(p).toMatchObject({ needed: 3, neededVcpu: 12, startNow: 9870, recommendFailover: true })
  expect(p).toEqual(placement(three))
})

test('needed and the cards count every joined machine', () => {
  // The machine upgrading is still one that has joined: the plan needs three machines of 4 vCPU, no
  // dashed card stands in for it, and a fourth is still the one recommended for failover.
  const three = withMachines(discovered(), 2)
  const p = placement(upgrading(three, 'nyc-netagent-02'))
  expect(Object.keys(p.moved)).toEqual(ids(4, 8))
  expect(p).toMatchObject({ needed: 3, neededVcpu: 12, recommendFailover: true })
  expect(p.machines.map(({ name, joined }) => [name, joined])).toEqual([
    ['nyc-netagent-01', true], ['nyc-netagent-02', true], ['nyc-netagent-03', true],
  ])
  // The machines of the plan keep the collectors the plan gave them, and say how full they will be
  // once every machine is back. Where the collectors run for the moment is `machineOf`.
  expect(p.machines).toEqual(placement(three).machines)

  // With four machines the failover machine has joined, though one of the four is upgrading.
  const four = placement(upgrading(withMachines(discovered(), 3), 'nyc-netagent-04'))
  expect(Object.keys(four.moved)).toEqual(ids(10, 12))
  expect(four).toMatchObject({ needed: 3, neededVcpu: 12, recommendFailover: false })
  expect(four.machines.every(({ joined }) => joined)).toBe(true)
  expect(four.machines).toHaveLength(4)
})

test('the only machine upgrading leaves every collector waiting', () => {
  // The first machine runs collectors 1 to 3 and the other nine have no machine yet. With nowhere
  // to go for the three, nothing runs and nothing can start.
  const p = placement(upgrading(discovered(), 'nyc-netagent-01'))
  expect(Object.values(p.machineOf).every((machine) => machine === null)).toBe(true)
  expect(p.startNow).toBe(0)
  // Only the three that were running on it are said to have moved. The nine on machines not yet
  // joined were not on a machine that went away.
  expect(p.moved).toEqual({
    'collector-1': { from: 'nyc-netagent-01', to: null },
    'collector-2': { from: 'nyc-netagent-01', to: null },
    'collector-3': { from: 'nyc-netagent-01', to: null },
  })
  expect(p).toMatchObject({ needed: 3, neededVcpu: 12, recommendFailover: true })
  expect(p.machines[0]).toMatchObject({ name: 'nyc-netagent-01', joined: true })
})

test('the collectors go in their own order onto the machines in join order', () => {
  // The first machine upgrades. The second is full with its five, so the third, with room for one,
  // takes the first collector in order and the other two wait.
  const three = withMachines(discovered(), 2)
  const p = placement(upgrading(three, 'nyc-netagent-01'))
  expect(p.moved).toEqual({
    'collector-1': { from: 'nyc-netagent-01', to: 'nyc-netagent-03' },
    'collector-2': { from: 'nyc-netagent-01', to: null },
    'collector-3': { from: 'nyc-netagent-01', to: null },
  })
  expect(ids(1, 3).map((id) => p.machineOf[id])).toEqual(['nyc-netagent-03', null, null])
  expect(p.machineOf['collector-4']).toBe('nyc-netagent-02')
  expect(p.startNow).toBe(9870 - devicesOn(three, ids(2, 3)))
})

test('a machine that holds no collector yet takes the ones that move', () => {
  // A narrow scan is one collector on the first machine, and the second machine is the spare.
  const scanned = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/22')))
  const withSpare = addMachine(scanned)
  const first = placement(upgrading(withSpare, 'nyc-netagent-01'))
  expect(first.moved).toEqual({ 'collector-1': { from: 'nyc-netagent-01', to: 'nyc-netagent-02' } })
  expect(first.machineOf).toEqual({ 'collector-1': 'nyc-netagent-02' })
  expect(first.startNow).toBe(868)

  // The spare upgrading moves nothing, because it has nothing to move.
  const spare = placement(upgrading(withSpare, 'nyc-netagent-02'))
  expect(spare.moved).toEqual({})
  expect(spare.machineOf).toEqual({ 'collector-1': 'nyc-netagent-01' })
  expect(spare.startNow).toBe(868)
})

test('an upgrade of a name that is no machine moves nothing', () => {
  // A name left in the save that no joined machine has: the logic ignores it.
  const three = withMachines(discovered(), 2)
  const p = placement(upgrading(three, 'nyc-netagent-07'))
  expect(p.moved).toEqual({})
  expect(p).toEqual(placement(three))
})

test.each([0, 1, 2, 3, 8])(
  'with %s more machines, whichever one upgrades, the moves keep to what each machine holds',
  (more) => {
    const s = withMachines(discovered(), more)
    const base = placement(s)
    const listeners = listenerSize(s.monitor)
    // What each machine holds beside the listeners, which only the first one runs.
    const holds = s.machines.map((machine, i) =>
      collectorsHeld(machine, i === 0 ? listeners : NO_LISTENERS))

    s.machines.forEach(({ name }, upgradingIndex) => {
      const p = placement(upgrading(s, name))
      const mine = base.machines[upgradingIndex].collectorIds

      // Exactly the collectors of the machine upgrading moved, in the order of the plan.
      expect(Object.keys(p.moved)).toEqual(mine)
      expect(Object.values(p.moved).every(({ from }) => from === name)).toBe(true)
      // They fill the room the other machines have, and the last ones wait if it runs out.
      const room = holds.reduce((sum, held, j) =>
        j === upgradingIndex ? sum : sum + held - base.machines[j].collectorIds.length, 0)
      expect(Object.values(p.moved).map(({ to }) => to !== null))
        .toEqual(mine.map((_, k) => k < room))
      for (const [id, { to }] of Object.entries(p.moved)) expect(p.machineOf[id]).toBe(to)

      // The other collectors are where they were.
      for (const id of ids(1, 12)) {
        if (!mine.includes(id)) expect(p.machineOf[id]).toBe(base.machineOf[id])
      }
      // No machine runs more than it holds, and the one upgrading runs none.
      s.machines.forEach((machine, j) => {
        const running = Object.values(p.machineOf).filter((on) => on === machine.name).length
        expect(running).toBeLessThanOrEqual(holds[j])
        if (j === upgradingIndex) expect(running).toBe(0)
      })
      // What can start now is the devices on the collectors that have a machine, and the plan's
      // machines are as they were.
      expect(p.startNow).toBe(devicesOn(s, ids(1, 12).filter((id) => p.machineOf[id] !== null)))
      expect(p).toMatchObject({
        needed: base.needed, neededVcpu: base.neededVcpu, recommendFailover: base.recommendFailover,
      })
      expect(p.machines).toEqual(base.machines)
    })
  },
)

test('the placement of a state that is upgrading is worked out once', () => {
  const during = upgrading(withMachines(discovered(), 2), 'nyc-netagent-02')
  expect(Object.keys(placement(during).moved)).toEqual(ids(4, 8))
  expect(placement(during)).toBe(placement(during))
  // The same machines with the upgrade over are another state, with a placement of its own.
  expect(placement(upgraded(during, 'nyc-netagent-02'))).not.toBe(placement(during))
})

test('a collector that moves starts again on its new machine, and not again when its machine is back', () => {
  // Three machines, monitoring started and all twelve collectors up.
  const running = runningOnThree()
  const statuses = (s: NetworkAgentState): string[] => Object.values(collectorStatuses(s))
  const all = (status: string, count: number): string[] =>
    Array.from({ length: count }, () => status)
  expect(statuses(running)).toEqual(all('running', 12))

  // The second machine upgrades. Collector 4 starts on the third machine, which takes
  // STARTING_TICKS ticks to bring it up, and collectors 5 to 8 wait.
  const during = upgrading(running, 'nyc-netagent-02')
  const starting = [...all('running', 3), 'starting', ...all('waiting', 4), ...all('running', 4)]
  expect(statuses(during)).toEqual(starting)
  const almost = goLiveTicks(during, STARTING_TICKS - 1)
  expect(statuses(almost)).toEqual(starting)
  const up = advanceGoLive(almost)
  expect(statuses(up)).toEqual([...all('running', 4), ...all('waiting', 4), ...all('running', 4)])

  // The machine is back, with the four that waited. It is one below the five it is meant to take and
  // the third machine is one above its four, which is within one, so Collector 4 stays where it
  // runs and does not start a second time. Only the four that waited start, for STARTING_TICKS ticks.
  const back = upgraded(up, 'nyc-netagent-02')
  const startsAgain = [...all('running', 4), ...all('starting', 4), ...all('running', 4)]
  expect(statuses(back)).toEqual(startsAgain)
  expect(statuses(goLiveTicks(back, STARTING_TICKS - 1))).toEqual(startsAgain)
  expect(statuses(goLiveTicks(back, STARTING_TICKS))).toEqual(all('running', 12))
})

test('a collector moved onto a machine does not push out one that runs there', () => {
  // Three machines, started and all up: 3 / 5 / 4.
  const running = runningOnThree()
  const before = placement(running).machines
  expect(before.map(({ collectorIds }) => collectorIds)).toEqual([ids(1, 3), ids(4, 8), ids(9, 12)])

  // While the second machine upgrades, Collector 4 runs on the third, which holds five, and its key
  // is saved there once a tick has passed. The third machine's own four, 9 to 12, stay on it, and
  // so does 4: it runs five against its four, and the second machine is one below its five, which
  // is within one. The same when the upgrade is over and the second takes back the four that waited.
  const one = advanceGoLive(upgrading(running, 'nyc-netagent-02'))
  expect(Object.keys(one.golive.collectors)).toContain(keyOf(one, 4, 'nyc-netagent-03'))
  expect(placement(one).machineOf['collector-4']).toBe('nyc-netagent-03')
  const lent = [ids(1, 3), ids(5, 8), [...ids(4, 4), ...ids(9, 12)]]
  const planned = (s: NetworkAgentState) =>
    placement(s).machines.map(({ collectorIds }) => collectorIds)
  expect(planned(one)).toEqual(lent)
  expect(planned(upgraded(one, 'nyc-netagent-02'))).toEqual(lent)
})

test('a collector saved on an available machine stays there, though the plan gives it to the one away', () => {
  // Four machines share the twelve 3 / 3 / 3 / 3 and the second is upgrading. The collectors run as
  // a join to four machines left them: 1 to 3 on the first, 4 to 6 and 9 and 10 on the third, and
  // 7, 8, 11 and 12 on the fourth. The third keeps 9, 4 and 5, and the fourth 11, 12 and 7, so the
  // plan hands the second machine, which is away, Collectors 6, 8 and 10. Each of them runs on the
  // machine it is saved on, because that machine holds five and has room. Moved by plan order they
  // would swap: 8 to the third and 10 to the fourth, and both would start again.
  const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)
  const four = withMachines(discovered(), 3)
  const saved = [
    ...keysOn(four, ONE, 1, 3),
    ...[4, 5, 6, 9, 10].map((n) => keyOf(four, n, THREE)),
    ...[7, 8, 11, 12].map((n) => keyOf(four, n, FOUR)),
  ]
  const p = placement(upgrading(startedWith(four, saved), TWO))
  expect(ids(1, 12).map((id) => p.machineOf[id])).toEqual([
    ONE, ONE, ONE, THREE, THREE, THREE, FOUR, FOUR, THREE, THREE, FOUR, FOUR,
  ])
  expect(p.moved).toEqual({
    'collector-6': { from: TWO, to: THREE },
    'collector-8': { from: TWO, to: FOUR },
    'collector-10': { from: TWO, to: THREE },
  })
})

test('collectors saved on a machine with room go before the others, who take what is left', () => {
  // Three machines, and the second upgrades. The third holds five and runs 9 to 12, so it has room
  // for one of the second's five. Collector 6 is saved on it and Collector 4, which comes first in
  // the plan, is not, so 6 keeps the place, and 4, 5, 7 and 8 wait. The plan itself gives 6 to the
  // third machine, which runs five against its four, with the second one below its five: both within
  // one. So 6 is not one of the second machine's collectors that move, and only the four that wait are.
  const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)
  const three = withMachines(discovered(), 2)
  const saved = [
    ...keysOn(three, ONE, 1, 3),
    ...keysOn(three, THREE, 9, 12),
    keyOf(three, 6, THREE),
  ]
  const p = placement(upgrading(startedWith(three, saved), TWO))
  expect(ids(4, 8).map((id) => p.machineOf[id])).toEqual([null, null, THREE, null, null])
  expect(p.moved).toEqual({
    'collector-4': { from: TWO, to: null },
    'collector-5': { from: TWO, to: null },
    'collector-7': { from: TWO, to: null },
    'collector-8': { from: TWO, to: null },
  })
  // The other seven are where they were.
  const before = placement(three)
  for (const id of [...ids(1, 3), ...ids(9, 12)]) expect(p.machineOf[id]).toBe(before.machineOf[id])
})

test.each([0, 1, 2, 3, 8])(
  'with %s more machines, whatever is saved, the collectors that run on a machine with room stay',
  (more) => {
    const s = withMachines(discovered(), more)
    const names = s.machines.map(({ name }) => name)
    const listeners = listenerSize(s.monitor)
    // What each machine holds beside the listeners, which only the first one runs.
    const holds = s.machines.map((machine, i) =>
      collectorsHeld(machine, i === 0 ? listeners : NO_LISTENERS))
    // Four ways the twelve could have been running: all on the first machine, all on the last, one
    // after the other along the machines, and one after the other the other way.
    const machineFor: Array<(n: number) => string> = [
      () => names[0],
      () => names[names.length - 1],
      (n) => names[n % names.length],
      (n) => names[names.length - 1 - (n % names.length)],
    ]
    for (const savedOn of machineFor) {
      const started = startedWith(s, ids(1, 12).map((_, i) => keyOf(s, i + 1, savedOn(i + 1))))
      const base = placement(started)
      names.forEach((name, away) => {
        const p = placement(upgrading(started, name))
        const mine = base.machines[away].collectorIds
        const runningOn = (machine: string): number =>
          Object.values(p.machineOf).filter((on) => on === machine).length

        // Exactly the collectors the plan gives it moved, in the order of the plan, and the move
        // names the machine each one runs on.
        expect(Object.keys(p.moved)).toEqual(mine)
        for (const [id, { from, to }] of Object.entries(p.moved)) {
          expect(from).toBe(name)
          expect(p.machineOf[id]).toBe(to)
        }
        // They fill the room the other machines have, as far as it goes, and the rest wait.
        const room = holds.reduce((sum, held, j) =>
          j === away ? sum : sum + held - base.machines[j].collectorIds.length, 0)
        expect(Object.values(p.moved).filter(({ to }) => to !== null))
          .toHaveLength(Math.min(room, mine.length))
        // No machine runs more than it holds, and the one away runs none.
        names.forEach((machine, j) => {
          expect(runningOn(machine)).toBeLessThanOrEqual(holds[j])
          if (j === away) expect(runningOn(machine)).toBe(0)
        })
        // A collector saved on a machine that is not away is on it, unless it is full.
        for (const id of mine) {
          const saved = savedOn(numberOf(id))
          if (saved !== name) {
            expect(p.machineOf[id] === saved || runningOn(saved) === holds[names.indexOf(saved)])
              .toBe(true)
          }
        }
        // The other collectors are where the plan put them.
        for (const id of ids(1, 12)) {
          if (!mine.includes(id)) expect(p.machineOf[id]).toBe(base.machineOf[id])
        }
      })
    }
  },
)

test('the placement of a state is worked out once', () => {
  const s = discovered()
  expect(placement(s)).toBe(placement(s))
  // A state with another machine is another state, with a placement of its own.
  expect(placement(addMachine(s))).not.toBe(placement(s))
})

test('a machine that has stopped responding is not available, until it is replaced', () => {
  const three = withMachines(discovered(), 2)
  const names = three.machines.map(({ name }) => name)
  expect(names.map((name) => isMachineFailed(three, name))).toEqual([false, false, false])

  // The failed ones can't run collectors, one or two of them.
  const second = failedAt(three, 'nyc-netagent-02')
  expect(names.map((name) => isMachineFailed(second, name))).toEqual([false, true, false])
  expect(names.map((name) => isMachineAvailable(second, name))).toEqual([true, false, true])
  const both = failedAt(three, 'nyc-netagent-02', 'nyc-netagent-03')
  expect(names.map((name) => isMachineAvailable(both, name))).toEqual([true, false, false])

  // A machine that fails while it upgrades is still unavailable when its upgrade is over. Only
  // leaving `failed`, which is what its replacement does, makes it available again.
  const during = failedAt(upgrading(three, 'nyc-netagent-01'), 'nyc-netagent-01')
  const over = upgraded(during, 'nyc-netagent-01')
  expect(isMachineAvailable(during, 'nyc-netagent-01')).toBe(false)
  expect(isMachineAvailable(over, 'nyc-netagent-01')).toBe(false)
  expect(isMachineAvailable(failedAt(over), 'nyc-netagent-01')).toBe(true)
})

test("a failed machine's collectors move as an upgrading machine's do", () => {
  const three = withMachines(discovered(), 2)
  const failed = placement(failedAt(three, 'nyc-netagent-02'))
  expect(failed).toEqual(placement(upgrading(three, 'nyc-netagent-02')))
  // Collector 4 runs on the third machine, and Collectors 5 to 8 find no room and wait.
  expect(failed.machineOf['collector-4']).toBe('nyc-netagent-03')
  expect(ids(5, 8).map((id) => failed.machineOf[id])).toEqual([null, null, null, null])
  // The machines of the plan are as they were: the failed one is still one that has joined.
  expect(failed.machines).toEqual(placement(three).machines)
})

test.each([0, 1, 2, 3, 8])(
  'with %s more machines, whichever one fails, its collectors go where an upgrade would send them',
  (more) => {
    const s = withMachines(discovered(), more)
    for (const { name } of s.machines) {
      expect(placement(failedAt(s, name))).toEqual(placement(upgrading(s, name)))
    }
  },
)

test('a failed name that is no machine moves nothing', () => {
  // A name left in the save that no joined machine has: the logic ignores it.
  const three = withMachines(discovered(), 2)
  const p = placement(failedAt(three, 'nyc-netagent-07'))
  expect(p.moved).toEqual({})
  expect(p).toEqual(placement(three))
})

test('two failed machines: nothing runs on either, and what finds no room waits', () => {
  // Four machines share the collectors 3 / 3 / 3 / 3. The first is full, so only the fourth has
  // room, for two of the six collectors of the second and the third: Collectors 4 and 5, in the
  // order of the plan. The other four wait.
  const four = withMachines(discovered(), 3)
  const p = placement(failedAt(four, 'nyc-netagent-02', 'nyc-netagent-03'))
  expect(p.moved).toEqual({
    'collector-4': { from: 'nyc-netagent-02', to: 'nyc-netagent-04' },
    'collector-5': { from: 'nyc-netagent-02', to: 'nyc-netagent-04' },
    'collector-6': { from: 'nyc-netagent-02', to: null },
    'collector-7': { from: 'nyc-netagent-03', to: null },
    'collector-8': { from: 'nyc-netagent-03', to: null },
    'collector-9': { from: 'nyc-netagent-03', to: null },
  })
  const running = Object.values(p.machineOf)
  expect(running).not.toContain('nyc-netagent-02')
  expect(running).not.toContain('nyc-netagent-03')
  expect(running.filter((machine) => machine === 'nyc-netagent-04')).toHaveLength(5)
})

test('where the collectors of a machine went: one entry for each, in the order of the plan', () => {
  const three = withMachines(discovered(), 2)
  // Collector 4 runs on the third machine, and Collectors 5 to 8 wait.
  const went = ['nyc-netagent-03', null, null, null, null]
  expect(movedFrom(failedAt(three, 'nyc-netagent-02'), 'nyc-netagent-02')).toEqual(went)
  // It is the same for a machine that is upgrading, because it is the same move.
  expect(movedFrom(upgrading(three, 'nyc-netagent-02'), 'nyc-netagent-02')).toEqual(went)
  // A machine that can run collectors has none that moved, and neither has a name no machine has.
  expect(movedFrom(failedAt(three, 'nyc-netagent-02'), 'nyc-netagent-01')).toEqual([])
  expect(movedFrom(three, 'nyc-netagent-02')).toEqual([])
  expect(movedFrom(failedAt(three, 'nyc-netagent-07'), 'nyc-netagent-07')).toEqual([])
})

// An uncovered failure is a failed machine with at least one collector that no other machine could
// take, so it waits.
test('uncoveredFailures: none while no machine has failed', () => {
  expect(uncoveredFailures(discovered())).toEqual([])
  expect(uncoveredFailures(withMachines(discovered(), 2))).toEqual([])
})

// Four machines share the collectors 3 / 3 / 3 / 3, and the third and the fourth hold five each, so
// the three collectors of the second find room.
test('uncoveredFailures: none for a failure whose collectors all found room', () => {
  const failed = failedAt(withMachines(discovered(), 3), 'nyc-netagent-02')
  expect(movedFrom(failed, 'nyc-netagent-02')).toEqual(Array(3).fill(expect.any(String)))
  expect(uncoveredFailures(failed)).toEqual([])
})

// Three machines hold 3 / 5 / 4: one of the second's five finds room on the third, four wait. A
// machine that upgrades has collectors that wait too, but it has not failed.
test('uncoveredFailures: the name of a failed machine whose collectors wait', () => {
  const three = withMachines(discovered(), 2)
  expect(uncoveredFailures(failedAt(three, 'nyc-netagent-02'))).toEqual(['nyc-netagent-02'])
  expect(movedFrom(upgrading(three, 'nyc-netagent-02'), 'nyc-netagent-02')).toContain(null)
  expect(uncoveredFailures(upgrading(three, 'nyc-netagent-02'))).toEqual([])
})

// Collectors move in the order of the plan, so the first machine's three find room and only two of
// the second's three do: the failure of the first is covered, and the second's is not.
test('uncoveredFailures: a covered failure is left out beside one that is not', () => {
  const four = withMachines(discovered(), 3)
  expect(uncoveredFailures(failedAt(four, 'nyc-netagent-01', 'nyc-netagent-02'))).toEqual([
    'nyc-netagent-02',
  ])
})

// Only the fourth machine has room, for two of the six collectors of the second and the third, so
// both failures are uncovered. They come in the order of `recovery.failed`, whatever order the
// machines joined in.
test('uncoveredFailures: in the order the machines failed', () => {
  const four = withMachines(discovered(), 3)
  expect(uncoveredFailures(failedAt(four, 'nyc-netagent-02', 'nyc-netagent-03'))).toEqual([
    'nyc-netagent-02', 'nyc-netagent-03',
  ])
  expect(uncoveredFailures(failedAt(four, 'nyc-netagent-03', 'nyc-netagent-02'))).toEqual([
    'nyc-netagent-03', 'nyc-netagent-02',
  ])
})

// A failed machine with no collector to send has none that wait, and neither has a name no machine
// has. A narrow scan is one collector on the first machine, and the second is the spare.
test('uncoveredFailures: a failed machine with no collector to move is not among them', () => {
  const narrow = joined(liveOver('10.64.0.0/22'), 2)
  expect(uncoveredFailures(failedAt(narrow, 'nyc-netagent-02'))).toEqual([])
  expect(uncoveredFailures(failedAt(withMachines(discovered(), 2), 'nyc-netagent-07'))).toEqual([])
})

test('addMachine joins the next machine of the demo', () => {
  const first = discovered()
  const second = addMachine(first)
  expect(second.machines).toEqual([
    first.machines[0],
    { name: 'nyc-netagent-02', vcpu: 4, memoryGb: 8, dockerVersion: '26.1', status: 'connected' },
  ])
  expect(addMachine(second).machines[2]).toEqual({
    name: 'nyc-netagent-03', vcpu: 4, memoryGb: 8, dockerVersion: '26.1', status: 'connected',
  })
  // The state it was given keeps its one machine.
  expect(first.machines).toHaveLength(1)
})

test('addMachine does nothing before the first machine has connected', () => {
  const waiting = startSetup(initialState())
  expect(waiting.machines).toEqual([])
  expect(addMachine(waiting)).toBe(waiting)
})

test('addMachine stops at nine machines', () => {
  const eight = withMachines(discovered(), MAX_MACHINES - 2)
  expect(eight.machines).toHaveLength(8)
  const nine = addMachine(eight)
  expect(nine.machines).toHaveLength(9)
  expect(nine.machines[8].name).toBe('nyc-netagent-09')
  expect(addMachine(nine)).toBe(nine)
})
