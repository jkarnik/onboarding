import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { JOIN_TOKEN } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { addExclusionRule, removeExclusionRule } from './exclusions'
import { failMachine, failureBanners, workWaits } from './failover'
import { problems } from './fleetAlerts'
import { setupHistory } from './history'
import { joinMachine } from './joining'
import { fleetMachineRows } from './machineRows'
import { isMachineFailed } from './machines'
import { resetProfile } from './profiles'
import {
  REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, advanceReplacement, joinReplacement, joinToken, restoredText,
  setShareWithSupport, startReplacement,
} from './recovery'
import { roleOf } from './roles'
import { addresses, clusterAddresses } from './routing'
import { advance } from './simulation'
import { needsAttention } from './summary'
import {
  dcFlow, dcLive, fullJourney, nameOf, recorded, running, settle, startedFleet,
} from './testStates'
import type { Change } from './testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll } from './upgrade'

// Recovering from a machine that stops responding (step 8), on the presenter's sample: three or four
// machines that poll SNMP and have no failover machine, so the work of a machine that fails waits,
// and the whole fleet of 23, where the failover machine takes it over (failover.ts). The first part of
// this file is about a machine failing, the second about "Share with New Relic Support" and the third
// about replacing a machine that failed.

const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)

// The failover machine of the whole fleet, and the machines it can take over.
const FAILOVER = nameOf(23)

// The same demo before Start monitoring was pressed.
const notStarted = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, status: 'setup', golive: { started: false, baseline: null },
})

// Three machines poll SNMP and none is a failover machine, so no work moves to another (failover.ts).
test('a machine that fails once monitoring has started goes offline, and the recovery part says so', () => {
  const s = running()
  const failed = failMachine(s, TWO)

  expect(failed.recovery.failed).toEqual([TWO])
  expect(failed.machines.map(({ status }) => status)).toEqual(['connected', 'offline', 'connected'])
  expect({ ...failed, recovery: s.recovery, machines: s.machines }).toEqual(s)
  expect(s.recovery.failed).toEqual([])
})

test('machines fail one after the other: the order they failed in, each once', () => {
  const s = failMachine(failMachine(running(4), THREE), TWO)
  expect(s.recovery.failed).toEqual([THREE, TWO])
})

test('the very state comes back for a machine that can not fail', () => {
  const s = running()
  const failed = failMachine(s, TWO)
  const early = notStarted(s)
  const offline = {
    ...s, machines: s.machines.map((m) => (m.name === TWO ? { ...m, status: 'offline' as const } : m)),
  }

  expect(failMachine(failed, TWO)).toBe(failed)
  expect(failMachine(s, 'nyc-netagent-09')).toBe(s)
  expect(failMachine(offline, TWO)).toBe(offline)
  expect(failMachine(early, TWO)).toBe(early)
})

// The message about the last replacement ("Restored from your saved setup ...") lasts until the next
// failure. A replacement that is on its way and the Support switch are not touched.
test('a failure ends the message about the last replacement, and keeps the rest', () => {
  const s = running()
  const recovery = {
    failed: [], restored: { version: 7, machine: TWO }, shareWithSupport: true,
    replacing: { name: TWO, token: REPLACEMENT_TOKEN, ticks: 3 }, replaced: [], takeovers: [],
  }

  expect(failMachine({ ...s, recovery }, THREE).recovery).toEqual({
    ...recovery, failed: [THREE], restored: null,
  })
})

