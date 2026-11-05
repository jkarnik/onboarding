import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { devicesInRange, setMonitorMode, setPolling } from './devices'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { connectAgentNow } from './install'
import { addMachine, placement } from './machines'
import { fillSampleMonitor, setFlow, setSyslog, setTargetsText } from './monitor'
import { collectorPlan } from './plan'
import {
  FAILOVER_TEXT, FAILOVER_TITLE, FIRST_DATA, STATUS_TEXT, machineLoadText, machineSizeText,
  machineTitle, planHeader, rangeText, sizingNotes, startLabel,
} from './planText'
import { setProfilePolling } from './profiles'
import { startSetup } from './setup'
import { withMachines } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found, 9,870 of them monitored,
// in 12 collectors.
// One machine has joined. A listener answer changed after this counts once it is applied, as step 2's
// button applies it (applyLiveMonitor).
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// A demo that scanned only `range`, with discovery run to the end.
const scanned = (range: string): NetworkAgentState =>
  skipDiscovery(startDiscovery(setTargetsText(sampleReady(), range)))

// The ids of every device found.
const everyDevice = (s: NetworkAgentState): string[] => foundDevices(s).map(({ id }) => id)

// The same demo with every device ignored, so nothing is monitored.
const nothingMonitored = (): NetworkAgentState => {
  const base = discovered()
  return setMonitorMode(base, everyDevice(base), 'ignored')
}

// What each machine's card says it runs, with the listeners as step 2 has them.
const machineTexts = (s: NetworkAgentState): string[] =>
  placement(s).machines.map((m) => machineLoadText(m, s.monitor))

test('the header on the sample with one machine', () => {
  expect(planHeader(discovered())).toBe(
    '9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3 machines',
  )
})

test('the sizing notes on the sample with one machine', () => {
  expect(sizingNotes(discovered())).toEqual([
    'At your current settings, one collector can poll about 1,030 devices.',
    'Each collector is filled to about 85% (up to about 875 devices), leaving room for devices that later discoveries find.',
    'Devices on the same subnet stay together on one collector, and several subnets can share one: Collector 4 polls 10.10.24.0/22 (HQ) and 10.64.60.0/24 (4 stores).',
    "10.10.0.0/20 (data center, 1,420 devices) is too big for one collector, so it's split into 10.10.0.0/21 and 10.10.8.0/21, 710 each.",
    'Doubling the polling interval would let one collector poll about 2,060 devices, so these devices would need 6 collectors instead of 12.',
  ])
})

test('a range says when it is a part of a bigger one', () => {
  const [first, second, alone, shared] = collectorPlan(discovered()).collectors
  expect(rangeText(first.ranges[0])).toBe('10.10.0.0/21 · part 1 of 2: too big for one collector')
  expect(rangeText(second.ranges[0])).toBe('10.10.8.0/21 · part 2 of 2: too big for one collector')
  expect(rangeText(alone.ranges[0])).toBe('10.10.16.0/21')
  expect(shared.ranges.map((range) => rangeText(range))).toEqual(['10.10.24.0/22', '10.64.60.0/24'])
})

test('the words for how far a collector has come', () => {
  expect(STATUS_TEXT).toEqual({
    waiting: 'Waiting for machine', ready: 'Ready', starting: 'Starting', running: 'Running',
  })
  expect(FIRST_DATA).toBe('First data received')
})

test('the failover machine is described in the same words everywhere', () => {
  expect(FAILOVER_TITLE).toBe('Extra machine for failover (recommended)')
  expect(FAILOVER_TEXT).toBe(
    'All machines share the work and take over for each other: if one fails, the others pick up its collectors.',
  )
})

test('machines on the sample with one machine', () => {
  const { machines } = placement(discovered())
  expect(machines.map((m) => machineTitle(m))).toEqual([
    'nyc-netagent-01', 'Machine 2 · needs 4 vCPU / 8 GB', 'Machine 3 · needs 4 vCPU / 8 GB',
  ])
  expect(machines.map((m) => machineSizeText(m))).toEqual(Array(3).fill('4 vCPU / 8 GB'))
  expect(machines.map((m) => machineLoadText(m))).toEqual([
    '3 collectors + flow and syslog listeners', '5 collectors', '4 collectors',
  ])
})

