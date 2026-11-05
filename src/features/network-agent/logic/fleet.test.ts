import { expect, test } from 'vitest'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { failMachine } from './failover'
import { collectorRows, listenerRows, machineRows, pausesListeners } from './fleet'
import { joinReplacement, startReplacement } from './recovery'
import { joined, liveOver, running, settle, upgrading } from './testStates'
import { machineUpgradeStatus, offerUpgrade, upgradeAll, upgradeMachine } from './upgrade'

// The tests of the rows the fleet view shows (step 7), on the presenter's sample: 9,870 devices in
// 12 collectors. Three machines share them 3 / 5 / 4, because the first one also runs the
// listeners and so holds fewer.
const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

test('machine rows: one for each machine, in the order they joined', () => {
  expect(machineRows(running())).toEqual([
    {
      name: ONE, status: 'Online', version: '2.4.0', cpu: 70, memory: 73, disk: 24,
      networkIn: '2.3 MB/s', networkOut: '0.4 MB/s', collectors: 3,
    },
    {
      name: TWO, status: 'Online', version: '2.4.0', cpu: 75, memory: 84, disk: 28,
      networkIn: '3.4 MB/s', networkOut: '0.5 MB/s', collectors: 5,
    },
    {
      name: THREE, status: 'Online', version: '2.4.0', cpu: 60, memory: 68, disk: 26,
      networkIn: '2.6 MB/s', networkOut: '0.4 MB/s', collectors: 4,
    },
  ])
})

// With a listener off the first machine has room for a fourth collector, and the 12 collectors go
// 4 / 4 / 4. Its numbers are then those of its 4 collectors (60% CPU, 68% memory, and 3,152 devices
// at 0.8 kB/s, which is 2.5 MB/s) and of the listener that is still on: flow adds 15 points of
// CPU, 11 of memory and 444 kB/s, and syslog adds 10, 11 and 72 kB/s.
test.each([
  ['neither listener', { flow: false, syslog: false }, 60, 68, '2.5 MB/s'],
  ['syslog only', { flow: false, syslog: true }, 70, 79, '2.6 MB/s'],
  ['flow only', { flow: true, syslog: false }, 75, 79, '3.0 MB/s'],
])('machine rows: the first machine with %s', (_name, monitor, cpu, memory, networkIn) => {
  const [first, second, third] = machineRows(running(3, monitor))
  expect(first).toMatchObject({
    name: ONE, cpu, memory, disk: 26, networkIn, networkOut: '0.4 MB/s', collectors: 4,
  })
  expect([second.collectors, third.collectors]).toEqual([4, 4])
})

test('collector rows: the 12 of the sample, the ranges they take and where they run', () => {
  const rows = collectorRows(running())
  expect(rows.map(({ id }) => id)).toEqual(
    Array.from({ length: 12 }, (_, i) => `collector-${i + 1}`),
  )
  expect(rows.map(({ name }) => name)[11]).toBe('Collector 12')
  expect(rows.map(({ machine }) => machine)).toEqual([
    ...Array(3).fill(ONE), ...Array(5).fill(TWO), ...Array(4).fill(THREE),
  ])
  expect(rows[0]).toEqual({
    id: 'collector-1', name: 'Collector 1', ranges: ['10.10.0.0/21'], devices: 710, machine: ONE,
    status: 'running', successRate: '100.0%', timeouts: 0, responseMs: 18, lastPoll: '12 s ago',
  })
  // Collector 4 takes two ranges, in address order.
  expect(rows[3]).toMatchObject({ ranges: ['10.10.24.0/22', '10.64.60.0/24'], devices: 872 })
})

test('collector rows: all but collector 10 answer every poll in 18 ms, and it does not', () => {
  const rows = collectorRows(running())
  const healthy = rows.filter(({ id }) => id !== 'collector-10')
  expect(healthy).toHaveLength(11)
  for (const row of healthy) {
    expect(row).toMatchObject({
      status: 'running', successRate: '100.0%', timeouts: 0, responseMs: 18,
    })
  }
  // 6 of its 830 devices don't answer: (830 - 6) / 830 is 99.3%.
  expect(rows[9]).toEqual({
    id: 'collector-10', name: 'Collector 10', ranges: ['10.64.20.0/22'], devices: 830,
    machine: THREE, status: 'running', successRate: '99.3%', timeouts: 6, responseMs: 41,
    lastPoll: '25 s ago',
  })
})