// The whole fleet, built on first use and shared: building it ticks through discovery and 22 joins,
// and no test changes a state in place.
let built: NetworkAgentState | undefined
function whole(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// Covered: the failover machine, -23, takes over the work of the machine that fails, and data goes on.
test('covered: the failover machine takes over the failed machine', () => {
  const s = failMachine(whole(), TWO)

  expect(roleOf(s, FAILOVER)).toEqual({ role: 'snmp', slot: 1 })
  expect(roleOf(s, TWO)).toEqual({ role: 'failover', slot: 0 })
  expect(workWaits(s)).toBe(false)
  expect(needsAttention(s)).toBe(false)
})

// Not covered: three machines poll SNMP and none is a failover machine. When the second stops
// responding its work waits in its slot.
test('not covered: the machine reads Offline and its work waits', () => {
  const s = failMachine(running(), TWO)

  expect(roleOf(s, TWO)).toEqual({ role: 'snmp', slot: 1 })
  expect(workWaits(s)).toBe(true)
  expect(fleetMachineRows(s).map(({ status }) => status)).toEqual(['Online', 'Offline', 'Online'])
  // The recovery banner tells of the failure; the problems have no line for it. The one problem the
  // fleet has is the firewalls that block ping, which the failure doesn't touch.
  expect(problems(s).map(({ kind }) => kind)).toEqual(['device'])
  expect(problems(s)[0].text).toMatch(/^TX-DAL-DC01-FW1 and TX-DAL-DC01-FW2 don't answer ping/)
  expect(needsAttention(s)).toBe(true)
})

// No listener runs on the first machine: it polls SNMP like the others, so the failover machine
// covers its failure too.
test('the first machine: the failover machine takes over its polling', () => {
  const s = failMachine(whole(), ONE)

  expect(roleOf(s, FAILOVER)).toEqual({ role: 'snmp', slot: 0 })
  expect(needsAttention(s)).toBe(false)
})

// Twice: the failover machine takes the first failure, and the second finds none free, so it waits.
test('twice: the first failure is covered and the second waits', () => {
  const first = failMachine(whole(), TWO)
  expect(workWaits(first)).toBe(false)

  const s = failMachine(first, THREE)
  expect(roleOf(s, FAILOVER)).toEqual({ role: 'snmp', slot: 1 })
  expect(roleOf(s, THREE)).toEqual({ role: 'snmp', slot: 2 })
  expect(s.recovery.takeovers).toHaveLength(1)
  expect(fleetMachineRows(s).slice(0, 3).map(({ status }) => status)).toEqual([
    'Online', 'Offline', 'Offline',
  ])
  expect(needsAttention(s)).toBe(true)
})

// The row needs attention while a failed machine's work waits (workWaits, failover.ts). The problems
// have no line for a failure, covered or not: the recovery banner tells of it.
test('the row needs attention while work waits; the problems never mention a failure', () => {
  const states = [
    failMachine(running(), TWO),
    failMachine(whole(), TWO),
    failMachine(failMachine(whole(), TWO), THREE),
    failMachine(failMachine(running(4), ONE), TWO),
  ]

  for (const s of states) expect(needsAttention(s)).toBe(workWaits(s))
  expect(states.map(needsAttention)).toEqual([true, false, true, true])
  // The only problem is the firewalls that block ping: no line is about the failure.
  expect(problems(states[0]).map(({ text }) => text)).toEqual([
    expect.stringMatching(/^TX-DAL-DC01-FW1 and TX-DAL-DC01-FW2 don't answer ping/),
  ])
})

// During an upgrade: "Upgrade all" starts the failover machine, -23, and then the others one by
// one. If the machine being upgraded fails, its turn ends at once and it is not upgraded, so it is
// not done. It stays down, and with -23 holding its work, which covers the failure, the queue goes
// on without it. This is the whole fleet: three or four machines have no failover machine, and there
// the queue waits for a replacement (upgrade.test.ts).
test('during an upgrade: the machine that fails stays down, and the queue goes on', () => {
  const names = [ONE, TWO, THREE, FOUR]
  const failover = FAILOVER
  let upgrading = upgradeAll(offerUpgrade(startedFleet()))
  for (let i = 0; i < UPGRADE_TICKS; i++) upgrading = advance(upgrading)
  expect(upgrading.upgrade).toMatchObject({ current: ONE, done: [failover] })
  const s = failMachine(upgrading, ONE)
  expect(isMachineFailed(s, ONE)).toBe(true)

  // The next tick ends its turn, and the second machine starts.
  const now = advance(s)
  expect(now.upgrade).toMatchObject({ current: TWO, done: [failover] })
  expect(names.map((name) => isMachineFailed(now, name))).toEqual([true, false, false, false])

  // When the queue is done, the first machine is still the one that is down, on the old version.
  const end = settle(now)
  expect(end.upgrade).toMatchObject({ current: null, queue: [] })
  expect(end.upgrade.done).toHaveLength(22)
  expect(end.upgrade.done).not.toContain(ONE)
  expect(names.map((name) => isMachineFailed(end, name))).toEqual([true, false, false, false])
  expect(fleetMachineRows(end).slice(0, 4).map(({ status, version }) => [status, version])).toEqual([
    ['Offline', '2.4.0'], ['Online', '2.4.1'], ['Online', '2.4.1'], ['Online', '2.4.1'],
  ])
})

// A save that names a failed machine before the start can only be one that was edited by hand. The
// same names after the start give a banner for the second machine.
test('before monitoring has started there is nothing to say, whatever the save holds', () => {
  const live = running(4)
  const early = notStarted(live)
  const withFailed = (s: NetworkAgentState, name: string): NetworkAgentState => ({
    ...s, recovery: { ...s.recovery, failed: [name] },
  })

  expect(failureBanners(withFailed(live, TWO))).toHaveLength(1)
  expect(failureBanners(withFailed(early, TWO))).toEqual([])
})

// "Share with New Relic Support" is the one answer in the recovery state that the customer gives
// on their own. It is off until they turn it on, and it is kept with the rest of the recovery state.

// A demo in the middle of a recovery: -02 has stopped responding and its replacement is waiting.
const recovering = (): NetworkAgentState => ({
  ...initialState(),
  recovery: {
    failed: ['nyc-netagent-02'],
    replacing: { name: 'nyc-netagent-02', token: REPLACEMENT_TOKEN, ticks: 2 },
    shareWithSupport: false,
    restored: { version: 7, machine: 'nyc-netagent-02' },
    replaced: [],
    takeovers: [],
  },
})

test('sharing with Support is off until the customer turns it on', () => {
  expect(initialState().recovery.shareWithSupport).toBe(false)
  expect(setShareWithSupport(initialState(), true).recovery.shareWithSupport).toBe(true)
})

test('turning it on and off changes that one answer and nothing else', () => {
  const off = initialState()
  const on = setShareWithSupport(off, true)

  expect(on).not.toBe(off)
  expect(on.recovery).toEqual({ ...off.recovery, shareWithSupport: true })
  expect({ ...on, recovery: off.recovery }).toEqual(off)
  expect(setShareWithSupport(on, false)).toEqual(off)
  // The state it was given is not changed, and the parts it did not touch are shared.
  expect(off.recovery.shareWithSupport).toBe(false)
  expect(on.monitor).toBe(off.monitor)
  expect(on.machines).toBe(off.machines)
})

test('it keeps the failed machines, the replacement and the restored version', () => {
  const s = recovering()

  expect(setShareWithSupport(s, true).recovery).toEqual({ ...s.recovery, shareWithSupport: true })
})

test.each([true, false])('the very state comes back when the answer is %s already', (answer) => {
  const s: NetworkAgentState = {
    ...recovering(), recovery: { ...recovering().recovery, shareWithSupport: answer },
  }

  expect(setShareWithSupport(s, answer)).toBe(s)
})

// Replacing a machine that failed (step 8). "Replace machine" asks for a new machine under the name of
// the one that stopped responding. It joins after REPLACE_WAIT_TICKS ticks, or at once with the Demo's
// "Connect the agent now", takes over the collectors of the machine it replaces, and the screen says
// which version of the saved setup it was restored from.

// `count` ticks of the whole demo.
function tick(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advance(now)
  return now
}

// The names of the machines that have joined, in the order they joined.
const namesOf = (s: NetworkAgentState): string[] => s.machines.map(({ name }) => name)

// A state is never changed, so a test that needs one of these states shares it with the others, and
// the plan is worked out for it once. It is built the first time a test asks.
function lazy<T>(make: () => T): () => T {
  let made: { state: T } | undefined
  return () => {
    if (made === undefined) made = { state: make() }
    return made.state
  }
}

// The presenter's sample on three machines and on four, running.
const threeMachines = lazy(() => running())
const fourMachines = lazy(() => running(4))

// The second of three machines has stopped responding, and a tick has gone by, as it would before
// anyone presses "Replace machine". No failover machine is free to take its work, so it waits.
const failedTwo = lazy(() => advance(failMachine(threeMachines(), TWO)))

// The same, with the replacement asked for and no tick since.
const replacingTwo = lazy(() => startReplacement(failedTwo(), TWO))

// The same once the replacement has joined: it waits REPLACE_WAIT_TICKS ticks, and the last joins it.
const backTwo = lazy(() => tick(replacingTwo(), REPLACE_WAIT_TICKS))

// What the screen says about the replacement of the second machine in the sample: the history has eight
// versions before it (installed, step 2, discovery, the sample's three rules, the start and the two
// machines that joined, which are one version).
const RESTORED_SAMPLE =
  'Restored from your saved setup (version 8, saved 2 days ago). No re-discovery needed.'

test('replace machine asks for a replacement of a machine that failed, waiting from no ticks', () => {
  const s = failedTwo()
  const asked = startReplacement(s, TWO)

  expect(asked.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
  expect({ ...asked, recovery: s.recovery }).toEqual(s)
  expect({ ...asked.recovery, replacing: null }).toEqual(s.recovery)
  expect(s.recovery.replacing).toBeNull()
  // The machine is down until the new one joins, and its collectors still wait.
  expect(isMachineFailed(asked, TWO)).toBe(true)
  expect(workWaits(asked)).toBe(true)
})

test('a failure the failover machine took over can be replaced too, and needs attention until it joins', () => {
  const covered = failMachine(whole(), TWO)
  expect(needsAttention(covered)).toBe(false)

  const asked = startReplacement(covered, TWO)
  expect(asked.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
  expect(needsAttention(asked)).toBe(true)
  expect(needsAttention(tick(asked, REPLACE_WAIT_TICKS))).toBe(false)
})

// Only a machine that has stopped responding can be replaced.
test('not failed: a machine that works, or that is no machine, can not be replaced', () => {
  const s = threeMachines()
  const failed = failedTwo()
  // A name in the failed list that no machine has joined under, which only a save edited by hand has.
  const stray = { ...s, recovery: { ...s.recovery, failed: ['nyc-netagent-09'] } }

  expect(startReplacement(s, TWO)).toBe(s)
  expect(startReplacement(failed, THREE)).toBe(failed)
  expect(startReplacement(failed, 'nyc-netagent-09')).toBe(failed)
  expect(startReplacement(stray, 'nyc-netagent-09')).toBe(stray)
})

// The saved state holds one replacement, so they come one at a time.
test('one at a time: while a replacement waits no other can be asked for, nor the same again', () => {
  const asked = startReplacement(failMachine(failMachine(fourMachines(), TWO), THREE), TWO)

  expect(startReplacement(asked, THREE)).toBe(asked)
  expect(startReplacement(asked, TWO)).toBe(asked)
  expect(asked.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
})

test('the wait counts a tick at a time, and nothing else changes while it does', () => {
  let now = replacingTwo()
  for (let ticks = 1; ticks < REPLACE_WAIT_TICKS; ticks++) {
    const before = now
    now = advanceReplacement(before)

    expect(now.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks })
    expect({ ...now.recovery, replacing: null }).toEqual({ ...before.recovery, replacing: null })
    expect({ ...now, recovery: before.recovery }).toEqual(before)
  }
})

test('a tick with no replacement waiting changes nothing', () => {
  const s = threeMachines()
  const failed = failedTwo()

  expect(advanceReplacement(s)).toBe(s)
  expect(advanceReplacement(failed)).toBe(failed)
  expect(advanceReplacement(backTwo())).toBe(backTwo())
})

// Three machines poll SNMP. When the second stops responding, its work waits. Six ticks after "Replace
// machine" the new machine has joined under the name of the old one.
test('replace: six ticks later the machine is back under its name, with its work', () => {
  const before = threeMachines()
  const waiting = tick(replacingTwo(), REPLACE_WAIT_TICKS - 1)

  // Five ticks in, it is still down and its work still waits.
  expect(waiting.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 5 })
  expect(fleetMachineRows(waiting).map(({ status }) => status)).toEqual(['Online', 'Offline', 'Online'])
  expect(workWaits(waiting)).toBe(true)
  expect(restoredText(waiting)).toBeNull()

  // The sixth tick joins it, in its place.
  const back = advance(waiting)
  expect(back.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 8, machine: TWO },
    replaced: [TWO], takeovers: [],
  })
  expect(namesOf(back)).toEqual([ONE, TWO, THREE])
  expect(back.machines[1]).toEqual({ ...before.machines[1], status: 'connected' })
  expect(fleetMachineRows(back).map(({ status }) => status)).toEqual(['Online', 'Online', 'Online'])
  // Its work has its machine again.
  expect(workWaits(back)).toBe(false)
  expect(needsAttention(back)).toBe(false)
  expect(problems(back)).toEqual(problems(before))
  expect(restoredText(back)).toBe(RESTORED_SAMPLE)
})

// The install command pulls the latest Network Agent, so once a new version is on offer a machine
// that joins is on it (joinMachine does the same for a machine that is added): the new machine is
// done. Before the offer there is no new version, and a machine that was upgraded before it failed
// is done already.
test('replace: the new machine joins on the new version when one is on offer', () => {
  const offered = offerUpgrade(threeMachines())
  const back = joinReplacement(startReplacement(failMachine(offered, TWO), TWO))
  expect(back.upgrade).toEqual({ ...offered.upgrade, done: [TWO] })
  expect(fleetMachineRows(back).map(({ version }) => version)).toEqual(['2.4.0', '2.4.1', '2.4.0'])

  const early = joinReplacement(startReplacement(failMachine(threeMachines(), TWO), TWO))
  expect(early.upgrade).toBe(threeMachines().upgrade)

  const rolled = settle(upgradeAll(offered))
  expect(rolled.upgrade.done).toEqual([ONE, TWO, THREE])
  const again = joinReplacement(startReplacement(failMachine(rolled, TWO), TWO))
  expect(again.upgrade).toBe(rolled.upgrade)
})

// What the screen says is the history's: the version the replacement was restored from, and when the
// history says that version was saved. In the sample that is the newest version before it, as the
// spec's example has it.
test('restored text: none until a replacement has joined', () => {
  expect(restoredText(threeMachines())).toBeNull()
  expect(restoredText(failedTwo())).toBeNull()
  expect(restoredText(replacingTwo())).toBeNull()
})

test('restored text: names the newest version before the replacement, which the history shows', () => {
  const history = setupHistory(backTwo())

  expect(history.slice(-2)).toEqual([
    { version: 8, what: '2 machines joined', when: '2 days ago' },
    { version: 9, what: 'Replaced nyc-netagent-02', when: 'today' },
  ])
  expect(restoredText(backTwo())).toBe(RESTORED_SAMPLE)
})

// "When" is looked up by the version, so it follows the history: an older version was saved longer ago.
test.each([
  [1, '9 days ago'],
  [3, '7 days ago'],
  [5, '5 days ago'],
  [8, '2 days ago'],
])('restored text: version %i of eight was saved %s', (version, when) => {
  const s = threeMachines()
  const restored = { ...s, recovery: { ...s.recovery, restored: { version, machine: TWO } } }

  expect(restoredText(restored)).toBe(
    `Restored from your saved setup (version ${version}, saved ${when}). No re-discovery needed.`,
  )
})

// `count` ticks of the whole demo as changes for `recorded`, so that each tick is recorded (`tick`
// above only keeps the state where the ticks end).
const tickChanges = (count: number): Change[] => Array.from({ length: count }, () => advance)

// The machine `name` replaced, with every change recorded as the store records it: it stops
// responding, a tick drops its old keys, the customer asks for a new one and the wait runs out.
function replaceRecorded(s: NetworkAgentState, name: string): NetworkAgentState {
  return recorded(
    s, (x) => failMachine(x, name), advance, (x) => startReplacement(x, name),
    ...tickChanges(REPLACE_WAIT_TICKS),
  )
}

// The full sample journey has 16 versions, the newest saved 2 days ago: the spec's example, with the
// sample's three rules among its versions.
const RESTORED_FULL =
  'Restored from your saved setup (version 16, saved 2 days ago). No re-discovery needed.'

// The setup history is a log that only grows, so the version a replacement was restored from keeps its
// place and its date whatever is saved after the replacement.
test('the restored sentence never moves, whatever is saved after the replacement', () => {
  const back = replaceRecorded(fullJourney(), TWO)

  expect(back.recovery.restored).toEqual({ version: 16, machine: TWO })
  expect(setupHistory(back).slice(-2)).toEqual([
    { version: 16, what: 'Upgraded to 2.4.1', when: '2 days ago' },
    { version: 17, what: 'Replaced nyc-netagent-02', when: 'today' },
  ])
  expect(restoredText(back)).toBe(RESTORED_FULL)

  // A rule removed, a profile Reset, a rule added and a machine added: each is a version at the end.
  const then: Array<[string, Change]> = [
    ['Stopped excluding phones by MAC vendor Polycom', (s) => removeExclusionRule(s, 'rule-4')],
    ['Reset the Ruckus ICX profile', (s) => resetProfile(s, 'ruckus-icx')],
    [
      'Excluded printers by MAC vendor Zebra Technologies',
      (s) => addExclusionRule(s, 'mac-vendor', 'Zebra Technologies'),
    ],
    ['nyc-netagent-04 joined', joinMachine],
  ]
  let now = back
  then.forEach(([what, change], i) => {
    now = recorded(now, change)

    expect(setupHistory(now)).toHaveLength(18 + i)
    expect(setupHistory(now)[17 + i]).toEqual({ version: 18 + i, what, when: 'today' })
    expect(restoredText(now)).toBe(RESTORED_FULL)
  })
})

// A version that the history does not have can not be said to have been saved at any time.
test.each([9, 99])('restored text: none for version %i, which the history does not have', (version) => {
  const s = threeMachines()

  expect(restoredText({ ...s, recovery: { ...s.recovery, restored: { version, machine: TWO } } })).toBeNull()
})

test('restored text: the next failure ends it', () => {
  const again = failMachine(backTwo(), THREE)

  expect(restoredText(backTwo())).toBe(RESTORED_SAMPLE)
  expect(again.recovery.restored).toBeNull()
  expect(restoredText(again)).toBeNull()
})

// A replacement is restored from the newest version before it. For a second one that is the "Replaced
// ..." version of the first, saved today, and not the version before that.
test.each([
  ['another machine', TWO, THREE],
  ['the same machine', TWO, TWO],
])("two replacements in a row, %s: the second cites the first one's version", (_which, one, two) => {
  const first = replaceRecorded(fourMachines(), one)
  const second = replaceRecorded(first, two)

  expect(first.recovery.restored).toEqual({ version: 8, machine: one })
  expect(second.recovery.restored).toEqual({ version: 9, machine: two })
  expect(second.recovery.replaced).toEqual([one, two])
  expect(setupHistory(second).slice(-3)).toEqual([
    { version: 8, what: '3 machines joined', when: '2 days ago' },
    { version: 9, what: `Replaced ${one}`, when: 'today' },
    { version: 10, what: `Replaced ${two}`, when: 'today' },
  ])
  expect(restoredText(second)).toBe(
    'Restored from your saved setup (version 9, saved today). No re-discovery needed.',
  )
})

// Both machines have failed before either is replaced, so the second failure does not end the first
// replacement's line. Asking for the second replacement does, until that one joins.
test("a second replacement clears the first's line until it joins", () => {
  const both = recorded(fourMachines(), (s) => failMachine(s, TWO), (s) => failMachine(s, THREE), advance)
  const first = recorded(both, (s) => startReplacement(s, TWO), ...tickChanges(REPLACE_WAIT_TICKS))
  expect(restoredText(first)).toBe(
    'Restored from your saved setup (version 8, saved 2 days ago). No re-discovery needed.',
  )

  const asked = recorded(first, (s) => startReplacement(s, THREE))
  expect(asked.recovery.restored).toBeNull()
  expect(restoredText(asked)).toBeNull()
  const waiting = recorded(asked, ...tickChanges(REPLACE_WAIT_TICKS - 1))
  expect(waiting.recovery.replacing).not.toBeNull()
  expect(restoredText(waiting)).toBeNull()

  expect(restoredText(recorded(waiting, advance))).toBe(
    'Restored from your saved setup (version 9, saved today). No re-discovery needed.',
  )
})

// A fourth machine joins while the replacement waits. It is named as the demo names every machine,
// and it does not end the replacement: the second machine joins as well, and the fourth polls SNMP
// beside the three.
test('a machine added meanwhile is named as usual, and does not end the replacement', () => {
  const waiting = tick(replacingTwo(), 2)
  const added = joinMachine(waiting)

  expect(namesOf(added)).toEqual([ONE, TWO, THREE, FOUR])
  expect(added.recovery).toBe(waiting.recovery)

  const back = tick(added, REPLACE_WAIT_TICKS - 2)
  expect(back.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 8, machine: TWO },
    replaced: [TWO], takeovers: [],
  })
  expect(namesOf(back)).toEqual([ONE, TWO, THREE, FOUR])

  // The fourth machine joins with the other two in the history, as one version, so the replacement
  // was restored from the same version.
  const end = settle(back)
  expect(roleOf(end, FOUR)).toEqual({ role: 'snmp', slot: 3 })
  expect(workWaits(end)).toBe(false)
  expect(needsAttention(end)).toBe(false)
  expect(restoredText(end)).toBe(
    'Restored from your saved setup (version 8, saved 2 days ago). No re-discovery needed.',
  )
})

