import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { JOIN_TOKEN } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { addExclusionRule, removeExclusionRule } from './exclusions'
import { machineRows } from './fleet'
import { problems } from './fleetAlerts'
import { STARTING_TICKS, collectorStatuses } from './golive'
import { setupHistory } from './history'
import {
  addMachine, isMachineAvailable, isMachineFailed, placement, uncoveredFailures,
} from './machines'
import { resetProfile } from './profiles'
import {
  REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, advanceReplacement, failMachine, failureBanner,
  joinReplacement, joinToken, listenerNote, restoredText, setShareWithSupport, startReplacement,
} from './recovery'
import { advance } from './simulation'
import { needsAttention } from './summary'
import { fullJourney, joined, liveOver, recorded, running, settle } from './testStates'
import type { Change } from './testStates'
import { offerUpgrade, upgradeAll } from './upgrade'

// Recovering from a machine that stops responding (step 8), on the presenter's sample: 9,870 devices
// in 12 collectors. Three machines share them 3 / 5 / 4, because the first one also runs the
// listeners and so holds fewer, and four share them 3 / 3 / 3 / 3. The first part of this file is
// about a machine failing, the second about "Share with New Relic Support" and the third about
// replacing a machine that failed.

const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)

// The ids of collectors `first` to `last`.
const ids = (first: number, last: number): string[] =>
  Array.from({ length: last - first + 1 }, (_, i) => `collector-${first + i}`)

// The machine each of the collectors `first` to `last` runs on right now, or null for one that waits.
const machinesOf = (s: NetworkAgentState, first: number, last: number): Array<string | null> =>
  ids(first, last).map((id) => placement(s).machineOf[id])

// The status of every collector, in the order of the plan.
const statusesOf = (s: NetworkAgentState): string[] =>
  ids(1, 12).map((id) => collectorStatuses(s)[id])

// How many collectors each machine runs right now, in the order the machines joined.
const sizesOf = (s: NetworkAgentState): number[] =>
  placement(s).machines.map(({ collectorIds }) => collectorIds.length)

// Whether every machine runs within one of the number of collectors it is meant to take (its count,
// which the sample's machines get as 3 / 5 / 4 on three machines), and the same twelve are placed.
function expectWithinOne(after: ReadonlyArray<number>, counts: ReadonlyArray<number>): void {
  after.forEach((size, i) => expect(Math.abs(size - counts[i])).toBeLessThanOrEqual(1))
  expect(after.reduce((sum, n) => sum + n, 0)).toBe(counts.reduce((sum, n) => sum + n, 0))
}

// The same demo before Start monitoring was pressed.
const notStarted = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, status: 'setup', golive: { started: false, collectors: {}, baseline: null },
})

// What a note about the listeners says when `what` is what the devices send.
const noteFor = (what: string): string =>
  `Your devices send ${what} to 10.20.0.15. Give the new machine this IP or point your DNS name at it.`

test('a connected machine fails once monitoring has started, and only the recovery part changes', () => {
  const s = running()
  const failed = failMachine(s, TWO)

  expect(failed.recovery.failed).toEqual([TWO])
  expect({ ...failed, recovery: s.recovery }).toEqual(s)
  expect(failed.machines).toBe(s.machines)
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
    replacing: { name: TWO, token: REPLACEMENT_TOKEN, ticks: 3 }, replaced: [],
  }

  expect(failMachine({ ...s, recovery }, THREE).recovery).toEqual({
    ...recovery, failed: [THREE], restored: null,
  })
})

// Covered: four machines share the collectors 3 / 3 / 3 / 3, and the third and the fourth hold five
// each. When the second stops responding its three collectors find room, and data goes on.
test('covered: the collectors of the failed machine move, and the banner says where', () => {
  const s = failMachine(running(4), TWO)

  expect(machinesOf(s, 4, 6)).toEqual([THREE, THREE, FOUR])
  expect(Object.values(placement(s).machineOf)).not.toContain(null)
  expect(failureBanner(s)).toBe(
    'nyc-netagent-02 stopped responding. Its 3 collectors moved to nyc-netagent-03 and nyc-netagent-04.',
  )
  expect(needsAttention(s)).toBe(false)
  expect(listenerNote(s)).toBeNull()
})