// The problem is the store 10.64.21.0/26, whichever collector polls it. With the first half of data
// center 1 never scanned, its range is Collector 9's and not 10's, and so is the problem.
test('collector rows: the problem goes with the store, not with the collector number', () => {
  const rows = collectorRows(settle(joined(liveOver(SAMPLE_TARGETS_TEXT, '10.10.0.0/21'), 3)))
  expect(rows).toHaveLength(11)
  expect(rows[8]).toMatchObject({ id: 'collector-9', ranges: ['10.64.20.0/22'], devices: 830 })
  const failing = rows.filter(({ timeouts }) => timeouts !== 0)
  expect(failing.map(({ id }) => id)).toEqual(['collector-9'])
  expect(rows[8]).toMatchObject({ successRate: '99.3%', timeouts: 6, responseMs: 41 })
  expect(rows[9]).toMatchObject({
    ranges: ['10.64.24.0/22'], successRate: '100.0%', timeouts: 0, responseMs: 18,
  })
})

// A scan of 4 addresses in that store finds 4 devices. A collector can't have 6 devices that don't
// answer out of 4, so all 4 time out and none are left to answer.
test('collector rows: a collector of fewer than 6 devices times out on all of them', () => {
  const rows = collectorRows(settle(joined(liveOver('10.64.21.1-10.64.21.4'), 1)))
  expect(rows).toEqual([{
    id: 'collector-1', name: 'Collector 1', ranges: ['10.64.21.0/26'], devices: 4, machine: ONE,
    status: 'running', successRate: '0.0%', timeouts: 4, responseMs: 41, lastPoll: '12 s ago',
  }])
})

// Where a collector is in the plan, n counting from 1, fixes how long ago it polled last: the
// seconds are 5 + (n x 7) mod 50, so the collectors poll at different moments.
test('collector rows: the last poll is a few seconds ago, differently for each collector', () => {
  expect(collectorRows(running()).map(({ lastPoll }) => lastPoll)).toEqual([
    '12 s ago', '19 s ago', '26 s ago', '33 s ago', '40 s ago', '47 s ago',
    '54 s ago', '11 s ago', '18 s ago', '25 s ago', '32 s ago', '39 s ago',
  ])
})

test('before monitoring starts there is nothing to show', () => {
  // Discovery is over and three machines have joined, but Start monitoring has not been pressed.
  const waiting: NetworkAgentState = {
    ...running(), status: 'setup', golive: { started: false, collectors: {}, baseline: null },
  }
  expect(machineRows(waiting)).toEqual([])
  expect(collectorRows(waiting)).toEqual([])
  expect(listenerRows(waiting)).toEqual([])
})

// One machine holds 3 of the 12 collectors, so the other 9 have no machine and wait for one.
test('a collector that waits for a machine has no numbers', () => {
  const s = running(1)
  expect(collectorRows(s).map(({ status }) => status)).toEqual([
    ...Array(3).fill('running'), ...Array(9).fill('waiting'),
  ])
  expect(collectorRows(s)[3]).toEqual({
    id: 'collector-4', name: 'Collector 4', ranges: ['10.10.24.0/22', '10.64.60.0/24'],
    devices: 872, machine: null, status: 'waiting', successRate: null, timeouts: null,
    responseMs: null, lastPoll: null,
  })
  // The collector with the problem is one of the nine, so it has not been seen failing.
  expect(collectorRows(s)[9]).toMatchObject({
    id: 'collector-10', status: 'waiting', timeouts: null,
  })
  expect(machineRows(s).map(({ name, collectors }) => [name, collectors])).toEqual([[ONE, 3]])
})