// With the second and the third of four machines down, both works wait. Replacing the second brings
// its work back, and the third stays down until its turn.
test('two failed: replacing one leaves the other down, and its turn comes after', () => {
  const both = advance(failMachine(failMachine(fourMachines(), TWO), THREE))
  const first = tick(startReplacement(both, TWO), REPLACE_WAIT_TICKS)

  expect(first.recovery.failed).toEqual([THREE])
  expect(first.recovery.replacing).toBeNull()
  expect(first.recovery.restored).toEqual({ version: 8, machine: TWO })
  expect([TWO, THREE].map((name) => isMachineFailed(first, name))).toEqual([false, true])
  expect(fleetMachineRows(first).map(({ status }) => status)).toEqual(['Online', 'Online', 'Offline', 'Online'])

  const second = tick(startReplacement(first, THREE), REPLACE_WAIT_TICKS)
  expect(second.recovery.failed).toEqual([])
  expect(fleetMachineRows(second).map(({ status }) => status)).toEqual(['Online', 'Online', 'Online', 'Online'])
  // The message is about the last replacement. It was restored from the newest version of the setup
  // before it, which is the first replacement's, saved today, and the history ends with this one.
  expect(second.recovery.restored).toEqual({ version: 9, machine: THREE })
  expect(second.recovery.replaced).toEqual([TWO, THREE])
  expect(setupHistory(second).slice(-3)).toEqual([
    { version: 8, what: '3 machines joined', when: '2 days ago' },
    { version: 9, what: 'Replaced nyc-netagent-02', when: 'today' },
    { version: 10, what: 'Replaced nyc-netagent-03', when: 'today' },
  ])
  expect(restoredText(second)).toBe(
    'Restored from your saved setup (version 9, saved today). No re-discovery needed.',
  )
})