test('covered: the moved collectors start again, and the others run on', () => {
  const s = failMachine(running(4), TWO)
  const gap = [...Array(3).fill('running'), ...Array(3).fill('starting'), ...Array(6).fill('running')]
  expect(statusesOf(running(4))).toEqual(Array(12).fill('running'))
  expect(statusesOf(s)).toEqual(gap)

  // They start for STARTING_TICKS ticks, as any collector that is placed does.
  let now = s
  for (let i = 0; i < STARTING_TICKS - 1; i++) now = advance(now)
  expect(statusesOf(now)).toEqual(gap)
  expect(statusesOf(advance(now))).toEqual(Array(12).fill('running'))
})

// Not covered: three machines share them 3 / 5 / 4. When the second stops responding the first is
// full and the third has room for one of its five.
test('not covered: no banner, the machine reads Offline and the rest of its collectors wait', () => {
  const s = failMachine(running(), TWO)

  expect(machinesOf(s, 4, 8)).toEqual([THREE, null, null, null, null])
  expect(failureBanner(s)).toBeNull()
  expect(machineRows(s).map(({ status }) => status)).toEqual(['Online', 'Offline', 'Online'])
  expect(problems(s)).toContainEqual({
    kind: 'agent', label: 'Agent or machine issue',
    text: 'nyc-netagent-02 is offline; 4 collectors are waiting.',
  })
  expect(needsAttention(s)).toBe(true)
  expect(listenerNote(s)).toBeNull()
})

// A fourth machine that joins after the failure has room for what was waiting.
test('adding a machine after a failure can cover it', () => {
  const s = failMachine(running(), TWO)
  expect(failureBanner(s)).toBeNull()

  const added = addMachine(s)
  expect(failureBanner(added)).toBe(
    'nyc-netagent-02 stopped responding. Its 3 collectors moved to nyc-netagent-03 and nyc-netagent-04.',
  )
  expect(needsAttention(added)).toBe(false)
})

// The listeners run on the first machine. Devices that send flow or syslog to its address keep
// sending there, so the customer is told to give the new machine that address or point DNS at it.
test('the first machine: the note says what the devices send to its address', () => {
  expect(listenerNote(failMachine(running(), ONE))).toBe(noteFor('flow and syslog'))
})

test.each([
  ['flow and syslog', { flow: true, syslog: true }],
  ['flow', { flow: true, syslog: false }],
  ['syslog', { flow: false, syslog: true }],
])('the first machine: the note names the listeners that are on (%s)', (what, monitor) => {
  expect(listenerNote(failMachine(running(3, monitor), ONE))).toBe(noteFor(what))
})

test('the first machine: with neither listener on there is no note', () => {
  const s = failMachine(running(3, { flow: false, syslog: false }), ONE)
  expect(s.recovery.failed).toEqual([ONE])
  expect(listenerNote(s)).toBeNull()
})

test('another machine failing has no note, and nor has a fleet where none has failed', () => {
  expect(listenerNote(running())).toBeNull()
  expect(listenerNote(failMachine(running(), TWO))).toBeNull()
  expect(listenerNote(failMachine(failMachine(running(4), TWO), FOUR))).toBeNull()
  // The first machine and another one: the note is about the first, whichever failed first.
  expect(listenerNote(failMachine(failMachine(running(4), TWO), ONE))).toBe(noteFor('flow and syslog'))
})

