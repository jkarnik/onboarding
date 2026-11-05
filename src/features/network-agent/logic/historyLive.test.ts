import { expect, test } from 'vitest'
import type { DiscoverySnapshot, NetworkAgentState } from '../types'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { startMonitoring } from './golive'
import { setupHistory } from './history'
import {
  addCredential, moveCredential, removeCredential, replaceCredential, setExtraFlowListener, setFlow,
  setNeverScanText, setSyslog, setTargetsText,
} from './monitor'
import { addScheduled, triggerScheduledDiscovery } from './scheduled'
import {
  ALL_DEVICES, SAMPLE_RULE_VERSIONS, fullJourney, liveOver, readyToStart, recorded, settleRecorded,
} from './testStates'
import type { Change } from './testStates'

// Step 2 edited after monitoring has started: each change that is saved is a version of its own, saved
// today (the journey step `liveEdits` in history.ts). The versions are the net difference between the
// answers monitoring started with (`golive.baseline`) and the ones step 2 is saved with now (the
// snapshot applyLiveMonitor keeps), and the log only grows: a change undone is a version too. Every
// change here is made as step 2's button makes it, with step 2's setters and then applyLiveMonitor, and
// goes through the recorder as the store does.

// The sample as the app saves it from the press of Start monitoring: the log holds the ten versions
// up to "Started monitoring", which is the newest.
const started = (): NetworkAgentState => recorded(readyToStart(), startMonitoring)

// The same sample started with another step 2: `edit` is laid over step 2 before discovery is pressed
// the last time (and runs to its end, if the edit made it start over), so the baseline holds it.
const startedWith = (edit: Change): NetworkAgentState =>
  recorded(skipDiscovery(startDiscovery(edit(readyToStart()))), startMonitoring)

// A save of step 2 once live: the `edits` are laid over its answers, in turn, and then applied.
function save(...edits: Change[]): Change {
  return (s) => applyLiveMonitor(edits.reduce((step2, edit) => edit(step2), s))
}

// The edits step 2 offers, as the customer makes them.
const addRange = (line: string): Change => (s) =>
  setTargetsText(s, `${s.monitor.targetsText}\n${line}`)
const dropRange = (line: string): Change => (s) =>
  setTargetsText(s, s.monitor.targetsText.split('\n').filter((each) => each.trim() !== line).join('\n'))
const neverScan = (text: string): Change => (s) => setNeverScanText(s, text)
const syslog = (on: boolean): Change => (s) => setSyslog(s, on)
const flow = (on: boolean): Change => (s) => setFlow(s, on)
const extraFlow = (on: boolean): Change => (s) => setExtraFlowListener(s, on)
const addCommunity = (community: string): Change => (s) =>
  replaceCredential(addCredential(s, 'v2c'), {
    id: `cred-${s.monitor.nextCredentialSeq}`, version: 'v2c', community,
  })
const rotateCommunity = (community: string): Change => (s) =>
  replaceCredential(s, { id: 'cred-1', version: 'v2c', community })

// The state with some of the baseline's answers changed. A baseline from an older save does not have
// the credentials fingerprint or the answer about the extra flow listener, which this leaves out.
function withBaseline(s: NetworkAgentState, change: Partial<DiscoverySnapshot>): NetworkAgentState {
  if (s.golive.baseline === null) throw new Error('monitoring has not started')
  return { ...s, golive: { ...s.golive, baseline: { ...s.golive.baseline, ...change } } }
}

// What the versions say, oldest first, and what comes after "Started monitoring".
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)
function afterStart(s: NetworkAgentState): string[] {
  const list = whats(s)
  return list.slice(list.indexOf('Started monitoring') + 1)
}

// The last version of the history.
const newest = (s: NetworkAgentState) => setupHistory(s)[setupHistory(s).length - 1]

test('a range added, syslog turned off and a range removed are three versions, today, in order saved', () => {
  const live = started()
  const edited = recorded(
    live, save(addRange('10.20.0.0/16')), save(syslog(false)), save(dropRange('10.200.0.0/16')),
  )

  expect(afterStart(edited)).toEqual([
    "Added 10.20.0.0/16 to what's monitored",
    'Stopped the syslog listener',
    'Stopped monitoring 10.200.0.0/16',
  ])
  expect(setupHistory(edited).slice(-3).map(({ version, when }) => [version, when])).toEqual([
    [11, 'today'], [12, 'today'], [13, 'today'],
  ])
  // The versions before them keep their numbers, texts and days.
  expect(setupHistory(edited).slice(0, 10)).toEqual(setupHistory(live))
})