// The first machine: when it is replaced its banner goes.
test('the first machine: when it is replaced the banner goes', () => {
  const failed = advance(failMachine(fourMachines(), ONE))
  expect(failureBanners(failed)).toHaveLength(1)

  const back = tick(startReplacement(failed, ONE), REPLACE_WAIT_TICKS)
  expect(failureBanners(back)).toEqual([])
  expect(roleOf(back, ONE)).toEqual({ role: 'snmp', slot: 0 })
  expect(workWaits(back)).toBe(false)
  expect(back.recovery.restored).toEqual({ version: 8, machine: ONE })
  expect(needsAttention(back)).toBe(false)
})

// The new machine takes the place of the old one in the list of machines, and has the size the old one
// had. It joins connected, whatever the old one said.
test('the machine is put back in its place, with the size it had, connected', () => {
  const failed = failedTwo()
  const old = { vcpu: 2.25, memoryGb: 4.5, dockerVersion: '25.0', status: 'offline' as const }
  const resized = {
    ...failed, machines: failed.machines.map((m) => (m.name === TWO ? { ...m, ...old } : m)),
  }
  const back = joinReplacement(startReplacement(resized, TWO))

  expect(namesOf(back)).toEqual([ONE, TWO, THREE])
  expect(back.machines[1]).toEqual({ name: TWO, ...old, status: 'connected', clusters: [] })
  expect(back.machines[0]).toBe(resized.machines[0])
  expect(back.machines[2]).toBe(resized.machines[2])
})