// The collectors come up in 3 seconds. Until then they are starting, and have not polled.
test('a collector that is starting has no numbers either', () => {
  const s = joined(liveOver(), 3)
  const rows = collectorRows(s)
  expect(rows).toHaveLength(12)
  for (const row of rows) {
    expect(row).toMatchObject({
      status: 'starting', successRate: null, timeouts: null, responseMs: null, lastPoll: null,
    })
  }
  expect(machineRows(s).map(({ collectors }) => collectors)).toEqual([3, 5, 4])
})

test('listener rows: flow and syslog, each one only if step 2 has it on', () => {
  const flow = { kind: 'flow', label: 'Flow', rate: '4,440 flows/s' }
  const syslog = { kind: 'syslog', label: 'Syslog', rate: '240 messages/s' }
  expect(listenerRows(running())).toEqual([flow, syslog])
  expect(listenerRows(running(3, { flow: false }))).toEqual([syslog])
  expect(listenerRows(running(3, { syslog: false }))).toEqual([flow])
  expect(listenerRows(running(3, { flow: false, syslog: false }))).toEqual([])
  // The extra flow listener runs beside the flow one, and does not get a row of its own.
  expect(listenerRows(running(3, { extraFlowListener: true }))).toEqual([flow, syslog])
})

// Three machines hold 3 / 5 / 4. While the second upgrades, the third has room for one more, so
// Collector 4 runs there, and Collectors 5 to 8 find no room and wait.
test('an upgrading machine runs nothing, and its collectors move to the others or wait', () => {
  const s = upgrading(running(), TWO)
  const [one, two, three] = machineRows(s)
  expect(one).toMatchObject({ name: ONE, status: 'Online', collectors: 3, cpu: 70, memory: 73 })
  expect(two).toEqual({
    name: TWO, status: 'Upgrading to 2.4.1', version: '2.4.0', cpu: 0, memory: 0, disk: 18,
    networkIn: '0.0 MB/s', networkOut: '0.0 MB/s', collectors: 0,
  })
  // Five collectors on 4 vCPU / 8 GB, with 4,184 devices: 3,347 kB/s.
  expect(three).toEqual({
    name: THREE, status: 'Online', version: '2.4.0', cpu: 75, memory: 84, disk: 28,
    networkIn: '3.3 MB/s', networkOut: '0.5 MB/s', collectors: 5,
  })

  const rows = collectorRows(s)
  expect(rows.map(({ machine }) => machine)).toEqual([
    ONE, ONE, ONE, THREE, null, null, null, null, THREE, THREE, THREE, THREE,
  ])
  // Collector 4 starts again on its new machine, and Collectors 5 to 8 have none: no numbers.
  expect(rows.slice(3, 8).map(({ status }) => status)).toEqual([
    'starting', 'waiting', 'waiting', 'waiting', 'waiting',
  ])
  expect(rows.slice(3, 8).map(({ lastPoll }) => lastPoll)).toEqual(Array(5).fill(null))
  expect(rows[0]).toMatchObject({ status: 'running', lastPoll: '12 s ago' })
})

// "Upgrade all" starts the first machine and queues the others. A machine that waits for its turn
// is not being upgraded: it reads "Online" and runs its collectors as before. The second machine is
// full with its own 5, and the third takes in the one collector of the first that finds room.
test('a machine that waits its turn to upgrade reads Online and keeps its collectors', () => {
  const steady = running()
  const s = upgradeAll(offerUpgrade(steady))
  expect([ONE, TWO, THREE].map((name) => machineUpgradeStatus(s, name))).toEqual([
    'upgrading', 'queued', 'queued',
  ])
  const rows = machineRows(s)
  expect(rows.map(({ status }) => status)).toEqual(['Upgrading to 2.4.1', 'Online', 'Online'])
  expect(rows[1]).toEqual(machineRows(steady)[1])
  expect(rows[2]).toMatchObject({ name: THREE, version: '2.4.0', collectors: 5 })

  const on = (state: NetworkAgentState, machine: string) =>
    collectorRows(state).filter((row) => row.machine === machine)
  expect(on(s, TWO)).toEqual(on(steady, TWO))
  expect(on(s, TWO).map(({ status }) => status)).toEqual(Array(5).fill('running'))
})