test('one save with several changes is ordered by meaning: ranges, listeners, credentials, never-scan', () => {
  const saved = recorded(started(), save(
    neverScan('10.64.60.0/24'), rotateCommunity('rotated-ro-9Zx4'), syslog(false), flow(false),
    dropRange('10.10.0.0/16'), addRange('10.20.0.0/16'),
  ))

  expect(afterStart(saved)).toEqual([
    "Added 10.20.0.0/16 to what's monitored",
    'Stopped monitoring 10.10.0.0/16',
    'Stopped the flow listener',
    'Stopped the syslog listener',
    'Changed the SNMP credentials',
    'Stopped scanning 10.64.60.0/24',
  ])
  expect(saved.history.versions.slice(10).every(({ today }) => today)).toBe(true)
})

test('turning syslog back on keeps the version that stopped it and adds one that started it', () => {
  const off = recorded(started(), save(syslog(false)))
  const on = recorded(off, save(syslog(true)))

  expect(afterStart(off)).toEqual(['Stopped the syslog listener'])
  expect(afterStart(on)).toEqual(['Stopped the syslog listener', 'Started the syslog listener'])
  expect(on.history.versions.slice(0, off.history.versions.length)).toEqual(off.history.versions)
  expect(newest(on)).toEqual({ version: 12, what: 'Started the syslog listener', when: 'today' })
  // Off again: the baseline has it on, so the net difference has a syslog item again and the log goes on.
  expect(afterStart(recorded(on, save(syslog(false))))).toEqual([
    'Stopped the syslog listener', 'Started the syslog listener', 'Stopped the syslog listener',
  ])
})

test('no edits is no version: nothing to save, or a change to step 2 that is not saved', () => {
  const live = started()

  expect(recorded(live, save())).toBe(live)
  expect(afterStart(live)).toEqual([])
  // Step 2 changed and left: the snapshot is what counts, and it is as monitoring started.
  const unsaved = recorded(live, syslog(false), addRange('10.20.0.0/16'), neverScan('10.64.60.0/24'))
  expect(unsaved.history).toBe(live.history)
  expect(afterStart(unsaved)).toEqual([])
})

test.each([
  ['a range added', addRange('10.20.0.0/16'), "Added 10.20.0.0/16 to what's monitored"],
  ['an IP added', addRange('10.64.21.14'), "Added 10.64.21.14 to what's monitored"],
  [
    'a start-end range added', addRange('10.30.0.1-10.30.0.99'),
    "Added 10.30.0.1-10.30.0.99 to what's monitored",
  ],
  ['a range of the baseline removed', dropRange('10.64.0.0/16'), 'Stopped monitoring 10.64.0.0/16'],
])('%s is one version, today', (_case, edit, said) => {
  const edited = recorded(started(), save(edit))

  expect(afterStart(edited)).toEqual([said])
  expect(newest(edited)).toEqual({ version: 11, what: said, when: 'today' })
})

test('a range added and taken out, or removed and put back, is a version each time', () => {
  const added = recorded(started(), save(addRange('10.20.0.0/16')))
  const out = recorded(added, save(dropRange('10.20.0.0/16')))
  expect(afterStart(out)).toEqual([
    "Added 10.20.0.0/16 to what's monitored", 'Stopped monitoring 10.20.0.0/16',
  ])

  const removed = recorded(started(), save(dropRange('10.64.0.0/16')))
  const back = recorded(removed, save(addRange('10.64.0.0/16')))
  expect(afterStart(back)).toEqual([
    'Stopped monitoring 10.64.0.0/16', "Added 10.64.0.0/16 to what's monitored",
  ])
  // A range typed over by another one is one gone and one new, in that order.
  const swapped = recorded(added, save(dropRange('10.20.0.0/16'), addRange('10.21.0.0/16')))
  expect(afterStart(swapped)).toEqual([
    "Added 10.20.0.0/16 to what's monitored", 'Stopped monitoring 10.20.0.0/16',
    "Added 10.21.0.0/16 to what's monitored",
  ])
})

test('ranges are compared as step 2 reads them: spaces, blank lines, order and repeats do not count', () => {
  const live = started()
  const retyped = save((s) =>
    setTargetsText(s, '\n  10.200.0.0/16 \n10.64.0.0/16\n\n10.10.0.0/16\n10.10.0.0/16\n'))

  expect(afterStart(recorded(live, retyped))).toEqual([])
  expect(recorded(live, retyped).history).toBe(live.history)
  // A line typed twice is one range.
  expect(afterStart(recorded(live, save(addRange('10.20.0.0/16'), addRange(' 10.20.0.0/16 '))))).toEqual([
    "Added 10.20.0.0/16 to what's monitored",
  ])
})