// A replacement for a name that no machine has joined under can only come from a save that was edited
// by hand. There is nobody to take the place of, so it ends without a machine coming back.
test('a replacement whose machine has not joined ends without joining anyone', () => {
  const s = threeMachines()
  const ghost = 'nyc-netagent-09'
  const last = { name: ghost, token: REPLACEMENT_TOKEN, ticks: REPLACE_WAIT_TICKS - 1 }
  const stray: NetworkAgentState = { ...s, recovery: { ...s.recovery, failed: [ghost], replacing: last } }
  const after = advanceReplacement(stray)

  expect(after.recovery).toEqual({ ...stray.recovery, replacing: null })
  expect(after.machines).toBe(stray.machines)
  expect(restoredText(after)).toBeNull()
})

// "Connect the agent now" and the end of the wait both join the replacement, so both leave the same state.
test('joining at once leaves the state that waiting out the ticks leaves', () => {
  const waiting = tick(replacingTwo(), 2)
  let waited = waiting
  for (let ticks = 2; ticks < REPLACE_WAIT_TICKS; ticks++) waited = advanceReplacement(waited)

  expect(waited.recovery.replacing).toBeNull()
  expect(joinReplacement(waiting)).toEqual(waited)
})

test('joining at once with no replacement waiting changes nothing', () => {
  const s = failedTwo()

  expect(joinReplacement(s)).toBe(s)
  expect(joinReplacement(threeMachines())).toBe(threeMachines())
  expect(joinReplacement(backTwo())).toBe(backTwo())
})