test('machines that have joined are shown by name, and share the work', () => {
  const { machines } = placement(withMachines(discovered(), 3))
  expect(machines.map((m) => machineTitle(m))).toEqual([
    'nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03', 'nyc-netagent-04',
  ])
  expect(machines.map((m) => machineLoadText(m))).toEqual([
    '3 collectors + flow and syslog listeners', '3 collectors', '3 collectors', '3 collectors',
  ])
})

test('a machine of another size says so', () => {
  const base = discovered()
  const big = { ...base, machines: [{ ...base.machines[0], vcpu: 8, memoryGb: 16 }] }
  const { machines } = placement(big)
  expect(machines.map((m) => machineSizeText(m))).toEqual(['8 vCPU / 16 GB', '4 vCPU / 8 GB'])
  expect(machines.map((m) => machineTitle(m))).toEqual([
    'nyc-netagent-01', 'Machine 2 · needs 4 vCPU / 8 GB',
  ])
})

test('one collector, and no collector yet', () => {
  // One block of stores is one collector, which the first machine runs beside the listeners.
  const block = scanned('10.64.0.0/22')
  expect(placement(block).machines.map((m) => machineLoadText(m))).toEqual([
    '1 collector + flow and syslog listeners',
  ])
  // With the listeners off it runs the collector alone, and a second machine, joined for failover,
  // has none yet.
  const off = applyLiveMonitor(setSyslog(setFlow(block, false), false))
  expect(placement(addMachine(off)).machines.map((m) => machineLoadText(m))).toEqual([
    '1 collector', 'No collectors yet',
  ])
})

test('a machine names the listeners that step 2 has on', () => {
  // The first machine runs what step 2 has on, and its card says which: both, flow only or syslog
  // only. One listener takes less of the machine than both do, so it holds a collector more.
  expect(machineTexts(discovered())).toEqual([
    '3 collectors + flow and syslog listeners', '5 collectors', '4 collectors',
  ])
  expect(machineTexts(applyLiveMonitor(setSyslog(discovered(), false)))).toEqual([
    '4 collectors + flow listener', '4 collectors', '4 collectors',
  ])
  expect(machineTexts(applyLiveMonitor(setFlow(discovered(), false)))).toEqual([
    '4 collectors + syslog listener', '4 collectors', '4 collectors',
  ])
  // Without step 2's answers the card says what it said before it was given them: both listeners.
  const [first] = placement(applyLiveMonitor(setSyslog(discovered(), false))).machines
  expect(machineLoadText(first)).toBe('4 collectors + flow and syslog listeners')
})

test('a machine that runs listeners and no collector names the listeners', () => {
  // Nothing is monitored, so the first machine runs only the listeners. With none of them on it
  // has nothing to run, and says so.
  const none = nothingMonitored()
  expect(machineTexts(none)).toEqual(['Flow and syslog listeners'])
  expect(machineTexts(setSyslog(none, false))).toEqual(['Flow listener'])
  expect(machineTexts(setFlow(none, false))).toEqual(['Syslog listener'])
  expect(machineTexts(setSyslog(setFlow(none, false), false))).toEqual(['No collectors yet'])
  expect(machineLoadText(placement(none).machines[0])).toBe('Flow and syslog listeners')
})

test('the start button counts what can start now', () => {
  expect(startLabel(discovered())).toBe('Start monitoring what fits now (2,280 devices)')
  // The second machine takes collectors 4 to 8, so 6,558 devices can start.
  expect(startLabel(withMachines(discovered(), 1))).toBe('Start monitoring what fits now (6,558 devices)')
})