test('when the upgrade is over the machine runs its collectors again, on the new version', () => {
  const s = settle(upgrading(running(), TWO))
  expect(machineRows(s).map(({ status, version }) => [status, version])).toEqual([
    ['Online', '2.4.0'], ['Online', '2.4.1'], ['Online', '2.4.0'],
  ])
  // The second machine is back with the four collectors that waited. Collector 4 ran on the third
  // machine meanwhile and stays there: the second is one below its five and the third one above its
  // four. So the second machine reads like a machine with four collectors, and the third like one
  // with five (the numbers the second one had before).
  expect(machineRows(s).map(({ collectors }) => collectors)).toEqual([3, 4, 5])
  expect(collectorRows(s).map(({ status }) => status)).toEqual(Array(12).fill('running'))
  expect(machineRows(s)[1]).toMatchObject({ cpu: 60, memory: 68, disk: 26, networkIn: '2.7 MB/s' })
  expect(machineRows(s)[2]).toMatchObject({ cpu: 75, memory: 84, disk: 28, networkIn: '3.3 MB/s' })
})

// The listeners stay on the first machine while it upgrades (the placement does not move them), so
// it still takes their share of CPU and memory: 1.25 vCPU and 2 GB of its 4 and 8. The flow and
// syslog that the devices send to its address stop until it is back, so none of their traffic
// reaches it: it takes in nothing, because it runs no collector either.
test('the first machine keeps the listeners while it upgrades, but their traffic pauses', () => {
  const [one, two, three] = machineRows(upgrading(running(), ONE))
  expect(one).toEqual({
    name: ONE, status: 'Upgrading to 2.4.1', version: '2.4.0', cpu: 25, memory: 23, disk: 18,
    networkIn: '0.0 MB/s', networkOut: '0.0 MB/s', collectors: 0,
  })
  expect([two.collectors, three.collectors]).toEqual([5, 5])
})

// A machine that has stopped responding reports nothing, so its row has no figures (null: a table
// shows a dash, not an idle machine's 0%) and runs no collector. Its collectors go where an upgrade
// would send them: Collector 4 runs on the third machine, and Collectors 5 to 8 find no room and
// wait.
test('an offline machine reports nothing, and its collectors move to the others or wait', () => {
  const s = failMachine(running(), TWO)
  const [one, two, three] = machineRows(s)
  expect(one).toMatchObject({ name: ONE, status: 'Online', collectors: 3, cpu: 70, memory: 73 })
  expect(two).toEqual({
    name: TWO, status: 'Offline', version: '2.4.0', cpu: null, memory: null, disk: null,
    networkIn: null, networkOut: null, collectors: 0,
  })
  expect(three).toEqual({
    name: THREE, status: 'Online', version: '2.4.0', cpu: 75, memory: 84, disk: 28,
    networkIn: '3.3 MB/s', networkOut: '0.5 MB/s', collectors: 5,
  })
  expect(collectorRows(s).map(({ machine }) => machine)).toEqual([
    ONE, ONE, ONE, THREE, null, null, null, null, THREE, THREE, THREE, THREE,
  ])
})

// With a fourth machine the failure is covered: the three collectors of the second find room on
// the third and the fourth, and nothing waits. The machine reads Offline all the same.
test('an offline machine reads Offline whether or not its collectors found room', () => {
  const s = failMachine(running(4), TWO)
  expect(machineRows(s).map(({ name, status, collectors }) => [name, status, collectors])).toEqual([
    [ONE, 'Online', 3], [TWO, 'Offline', 0], [THREE, 'Online', 5], ['nyc-netagent-04', 'Online', 4],
  ])
  expect(collectorRows(s).every(({ machine }) => machine !== null)).toBe(true)
})

// Whether or not its collectors found room, an offline machine has no figures: the CPU, memory,
// disk and network that a table shows are not 0, they are not there.
test('an offline machine has no figures, whether or not its collectors found room', () => {
  for (const s of [failMachine(running(), TWO), failMachine(running(4), TWO)]) {
    expect(machineRows(s)[1]).toMatchObject({
      name: TWO, status: 'Offline', cpu: null, memory: null, disk: null,
      networkIn: null, networkOut: null, collectors: 0,
    })
  }
})