test('the Support switch is kept through a failure and its replacement', () => {
  const on = setShareWithSupport(failedTwo(), true)

  expect(tick(startReplacement(on, TWO), REPLACE_WAIT_TICKS).recovery.shareWithSupport).toBe(true)
})

// The box for the new machine builds its command from the token the replacement holds, so that token
// is the replacement's own and not the one the first machine joined with.
test('a replacement holds a token of its own, which is not the one the first machine joined with', () => {
  const token = startReplacement(failedTwo(), TWO).recovery.replacing?.token

  expect(token).toBe(REPLACEMENT_TOKEN)
  expect(token).toBe('nrjt-acme-2b6d90e4c1f7')
  expect(token).not.toBe(JOIN_TOKEN)
})

// The token of the command that adds a machine. Until a replacement is asked for it is the first
// install's. From then on the old token no longer works, so every install command shown has the
// replacement's: while the new machine is on its way and after it has joined.
test('the token that adds a machine is the first install\'s until a replacement is asked for', () => {
  expect(joinToken(initialState())).toBe(JOIN_TOKEN)
  expect(joinToken(threeMachines())).toBe(JOIN_TOKEN)
  // A machine that stopped responding changes nothing: nobody has asked for a new token yet.
  expect(joinToken(failedTwo())).toBe(JOIN_TOKEN)
})