test('singulars', () => {
  // One /26 is one store: 58 devices on one SNMP collector, and the first machine is enough.
  const store = scanned('10.64.0.0/26')
  expect(planHeader(store)).toBe(
    '58 devices · 1 SNMP collector + flow + syslog · needs ~4 vCPU on 1 machine',
  )
  // Polling half as often saves this one collector nothing, so the line does not say "instead of".
  expect(sizingNotes(store)[4]).toBe(
    'Doubling the polling interval would let one collector poll about 2,060 devices, so these devices would still need 1 collector.',
  )
  // One device left to monitor.
  const base = discovered()
  const oneLeft = setMonitorMode(base, everyDevice(base).slice(1), 'ignored')
  expect(planHeader(oneLeft)).toBe(
    '1 device · 1 SNMP collector + flow + syslog · needs ~4 vCPU on 1 machine',
  )
})

test.each([
  [true, true, '9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3 machines'],
  [true, false, '9,870 devices · 12 SNMP collectors + flow · needs ~12 vCPU on 3 machines'],
  [false, true, '9,870 devices · 12 SNMP collectors + syslog · needs ~12 vCPU on 3 machines'],
  [false, false, '9,870 devices · 12 SNMP collectors · needs ~12 vCPU on 3 machines'],
])('the header follows step 2: flow %s, syslog %s', (flow, syslog, header) => {
  expect(planHeader(applyLiveMonitor(setSyslog(setFlow(discovered(), flow), syslog)))).toBe(header)
})

test('listeners off', () => {
  // With no listener on, the first machine runs 5 collectors, and its card names no listeners.
  const off = applyLiveMonitor(setSyslog(setFlow(discovered(), false), false))
  expect(placement(off).machines.map((m) => machineLoadText(m))).toEqual([
    '5 collectors', '4 collectors', '3 collectors',
  ])
})

test('no split', () => {
  // Every device on its own interval of 120 s loads half as much: a collector takes twice the
  // devices, no range is too big, and six collectors on two machines do the work of twelve.
  const base = discovered()
  const slow = setPolling(base, everyDevice(base), 120)
  expect(planHeader(slow)).toBe(
    '9,870 devices · 6 SNMP collectors + flow + syslog · needs ~8 vCPU on 2 machines',
  )
  expect(sizingNotes(slow)).toEqual([
    'At your current settings, one collector can poll about 2,060 devices.',
    'Each collector is filled to about 85% (up to about 1,750 devices), leaving room for devices that later discoveries find.',
    'Devices on the same subnet stay together on one collector, and several subnets can share one: Collector 2 polls 10.10.16.0/21 (data center) and 10.64.0.0/22 (15 stores).',
    'No range is too big for one collector, so none is split.',
    'Doubling the polling interval would let one collector poll about 4,120 devices, so these devices would need 3 collectors instead of 6.',
  ])
})

test('no shared collector', () => {
  // One block of stores is one collector with one range, and nothing is split.
  const notes = sizingNotes(scanned('10.64.0.0/22'))
  expect(notes).toHaveLength(5)
  expect(notes[2]).toBe('Devices on the same subnet stay together on one collector.')
  expect(notes[3]).toBe('No range is too big for one collector, so none is split.')
})

test('the shared collector is the first one whose ranges are whole subnets', () => {
  // The data center polled every 30 s is cut in six, and two of its /23s share Collector 3, which
  // comes before the HQ's collector. Two parts of one split range are a poor example of subnets
  // that share a collector, so the example is the first collector with several whole ranges.
  const base = discovered()
  const dc = setPolling(base, devicesInRange(base, '10.10.0.0/20') ?? [], 30)
  expect(sizingNotes(dc)[2]).toBe(
    'Devices on the same subnet stay together on one collector, and several subnets can share one: Collector 7 polls 10.10.24.0/22 (HQ) and 10.64.60.0/24 (4 stores).',
  )
})

test('with no collector of whole ranges, the first with several ranges is the shared one', () => {
  // The data center and the HQ polled every 30 s are both cut in parts, so no collector has only
  // whole ranges. Collector 2 is the first with several, a part of each.
  const base = discovered()
  const fast = setPolling(
    setPolling(base, devicesInRange(base, '10.10.0.0/20') ?? [], 30),
    devicesInRange(base, '10.10.24.0/22') ?? [],
    30,
  )
  expect(sizingNotes(fast)[2]).toBe(
    'Devices on the same subnet stay together on one collector, and several subnets can share one: Collector 2 polls 10.10.1.0/24 (data center) and 10.10.26.0/23 (HQ).',
  )
})

