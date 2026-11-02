import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { setMonitorMode } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { advanceGoLive, collectorStatuses, startMonitoring } from './golive'
import { connectAgentNow } from './install'
import {
  COLLECTOR_SIZE, MAX_MACHINES, NEW_MACHINE_SIZE, addMachine, collectorsHeld, isMachineAvailable,
  listenerSize, placement,
} from './machines'
import type { Placement } from './machines'
import {
  fillSampleMonitor, setExtraFlowListener, setFlow, setSyslog, setTargetsText,
} from './monitor'
import { collectorPlan } from './plan'
import { startSetup } from './setup'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 9,870 devices are found, in 12 collectors.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The same demo with `more` machines joined beside the ones it has.
function withMachines(s: NetworkAgentState, more: number): NetworkAgentState {
  let joined = s
  for (let i = 0; i < more; i++) joined = addMachine(joined)
  return joined
}

// The ids of collectors `first` to `last`, the way a machine lists what it holds.
const ids = (first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, i) => `collector-${first + i}`)

// Each machine of a placement, whether it has joined, and the collectors it holds.
const holdings = (p: Placement) =>
  p.machines.map(({ name, joined, collectorIds }) => [name, joined, collectorIds])

// No listener on, so nothing is set aside on a machine.
const NO_LISTENERS = { vcpu: 0, memoryGb: 0 }

// The same demo with `name` upgrading now, the one machine that can't run collectors for a while.
const upgrading = (s: NetworkAgentState, name: string): NetworkAgentState => ({
  ...s,
  upgrade: { ...s.upgrade, offered: true, current: name, ticks: 0 },
})

// The same demo with that upgrade over: nobody is upgrading now, and `name` is on the new version.
const upgraded = (s: NetworkAgentState, name: string): NetworkAgentState => ({
  ...s,
  upgrade: { ...s.upgrade, current: null, ticks: 0, done: [...s.upgrade.done, name] },
})

// The devices on these collectors of the plan.
const devicesOn = (s: NetworkAgentState, collectorIds: ReadonlyArray<string>): number =>
  collectorPlan(s).collectors
    .filter(({ id }) => collectorIds.includes(id))
    .reduce((sum, { devices }) => sum + devices, 0)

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

test('a collector that moves starts again on its new machine, and again when it comes back', () => {
  // Three machines, monitoring started and all twelve collectors up.
  const running = advanceGoLive(advanceGoLive(startMonitoring(withMachines(discovered(), 2))))
  const statuses = (s: NetworkAgentState): string[] => Object.values(collectorStatuses(s))
  const all = (status: string, count: number): string[] =>
    Array.from({ length: count }, () => status)
  expect(statuses(running)).toEqual(all('running', 12))

  // The second machine upgrades. Collector 4 starts on the third machine, which takes two ticks to
  // bring it up, and collectors 5 to 8 wait.
  const during = upgrading(running, 'nyc-netagent-02')
  const starting = [...all('running', 3), 'starting', ...all('waiting', 4), ...all('running', 4)]
  expect(statuses(during)).toEqual(starting)
  const one = advanceGoLive(during)
  expect(statuses(one)).toEqual(starting)
  const two = advanceGoLive(one)
  expect(statuses(two)).toEqual([...all('running', 4), ...all('waiting', 4), ...all('running', 4)])

  // The machine is back. Its five collectors start on it again, for two ticks.
  const back = upgraded(two, 'nyc-netagent-02')
  expect(statuses(back))
    .toEqual([...all('running', 3), ...all('starting', 5), ...all('running', 4)])
  expect(statuses(advanceGoLive(back))).toEqual(statuses(back))
  expect(statuses(advanceGoLive(advanceGoLive(back)))).toEqual(all('running', 12))
})

test('the placement of a state is worked out once', () => {
  const s = discovered()
  expect(placement(s)).toBe(placement(s))
  // A state with another machine is another state, with a placement of its own.
  expect(placement(addMachine(s))).not.toBe(placement(s))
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