test('the token that adds a machine is the replacement\'s while one is on its way', () => {
  expect(replacingTwo().recovery.replacing).not.toBeNull()
  expect(joinToken(replacingTwo())).toBe(REPLACEMENT_TOKEN)
  expect(joinToken(tick(replacingTwo(), REPLACE_WAIT_TICKS - 1))).toBe(REPLACEMENT_TOKEN)
})

test('the token that adds a machine stays the replacement\'s once the new machine has joined', () => {
  expect(backTwo().recovery.replacing).toBeNull()
  expect(backTwo().recovery.replaced).toEqual([TWO])
  expect(joinToken(backTwo())).toBe(REPLACEMENT_TOKEN)
  // A machine added after that joins with the same token.
  expect(joinToken(joinMachine(backTwo()))).toBe(REPLACEMENT_TOKEN)
})

// Each setup has a join token of its own, so a machine joins the setup whose command it ran. The
// first setup keeps the sample's. Another has the sample's with its number, from two digits, in
// place of the sample's last two characters, as a machine's name does in joining.ts. An id that
// does not read as setup-N is the first setup's, as it is for the machines' names.
test.each<[id: string, token: string]>([
  ['setup-1', JOIN_TOKEN],
  ['setup-2', 'nrjt-acme-7f3a91c2e802'],
  ['setup-3', 'nrjt-acme-7f3a91c2e803'],
  ['setup-4', 'nrjt-acme-7f3a91c2e804'],
  ['setup-12', 'nrjt-acme-7f3a91c2e812'],
  ['setup-123', 'nrjt-acme-7f3a91c2e8123'],
  ['not-a-setup', JOIN_TOKEN],
])('the token that adds a machine to %s is %s', (id, token) => {
  expect(joinToken({ ...initialState(), id })).toBe(token)
})