test('a collector with more than two ranges lists them all', () => {
  // Four blocks of stores monitored with Ping only load next to nothing, so one collector takes all.
  const blocks = scanned('10.64.0.0/20')
  const ping = setMonitorMode(blocks, everyDevice(blocks), 'ping')
  expect(sizingNotes(ping)[2]).toBe(
    'Devices on the same subnet stay together on one collector, and several subnets can share one: Collector 1 polls 10.64.0.0/22 (15 stores), 10.64.4.0/22 (15 stores), 10.64.8.0/22 (15 stores) and 10.64.12.0/22 (15 stores).',
  )
})

test('unequal parts list their counts', () => {
  // The data center's first /21 polled every 30 s is cut into 255, 256 and 199 devices, and the
  // other /21 stays whole with its 710.
  const base = discovered()
  const dc = setPolling(base, devicesInRange(base, '10.10.0.0/21') ?? [], 30)
  expect(sizingNotes(dc)[3]).toBe(
    "10.10.0.0/20 (data center, 1,420 devices) is too big for one collector, so it's split into 10.10.0.0/24 (255), 10.10.1.0/24 (256), 10.10.2.0/23 (199) and 10.10.8.0/21 (710).",
  )
})

test('several splits are a sentence each, in address order', () => {
  // The Poly phones polled every 30 s load twice as much, and nine ranges are too big for a
  // collector: the data center in two equal halves, and eight blocks of stores in unequal /23s.
  const notes = sizingNotes(setProfilePolling(discovered(), 'poly-vvx', 30))
  const splits = [
    ['10.10.0.0/20 (data center, 1,420 devices)', '10.10.0.0/21 and 10.10.8.0/21, 710 each'],
    ['10.64.0.0/22 (15 stores, 868 devices)', '10.64.0.0/23 (464) and 10.64.2.0/23 (404)'],
    ['10.64.4.0/22 (15 stores, 852 devices)', '10.64.4.0/23 (456) and 10.64.6.0/23 (396)'],
    ['10.64.8.0/22 (15 stores, 846 devices)', '10.64.8.0/23 (454) and 10.64.10.0/23 (392)'],
    ['10.64.12.0/22 (15 stores, 840 devices)', '10.64.12.0/23 (448) and 10.64.14.0/23 (392)'],
    ['10.64.16.0/22 (14 stores, 832 devices)', '10.64.16.0/23 (478) and 10.64.18.0/23 (354)'],
    ['10.64.20.0/22 (14 stores, 830 devices)', '10.64.20.0/23 (476) and 10.64.22.0/23 (354)'],
    ['10.64.24.0/22 (14 stores, 826 devices)', '10.64.24.0/23 (472) and 10.64.26.0/23 (354)'],
    ['10.64.28.0/22 (14 stores, 824 devices)', '10.64.28.0/23 (472) and 10.64.30.0/23 (352)'],
  ]
  expect(notes).toHaveLength(5)
  expect(notes[3]).toBe(
    splits
      .map(([range, parts]) => `${range} is too big for one collector, so it's split into ${parts}.`)
      .join(' '),
  )
})

test('a split block of stores is named by all its stores, and each part by its own', () => {
  // The Ruckus ICX switches polled every 30 s load twice as much, so 10.64.0.0/22 is cut in two
  // /23s. Collector 5 takes the first (eight of the block's 15 stores) and the 4 stores of
  // 10.64.60.0/24. A /23 holds at most eight stores, so it cannot be said to hold 15.
  const notes = sizingNotes(setProfilePolling(discovered(), 'ruckus-icx', 30))
  expect(notes[2]).toBe(
    'Devices on the same subnet stay together on one collector, and several subnets can share one: Collector 5 polls 10.64.0.0/23 (8 stores) and 10.64.60.0/24 (4 stores).',
  )
  // The sentence about the split still says what the whole block holds.
  expect(notes[3]).toContain(
    "10.64.0.0/22 (15 stores, 868 devices) is too big for one collector, so it's split into 10.64.0.0/23 (464) and 10.64.2.0/23 (404).",
  )
})