test('flow turned off, and on again, are versions that undo each other', () => {
  const off = recorded(started(), save(flow(false)))
  const on = recorded(off, save(flow(true)))

  expect(afterStart(off)).toEqual(['Stopped the flow listener'])
  expect(afterStart(on)).toEqual(['Stopped the flow listener', 'Started the flow listener'])
})

test('a listener the baseline had off is started, and stopped, the other way round', () => {
  const quiet = startedWith((s) => setSyslog(setFlow(s, false), false))
  const on = recorded(quiet, save(flow(true), syslog(true)))

  expect(afterStart(quiet)).toEqual([])
  expect(afterStart(on)).toEqual(['Started the flow listener', 'Started the syslog listener'])
  expect(afterStart(recorded(on, save(syslog(false))))).toEqual([
    'Started the flow listener', 'Started the syslog listener', 'Stopped the syslog listener',
  ])
})

test('the extra flow listener is a version of its own, and goes with flow when flow is turned off', () => {
  const extra = recorded(started(), save(extraFlow(true)))
  const without = recorded(extra, save(extraFlow(false)))
  const label = 'Cisco ASA, NBAR and Palo Alto flow'

  expect(afterStart(extra)).toEqual([`Started the ${label} listener`])
  expect(afterStart(without)).toEqual([`Started the ${label} listener`, `Stopped the ${label} listener`])
  // Flow off stops the extra listener beside it, which the baseline had on: two listeners, two versions.
  const both = startedWith(extraFlow(true))
  expect(afterStart(recorded(both, save(flow(false))))).toEqual([
    'Stopped the flow listener', `Stopped the ${label} listener`,
  ])
})

test('a baseline from before the extra flow listener was kept cannot tell a change to it', () => {
  const unknown = withBaseline(started(), { extraFlowListener: undefined })

  expect(afterStart(recorded(unknown, save(extraFlow(true))))).toEqual([])
  expect(afterStart(recorded(unknown, save(flow(false))))).toEqual(['Stopped the flow listener'])
  // Nor does the history worked out from the state show a difference that it can't tell.
  expect(afterStart({ ...unknown, history: { versions: [] } })).toEqual([])
})

test.each<[string, Change]>([
  ['a credential added', addCommunity('branch-ro-4Kd8')],
  ['a credential edited in place', rotateCommunity('rotated-ro-9Zx4')],
  ['a credential removed', (s) => removeCredential(s, 'cred-2')],
  ['the credentials tried in another order', (s) => moveCredential(s, 'cred-1', 1)],
])('%s is one version, "Changed the SNMP credentials", today', (_case, edit) => {
  const edited = recorded(started(), save(edit))

  expect(afterStart(edited)).toEqual(['Changed the SNMP credentials'])
  expect(newest(edited)).toEqual({ version: 11, what: 'Changed the SNMP credentials', when: 'today' })
})

test('a credential that is not finished is not tried, so adding one is no version', () => {
  const live = started()
  const unfinished = recorded(live, save((s) => addCredential(s, 'v3')))

  // Step 2 holds the new credential and the snapshot does not, so there is nothing to save.
  expect(unfinished.monitor.credentials).toHaveLength(3)
  expect(unfinished.discovery.snapshot).toBe(live.discovery.snapshot)
  expect(unfinished.history).toBe(live.history)
  expect(afterStart(recorded(live, save((s) => addCredential(s, 'v2c'))))).toEqual([])
})

test('every change to the credentials is a version while they differ from the baseline', () => {
  const first = recorded(started(), save(rotateCommunity('rotated-ro-9Zx4')))
  const second = recorded(first, save(rotateCommunity('rotated-again-7Qw2')))
  const third = recorded(second, save(addCommunity('branch-ro-4Kd8')))

  expect(afterStart(third)).toEqual(Array(3).fill('Changed the SNMP credentials'))
  // A save that leaves them as they are adds none for them.
  expect(afterStart(recorded(second, save(syslog(false))))).toEqual([
    'Changed the SNMP credentials', 'Changed the SNMP credentials', 'Stopped the syslog listener',
  ])
  // Changed back to what monitoring started with there is no difference left: the item goes, and its
  // undo, in the same words, is the version for the change back.
  expect(afterStart(recorded(first, save(rotateCommunity('acme-ro-7Rq2'))))).toEqual([
    'Changed the SNMP credentials', 'Changed the SNMP credentials',
  ])
})