// The sample's own last digit is 4, so a token made by swapping only the last character would give
// setup-4 the first setup's. Two characters, and the number from two digits, keep every one apart.
test('no two setups share a token, and none has the replacement\'s', () => {
  const tokens = Array.from({ length: 150 }, (_, i) => joinToken({ ...initialState(), id: `setup-${i + 1}` }))

  expect(new Set(tokens).size).toBe(150)
  expect(tokens).not.toContain(REPLACEMENT_TOKEN)
})

// The mocks have one replacement token, whichever setup the machine is replaced in. Once one is asked
// for, the setup's own token no longer works, as in the first setup.
test('the replacement\'s token takes the place of the setup\'s own, in any setup', () => {
  const lab = (s: NetworkAgentState): NetworkAgentState => ({ ...s, id: 'setup-2' })

  expect(joinToken(lab(failedTwo()))).toBe('nrjt-acme-7f3a91c2e802')
  expect(joinToken(lab(replacingTwo()))).toBe(REPLACEMENT_TOKEN)
  expect(joinToken(lab(backTwo()))).toBe(REPLACEMENT_TOKEN)
})

// A cluster's machine (spec §4 Failover): the failover machine stands in at its place only until the
// cluster has a machine again. A cluster's machine never takes failover, so the failed machine waits
// offline in no role, and when its replacement joins under its name it takes the place back, with the
// place's address, in the same update. The failover machine goes back to the end of the failover list,
// free, and takes any work still waiting, as revision 2's does. A setup machine's takeover is revision
// 2's. On Data center's setup, live (dcLive), whose flow machines are at 10.30.1.31 to .33 (dcFlow).
// Built once and shared: building it ticks through discovery and 24 joins, and no test changes it.
const dc = lazy(dcLive)

test("a failed Data center flow machine's place and address go to the failover machine, and come back", () => {
  const s = dc(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const failed = failMachine(s, f0)
  expect(clusterAddresses(failed, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: standIn })
  expect(roleOf(failed, f0)).toBeNull()
  const back = joinReplacement(startReplacement(failed, f0))
  expect(clusterAddresses(back, 'data-center').flow[0].holder).toBe(f0)
  expect(back.fleet.roles.failover).toContain(standIn)
  expect(back.recovery.takeovers).toEqual([])
})

test('the takeover stays while the failover machine stands in, and the place comes back as it was', () => {
  const s = dc(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  // A tick settles the roles: the stand-in keeps the place, and the takeover stays with it.
  const failed = advance(failMachine(s, f0))
  expect(failed.recovery.takeovers).toMatchObject([{ failed: f0, by: standIn, role: 'flow' }])
  expect(failed.fleet.roles.failover).toEqual([])
  expect(roleOf(failed, f0)).toBeNull()
  // The replacement takes the very place back, and the failover machine is the failover machine again.
  const back = joinReplacement(startReplacement(failed, f0))
  expect(roleOf(back, f0)).toEqual(roleOf(s, f0))
  expect(back.fleet.roles.failover).toEqual([standIn])
  expect(restoredText(back)).toMatch(/^Restored from your saved setup \(version \d+, saved .+\)\. No re-discovery needed\.$/)
  expect(failureBanners(back)).toEqual([])
})

test('the failover machine that comes back free takes the work still waiting', () => {
  // Data center's first flow machine fails and the failover machine stands in for it. Then the setup's
  // first flow machine fails, and its work waits with nobody free. When Data center's machine is back,
  // the failover machine is free again and takes the waiting work in the same update.
  const s = dc(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const setupFlow = addresses(s).flow[0].holder!
  const both = failMachine(failMachine(s, f0), setupFlow)
  expect(addresses(both).flow[0].holder).toBe(setupFlow)
  const back = joinReplacement(startReplacement(both, f0))
  expect(clusterAddresses(back, 'data-center').flow[0].holder).toBe(f0)
  expect(addresses(back).flow[0].holder).toBe(standIn)
  expect(back.fleet.roles.failover).toEqual([setupFlow])
  expect(back.recovery.takeovers).toMatchObject([{ failed: setupFlow, by: standIn, role: 'flow' }])
  expect(workWaits(back)).toBe(false)
})

// It passes before Task 3b too: a guard that the setup's own takeover stays revision 2's.
test("a setup machine's takeover is revision 2's", () => {
  const s = dc(), first = addresses(s).flow[0].holder!, standIn = s.fleet.roles.failover[0]
  const back = joinReplacement(startReplacement(failMachine(s, first), first))
  expect(addresses(back).flow[0].holder).toBe(standIn)
  expect(back.fleet.roles.failover).toContain(first)
})
