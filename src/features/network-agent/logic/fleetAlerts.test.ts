import { expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { setMonitorMode } from './devices'
import { foundDevices } from './discovery'
import { addExclusionRule, removeExclusionRule } from './exclusions'
import { listenerRows } from './fleet'
import { CAPACITY_ALERT_AT, capacityAlerts, deferredReminder, problems } from './fleetAlerts'
import { flowDevices, setInterfaceKept } from './flowSources'
import { collectorPlan } from './plan'
import { saveCustomizedProfile } from './profileEditor'
import { setProfilePolling } from './profiles'
import { failMachine } from './recovery'
import { advance } from './simulation'
import {
  customizedOf, idsOf, joined, liveOver, running, savedAs, settle, upgrading, withoutRules,
} from './testStates'
import { offerUpgrade, upgradeAll } from './upgrade'

// The tests of what the Overview warns about (step 7): the problems, the capacity alerts and the
// reminder of what was left for later, on the presenter's sample: 9,870 devices in 12 collectors.
// Three machines share them 3 / 5 / 4, because the first one also runs the listeners and so holds
// fewer. Collector 10 polls the store 10.64.21.0/26, where 6 devices don't answer.
const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)

// A problem as the Overview lists it, by the kind of issue it is labeled with.
const device = (text: string) => ({ kind: 'device', label: 'Device or network issue', text })
const agent = (text: string) => ({ kind: 'agent', label: 'Agent or machine issue', text })

// The store that does not answer, while the collector that polls it is running.
const STORE = device("6 devices in 10.64.21.0/26 aren't answering polls.")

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
// find no room and wait: one of its 5 collectors runs elsewhere, and the line says so. Collector 10
// stays where it was, running, so the store still shows.
test('problems: an upgrading machine, and the collectors that find no room on the others', () => {
  expect(problems(upgrading(running(), TWO))).toEqual([
    STORE,
    agent('4 collectors are waiting for a machine.'),
    agent(
      'nyc-netagent-02 is upgrading; 1 of its 5 collectors runs on another machine, the rest wait.',
    ),
  ])
})

// With a fourth machine the three collectors of the second find room, and nothing waits.
test('problems: an upgrade with room on the other machines leaves nothing waiting', () => {
  expect(problems(upgrading(running(4), TWO))).toEqual([
    STORE,
    agent('nyc-netagent-02 is upgrading; its collectors run on other machines meanwhile.'),
  ])
})

