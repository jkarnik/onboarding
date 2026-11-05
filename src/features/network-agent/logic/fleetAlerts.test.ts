import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { CONTAINER_START_TICKS, advanceContainers, startRoles } from './containers'
import { setMonitorMode } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { addExclusionRule, removeExclusionRule } from './exclusions'
import { failMachine } from './failover'
import { CAPACITY_ALERT_AT, capacityAlerts, deferredReminder, problems } from './fleetAlerts'
import { flowDevices, setInterfaceKept } from './flowSources'
import { addEveryMachine, joinMachine } from './joining'
import { setTargetsText } from './monitor'
import { collectorPlan } from './plan'
import { saveCustomizedProfile } from './profileEditor'
import { setProfilePolling } from './profiles'
import { advance } from './simulation'
import {
  customizedOf, discovered, idsOf, joined, liveOver, named, nameOf, running, sampleReady, savedAs,
  settle, startedFleet, upgrading, withoutRules,
} from './testStates'
import {
  UPGRADE_TICKS, advanceUpgrade, offerUpgrade, upgradeAll, upgradeMachine,
} from './upgrade'

beforeEach(() => localStorage.clear())

// The tests of what the Overview warns about (step 7): the problems, the capacity alerts and the
// reminder of what was left for later. The problems are tested on the presenter's whole fleet,
// started (startedFleet): 23 machines, -01 to -12 polling SNMP (9,870 devices), -13 to -20 taking
// flow, -21 and -22 syslog and -23 the failover machine, and on the same fleet without -23. -10
// polls the store 10.64.21.0/26, where 6 devices don't answer. The capacity alerts are round 1's
// still, and are tested on its sample: 9,870 devices in 12 collectors, which three machines share
// 3 / 5 / 4, because the first one also runs the listeners and so holds fewer.
const [ONE, TWO, THREE, TEN, THIRTEEN, TWENTY_ONE, FAILOVER] = [1, 2, 3, 10, 13, 21, 23].map(nameOf)

// A problem as the Overview lists it, by the kind of issue it is labeled with.
const device = (text: string) => ({ kind: 'device', label: 'Device or network issue', text })
const agent = (text: string) => ({ kind: 'agent', label: 'Agent or machine issue', text })

// The store that does not answer, while the machine that polls it is running.
const STORE_TEXT = "6 devices in 10.64.21.0/26 aren't answering polls."
const STORE = device(STORE_TEXT)

// The line about a machine whose `work` pauses for its own upgrade, with no machine to stand in.
const pausesText = (machine: string, work: string) =>
  `${machine} is upgrading; its ${work} pauses until it's back.`

// The same demo before Start monitoring was pressed.
const notStarted = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, status: 'setup', golive: { started: false, collectors: {}, baseline: null },
})

// The whole fleet, started, built on first use and shared: building it ticks through discovery and
// 22 joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// The plan's 22 machines and no failover machine, joined one by one and started. Shared in the
// same way.
let bare: NetworkAgentState | undefined
function withoutFailover(): NetworkAgentState {
  if (bare === undefined) {
    let fleet = discovered()
    for (let n = 1; n < 22; n++) fleet = joinMachine(fleet)
    bare = settle(startRoles(fleet))
  }
  return bare
}

// `count` ticks of the upgrade alone (advanceUpgrade), so the containers stay as they are.
function tickUpgrade(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceUpgrade(now)
  return now
}

// The sentences of the problems of a state, in the order they are listed.
const textsOf = (s: NetworkAgentState): string[] => problems(s).map(({ text }) => text)

// "Upgrade all", pressed with the new version on offer, and ticked as the ticker does until every
// machine is done. For each machine, in the order they are upgraded, the lists of sentences shown
// while it was upgrading, each different list once. One list means the lines held for the machine's
// whole turn.
function shownWhileUpgradingAll(s: NetworkAgentState): Map<string, string[][]> {
  const shown = new Map<string, string[][]>()
  let now = upgradeAll(offerUpgrade(s))
  for (let i = 0; now.upgrade.current !== null; i++) {
    if (i === 500) throw new Error('the upgrade never ended')
    const lists = shown.get(now.upgrade.current) ?? []
    const texts = textsOf(now)
    if (!lists.some((list) => list.join('\n') === texts.join('\n'))) lists.push(texts)
    shown.set(now.upgrade.current, lists)
    now = advance(now)
  }
  return shown
}