// Four machines share the collectors 3 / 3 / 3 / 3, and each of the others holds five. The three
// collectors of the first find room: Collectors 1 and 2 on the second, and 3 on the third. The
// listeners can't move, though: the devices keep sending to the first machine's address, so the row
// needs attention and the note asks the customer to move the IP or the DNS name.
test('the first machine: with room on the others its collectors move and the banner comes too', () => {
  const s = failMachine(running(4), ONE)

  expect(machinesOf(s, 1, 3)).toEqual([TWO, TWO, THREE])
  expect(failureBanner(s)).toBe(
    'nyc-netagent-01 stopped responding. Its 3 collectors moved to nyc-netagent-02 and nyc-netagent-03.',
  )
  expect(listenerNote(s)).toBe(noteFor('flow and syslog'))
  expect(needsAttention(s)).toBe(true)
})

// With neither listener on there is no note, and nothing to move: the row follows its collectors.
test('the first machine: with room on the others and no listener on, nothing needs attention', () => {
  const s = failMachine(running(4, { flow: false, syslog: false }), ONE)

  expect(failureBanner(s)).not.toBeNull()
  expect(listenerNote(s)).toBeNull()
  expect(needsAttention(s)).toBe(false)
})

// Twice: with the second and then the third of four machines failed, only the fourth has room, for
// two of their six collectors. Neither failure is covered any more, so there is no banner.
test('twice: nothing runs on either machine, and there is no banner for either', () => {
  const first = failMachine(running(4), TWO)
  expect(failureBanner(first)).not.toBeNull()

  const s = failMachine(first, THREE)
  const placed = Object.values(placement(s).machineOf)
  expect(placed).not.toContain(TWO)
  expect(placed).not.toContain(THREE)
  expect(machinesOf(s, 4, 9)).toEqual([FOUR, FOUR, null, null, null, null])
  expect(failureBanner(s)).toBeNull()
  expect(machineRows(s).map(({ status }) => status)).toEqual([
    'Online', 'Offline', 'Offline', 'Online',
  ])
  expect(needsAttention(s)).toBe(true)
})

// One rule says whether a failed machine's collectors found room (uncoveredFailures, machines.ts).
// The banner, the row and the problems all ask it, so they can't disagree about a failure: the
// problems have a line for each uncovered failure and no other, the banner is never for one, and
// the row needs attention while there is one.
test('the banner, the row and the problems agree on which failures are uncovered', () => {
  const states = [
    failMachine(running(), TWO),
    failMachine(running(4), TWO),
    failMachine(failMachine(running(4), TWO), THREE),
    failMachine(failMachine(running(4), ONE), TWO),
    failMachine(failMachine(running(5), 'nyc-netagent-05'), 'nyc-netagent-04'),
  ]
  const joinOrder = (s: NetworkAgentState) => s.machines.map(({ name }) => name)

  for (const s of states) {
    const uncovered = uncoveredFailures(s)
    const lines = problems(s).flatMap(({ text }) => text.match(/^(\S+) is offline; /)?.[1] ?? [])
    expect(lines).toEqual(joinOrder(s).filter((name) => uncovered.includes(name)))
    for (const name of uncovered) {
      expect(failureBanner(s)?.startsWith(`${name} stopped responding`) ?? false).toBe(false)
    }
    expect(needsAttention(s)).toBe(uncovered.length > 0)
  }
  expect(states.map((s) => uncoveredFailures(s).length)).toEqual([1, 0, 2, 1, 0])
})

// Five machines share the collectors 3 / 3 / 2 / 2 / 2. The fourth and the fifth can fail together
// with room to spare on the second and the third: the fourth's two collectors go to the second
// and the fifth's two to the third. Both failures are covered, and the banner is the newest one's.
test('twice: the banner is for the newest failure that is covered', () => {
  const both = (first: string, second: string) => failMachine(failMachine(running(5), first), second)

  expect(failureBanner(both('nyc-netagent-05', 'nyc-netagent-04'))).toBe(
    'nyc-netagent-04 stopped responding. Its 2 collectors moved to nyc-netagent-02.',
  )
  expect(failureBanner(both('nyc-netagent-04', 'nyc-netagent-05'))).toBe(
    'nyc-netagent-05 stopped responding. Its 2 collectors moved to nyc-netagent-03.',
  )
  expect(needsAttention(both('nyc-netagent-04', 'nyc-netagent-05'))).toBe(false)
})

