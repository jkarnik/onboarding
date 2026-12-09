import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { CONTAINER_START_TICKS, advanceContainers, startRoles } from './containers'
import { skipDiscovery, startDiscovery } from './discovery'
import { failMachine } from './failover'
import { problems } from './fleetAlerts'
import { addEveryMachine, joinMachine } from './joining'
import { setTargetsText } from './monitor'
import { advance } from './simulation'
import {
  discovered, named, nameOf, running, sampleReady, settle, startedFleet, upgrading,
} from './testStates'
import {
  UPGRADE_TICKS, advanceUpgrade, offerUpgrade, upgradeAll, upgradeMachine,
} from './upgrade'

beforeEach(() => localStorage.clear())

// The tests of what the Overview warns about (step 7): the problems. They are tested on the
// presenter's whole fleet, started (startedFleet): 23 machines, -01 to -12 polling SNMP (9,870
// devices), -13 to -20 taking flow, -21 and -22 syslog and -23 the failover machine, and on the same
// fleet without -23. -10 polls the store 10.64.21.0/26, where 6 devices don't answer.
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

// The problems of a state are worked out once and kept, as the rows of the machines are, so a screen
// that asks on every render does not work them out again. A copy of a state is another state, and
// gives equal lines. Of three machines the second is upgrading, and it is the one problem there is:
// its SNMP polling pauses.
test('the problems of a state are worked out once and kept', () => {
  const s = upgrading(running(), TWO)
  expect(problems(s)).toHaveLength(1)
  expect(problems(s)).toBe(problems(s))

  const copy = { ...s }
  expect(problems(copy)).not.toBe(problems(s))
  expect(problems(copy)).toEqual(problems(s))
})