// The listeners run on the first machine and go down with it, so it takes no load and no traffic.
test('the first machine offline has no listener load either', () => {
  const [one, two, three] = machineRows(failMachine(running(), ONE))
  expect(one).toEqual({
    name: ONE, status: 'Offline', version: '2.4.0', cpu: null, memory: null, disk: null,
    networkIn: null, networkOut: null, collectors: 0,
  })
  // Collector 1 finds room on the third machine, which holds five, and Collectors 2 and 3 wait.
  expect([two.collectors, three.collectors]).toEqual([5, 5])
})

// A machine that fails while it upgrades is not upgrading any more as far as its row goes.
test('a machine that fails while it upgrades reads Offline, not Upgrading', () => {
  const s = failMachine(upgrading(running(), TWO), TWO)
  expect(machineRows(s).map(({ status, version }) => [status, version])).toEqual([
    ['Online', '2.4.0'], ['Offline', '2.4.0'], ['Online', '2.4.0'],
  ])
})

const PAUSED_FLOW = { kind: 'flow', label: 'Flow', rate: 'paused' }
const PAUSED_SYSLOG = { kind: 'syslog', label: 'Syslog', rate: 'paused' }

// While the machine that runs the listeners upgrades, nothing arrives at them: each row that step 2
// has on says "paused" where it said how much arrives.
test('listener rows: flow and syslog read paused while the first machine upgrades', () => {
  expect(listenerRows(upgrading(running(), ONE))).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  expect(listenerRows(upgrading(running(3, { syslog: false }), ONE))).toEqual([PAUSED_FLOW])
  expect(listenerRows(upgrading(running(3, { flow: false }), ONE))).toEqual([PAUSED_SYSLOG])
  expect(listenerRows(upgrading(running(3, { flow: false, syslog: false }), ONE))).toEqual([])
  // With one machine, which is the first, it is the same.
  expect(listenerRows(upgrading(running(1), ONE))).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  expect(machineRows(upgrading(running(1), ONE))[0]).toMatchObject({
    status: 'Upgrading to 2.4.1', cpu: 25, memory: 23,
    networkIn: '0.0 MB/s', networkOut: '0.0 MB/s',
  })
})

// The devices send flow and syslog to the first machine's address, so while it is down nothing
// arrives at the listeners, whether or not its collectors found room on the other machines: each
// row that step 2 has on says "paused", as it does during the upgrade.
test('listener rows: flow and syslog read paused while the first machine is offline', () => {
  expect(listenerRows(failMachine(running(), ONE))).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  expect(listenerRows(failMachine(running(4), ONE))).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  expect(listenerRows(failMachine(running(3, { syslog: false }), ONE))).toEqual([PAUSED_FLOW])
  expect(listenerRows(failMachine(running(3, { flow: false }), ONE))).toEqual([PAUSED_SYSLOG])
  expect(listenerRows(failMachine(running(3, { flow: false, syslog: false }), ONE))).toEqual([])
  // With one machine, which is the first, it is the same.
  expect(listenerRows(failMachine(running(1), ONE))).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  // When a new machine takes its place they are back.
  const asked = startReplacement(failMachine(running(4), ONE), ONE)
  expect(listenerRows(asked)).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  expect(listenerRows(joinReplacement(asked))).toEqual(listenerRows(running(4)))
})

test('listener rows: a first machine that fails while it upgrades has them paused still', () => {
  const s = failMachine(upgrading(running(), ONE), ONE)
  expect(machineUpgradeStatus(s, ONE)).toBe('upgrading')
  expect(listenerRows(s)).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
  // And when its upgrade is over it is still down, so they are still paused.
  expect(listenerRows(settle(s))).toEqual([PAUSED_FLOW, PAUSED_SYSLOG])
})

test('the listeners do not pause while another machine is offline', () => {
  const steady = running()
  for (const other of [TWO, THREE]) {
    const [one] = machineRows(failMachine(steady, other))
    expect(listenerRows(failMachine(steady, other))).toEqual(listenerRows(steady))
    expect(one).toMatchObject({ name: ONE, networkIn: '2.3 MB/s' })
  }
})