// -10 polls the store, where 6 devices don't answer. That is a device or network issue, said once
// -10's container is running: until it has polled, nothing is known about the store.
test("the store's devices are a device issue once its machine polls", () => {
  expect(problems(up())).toEqual([STORE])

  // Monitoring has just started, and the containers are starting for CONTAINER_START_TICKS ticks.
  let now = startRoles(settle(addEveryMachine(discovered())))
  expect(problems(now)).toEqual([])
  for (let i = 1; i < CONTAINER_START_TICKS; i++) now = advanceContainers(now)
  expect(problems(now)).toEqual([])
  expect(problems(advanceContainers(now))).toEqual([STORE])
})

// The number of devices is what the machine shows timing out. A scan of 4 addresses in that store
// finds 4 devices and all 4 time out, and a scan of 1 address finds 1.
test('the store has as many devices as its machine shows timing out', () => {
  const startedOver = (targets: string): NetworkAgentState => {
    const found = settle(skipDiscovery(startDiscovery(setTargetsText(sampleReady(), targets))))
    return settle(startRoles(settle(addEveryMachine(found))))
  }
  expect(problems(startedOver('10.64.21.1-10.64.21.4'))).toEqual([
    device("4 devices in 10.64.21.0/26 aren't answering polls."),
  ])
  expect(problems(startedOver('10.64.21.1'))).toEqual([
    device("1 device in 10.64.21.0/26 isn't answering polls."),
  ])
})

// Without a failover machine nobody stands in for a machine while it upgrades, so its work pauses
// until it is back: one agent or machine issue for that machine, in the words of its work.
test('an upgrade without a failover machine is an agent issue per paused machine', () => {
  // -01 is the first to upgrade. -10 goes on polling the store, so the store is still listed.
  const all = upgradeAll(offerUpgrade(withoutFailover()))
  expect(problems(all)).toEqual([STORE, agent(pausesText(ONE, 'SNMP polling'))])

  // The words are those of the machine's work: -13 takes flow and -21 syslog. A machine upgrades
  // after the machines that joined before it, which are done, at UPGRADE_TICKS ticks each.
  const turn = (done: number) => problems(tickUpgrade(all, done * UPGRADE_TICKS))
  expect(turn(12)).toEqual([STORE, agent(pausesText(THIRTEEN, 'flow processing'))])
  expect(turn(20)).toEqual([STORE, agent(pausesText(TWENTY_ONE, 'syslog processing'))])

  // -10 polls the store, and while its polling is paused nobody does: the store is not reported.
  expect(turn(9)).toEqual([agent(pausesText(TEN, 'SNMP polling'))])

  // When the roll is over every machine is back, and the store is all that is left.
  expect(turn(22)).toEqual([STORE])
})

// Through the whole roll each machine has its one line for the whole of its turn, and the
// machines that wait for theirs have none: they upgrade one at a time.
test('each paused machine has its own line through the roll', () => {
  const shown = shownWhileUpgradingAll(withoutFailover())
  expect([...shown.keys()]).toEqual(named(1, 22))
  const work = (n: number) =>
    n <= 12 ? 'SNMP polling' : n <= 20 ? 'flow processing' : 'syslog processing'
  named(1, 22).forEach((name, i) => {
    const store = name === TEN ? [] : [STORE_TEXT]
    expect(shown.get(name), name).toEqual([[...store, pausesText(name, work(i + 1))]])
  })
})

// The failover machine takes its own turn first, and then stands in for each machine while it
// upgrades, so every machine's work goes on and none pauses. The store is all that is wrong, at
// every tick of the roll: while -10 upgrades, -23 polls the store for it.
test('with a failover machine standing in, an upgrade is no problem', () => {
  const shown = shownWhileUpgradingAll(up())
  expect([...shown.keys()]).toEqual([FAILOVER, ...named(1, 22)])
  for (const [name, lists] of shown) expect(lists, name).toEqual([[STORE_TEXT]])
})