// Collectors move in the order of the plan, so the collectors of the first machine, which come
// first, keep the room they find. When the second machine fails after it, only one of its three
// collectors finds room, and it is not covered. The first still is, and its banner stays.
test('twice: a newer failure that is not covered leaves the banner of an older one that is', () => {
  const s = failMachine(failMachine(running(4), ONE), TWO)

  expect(machinesOf(s, 1, 6)).toEqual([THREE, THREE, FOUR, FOUR, null, null])
  expect(failureBanner(s)).toBe(
    'nyc-netagent-01 stopped responding. Its 3 collectors moved to nyc-netagent-03 and nyc-netagent-04.',
  )
  expect(needsAttention(s)).toBe(true)
})

// During an upgrade: "Upgrade all" starts the first machine, with the others queued. If the machine
// being upgraded fails, its turn ends at once and it is not upgraded, so it is not done. It stays
// unavailable, and with room for its collectors on the others the queue goes on without it.
test('during an upgrade: the machine that fails stays unavailable, and the queue goes on', () => {
  const names = [ONE, TWO, THREE, FOUR]
  const upgrading = upgradeAll(offerUpgrade(running(4)))
  expect(upgrading.upgrade).toMatchObject({ current: ONE, queue: [TWO, THREE, FOUR] })
  const s = failMachine(upgrading, ONE)
  expect(isMachineAvailable(s, ONE)).toBe(false)

  // The next tick ends its turn, and the second machine starts.
  const now = advance(s)
  expect(now.upgrade).toMatchObject({ current: TWO, queue: [THREE, FOUR], done: [] })
  expect(names.map((name) => isMachineAvailable(now, name))).toEqual([false, false, true, true])

  // When the queue is done, the first machine is still the one that is down, on the old version.
  const end = settle(now)
  expect(end.upgrade).toMatchObject({ current: null, queue: [], done: [TWO, THREE, FOUR] })
  expect(names.map((name) => isMachineAvailable(end, name))).toEqual([false, true, true, true])
  expect(machineRows(end).map(({ status, version }) => [status, version])).toEqual([
    ['Offline', '2.4.0'], ['Online', '2.4.1'], ['Online', '2.4.1'], ['Online', '2.4.1'],
  ])
})

// Five machines share the collectors 3 / 3 / 2 / 2 / 2, and the last three are small: they hold
// three each, so each has room for one more. The three collectors of the second go one to each.
test('a banner names three machines as "A, B and C"', () => {
  const small = joined(liveOver(), 5)
  const sized = {
    ...small, machines: small.machines.map((m, i) => (i < 2 ? m : { ...m, vcpu: 2.25, memoryGb: 4.5 })),
  }
  const s = failMachine(settle(sized), TWO)

  expect(machinesOf(s, 4, 6)).toEqual([THREE, FOUR, 'nyc-netagent-05'])
  expect(failureBanner(s)).toBe(
    'nyc-netagent-02 stopped responding. ' +
      'Its 3 collectors moved to nyc-netagent-03, nyc-netagent-04 and nyc-netagent-05.',
  )
})

// A narrow scan is one collector on the first machine, and the second machine is the spare.
test('a banner counts one collector in the singular, and a machine with none has no banner', () => {
  const narrow = settle(joined(liveOver('10.64.0.0/22'), 2))

  expect(failureBanner(failMachine(narrow, ONE))).toBe(
    'nyc-netagent-01 stopped responding. Its 1 collector moved to nyc-netagent-02.',
  )
  // The spare holds nothing, so nothing moved: there is nothing to say, and nothing to attend to.
  const spare = failMachine(narrow, TWO)
  expect(spare.recovery.failed).toEqual([TWO])
  expect(failureBanner(spare)).toBeNull()
  expect(needsAttention(spare)).toBe(false)
})