// One rule says when the listeners pause, and both the rows and the problems ask it: the machine
// that runs them, which is the first, while it is being upgraded or has stopped responding.
test('pausesListeners: only the first machine, while it upgrades or is offline', () => {
  const pausing = (s: NetworkAgentState) =>
    [ONE, TWO, THREE].map((name) => pausesListeners(s, name))
  const steady = running()
  expect(pausing(steady)).toEqual([false, false, false])
  expect(pausing(upgrading(steady, ONE))).toEqual([true, false, false])
  expect(pausing(failMachine(steady, ONE))).toEqual([true, false, false])
  expect(pausing(failMachine(upgrading(steady, ONE), ONE))).toEqual([true, false, false])
  expect(pausing(upgrading(steady, TWO))).toEqual([false, false, false])
  expect(pausing(failMachine(steady, TWO))).toEqual([false, false, false])
  // Nothing to pause with neither listener on, and no machine to pause for a name no machine has.
  const none = running(3, { flow: false, syslog: false })
  expect(pausing(failMachine(none, ONE))).toEqual([false, false, false])
  expect(pausesListeners(failMachine(steady, ONE), 'nyc-netagent-07')).toBe(false)
})

// The first machine is the only one with the listeners, and so the only one whose upgrade pauses
// them. While another machine upgrades, or the first one is waiting its turn behind it, they hear
// everything and the first machine takes in their traffic as before.
test('the listeners do not pause while another machine upgrades or the first one waits', () => {
  const steady = running()
  for (const other of [TWO, THREE]) {
    expect(listenerRows(upgrading(steady, other))).toEqual(listenerRows(steady))
    const [one] = machineRows(upgrading(steady, other))
    expect(one).toMatchObject({ name: ONE, networkIn: '2.3 MB/s' })
  }

  const queued = upgradeMachine(upgrading(steady, TWO), ONE)
  expect(machineUpgradeStatus(queued, ONE)).toBe('queued')
  expect(listenerRows(queued)).toEqual(listenerRows(steady))
  expect(machineRows(queued)[0]).toMatchObject({ status: 'Online', networkIn: '2.3 MB/s' })
})

// When the upgrade of the first machine is over it hears flow and syslog again, and takes in their
// traffic with its collectors. It gets back the two that waited; the third, Collector 1, ran on the
// third machine meanwhile and stays there, so the first reads like a machine with two collectors.
test('the listeners are back when the first machine is done upgrading', () => {
  const over = settle(upgrading(running(), ONE))
  expect(listenerRows(over)).toEqual(listenerRows(running()))
  expect(machineRows(over)[0]).toMatchObject({
    name: ONE, status: 'Online', version: '2.4.1', collectors: 2,
    networkIn: '1.8 MB/s', networkOut: '0.3 MB/s',
  })
})

// A saved machine can have any size. One with no CPU or memory is full as soon as it is asked to
// run anything, and shows a plain number and not NaN.
test('a machine with no CPU or memory shows as full', () => {
  const s = running()
  const empty = { ...s.machines[0], vcpu: 0, memoryGb: 0 }
  const [one] = machineRows({ ...s, machines: [empty, ...s.machines.slice(1)] })
  expect(one).toMatchObject({ name: ONE, collectors: 0, cpu: 80, memory: 90, disk: 18 })
})

// The rows are worked out once for a state, and the same state always gives the same numbers.
test('the rows of a state are worked out once and kept', () => {
  const s = running()
  expect(machineRows(s)).toBe(machineRows(s))
  expect(collectorRows(s)).toBe(collectorRows(s))
  expect(listenerRows(s)).toBe(listenerRows(s))

  const copy = { ...s }
  expect(machineRows(copy)).not.toBe(machineRows(s))
  expect(machineRows(copy)).toEqual(machineRows(s))
  expect(collectorRows(copy)).toEqual(collectorRows(s))
  expect(listenerRows(copy)).toEqual(listenerRows(s))
})