// The failover machine stands in only while it is free. Once it has taken a failed machine's work
// over the work is its own, and when it is down itself it can do nothing, so in both the work of the
// machine that upgrades pauses again, and its line is back.
test('with the failover machine busy or down, an upgrade pauses the work again', () => {
  const upgradeFirst = (s: NetworkAgentState) => upgradeMachine(offerUpgrade(s), ONE)
  const line = agent(pausesText(ONE, 'SNMP polling'))
  const tookOver = settle(failMachine(up(), TWO))
  const down = failMachine(up(), FAILOVER)
  expect(problems(upgradeFirst(up()))).toEqual([STORE])
  expect(problems(upgradeFirst(tookOver))).toEqual([STORE, line])
  expect(problems(upgradeFirst(down))).toEqual([STORE, line])
})

// Round 1 told of the collectors that wait for a machine, of the collectors of a machine that
// upgrades or is offline, and of the listeners that pause or stop with the first machine. A machine
// runs one container now, and flow and syslog are machines of their own, so none of that is said:
// not for a fleet short of machines, one that upgrades, or one that fails. These are the states of
// round 1's sample, three machines or one, and of the whole fleet.
test('no collector wording', () => {
  const pairs: Array<[string, NetworkAgentState, string[]]> = [
    ['one machine of the sample', running(1), []],
    ['the second of three offline', failMachine(running(), TWO), []],
    ['the third of three upgrading', upgrading(running(), THREE),
      [pausesText(THREE, 'SNMP polling')]],
    ['the first upgrading', upgrading(withoutFailover(), ONE),
      [STORE_TEXT, pausesText(ONE, 'SNMP polling')]],
    ['the first offline', failMachine(withoutFailover(), ONE), [STORE_TEXT]],
    ['the first offline, with a failover machine', failMachine(up(), ONE), [STORE_TEXT]],
  ]
  const wording = /collector|listener|flow and syslog/i
  for (const [what, s, texts] of pairs) {
    expect(textsOf(s), what).toEqual(texts)
    for (const text of textsOf(s)) expect(text, what).not.toMatch(wording)
  }
})

// A machine that has stopped responding is told by the recovery banner (failureBanners), which says
// where its work went or that it waits for a replacement, so it is no problem line: not when a
// failover machine took over, and not when the work waits.
test("a failed machine is the recovery banner's, not a problem line", () => {
  // -02 fails and -23 takes over its SNMP polling. -10 goes on polling the store.
  expect(problems(failMachine(up(), nameOf(2)))).toEqual([STORE])
  // -05 fails with no failover machine, so its work waits for a replacement.
  expect(problems(failMachine(withoutFailover(), nameOf(5)))).toEqual([STORE])

  // -10, which polls the store, fails. -23 takes over its slot and polls once its container runs,
  // which is when the store is known again.
  const taken = failMachine(up(), TEN)
  expect(problems(taken)).toEqual([])
  expect(problems(settle(taken))).toEqual([STORE])
  // With no failover machine nobody polls the store, and its work waits.
  expect(problems(settle(failMachine(withoutFailover(), TEN)))).toEqual([])
})

// A machine that fails while it upgrades is offline and not paused: the banner tells of it, and the
// roll goes by it.
test('a machine that fails while it upgrades has no line', () => {
  const failed = failMachine(upgradeAll(offerUpgrade(withoutFailover())), ONE)
  expect(problems(failed)).toEqual([STORE])
  expect(problems(settle(failed))).toEqual([STORE])
})

test('there are no problems before monitoring has started, whatever the save says', () => {
  const s = notStarted(up())
  expect(problems({ ...s, recovery: { ...s.recovery, failed: [TWO] } })).toEqual([])
  expect(problems(upgrading(notStarted(withoutFailover()), ONE))).toEqual([])
})