test('a credential added and then removed is two versions of "Changed the SNMP credentials", both today', () => {
  const added = recorded(started(), save(addCommunity('branch-ro-4Kd8')))
  const lastId = (s: NetworkAgentState) => s.monitor.credentials[s.monitor.credentials.length - 1].id
  const removed = recorded(added, save((s) => removeCredential(s, lastId(s))))
  const entry = { step: 'liveEdits', key: 'credentials', what: 'Changed the SNMP credentials', today: true }

  // The credentials are as monitoring started, and the second save is still a saved change.
  expect(removed.discovery.snapshot?.credentialIds).toEqual(started().discovery.snapshot?.credentialIds)
  expect(afterStart(removed)).toEqual(Array(2).fill('Changed the SNMP credentials'))
  expect(removed.history.versions.slice(10)).toEqual([entry, entry])
  expect(setupHistory(removed).slice(-2).map(({ version, when }) => [version, when])).toEqual([
    [11, 'today'], [12, 'today'],
  ])
  // And the same again: added once more, it is a version, and removed again, one more.
  const again = recorded(
    removed, save(addCommunity('branch-ro-4Kd8')), save((s) => removeCredential(s, lastId(s))),
  )
  expect(afterStart(again)).toEqual(Array(4).fill('Changed the SNMP credentials'))
})

test('a baseline from before the fingerprint was kept cannot tell an edit in place, but tells ids', () => {
  const old = withBaseline(started(), { credentialsFingerprint: undefined })

  expect(afterStart(recorded(old, save(rotateCommunity('rotated-ro-9Zx4'))))).toEqual([])
  expect(afterStart(recorded(old, save(addCommunity('branch-ro-4Kd8'))))).toEqual([
    'Changed the SNMP credentials',
  ])
  expect(afterStart(recorded(old, save((s) => removeCredential(s, 'cred-2'))))).toEqual([
    'Changed the SNMP credentials',
  ])
  // The ids are tried in order, so the same ones in another order are a change the ids can tell.
  expect(afterStart(recorded(old, save((s) => moveCredential(s, 'cred-1', 1))))).toEqual([
    'Changed the SNMP credentials',
  ])
  expect(afterStart({ ...old, history: { versions: [] } })).toEqual([])
})

test('an entry added to the never-scan list stops the scanning of it, and taken off starts it again', () => {
  const added = recorded(started(), save(neverScan('10.64.60.0/24')))
  const off = recorded(added, save(neverScan('')))

  expect(afterStart(added)).toEqual(['Stopped scanning 10.64.60.0/24'])
  expect(afterStart(off)).toEqual(['Stopped scanning 10.64.60.0/24', 'Started scanning 10.64.60.0/24'])
})

test('an entry the baseline never scanned: taken off it starts scanning, put back it stops', () => {
  const never = startedWith(neverScan('10.64.60.0/24\n10.64.70.5'))
  const lifted = recorded(never, save(neverScan('10.64.70.5')))
  const back = recorded(lifted, save(neverScan('10.64.70.5\n10.64.60.0/24')))

  expect(afterStart(never)).toEqual([])
  expect(afterStart(lifted)).toEqual(['Started scanning 10.64.60.0/24'])
  expect(afterStart(back)).toEqual(['Started scanning 10.64.60.0/24', 'Stopped scanning 10.64.60.0/24'])
})

test('an old save with no baseline has no live edits to compare: the change is saved, no version is', () => {
  const live = started()
  const old = { ...live, golive: { ...live.golive, baseline: null } }
  const edited = recorded(
    old, save(addRange('10.20.0.0/16'), syslog(false), rotateCommunity('rotated-ro-9Zx4')),
  )

  expect(edited.discovery.snapshot?.targetsText).toContain('10.20.0.0/16')
  expect(afterStart(edited)).toEqual([])
  expect(edited.history).toBe(old.history)
})

test('each version is saved under the step liveEdits and its own key, today', () => {
  const edited = recorded(started(), save(
    addRange('10.20.0.0/16'), syslog(false), rotateCommunity('rotated-ro-9Zx4'), neverScan('10.64.60.0/24'),
    dropRange('10.200.0.0/16'),
  ))
  const entry = (key: string, what: string) => ({ step: 'liveEdits', key, what, today: true })

  expect(edited.history.versions.slice(10)).toEqual([
    entry('range:10.20.0.0/16', "Added 10.20.0.0/16 to what's monitored"),
    entry('range:10.200.0.0/16', 'Stopped monitoring 10.200.0.0/16'),
    entry('syslog', 'Stopped the syslog listener'),
    entry('credentials', 'Changed the SNMP credentials'),
    entry('never:10.64.60.0/24', 'Stopped scanning 10.64.60.0/24'),
  ])
})