test('step 4 re-sizes the words', () => {
  // The Poly phones polled every 30 s load twice as much: a collector takes fewer devices, and the
  // plan grows to 21 collectors on 5 machines. The phones load more than the other devices, so what
  // a collector can poll is an average now, and the fill gives no count of devices.
  const fast = setProfilePolling(discovered(), 'poly-vvx', 30)
  expect(planHeader(fast)).toBe(
    '9,870 devices · 21 SNMP collectors + flow + syslog · needs ~20 vCPU on 5 machines',
  )
  const notes = sizingNotes(fast)
  expect(notes[0]).toBe('At your current settings, one collector can poll about 680 devices on average.')
  expect(notes[1]).toBe(
    'Each collector is filled to about 85%, leaving room for devices that later discoveries find.',
  )
  expect(notes[4]).toBe(
    'Doubling the polling interval would let one collector poll about 1,360 devices, so these devices would need 11 collectors instead of 21.',
  )
})

test('when devices load a collector differently, what it can poll is an average', () => {
  // The Poly phones polled every 300 s load a fifth of what the other devices do. One collector can
  // poll about 1,740 devices on average, but a collector of phones polls more than the 1,478 that
  // "up to about" would have promised, so the fill gives no count of devices.
  const phones = setProfilePolling(discovered(), 'poly-vvx', 300)
  const notes = sizingNotes(phones)
  expect(notes[0]).toBe('At your current settings, one collector can poll about 1,740 devices on average.')
  expect(notes[1]).toBe(
    'Each collector is filled to about 85%, leaving room for devices that later discoveries find.',
  )
  const fullest = Math.max(...collectorPlan(phones).collectors.map(({ devices }) => devices))
  expect(fullest).toBeGreaterThan(1478)
})

test('when doubling the interval saves nothing, the line says the devices still need the same', () => {
  // A device on Ping only loads a flat 0.1 whatever its interval, so with every device on Ping only
  // polling half as often changes nothing: 2 collectors still, and one collector takes the same
  // 10,300 devices. Every device loads the same, so the first two notes keep their counts.
  const base = discovered()
  const notes = sizingNotes(setMonitorMode(base, everyDevice(base), 'ping'))
  expect(notes[0]).toBe('At your current settings, one collector can poll about 10,300 devices.')
  expect(notes[1]).toBe(
    'Each collector is filled to about 85% (up to about 8,750 devices), leaving room for devices that later discoveries find.',
  )
  expect(notes[4]).toBe(
    'Doubling the polling interval would let one collector poll about 10,300 devices, so these devices would still need 2 collectors.',
  )
})

test('everything fits', () => {
  // Two machines more, three in all: every collector has one, so the whole plan can start. The
  // machine for failover adds nothing to start, and the header still counts the machines needed.
  const three = withMachines(discovered(), 2)
  expect(startLabel(three)).toBe('Start monitoring (9,870 devices)')
  expect(startLabel(withMachines(discovered(), 3))).toBe('Start monitoring (9,870 devices)')
  expect(planHeader(three)).toBe(planHeader(discovered()))
  expect(planHeader(withMachines(discovered(), 3))).toBe(planHeader(discovered()))
})

test('nothing monitored', () => {
  // Every device ignored: no collector, but the listeners still need the first machine.
  const none = nothingMonitored()
  expect(planHeader(none)).toBe(
    '0 devices · 0 SNMP collectors + flow + syslog · needs ~4 vCPU on 1 machine',
  )
  // There is no collector for polling half as often to save, so that line is left out: four notes.
  expect(sizingNotes(none)).toEqual([
    'At your current settings, one collector can poll about 1,030 devices.',
    'Each collector is filled to about 85% (up to about 875 devices), leaving room for devices that later discoveries find.',
    'Devices on the same subnet stay together on one collector.',
    'No range is too big for one collector, so none is split.',
  ])
  expect(startLabel(none)).toBe('Start monitoring (0 devices)')
})