// The sample, or the scan given, live on one machine of this size with both listeners off (saved off),
// so that nothing is set aside and the machine holds as many collectors as it has room for.
function onlyMachine(vcpu: number, memoryGb: number, targets?: string): NetworkAgentState {
  const s = joined(savedAs(liveOver(targets), { flow: false, syslog: false }), 1)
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

// The alert of `machine` at `load`% planned load when polling half as often saves no collector: the
// same `needs` are still needed, and the machine stays at about `after`%.
const stillAlertOf = (machine: string, load: number, needs: string, after: number) => ({
  machine,
  text: `${machine} is at ${load}% planned load`,
  effect:
    `Polling half as often would still need ${needs} and leave ${machine} at about ${after}%.`,
})

// The state with every device monitored with Ping only.
const allPing = (s: NetworkAgentState): NetworkAgentState =>
  setMonitorMode(s, foundDevices(s).map(({ id }) => id), 'ping')

// A device on Ping only loads the same whatever its interval, so with every device on it polling
// half as often saves no collector: the sample's 9,870 devices need 2 either way, and a machine of
// 1.5 vCPU and 3 GB is full with them. The effect says "still need", as the notes under the plan
// do, and that the machine stays as full as it is.
test('capacity: when half the polling saves no collector, the effect says "still need"', () => {
  const s = allPing(onlyMachine(1.5, 3))
  expect(collectorPlan(s).collectors).toHaveLength(2)
  expect(collectorPlan(s).whatIf.collectors).toBe(2)
  expect(capacityAlerts(s)).toEqual([{
    machine: ONE,
    text: 'nyc-netagent-01 is at 100% planned load',
    effect:
      'Polling half as often would still need 2 collectors ' +
      'and leave nyc-netagent-01 at about 100%.',
  }])
})

// One store (a /26, with 58 devices) is one collector, and half the polling leaves it one: told in
// the singular.
test('capacity: one collector that half the polling would not save is told in the singular', () => {
  const s = onlyMachine(0.75, 1.5, '10.64.0.0/26')
  expect(collectorPlan(s).collectors).toHaveLength(1)
  expect(collectorPlan(s).whatIf.collectors).toBe(1)
  expect(capacityAlerts(s)).toEqual([stillAlertOf(ONE, 100, '1 collector', 100)])
})

// The alert of `machine` at `load`% planned load when polling half as often would need fewer
// collectors, `needs`, but not relieve this machine: it stays at about `after`%, which is still an
// alert.
const butAlertOf = (machine: string, load: number, needs: string, after: number) => ({
  machine,
  text: `${machine} is at ${load}% planned load`,
  effect: `Polling half as often would need ${needs} but leave ${machine} at about ${after}%.`,
})

// The extra flow listener takes the first machine's last room: it holds 3 collectors beside the
// listeners, and with 3 is full at 100%. Polling half as often needs 6 collectors of the 12, but
// the first machine still holds 3, so it stays at 100%, and the effect does not say it is brought
// down. With a second machine, 5 of the 12 are on it (94%), and the 6 are shared 3 / 3: it would be
// at 56%, which the effect does say.
test('capacity: when half the polling needs fewer collectors but leaves the machine full', () => {
  expect(capacityAlerts(running(1, { extraFlowListener: true }))).toEqual([
    butAlertOf(ONE, 100, '6 collectors', 100),
  ])
  expect(capacityAlerts(running(2, { extraFlowListener: true }))).toEqual([
    butAlertOf(ONE, 100, '6 collectors', 100),
    alertOf(TWO, 94, '6 collectors', 56),
  ])
})

// A machine of 5 vCPU and 10 GB holds 6 collectors, which is exactly 90%: an alert, and the same 6
// collectors are what half the polling needs, so it stays at exactly the alert's 90%, which is not
// relieved. With a little more room the 6 are at 89%, and there is no alert at all.
test('capacity: staying at exactly 90% is not relief, and 89% is no alert', () => {
  expect(capacityAlerts(onlyMachine(5, 10))).toEqual([butAlertOf(ONE, 90, '6 collectors', 90)])
  expect(capacityAlerts(onlyMachine(5.05, 10.1))).toEqual([])
})

// The alert is about the plan's load, and the plan does not change while a machine upgrades.
test('capacity: the alert stays while the machine upgrades', () => {
  expect(capacityAlerts(upgrading(running(), TWO))).toEqual(capacityAlerts(running()))
})

// A machine that has stopped responding is not filling up: it runs nothing, so it has no alert,
// though the plan would make it as full as before. The other machines keep theirs.
test('capacity: a machine that is offline has no alert', () => {
  expect(capacityAlerts(running())).toHaveLength(1)
  expect(capacityAlerts(failMachine(running(), TWO))).toEqual([])
  // Two machines at the limit: the one that is down loses its alert and the other keeps its own.
  const both = running(2, { flow: false, syslog: false })
  expect(capacityAlerts(failMachine(both, ONE))).toEqual([alertOf(TWO, 94, '6 collectors', 56)])
  expect(capacityAlerts(failMachine(both, TWO))).toEqual([alertOf(ONE, 94, '6 collectors', 56)])
  expect(capacityAlerts(failMachine(failMachine(both, ONE), TWO))).toEqual([])
})

test('capacity: a full machine keeps its alert while another machine is offline', () => {
  expect(capacityAlerts(failMachine(running(), THREE))).toEqual(capacityAlerts(running()))
  expect(capacityAlerts(failMachine(running(), THREE))).toHaveLength(1)
})

test('capacity: no alert before monitoring has started, or while no machine has joined', () => {
  expect(capacityAlerts(notStarted(running()))).toEqual([])
  expect(capacityAlerts(liveOver())).toEqual([])
})

const REMINDER =
  'You left Review and customize for later. ' +
  'Your devices are monitored with the defaults until you review them.'

// The same demo with step 4's "Do this later" chosen or not, and without the three exclusion rules the
// sample's fill sets: the reminder is for a customer who has changed nothing that steps 4 and 5 save,
// and a rule is one of those.
const left = (s: NetworkAgentState, deferred: boolean): NetworkAgentState => {
  const ruleless = withoutRules(s)
  return { ...ruleless, review: { ...ruleless.review, deferred } }
}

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

// The reminder says the devices are monitored with the defaults. It is true only while the customer
// has changed nothing that steps 4 and 5 save: an exclusion rule, a choice for a device, a flow
// interface dropped, a profile saved in the editor, an interval set for a profile. Once any is made,
// in setup or while live, the devices are not on the defaults and the reminder goes.
test.each([
  ['an exclusion rule', (s: NetworkAgentState) => addExclusionRule(s, 'mac-vendor', 'Polycom')],
  ['a choice for a device', (s: NetworkAgentState) =>
    setMonitorMode(s, idsOf(foundDevices(s)).slice(0, 2), 'ignored')],
  ['a flow interface dropped', (s: NetworkAgentState) =>
    setInterfaceKept(s, flowDevices(s)[0].interfaces[0].id, false)],
  ['a customized profile', (s: NetworkAgentState) =>
    saveCustomizedProfile(s, 'ruckus-icx', customizedOf(113, 3))],
  ['an interval set for a profile', (s: NetworkAgentState) => setProfilePolling(s, 'ruckus-icx', 30)],
])('the reminder: none once %s has been made', (_what, customize) => {
  const later = left(running(), true)
  expect(deferredReminder(later)).toBe(REMINDER)

  const customized = customize(later)
  expect(customized).not.toBe(later)
  expect(deferredReminder(customized)).toBeNull()
})

// Nothing customized is what the reminder needs, so it comes back when the change is taken back.
test('the reminder: it returns when the only change made is undone', () => {
  const later = left(running(), true)
  const ruled = addExclusionRule(later, 'mac-vendor', 'Polycom')
  const [rule] = ruled.review.rules

  expect(deferredReminder(ruled)).toBeNull()
  expect(deferredReminder(removeExclusionRule(ruled, rule.id))).toBe(REMINDER)
})

// The problems and the alerts of a state are worked out once and kept, as the rows of the machines
// are, so a screen that asks on every render does not work them out again. A copy of a state is
// another state, and gives equal lines. Of three machines the second is upgrading, and it is the
// one problem there is: its SNMP polling pauses.
test('the problems and the capacity alerts of a state are worked out once and kept', () => {
  const s = upgrading(running(), TWO)
  expect(problems(s)).toHaveLength(1)
  expect(capacityAlerts(s)).toHaveLength(1)
  expect(problems(s)).toBe(problems(s))
  expect(capacityAlerts(s)).toBe(capacityAlerts(s))

  const copy = { ...s }
  expect(problems(copy)).not.toBe(problems(s))
  expect(problems(copy)).toEqual(problems(s))
  expect(capacityAlerts(copy)).not.toBe(capacityAlerts(s))
  expect(capacityAlerts(copy)).toEqual(capacityAlerts(s))
})