// Collector 10 is on the third machine. While that one upgrades, the collector has no room on the
// other two and waits, so it has not polled and the store is not reported. None of the machine's
// four collectors finds room, and the line says they wait.
test('problems: the store is not reported while its collector is not running', () => {
  expect(problems(upgrading(running(), THREE))).toEqual([
    agent('4 collectors are waiting for a machine.'),
    agent("nyc-netagent-03 is upgrading; its collectors wait until it's back."),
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
// is the only collector there is: it waits, and one collector is told in the singular, in the line
// about the machine as well as in the one about the collectors that wait. This is the machine with
// the listeners, so flow and syslog pause too.
test('problems: one collector waiting is told in the singular', () => {
  const sole = settle(joined(liveOver('10.64.21.1-10.64.21.4'), 1))
  expect(problems(upgrading(sole, ONE))).toEqual([
    agent('1 collector is waiting for a machine.'),
    agent("nyc-netagent-01 is upgrading; its collector waits until it's back."),
    agent('Flow and syslog pause while nyc-netagent-01 upgrades.'),
  ])
})

// The same single collector with a second machine to take it: it runs there until the first is back,
// and the line about the machine is in the singular here too. Nothing waits, so there is no line
// about collectors that wait.
test('problems: one collector that runs on another machine is told in the singular', () => {
  const sole = settle(joined(liveOver('10.64.21.1-10.64.21.4'), 2))
  expect(problems(upgrading(sole, ONE))).toEqual([
    agent('nyc-netagent-01 is upgrading; its collector runs on another machine meanwhile.'),
    agent('Flow and syslog pause while nyc-netagent-01 upgrades.'),
  ])
})

// While the second machine of three is offline, Collector 4 runs on the third and Collectors 5 to 8
// find no room. They are told on the machine's own line, once, and not again as collectors that
// wait for a machine. Collector 10 stays where it was, running, so the store still shows.
test('problems: an offline machine, and the collectors that find no room on the others', () => {
  expect(problems(failMachine(running(), TWO))).toEqual([
    STORE,
    agent('nyc-netagent-02 is offline; 4 collectors are waiting.'),
  ])
})

// With a fourth machine the three collectors of the second find room, and nothing waits, so the
// machine has no line of its own: the failure is covered, and the banner says so.
test('problems: an offline machine whose collectors found room has no line', () => {
  expect(problems(failMachine(running(4), TWO))).toEqual([STORE])
})

// Two machines hold 3 and 5, and the other 4 collectors wait for a third. When the second is
// offline its 5 find no room. The 4 that wait for a machine that has not joined are told as before.
test('problems: collectors that wait for another reason are told on their own line', () => {
  expect(problems(failMachine(running(2), TWO))).toEqual([
    agent('4 collectors are waiting for a machine.'),
    agent('nyc-netagent-02 is offline; 5 collectors are waiting.'),
  ])
})

// With the second and then the third of four machines offline, only the fourth has room, for two
// of their six: Collectors 4 and 5. The second has one collector left to wait, and the third three.
test('problems: two offline machines, each with the number of its own that wait', () => {
  expect(problems(failMachine(failMachine(running(4), TWO), THREE))).toEqual([
    STORE,
    agent('nyc-netagent-02 is offline; 1 collector is waiting.'),
    agent('nyc-netagent-03 is offline; 3 collectors are waiting.'),
  ])
})

// The lines of the machines come in the order the machines joined, whether one is upgrading or
// offline. The first machine upgrades and the third is offline, and the second, which holds five,
// has no room for any of the seven collectors, so they wait: four on the offline machine's line,
// and the three of the upgrading machine on the line for collectors that wait for a machine. The
// upgrading machine's line says they wait, and as it runs the listeners, flow and syslog pause.
// Collector 10 was on the offline machine, so the store is not reported.
test('problems: an upgrading machine and an offline one, in the order they joined', () => {
  expect(problems(upgrading(failMachine(running(), THREE), ONE))).toEqual([
    agent('3 collectors are waiting for a machine.'),
    agent("nyc-netagent-01 is upgrading; its collectors wait until it's back."),
    agent('Flow and syslog pause while nyc-netagent-01 upgrades.'),
    agent('nyc-netagent-03 is offline; 4 collectors are waiting.'),
  ])
})

// A machine that fails while it upgrades is offline, and is not upgrading as far as the line goes.
test('problems: a machine that fails while it upgrades has the offline line only', () => {
  expect(problems(failMachine(upgrading(running(), TWO), TWO))).toEqual([
    STORE,
    agent('nyc-netagent-02 is offline; 4 collectors are waiting.'),
  ])
})

test('problems: none before monitoring has started, whatever the save says', () => {
  const s = notStarted(running())
  expect(problems({ ...s, recovery: { ...s.recovery, failed: [TWO] } })).toEqual([])
})

// The texts of the agent and machine issues, which are the ones about the agent's own machines.
const agentTexts = (s: NetworkAgentState): string[] =>
  problems(s).filter(({ kind }) => kind === 'agent').map(({ text }) => text)

// "Upgrade all", pressed with the new version on offer, and ticked until every machine is done. For
// each machine, in the order they are upgraded, the lists of agent and machine issues that were
// shown while it was upgrading, each different list once. One list means the lines held for the
// machine's whole turn.
function shownWhileUpgradingAll(s: NetworkAgentState): Map<string, string[][]> {
  const shown = new Map<string, string[][]>()
  let now = upgradeAll(offerUpgrade(s))
  for (let i = 0; now.upgrade.current !== null; i++) {
    if (i === 500) throw new Error('the upgrade never ended')
    const lists = shown.get(now.upgrade.current) ?? []
    const texts = agentTexts(now)
    if (!lists.some((list) => list.join('\n') === texts.join('\n'))) lists.push(texts)
    shown.set(now.upgrade.current, lists)
    now = advance(now)
  }
  return shown
}

// "Upgrade all" on three machines has a different story at each step, and the line of the machine
// being upgraded says which. The first machine has 3 collectors: one finds room on the third
// machine and two wait. It runs the listeners, so flow and syslog pause with it. One tick later the
// collector that found room is saved on the third machine, and from then on the plan gives it to
// that machine, which runs five against its four while the first machine is one below its three,
// both within one. So the second list is the line once the moved collector counts as the other
// machine's: all of the first machine's collectors wait.
test('problems: Upgrade all on three machines, step 1: one of three collectors finds room', () => {
  expect(shownWhileUpgradingAll(running()).get(ONE)).toEqual([
    [
      '2 collectors are waiting for a machine.',
      'nyc-netagent-01 is upgrading; 1 of its 3 collectors runs on another machine, the rest wait.',
      'Flow and syslog pause while nyc-netagent-01 upgrades.',
    ],
    [
      '2 collectors are waiting for a machine.',
      "nyc-netagent-01 is upgrading; its collectors wait until it's back.",
      'Flow and syslog pause while nyc-netagent-01 upgrades.',
    ],
  ])
})

// Step 2: the second machine has 5 collectors. The first machine is back with two of its three, so
// it has room for one, and the third is full: that is the one place, and then the same change of
// line as in step 1 once the collector that found room is saved there.
test('problems: Upgrade all on three machines, step 2: one of five collectors finds room', () => {
  expect(shownWhileUpgradingAll(running()).get(TWO)).toEqual([
    [
      '4 collectors are waiting for a machine.',
      'nyc-netagent-02 is upgrading; 1 of its 5 collectors runs on another machine, the rest wait.',
    ],
    [
      '4 collectors are waiting for a machine.',
      "nyc-netagent-02 is upgrading; its collectors wait until it's back.",
    ],
  ])
})

// Step 3: the third machine runs 5, its 4 and the first machine's Collector 1. The first machine is
// full again and the second has room for one, so one of the five finds room there, and then the
// line changes as before. The other four wait.
test('problems: Upgrade all on three machines, step 3: one of five collectors finds room', () => {
  expect(shownWhileUpgradingAll(running()).get(THREE)).toEqual([
    [
      '4 collectors are waiting for a machine.',
      'nyc-netagent-03 is upgrading; 1 of its 5 collectors runs on another machine, the rest wait.',
    ],
    [
      '4 collectors are waiting for a machine.',
      "nyc-netagent-03 is upgrading; its collectors wait until it's back.",
    ],
  ])
})

// The line of a machine whose collectors all run on other machines meanwhile.
const allMoved = (machine: string) =>
  `${machine} is upgrading; its collectors run on other machines meanwhile.`

// With a fourth machine (3 / 3 / 3 / 3) the others have room for every collector of the machine
// that upgrades, at each of the four steps, so nothing waits. Only the first machine runs the
// listeners, so only its step has the line about them.
test('problems: Upgrade all on four machines, the collectors of each machine all find room', () => {
  const shown = shownWhileUpgradingAll(running(4))
  expect([...shown.keys()]).toEqual([ONE, TWO, THREE, FOUR])
  expect(shown.get(ONE)).toEqual([[
    allMoved(ONE),
    'Flow and syslog pause while nyc-netagent-01 upgrades.',
  ]])
  for (const name of [TWO, THREE, FOUR]) expect(shown.get(name)).toEqual([[allMoved(name)]])
})

// The third machine is a little larger and holds 6 collectors, 2 more than the 4 the plan gives it.
// While the second machine upgrades, 2 of its 5 collectors find room there and the other 3 wait.
test('problems: some of the collectors find room, and the line says how many', () => {
  const first = joined(liveOver(), 3)
  const roomy = settle({
    ...first,
    machines: first.machines.map((m, i) => (i === 2 ? { ...m, vcpu: 4.5, memoryGb: 9 } : m)),
  })
  expect(agentTexts(upgrading(roomy, TWO))).toEqual([
    '3 collectors are waiting for a machine.',
    'nyc-netagent-02 is upgrading; 2 of its 5 collectors run on other machines, the rest wait.',
  ])
})

// A machine the plan gives no collector has nothing to move or to wait, so the line only says that
// it is upgrading. Two machines share the one collector of a small scan, and it is on the first.
test('problems: an upgrading machine with no collectors is only said to be upgrading', () => {
  const small = settle(joined(liveOver('10.64.21.1-10.64.21.4'), 2))
  expect(agentTexts(upgrading(small, TWO))).toEqual(['nyc-netagent-02 is upgrading.'])
})

// The listeners run on the first machine, so while it upgrades, the ones step 2 turned on stop
// taking in what the senders send, and the line names them. The extra flow listener runs beside the
// flow one: it adds no line, and it is never on without flow. Four machines have room for the
// first machine's collectors, so nothing else is said.
test.each([
  ['flow and syslog', {}, 'Flow and syslog pause'],
  ['flow only', { syslog: false }, 'Flow pauses'],
  ['syslog only', { flow: false }, 'Syslog pauses'],
  ['flow and extra flow', { syslog: false, extraFlowListener: true }, 'Flow pauses'],
  ['syslog and extra flow without flow', { flow: false, extraFlowListener: true }, 'Syslog pauses'],
])('problems: the first machine upgrading pauses its listeners: %s', (_on, monitor, pauses) => {
  expect(agentTexts(upgrading(running(4, monitor), ONE))).toEqual([
    allMoved(ONE),
    `${pauses} while nyc-netagent-01 upgrades.`,
  ])
})

test('problems: no listener is on, so nothing pauses when the first machine upgrades', () => {
  const none = running(4, { flow: false, syslog: false })
  expect(agentTexts(upgrading(none, ONE))).toEqual([allMoved(ONE)])
})

// Only the first machine runs the listeners, so another machine upgrading leaves them alone.
test('problems: the listeners do not pause when another machine upgrades', () => {
  expect(agentTexts(upgrading(running(4), TWO))).toEqual([allMoved(TWO)])
})

// The listener rows (fleet.ts) and the problems go by one rule for when the listeners pause, so
// they never disagree: with each machine upgrading in turn, a line says they pause exactly when the
// rows that are shown say "paused".
test.each([
  ['flow and syslog', {}],
  ['flow only', { syslog: false }],
  ['syslog only', { flow: false }],
  ['neither', { flow: false, syslog: false }],
])('problems: the rows and the problems agree on when the listeners pause: %s', (_on, monitor) => {
  const steady = running(3, monitor)
  for (const name of [ONE, TWO, THREE]) {
    const s = upgrading(steady, name)
    const rows = listenerRows(s)
    const rowsSayPaused = rows.length > 0 && rows.every(({ rate }) => rate === 'paused')
    const linesSayPaused = agentTexts(s).some((text) => / pauses? while /.test(text))
    expect(linesSayPaused, `${name} upgrading`).toBe(rowsSayPaused)
  }
})

// The first machine runs the listeners, so while it is offline the devices that send flow and
// syslog to its address reach nothing. Its own line, about the collectors that wait, is followed by
// one about the listeners. Three machines: Collector 1 finds room on the third, and 2 and 3 wait.
test('problems: the first machine offline stops its listeners, in a line after its own', () => {
  expect(problems(failMachine(running(), ONE))).toEqual([
    STORE,
    agent('nyc-netagent-01 is offline; 2 collectors are waiting.'),
    agent('Flow and syslog stop while nyc-netagent-01 is offline.'),
  ])
})

// With four machines the three collectors of the first find room, so it has no line of its own, but
// the listeners are down all the same and the line about them stays.
test('problems: the first machine offline with room for its collectors still stops its listeners', () => {
  expect(problems(failMachine(running(4), ONE))).toEqual([
    STORE,
    agent('Flow and syslog stop while nyc-netagent-01 is offline.'),
  ])
})

test.each([
  ['flow and syslog', {}, 'Flow and syslog stop'],
  ['flow only', { syslog: false }, 'Flow stops'],
  ['syslog only', { flow: false }, 'Syslog stops'],
  ['flow and extra flow', { syslog: false, extraFlowListener: true }, 'Flow stops'],
  ['syslog and extra flow without flow', { flow: false, extraFlowListener: true }, 'Syslog stops'],
])('problems: the first machine offline stops the listeners that are on: %s', (_on, monitor, stops) => {
  expect(agentTexts(failMachine(running(4, monitor), ONE))).toEqual([
    `${stops} while nyc-netagent-01 is offline.`,
  ])
})

test('problems: no listener is on, so nothing stops when the first machine is offline', () => {
  const none = { flow: false, syslog: false }
  expect(agentTexts(failMachine(running(4, none), ONE))).toEqual([])
  // With less room its collectors wait, and that is all that is said.
  expect(agentTexts(failMachine(running(3, none), ONE))).toEqual([
    'nyc-netagent-01 is offline; 2 collectors are waiting.',
  ])
})

// A first machine that fails while it upgrades is offline, and has the lines of a machine that is
// offline and not those of an upgrade, whether the upgrade is under way or over.
test('problems: a first machine that fails while it upgrades stops its listeners and does not pause them', () => {
  const failed = failMachine(upgrading(running(4), ONE), ONE)
  const stop = 'Flow and syslog stop while nyc-netagent-01 is offline.'
  expect(agentTexts(failed)).toEqual([stop])
  expect(agentTexts(settle(failed))).toEqual([stop])
  expect(agentTexts(failMachine(upgrading(running(), ONE), ONE))).toEqual([
    'nyc-netagent-01 is offline; 2 collectors are waiting.', stop,
  ])
})

// The other machines have no listeners to stop.
test('problems: no machine but the first stops the listeners when it is offline', () => {
  expect(agentTexts(failMachine(running(4), TWO))).toEqual([])
  expect(agentTexts(failMachine(failMachine(running(4), THREE), FOUR))).toEqual([
    'nyc-netagent-03 is offline; 1 collector is waiting.',
    'nyc-netagent-04 is offline; 3 collectors are waiting.',
  ])
})

// The listener rows (fleet.ts) and the problems go by one rule for when the listeners stop too:
// with each machine offline in turn, a line says they stop exactly when the rows say "paused".
test.each([
  ['flow and syslog', {}],
  ['flow only', { syslog: false }],
  ['syslog only', { flow: false }],
  ['neither', { flow: false, syslog: false }],
])('problems: the rows and the problems agree on when the listeners stop: %s', (_on, monitor) => {
  for (const machines of [3, 4]) {
    const steady = running(machines, monitor)
    for (const { name } of steady.machines) {
      const s = failMachine(steady, name)
      const rows = listenerRows(s)
      const rowsSayPaused = rows.length > 0 && rows.every(({ rate }) => rate === 'paused')
      const linesSayStopped = agentTexts(s).some((text) => / stops? while /.test(text))
      expect(linesSayStopped, `${name} offline of ${machines}`).toBe(rowsSayPaused)
    }
  }
})

// The number of devices is what the collector shows timing out. A scan of 4 addresses in that
// store finds 4 devices and all 4 time out, and a scan of 1 address finds 1.
test('problems: the store has as many devices as the collector shows timing out', () => {
  const four = settle(joined(liveOver('10.64.21.1-10.64.21.4'), 1))
  expect(problems(four)).toEqual([device("4 devices in 10.64.21.0/26 aren't answering polls.")])
  const one = settle(joined(liveOver('10.64.21.1'), 1))
  expect(problems(one)).toEqual([device("1 device in 10.64.21.0/26 isn't answering polls.")])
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

// The problems and the alerts of a state are worked out once and kept, as the rows of fleet.ts are,
// so a screen that asks on every render does not work them out again. A copy of a state is another
// state, and gives equal lines.
test('the problems and the capacity alerts of a state are worked out once and kept', () => {
  const s = upgrading(running(), TWO)
  expect(problems(s)).toHaveLength(3)
  expect(capacityAlerts(s)).toHaveLength(1)
  expect(problems(s)).toBe(problems(s))
  expect(capacityAlerts(s)).toBe(capacityAlerts(s))

  const copy = { ...s }
  expect(problems(copy)).not.toBe(problems(s))
  expect(problems(copy)).toEqual(problems(s))
  expect(capacityAlerts(copy)).not.toBe(capacityAlerts(s))
  expect(capacityAlerts(copy)).toEqual(capacityAlerts(s))
})