// A save that names a failed machine before the start can only be one that was edited by hand. The
// same names after the start give a banner for the second machine, whose collectors find room on
// four machines, and a note for the first.
test('before monitoring has started there is nothing to say, whatever the save holds', () => {
  const live = running(4)
  const early = notStarted(live)
  const withFailed = (s: NetworkAgentState, name: string): NetworkAgentState => ({
    ...s, recovery: { ...s.recovery, failed: [name] },
  })

  expect(failureBanner(withFailed(live, TWO))).not.toBeNull()
  expect(listenerNote(withFailed(live, ONE))).not.toBeNull()
  expect(failureBanner(withFailed(early, TWO))).toBeNull()
  expect(listenerNote(withFailed(early, ONE))).toBeNull()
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

// The second of three machines has stopped responding, and a tick has gone by, which is what drops the
// old keys of its collectors, as it would before anyone presses "Replace machine". It has no room to
// spare: Collector 4 found room on the third machine and Collectors 5 to 8 wait.
const failedTwo = lazy(() => advance(failMachine(threeMachines(), TWO)))

// The same, with the replacement asked for and no tick since.
const replacingTwo = lazy(() => startReplacement(failedTwo(), TWO))

// The same once the replacement has joined: it waits REPLACE_WAIT_TICKS ticks, and the last joins it.
const backTwo = lazy(() => tick(replacingTwo(), REPLACE_WAIT_TICKS))

// What the screen says about the replacement of the second machine in the sample: the history has nine
// versions before it (installed, step 2, discovery, the sample's three rules, the start and two
// machines that joined).
const RESTORED_SAMPLE =
  'Restored from your saved setup (version 9, saved 2 days ago). No re-discovery needed.'

test('replace machine asks for a replacement of a machine that failed, waiting from no ticks', () => {
  const s = failedTwo()
  const asked = startReplacement(s, TWO)

  expect(asked.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
  expect({ ...asked, recovery: s.recovery }).toEqual(s)
  expect({ ...asked.recovery, replacing: null }).toEqual(s.recovery)
  expect(s.recovery.replacing).toBeNull()
  // The machine is down until the new one joins, and its collectors still wait.
  expect(isMachineFailed(asked, TWO)).toBe(true)
  expect(machinesOf(asked, 4, 8)).toEqual([THREE, null, null, null, null])
})

test('a failure with room to spare can be replaced too, and needs attention until it joins', () => {
  const covered = failMachine(fourMachines(), TWO)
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

// Three machines share the collectors 3 / 5 / 4. When the second stops responding, Collector 4 finds
// room on the third and Collectors 5 to 8 wait. Six ticks after "Replace machine" the new machine has
// joined under the name of the old one and has the collectors that waited for it, 5 to 8. Collector 4
// found room on the third machine and stays there, running: that leaves the third machine one above
// its four and the second one below its five, which is fair, so moving Collector 4 back would only
// start it again. The machines share the collectors 3 / 4 / 5, each within one of its count.
test('replace: six ticks later the machine is back under its name, with its collectors', () => {
  const before = threeMachines()
  const waiting = tick(replacingTwo(), REPLACE_WAIT_TICKS - 1)

  // Five ticks in, it is still down and its collectors still wait.
  expect(waiting.recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 5 })
  expect(machineRows(waiting).map(({ status }) => status)).toEqual(['Online', 'Offline', 'Online'])
  expect(machinesOf(waiting, 4, 8)).toEqual([THREE, null, null, null, null])
  expect(restoredText(waiting)).toBeNull()

  // The sixth tick joins it, in its place.
  const back = advance(waiting)
  expect(back.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 9, machine: TWO },
    replaced: [TWO],
  })
  expect(namesOf(back)).toEqual([ONE, TWO, THREE])
  expect(back.machines[1]).toEqual({ ...before.machines[1], status: 'connected' })
  expect(machineRows(back).map(({ status }) => status)).toEqual(['Online', 'Online', 'Online'])
  // Collectors 5 to 8, which waited, are back on it. Collector 4 is still on the third machine, and
  // the others are where they were.
  expect(machinesOf(back, 1, 12)).toEqual([
    ...Array(3).fill(ONE), THREE, ...Array(4).fill(TWO), ...Array(4).fill(THREE),
  ])
  expect(sizesOf(before)).toEqual([3, 5, 4])
  expect(sizesOf(back)).toEqual([3, 4, 5])
  expectWithinOne(sizesOf(back), sizesOf(before))
  expect(needsAttention(back)).toBe(false)
  expect(problems(back)).toEqual(problems(before))
  expect(restoredText(back)).toBe(RESTORED_SAMPLE)
})

// The collectors the replacement takes over are the ones that waited for it, Collectors 5 to 8, and
// they start again on it. Collector 4 is not one of them: it found room on the third machine, stays
// there and keeps running, with its ticks counting on, so it starts no more than once.
test('replace: the collectors it takes over start again, and run after STARTING_TICKS ticks', () => {
  const back = backTwo()
  const starting = [...Array(4).fill('running'), ...Array(4).fill('starting'), ...Array(4).fill('running')]

  expect(statusesOf(back)).toEqual(starting)
  expect(statusesOf(tick(back, STARTING_TICKS - 1))).toEqual(starting)
  expect(statusesOf(tick(back, STARTING_TICKS))).toEqual(Array(12).fill('running'))
  // Collector 4 is on the third machine and running in every one of those states, and never starting.
  let now = back
  for (let ticks = 0; ticks <= STARTING_TICKS; ticks++) {
    expect(machinesOf(now, 4, 4)).toEqual([THREE])
    expect(statusesOf(now)[3]).toBe('running')
    now = advance(now)
  }
  // Left to itself the demo ends with every collector running and nothing left to tick, the second
  // machine one below its five and the third one above its four.
  const end = settle(replacingTwo())
  expect(statusesOf(end)).toEqual(Array(12).fill('running'))
  expect(sizesOf(end)).toEqual([3, 4, 5])
  expectWithinOne(sizesOf(end), sizesOf(threeMachines()))
  expect(advance(end)).toBe(end)
})

// The install command pulls the latest Network Agent, so once a new version is on offer a machine
// that joins is on it (addMachine does the same for a machine that is added): the new machine is
// done. Before the offer there is no new version, and a machine that was upgraded before it failed
// is done already.
test('replace: the new machine joins on the new version when one is on offer', () => {
  const offered = offerUpgrade(threeMachines())
  const back = joinReplacement(startReplacement(failMachine(offered, TWO), TWO))
  expect(back.upgrade).toEqual({ ...offered.upgrade, done: [TWO] })
  expect(machineRows(back).map(({ version }) => version)).toEqual(['2.4.0', '2.4.1', '2.4.0'])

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
    { version: 9, what: 'nyc-netagent-03 joined', when: '2 days ago' },
    { version: 10, what: 'Replaced nyc-netagent-02', when: 'today' },
  ])
  expect(restoredText(backTwo())).toBe(RESTORED_SAMPLE)
})