test('after the full journey the edits are versions 17 and on, today, and version 16 keeps its day', () => {
  const full = fullJourney()
  const edited = recorded(full, save(addRange('10.20.0.0/16')), save(syslog(false)))

  expect(setupHistory(edited).slice(-3)).toEqual([
    { version: 16, what: 'Upgraded to 2.4.1', when: '2 days ago' },
    { version: 17, what: "Added 10.20.0.0/16 to what's monitored", when: 'today' },
    { version: 18, what: 'Stopped the syslog listener', when: 'today' },
  ])
  expect(setupHistory(edited).slice(0, 16)).toEqual(setupHistory(full))
})

// What the customer decided about the scheduled discovery's 14 devices is one version for good. What
// step 2 reaches is another matter: it moves with every save, and the devices of a range that is out
// of step 2 are out of the review list while it is. The count is of the decisions, not of the devices
// in scope, so a range that goes and comes back does not take the version away and make it again.
test('after the event was decided, a range taken out and put back saves no second "Added 14 devices"', () => {
  const full = fullJourney()
  const out = recorded(full, save(dropRange('10.10.0.0/16')))
  const back = recorded(out, save(addRange('10.10.0.0/16')))

  expect(whats(full)).toContain('Added 14 devices')
  expect(whats(out).slice(16)).toEqual(['Stopped monitoring 10.10.0.0/16'])
  expect(whats(back).slice(16)).toEqual([
    'Stopped monitoring 10.10.0.0/16', "Added 10.10.0.0/16 to what's monitored",
  ])
})

// Data center 2's range holds nine of the 14, so while it is the only one back, nine are in scope.
test('and so is putting back only the range of data center 2, and then the whole range', () => {
  const out = recorded(fullJourney(), save(dropRange('10.10.0.0/16')))
  const some = recorded(out, save(addRange('10.10.16.0/21')))
  const all = recorded(some, save(addRange('10.10.0.0/16')))

  expect(whats(some).slice(16)).toEqual([
    'Stopped monitoring 10.10.0.0/16', "Added 10.10.16.0/21 to what's monitored",
  ])
  expect(whats(all).slice(16, 18)).toEqual(whats(some).slice(16))
  expect(whats(all).filter((what) => /^Added \d+ devices?$/.test(what))).toEqual(['Added 14 devices'])
})

// The version is made when the last device is decided, and a range that goes while some are still
// waiting does not make it early: with the range out nothing is in the review list, yet 13 of the 14
// are all that was decided.
test('the event is saved when its last device is decided, not when a range takes the rest out of scope', () => {
  const waiting = recorded(
    started(), triggerScheduledDiscovery, (s) => addScheduled(s, ALL_DEVICES.slice(0, 13)),
  )
  const out = recorded(waiting, save(dropRange('10.10.0.0/16')))
  const back = recorded(out, save(addRange('10.10.0.0/16')))
  const decided = recorded(back, (s) => addScheduled(s, ALL_DEVICES.slice(13)))

  expect(afterStart(out)).toEqual(['Stopped monitoring 10.10.0.0/16'])
  expect(afterStart(back)).toEqual(['Stopped monitoring 10.10.0.0/16', "Added 10.10.0.0/16 to what's monitored"])
  expect(afterStart(decided)).toEqual([...afterStart(back), 'Added 14 devices'])
})

test('the ticks after a save, and the scan of the added range ending, add no version', () => {
  const saved = recorded(started(), save(addRange('10.20.0.0/16')))
  const ticked = settleRecorded(saved)

  expect(saved.discovery.extraScan).not.toBeNull()
  expect(ticked.discovery.extraScan?.ticks).toBeGreaterThan(0)
  expect(ticked.history.versions).toEqual(saved.history.versions)
})

test('a live demo with no log starts it from the versions worked out, and the edit follows', () => {
  const old = liveOver()
  const edited = recorded(old, save(syslog(false)))

  expect(old.history.versions).toEqual([])
  expect(whats(edited)).toEqual([
    'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    'Discovered 10,214 devices',
    ...SAMPLE_RULE_VERSIONS,
    'Started monitoring',
    'Stopped the syslog listener',
  ])
})

test('worked out from the state, the edits come after the upgrade and before a replacement', () => {
  const edited = recorded(fullJourney(), save(addRange('10.20.0.0/16')))
  const worked = {
    ...edited, history: { versions: [] },
    recovery: { ...edited.recovery, replaced: ['nyc-netagent-02'] },
  }

  expect(whats(worked).slice(-3)).toEqual([
    'Upgraded to 2.4.1', "Added 10.20.0.0/16 to what's monitored", 'Replaced nyc-netagent-02',
  ])
})
