import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { machineRows } from './fleet'
import { problems } from './fleetAlerts'
import { STARTING_TICKS, collectorStatuses } from './golive'
import { addMachine, isMachineAvailable, placement } from './machines'
import {
  REPLACEMENT_TOKEN, failMachine, failureBanner, listenerNote, setShareWithSupport,
} from './recovery'
import { advance } from './simulation'
import { needsAttention } from './summary'
import { joined, liveOver, running, settle } from './testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll } from './upgrade'

// Recovering from a machine that stops responding (step 8), on the presenter's sample: 9,870 devices
// in 12 collectors. Three machines share them 3 / 5 / 4, because the first one also runs the
// listeners and so holds fewer, and four share them 3 / 3 / 3 / 3. The first part of this file is
// about a machine failing and the second about "Share with New Relic Support".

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

// The same demo before Start monitoring was pressed.
const notStarted = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, status: 'setup', golive: { started: false, collectors: {} },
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
    failed: [], restored: 7, shareWithSupport: true,
    replacing: { name: TWO, token: REPLACEMENT_TOKEN, ticks: 3 },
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
// collectors of the first find room: Collectors 1 and 2 on the second, and 3 on the third.
test('the first machine: with room on the others its collectors move and the banner comes too', () => {
  const s = failMachine(running(4), ONE)

  expect(machinesOf(s, 1, 3)).toEqual([TWO, TWO, THREE])
  expect(failureBanner(s)).toBe(
    'nyc-netagent-01 stopped responding. Its 3 collectors moved to nyc-netagent-02 and nyc-netagent-03.',
  )
  expect(listenerNote(s)).toBe(noteFor('flow and syslog'))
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

// During an upgrade: "Upgrade all" starts the first machine, with the second and the third queued.
// If the machine being upgraded fails, it stays unavailable when its turn is over, and the queue
// goes on as it always does.
test('during an upgrade: the machine that fails stays unavailable, and the queue goes on', () => {
  const upgrading = upgradeAll(offerUpgrade(running()))
  expect(upgrading.upgrade).toMatchObject({ current: ONE, queue: [TWO, THREE] })
  const s = failMachine(upgrading, ONE)
  expect(isMachineAvailable(s, ONE)).toBe(false)

  let now = s
  for (let i = 0; i < UPGRADE_TICKS; i++) now = advance(now)
  expect(now.upgrade).toMatchObject({ current: TWO, queue: [THREE], done: [ONE] })
  expect([ONE, TWO, THREE].map((name) => isMachineAvailable(now, name))).toEqual([false, false, true])

  // When the queue is done, the first machine is still the one that is down.
  const end = settle(now)
  expect(end.upgrade).toMatchObject({ current: null, queue: [], done: [ONE, TWO, THREE] })
  expect([ONE, TWO, THREE].map((name) => isMachineAvailable(end, name))).toEqual([false, true, true])
  expect(machineRows(end).map(({ status }) => status)).toEqual(['Offline', 'Online', 'Online'])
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
    restored: 7,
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