// "When" is looked up by the version, so it follows the history: an older version was saved longer ago.
test.each([
  [1, '10 days ago'],
  [3, '8 days ago'],
  [5, '6 days ago'],
  [9, '2 days ago'],
])('restored text: version %i of nine was saved %s', (version, when) => {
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

// The full sample journey has 17 versions, the newest saved 2 days ago: the spec's example, with the
// sample's three rules among its versions.
const RESTORED_FULL =
  'Restored from your saved setup (version 17, saved 2 days ago). No re-discovery needed.'

// The setup history is a log that only grows, so the version a replacement was restored from keeps its
// place and its date whatever is saved after the replacement.
test('the restored sentence never moves, whatever is saved after the replacement', () => {
  const back = replaceRecorded(fullJourney(), TWO)

  expect(back.recovery.restored).toEqual({ version: 17, machine: TWO })
  expect(setupHistory(back).slice(-2)).toEqual([
    { version: 17, what: 'Upgraded to 2.4.1', when: '2 days ago' },
    { version: 18, what: 'Replaced nyc-netagent-02', when: 'today' },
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
    ['nyc-netagent-04 joined', addMachine],
  ]
  let now = back
  then.forEach(([what, change], i) => {
    now = recorded(now, change)

    expect(setupHistory(now)).toHaveLength(19 + i)
    expect(setupHistory(now)[18 + i]).toEqual({ version: 19 + i, what, when: 'today' })
    expect(restoredText(now)).toBe(RESTORED_FULL)
  })
})

// A version that the history does not have can not be said to have been saved at any time.
test.each([11, 99])('restored text: none for version %i, which the history does not have', (version) => {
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

  expect(first.recovery.restored).toEqual({ version: 10, machine: one })
  expect(second.recovery.restored).toEqual({ version: 11, machine: two })
  expect(second.recovery.replaced).toEqual([one, two])
  expect(setupHistory(second).slice(-3)).toEqual([
    { version: 10, what: 'nyc-netagent-04 joined', when: '2 days ago' },
    { version: 11, what: `Replaced ${one}`, when: 'today' },
    { version: 12, what: `Replaced ${two}`, when: 'today' },
  ])
  expect(restoredText(second)).toBe(
    'Restored from your saved setup (version 11, saved today). No re-discovery needed.',
  )
})

// Both machines have failed before either is replaced, so the second failure does not end the first
// replacement's line. Asking for the second replacement does, until that one joins.
test("a second replacement clears the first's line until it joins", () => {
  const both = recorded(fourMachines(), (s) => failMachine(s, TWO), (s) => failMachine(s, THREE), advance)
  const first = recorded(both, (s) => startReplacement(s, TWO), ...tickChanges(REPLACE_WAIT_TICKS))
  expect(restoredText(first)).toBe(
    'Restored from your saved setup (version 10, saved 2 days ago). No re-discovery needed.',
  )

  const asked = recorded(first, (s) => startReplacement(s, THREE))
  expect(asked.recovery.restored).toBeNull()
  expect(restoredText(asked)).toBeNull()
  const waiting = recorded(asked, ...tickChanges(REPLACE_WAIT_TICKS - 1))
  expect(waiting.recovery.replacing).not.toBeNull()
  expect(restoredText(waiting)).toBeNull()

  expect(restoredText(recorded(waiting, advance))).toBe(
    'Restored from your saved setup (version 11, saved today). No re-discovery needed.',
  )
})

// A fourth machine joins while the replacement waits. It is named as the demo names every machine,
// and it does not end the replacement: the second machine joins as well, and the four share the
// collectors 3 / 3 / 3 / 3.
test('a machine added meanwhile is named as usual, and does not end the replacement', () => {
  const waiting = tick(replacingTwo(), 2)
  const added = addMachine(waiting)

  expect(namesOf(added)).toEqual([ONE, TWO, THREE, FOUR])
  expect(added.recovery).toBe(waiting.recovery)

  const back = tick(added, REPLACE_WAIT_TICKS - 2)
  expect(back.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 10, machine: TWO },
    replaced: [TWO],
  })
  expect(namesOf(back)).toEqual([ONE, TWO, THREE, FOUR])

  // The fourth machine is in the history, so the replacement was restored from a later version.
  const end = settle(back)
  expect(placement(end).machines.map(({ collectorIds }) => collectorIds.length)).toEqual([3, 3, 3, 3])
  expect(Object.values(placement(end).machineOf)).not.toContain(null)
  expect(statusesOf(end)).toEqual(Array(12).fill('running'))
  expect(needsAttention(end)).toBe(false)
  expect(restoredText(end)).toBe(
    'Restored from your saved setup (version 10, saved 2 days ago). No re-discovery needed.',
  )
})

// With the second and the third of four machines down there is room for two of their six collectors.
// Replacing the second brings its collectors back, and the third stays down until its turn.
test('two failed: replacing one leaves the other down, and its turn comes after', () => {
  const both = advance(failMachine(failMachine(fourMachines(), TWO), THREE))
  const first = tick(startReplacement(both, TWO), REPLACE_WAIT_TICKS)

  expect(first.recovery.failed).toEqual([THREE])
  expect(first.recovery.replacing).toBeNull()
  expect(first.recovery.restored).toEqual({ version: 10, machine: TWO })
  expect([TWO, THREE].map((name) => isMachineAvailable(first, name))).toEqual([true, false])
  expect(machineRows(first).map(({ status }) => status)).toEqual(['Online', 'Online', 'Offline', 'Online'])

  const second = tick(startReplacement(first, THREE), REPLACE_WAIT_TICKS)
  expect(second.recovery.failed).toEqual([])
  expect(machineRows(second).map(({ status }) => status)).toEqual(['Online', 'Online', 'Online', 'Online'])
  // The message is about the last replacement. It was restored from the newest version of the setup
  // before it, which is the first replacement's, saved today, and the history ends with this one.
  expect(second.recovery.restored).toEqual({ version: 11, machine: THREE })
  expect(second.recovery.replaced).toEqual([TWO, THREE])
  expect(setupHistory(second).slice(-3)).toEqual([
    { version: 10, what: 'nyc-netagent-04 joined', when: '2 days ago' },
    { version: 11, what: 'Replaced nyc-netagent-02', when: 'today' },
    { version: 12, what: 'Replaced nyc-netagent-03', when: 'today' },
  ])
  expect(restoredText(second)).toBe(
    'Restored from your saved setup (version 11, saved today). No re-discovery needed.',
  )
})

// The machine with the listeners: when it is replaced the banner and the note about its address go.
test('the first machine: when it is replaced the banner and the listener note go', () => {
  const failed = advance(failMachine(fourMachines(), ONE))
  expect(failureBanner(failed)).not.toBeNull()
  expect(listenerNote(failed)).not.toBeNull()

  const back = tick(startReplacement(failed, ONE), REPLACE_WAIT_TICKS)
  expect(failureBanner(back)).toBeNull()
  expect(listenerNote(back)).toBeNull()
  expect(machinesOf(back, 1, 3)).toEqual([ONE, ONE, ONE])
  expect(back.recovery.restored).toEqual({ version: 10, machine: ONE })
  expect(needsAttention(back)).toBe(false)
})

// The new machine takes the place of the old one in the list of machines, and has the size the old one
// had, so the collectors that were on the old one fit on it. It joins connected, whatever the old one said.
test('the machine is put back in its place, with the size it had, connected', () => {
  const failed = failedTwo()
  const old = { vcpu: 2.25, memoryGb: 4.5, dockerVersion: '25.0', status: 'offline' as const }
  const resized = {
    ...failed, machines: failed.machines.map((m) => (m.name === TWO ? { ...m, ...old } : m)),
  }
  const back = joinReplacement(startReplacement(resized, TWO))

  expect(namesOf(back)).toEqual([ONE, TWO, THREE])
  expect(back.machines[1]).toEqual({ name: TWO, ...old, status: 'connected' })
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
  expect(joinToken(addMachine(backTwo()))).toBe(REPLACEMENT_TOKEN)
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
