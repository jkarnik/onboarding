import { expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { CAPACITY_ALERT_AT, capacityAlerts, deferredReminder, problems } from './fleetAlerts'
import { joined, liveOver, running, settle } from './testStates'
import { offerUpgrade, upgradeMachine } from './upgrade'

// The tests of what the Overview warns about (step 7): the problems, the capacity alerts and the
// reminder of what was left for later, on the presenter's sample: 9,870 devices in 12 collectors.
// Three machines share them 3 / 5 / 4, because the first one also runs the listeners and so holds
// fewer. Collector 10 polls the store 10.64.21.0/26, where 6 devices don't answer.
const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

// A problem as the Overview lists it, by the kind of issue it is labeled with.
const device = (text: string) => ({ kind: 'device', label: 'Device or network issue', text })
const agent = (text: string) => ({ kind: 'agent', label: 'Agent or machine issue', text })

// The store that does not answer, while the collector that polls it is running.
const STORE = device("6 devices in 10.64.21.0/26 aren't answering polls.")

// The same demo with the new version offered, and `name` queued: nobody else is upgrading, so it
// starts at once.
const upgrading = (s: NetworkAgentState, name: string): NetworkAgentState =>
  upgradeMachine(offerUpgrade(s), name)

// The same demo before Start monitoring was pressed.
const notStarted = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, status: 'setup', golive: { started: false, collectors: {}, baseline: null },
})

test('problems: the sample on three machines has one, the store that does not answer', () => {
  expect(problems(running())).toEqual([STORE])
})

// One machine holds 3 of the 12 collectors, so 9 wait. Collector 10, which polls the store, is one
// of them. It has not polled, so nothing is known about the store yet.
test('problems: collectors that wait for a machine, and a store nobody has polled yet', () => {
  expect(problems(running(1))).toEqual([agent('9 collectors are waiting for a machine.')])
})

// While the second machine of three upgrades, Collector 4 runs on the third and Collectors 5 to 8
// find no room and wait. Collector 10 stays where it was, running, so the store still shows.
test('problems: an upgrading machine, and the collectors that find no room on the others', () => {
  expect(problems(upgrading(running(), TWO))).toEqual([
    STORE,
    agent('4 collectors are waiting for a machine.'),
    agent('nyc-netagent-02 is upgrading; its collectors run on other machines.'),
  ])
})

// With a fourth machine the three collectors of the second find room, and nothing waits.
test('problems: an upgrade with room on the other machines leaves nothing waiting', () => {
  expect(problems(upgrading(running(4), TWO))).toEqual([
    STORE,
    agent('nyc-netagent-02 is upgrading; its collectors run on other machines.'),
  ])
})

// Collector 10 is on the third machine. While that one upgrades, the collector has no room on the
// other two and waits, so it has not polled and the store is not reported.
test('problems: the store is not reported while its collector is not running', () => {
  expect(problems(upgrading(running(), THREE))).toEqual([
    agent('4 collectors are waiting for a machine.'),
    agent('nyc-netagent-03 is upgrading; its collectors run on other machines.'),
  ])
})

test('problems: when the upgrade is over the machine is back and only the store is left', () => {
  expect(problems(settle(upgrading(running(), TWO)))).toEqual([STORE])
})

// A collector that is starting has not polled yet, and none of them waits for a machine.
test('problems: none while the collectors are still coming up', () => {
  expect(problems(joined(liveOver(), 3))).toEqual([])
})

// Without a machine the 9 would wait, but nothing is started yet, so nothing is wrong.
test('problems: none before monitoring has started', () => {
  expect(problems(notStarted(joined(liveOver(), 1)))).toEqual([])
})

// The collector that has to run on a machine that is upgrading, and has no other that has room,
// is the only collector there is: it waits, and one collector is told in the singular.
test('problems: one collector waiting is told in the singular', () => {
  const sole = settle(joined(liveOver('10.64.21.1-10.64.21.4'), 1))
  expect(problems(upgrading(sole, ONE))).toEqual([
    agent('1 collector is waiting for a machine.'),
    agent('nyc-netagent-01 is upgrading; its collectors run on other machines.'),
  ])
})

// The number of devices is what the collector shows timing out. A scan of 4 addresses in that
// store finds 4 devices and all 4 time out, and a scan of 1 address finds 1.
test('problems: the store has as many devices as the collector shows timing out', () => {
  const four = settle(joined(liveOver('10.64.21.1-10.64.21.4'), 1))
  expect(problems(four)).toEqual([device("4 devices in 10.64.21.0/26 aren't answering polls.")])
  const one = settle(joined(liveOver('10.64.21.1'), 1))
  expect(problems(one)).toEqual([device("1 device in 10.64.21.0/26 isn't answering polls.")])
})

// The sample, or the scan given, live on one machine of this size with both listeners off, so that
// nothing is set aside and the machine holds as many collectors as it has room for.
function onlyMachine(vcpu: number, memoryGb: number, targets?: string): NetworkAgentState {
  const live = liveOver(targets)
  const s = joined({ ...live, monitor: { ...live.monitor, flow: false, syslog: false } }, 1)
  return { ...s, machines: [{ ...s.machines[0], vcpu, memoryGb }] }
}

// The alert of `machine`, which is at `load`% planned load, where polling half as often would need
// `needs` ("6 collectors") and bring the machine to about `after`%.
const alertOf = (machine: string, load: number, needs: string, after: number) => ({
  machine,
  text: `${machine} is at ${load}% planned load`,
  effect: `Polling half as often would need ${needs} and bring ${machine} to about ${after}%.`,
})

test('capacity: of three machines the second is at 94%, and half the polling makes it 38%', () => {
  expect(capacityAlerts(running())).toEqual([{
    machine: TWO,
    text: 'nyc-netagent-02 is at 94% planned load',
    effect: 'Polling half as often would need 6 collectors and bring nyc-netagent-02 to about 38%.',
  }])
})

// A fourth machine shares the 12 collectors 3 / 3 / 3 / 3, and the first, with the listeners, is
// the fullest at 88%.
test('capacity: with a fourth machine there is no alert', () => {
  expect(capacityAlerts(running(4))).toEqual([])
})

test('capacity: the alert is from 90% planned load', () => {
  expect(CAPACITY_ALERT_AT).toBe(90)
})

// 12 collectors take 9 vCPU and 18 GB. Of a machine with 10 and 20 that is exactly 90%, which is
// enough for an alert. With a little more room it is 89%, which is not.
test('capacity: 90% is enough for an alert and 89% is not', () => {
  expect(capacityAlerts(onlyMachine(10, 20))).toEqual([alertOf(ONE, 90, '6 collectors', 45)])
  expect(capacityAlerts(onlyMachine(10.1, 20.2))).toEqual([])
})

// Two machines of 4 vCPU hold 5 collectors each when no listener takes a share, so both are at
// 94%, and the other 2 wait for the third machine. Polling half as often needs 6 collectors, which
// the two machines share 3 / 3: each of them would be at 56%.
test('capacity: every machine at the limit has an alert, in the order the machines joined', () => {
  expect(capacityAlerts(running(2, { flow: false, syslog: false }))).toEqual([
    alertOf(ONE, 94, '6 collectors', 56),
    alertOf(TWO, 94, '6 collectors', 56),
  ])
})

// The plan's second machine is at 94% too, but only a machine that has joined has an alert.
test('capacity: a machine that has not joined yet has no alert', () => {
  expect(capacityAlerts(running(1))).toEqual([])
})

// The effect is worked out over the machines that have joined. With two of them the second holds
// 5 of the 12 collectors (94%), and the 6 that polling less often needs are shared 3 / 3 (56%).
test('capacity: the effect is worked out over the machines that have joined', () => {
  expect(capacityAlerts(running(2))).toEqual([alertOf(TWO, 94, '6 collectors', 56)])
})

// How many collectors polling less often needs is the plan's, whatever the scan is. A scan of the
// 10.64 range has 9 collectors, and 5 at half the polling: on a machine that has room for exactly
// 9 that is 100%, and 5 are 56%. A scan of 1,420 devices has 2 collectors and then 1, which is told
// in the singular.
test.each([
  ['10.64.0.0/16', 6.75, 13.5, '5 collectors', 56],
  ['10.10.0.0/20', 1.5, 3, '1 collector', 50],
])('capacity: the effect follows the plan of %s', (targets, vcpu, memoryGb, needs, after) => {
  expect(capacityAlerts(onlyMachine(vcpu, memoryGb, targets))).toEqual([
    alertOf(ONE, 100, needs, after),
  ])
})

// The alert is about the plan's load, and the plan does not change while a machine upgrades.
test('capacity: the alert stays while the machine upgrades', () => {
  expect(capacityAlerts(upgrading(running(), TWO))).toEqual(capacityAlerts(running()))
})

test('capacity: no alert before monitoring has started, or while no machine has joined', () => {
  expect(capacityAlerts(notStarted(running()))).toEqual([])
  expect(capacityAlerts(liveOver())).toEqual([])
})

const REMINDER =
  'You left Review and customize for later. ' +
  'Your devices are monitored with the defaults until you review them.'

// The same demo with step 4's "Do this later" chosen or not.
const left = (s: NetworkAgentState, deferred: boolean): NetworkAgentState => ({
  ...s, review: { ...s.review, deferred },
})

test('the reminder: Review and customize was left for later and monitoring has started', () => {
  expect(deferredReminder(left(running(), true))).toBe(REMINDER)
})

test('the reminder: none when the review was not left for later', () => {
  expect(deferredReminder(left(running(), false))).toBeNull()
})

test('the reminder: none before monitoring has started', () => {
  expect(deferredReminder(notStarted(left(running(), true)))).toBeNull()
  expect(deferredReminder(notStarted(left(running(), false)))).toBeNull()
})
