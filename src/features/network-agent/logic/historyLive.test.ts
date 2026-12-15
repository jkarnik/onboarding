import { expect, test } from 'vitest'
import { SAMPLE_CREDENTIALS, SAMPLE_NEVER_SCAN, SAMPLE_SECRET } from '../data/sampleData'
import type { Cluster, DiscoverySnapshot, NetworkAgentState } from '../types'
import { newClusterDraft, removeCluster, renameCluster, saveCluster } from './clusterEdits'
import { startRoles } from './containers'
import {
  applyLiveMonitor, devicesInForce, discardLiveMonitor, extraScanView, liveMonitorAction, skipDiscovery,
  snapshotOfStep2, startDiscovery,
} from './discovery'
import { addExclusionRule, removeExclusionRule } from './exclusions'
import { liveSaveLine, setupHistory } from './history'
import { setInstallProxy, setRegistryAddress, setRegistrySource } from './install'
import {
  addCredential, moveCredential, removeCredential, replaceCredential, setFlow,
  setNeverScanText, setSyslog, setTargetsText, setTraps,
} from './monitor'
import { setDefault, setOfflineAfter } from './polling'
import { addScheduled, triggerScheduledDiscovery } from './scheduled'
import { setSecretManagerKind, setSecretVaultName } from './secretManagers'
import { setSetupMode } from './setup'
import { inTargets, ipToNumber, parseTargets } from './targets'
import {
  ALL_DEVICES, SAMPLE_RULE_VERSIONS, fullJourney, live as liveFleet, liveOver, readyToStart, recorded,
  secretLive, settleRecorded, withPingOnly,
} from './testStates'
import type { Change } from './testStates'

// Step 2 edited after monitoring has started: each change that is saved is a version of its own, saved
// today (the journey step `liveEdits` in history.ts). The versions are the net difference between the
// answers monitoring started with (`golive.baseline`) and the ones step 2 is saved with now (the
// snapshot applyLiveMonitor keeps), and the log only grows: a change undone is a version too. Every
// change here is made as step 2's button makes it, with step 2's setters and then applyLiveMonitor, and
// goes through the recorder as the store does.

// The sample as the app saves it from the press of Start monitoring: the log holds the nine versions
// up to "Started monitoring", which is the newest.
const started = (): NetworkAgentState => recorded(readyToStart(), startRoles)

// The same sample started with another step 2: `edit` is laid over step 2 before discovery is pressed
// the last time (and runs to its end, if the edit made it start over), so the baseline holds it.
const startedWith = (edit: Change): NetworkAgentState =>
  recorded(skipDiscovery(startDiscovery(edit(readyToStart()))), startRoles)

// A save of step 2 once live: the `edits` are laid over its answers, in turn, and then applied.
function save(...edits: Change[]): Change {
  return (s) => applyLiveMonitor(edits.reduce((step2, edit) => edit(step2), s))
}

// The edits step 2 offers, as the customer makes them.
const addRange = (line: string): Change => (s) =>
  setTargetsText(s, `${s.monitor.targetsText}\n${line}`)
const dropRange = (line: string): Change => (s) =>
  setTargetsText(s, s.monitor.targetsText.split('\n').filter((each) => each.trim() !== line).join('\n'))
// The setup's Never scan list: the lab the sample never scans (SAMPLE_NEVER_SCAN) stays on it, and the
// lines of `text` are put with it, so an empty `text` is the list as monitoring started.
const neverScan = (text: string): Change => (s) =>
  setNeverScanText(s, [SAMPLE_NEVER_SCAN, text].filter((line) => line !== '').join('\n'))
const syslog = (on: boolean): Change => (s) => setSyslog(s, on)
const flow = (on: boolean): Change => (s) => setFlow(s, on)
const addCommunity = (community: string): Change => (s) =>
  replaceCredential(addCredential(s, 'v2c'), {
    id: `cred-${s.monitor.nextCredentialSeq}`, version: 'v2c', community,
  })
const rotateCommunity = (community: string): Change => (s) =>
  replaceCredential(s, { id: 'cred-1', version: 'v2c', community })

// The state with some of the baseline's answers changed. A baseline from an older save does not have
// the credentials fingerprint, which this leaves out.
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
    'Stopped collecting syslog',
    'Stopped monitoring 10.200.0.0/16',
  ])
  expect(setupHistory(edited).slice(-3).map(({ version, when }) => [version, when])).toEqual([
    [10, 'today'], [11, 'today'], [12, 'today'],
  ])
  // The versions before them keep their numbers, texts and days.
  expect(setupHistory(edited).slice(0, 9)).toEqual(setupHistory(live))
})

test('one save with several changes is ordered by meaning: ranges, listeners, credentials, never-scan', () => {
  const saved = recorded(started(), save(
    neverScan('10.64.60.0/24'), rotateCommunity('rotated-ro-9Zx4'), syslog(false), flow(false),
    dropRange('10.10.0.0/16'), addRange('10.20.0.0/16'),
  ))

  expect(afterStart(saved)).toEqual([
    "Added 10.20.0.0/16 to what's monitored",
    'Stopped monitoring 10.10.0.0/16',
    'Stopped collecting flow',
    'Stopped collecting syslog',
    'Changed the SNMP credentials',
    'Stopped scanning 10.64.60.0/24',
  ])
  expect(saved.history.versions.slice(9).every(({ today }) => today)).toBe(true)
})

test('turning syslog back on keeps the version that stopped it and adds one that started it', () => {
  const off = recorded(started(), save(syslog(false)))
  const on = recorded(off, save(syslog(true)))

  expect(afterStart(off)).toEqual(['Stopped collecting syslog'])
  expect(afterStart(on)).toEqual(['Stopped collecting syslog', 'Started collecting syslog'])
  expect(on.history.versions.slice(0, off.history.versions.length)).toEqual(off.history.versions)
  expect(newest(on)).toEqual({ version: 11, what: 'Started collecting syslog', when: 'today' })
  // Off again: the baseline has it on, so the net difference has a syslog item again and the log goes on.
  expect(afterStart(recorded(on, save(syslog(false))))).toEqual([
    'Stopped collecting syslog', 'Started collecting syslog', 'Stopped collecting syslog',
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
  expect(newest(edited)).toEqual({ version: 10, what: said, when: 'today' })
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

  expect(afterStart(off)).toEqual(['Stopped collecting flow'])
  expect(afterStart(on)).toEqual(['Stopped collecting flow', 'Started collecting flow'])
})

test('a listener the baseline had off is started, and stopped, the other way round', () => {
  const quiet = startedWith((s) => setSyslog(setFlow(s, false), false))
  const on = recorded(quiet, save(flow(true), syslog(true)))

  expect(afterStart(quiet)).toEqual([])
  expect(afterStart(on)).toEqual(['Started collecting flow', 'Started collecting syslog'])
  expect(afterStart(recorded(on, save(syslog(false))))).toEqual([
    'Started collecting flow', 'Started collecting syslog', 'Stopped collecting syslog',
  ])
})

test.each<[string, Change]>([
  ['a credential added', addCommunity('branch-ro-4Kd8')],
  ['a credential edited in place', rotateCommunity('rotated-ro-9Zx4')],
  ['a credential removed', (s) => removeCredential(s, 'cred-2')],
  ['the credentials tried in another order', (s) => moveCredential(s, 'cred-1', 1)],
])('%s is one version, "Changed the SNMP credentials", today', (_case, edit) => {
  const edited = recorded(started(), save(edit))

  expect(afterStart(edited)).toEqual(['Changed the SNMP credentials'])
  expect(newest(edited)).toEqual({ version: 10, what: 'Changed the SNMP credentials', when: 'today' })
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
    'Changed the SNMP credentials', 'Changed the SNMP credentials', 'Stopped collecting syslog',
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
  expect(removed.history.versions.slice(9)).toEqual([entry, entry])
  expect(setupHistory(removed).slice(-2).map(({ version, when }) => [version, when])).toEqual([
    [10, 'today'], [11, 'today'],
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

  expect(edited.history.versions.slice(9)).toEqual([
    entry('range:10.20.0.0/16', "Added 10.20.0.0/16 to what's monitored"),
    entry('range:10.200.0.0/16', 'Stopped monitoring 10.200.0.0/16'),
    entry('syslog', 'Stopped collecting syslog'),
    entry('credentials', 'Changed the SNMP credentials'),
    entry('never:10.64.60.0/24', 'Stopped scanning 10.64.60.0/24'),
  ])
})

test('after the full journey the edits are versions 16 and on, today, and version 15 keeps its day', () => {
  const full = fullJourney()
  const edited = recorded(full, save(addRange('10.20.0.0/16')), save(syslog(false)))

  expect(setupHistory(edited).slice(-3)).toEqual([
    { version: 15, what: 'Upgraded to 2.4.1', when: '2 days ago' },
    { version: 16, what: "Added 10.20.0.0/16 to what's monitored", when: 'today' },
    { version: 17, what: 'Stopped collecting syslog', when: 'today' },
  ])
  expect(setupHistory(edited).slice(0, 15)).toEqual(setupHistory(full))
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
  expect(whats(out).slice(15)).toEqual(['Stopped monitoring 10.10.0.0/16'])
  expect(whats(back).slice(15)).toEqual([
    'Stopped monitoring 10.10.0.0/16', "Added 10.10.0.0/16 to what's monitored",
  ])
})

// Data center 2's range holds nine of the 14, so while it is the only one back, nine are in scope.
test('and so is putting back only the range of data center 2, and then the whole range', () => {
  const out = recorded(fullJourney(), save(dropRange('10.10.0.0/16')))
  const some = recorded(out, save(addRange('10.10.16.0/21')))
  const all = recorded(some, save(addRange('10.10.0.0/16')))

  expect(whats(some).slice(15)).toEqual([
    'Stopped monitoring 10.10.0.0/16', "Added 10.10.16.0/21 to what's monitored",
  ])
  expect(whats(all).slice(15, 17)).toEqual(whats(some).slice(15))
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

// A scan of added ranges holds back the devices inside them until it ends (devicesInForce, discovery.ts),
// and a rule is named for the devices in force (kindsRemoved, history.ts), so while the scan runs a rule
// that only those devices match is named as one that removes none, "devices". A save made meanwhile that
// removes no device tells nothing of them either, and the scan ending adds no version. The stores' range
// holds the Polycom phones, which the first discovery, over the other two ranges, did not reach.
const STORES_RANGE = '10.64.0.0/16'
const inStores = (device: { ip: string }): boolean =>
  inTargets(parseTargets(STORES_RANGE).entries, ipToNumber(device.ip) ?? -1)
// The Polycom rule taken out and made again, which names it for the devices in force at that moment.
const renewPolycom: Change = (s) => {
  const rule = s.review.rules.find(({ value }) => value === 'Polycom')
  if (rule === undefined) throw new Error('the demo has no Polycom rule')
  return addExclusionRule(removeExclusionRule(s, rule.id), 'mac-vendor', 'Polycom')
}

test('the devices a running scan of added ranges holds back are not in force, so no rule or save names them', () => {
  const live = startedWith((s) => setTargetsText(s, '10.10.0.0/16\n10.200.0.0/16'))
  const scanning = recorded(live, save(addRange(STORES_RANGE)))
  const ids = (s: NetworkAgentState) => devicesInForce(s).map(({ id }) => id)

  // The scan runs, and the devices inside it are out of force, as they were before the save.
  expect(extraScanView(scanning)?.running).toBe(true)
  expect(devicesInForce(live).some(inStores)).toBe(false)
  expect(ids(scanning)).toEqual(ids(live))
  expect(afterStart(scanning)).toEqual([`Added ${STORES_RANGE} to what's monitored`])
  // A save made while it runs that removes no device says only what it changed.
  const saved = recorded(scanning, save(syslog(false)))
  expect(ids(saved)).toEqual(ids(live))
  expect(after(saved, scanning)).toEqual(['Stopped collecting syslog'])
  // The Polycom rule made again meanwhile removes no phone yet: it is named for "devices".
  expect(after(recorded(scanning, renewPolycom), scanning)).toEqual([
    'Stopped excluding devices by MAC vendor Polycom', 'Excluded devices by MAC vendor Polycom',
  ])
  // The scan ending adds no version, and the same rule made again then removes the phones.
  const ended = settleRecorded(scanning)
  expect(extraScanView(ended)?.running).toBe(false)
  expect(ended.history.versions).toEqual(scanning.history.versions)
  expect(devicesInForce(ended).some(inStores)).toBe(true)
  expect(after(recorded(ended, renewPolycom), ended)).toEqual([
    'Stopped excluding phones by MAC vendor Polycom', 'Excluded phones by MAC vendor Polycom',
  ])
})

test('a live demo with no log starts it from the versions worked out, and the edit follows', () => {
  const old = liveOver()
  const edited = recorded(old, save(syslog(false)))

  expect(old.history.versions).toEqual([])
  expect(whats(edited)).toEqual([
    'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    // The lab is on the sample's Never scan list, so it is never found.
    'Discovered 10,150 devices',
    ...SAMPLE_RULE_VERSIONS,
    'Started monitoring',
    'Stopped collecting syslog',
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

// The install settings, traps, ping only and the offline count, once live: each change is a version, and
// the ones that are undone are told again, as a change the other way. The log is a state's own, so each
// one starts from the state the change is made on.

test('simple after advanced is "Switched to a simple setup", and the same mode again is nothing', () => {
  const advanced = recorded(started(), (s) => setSetupMode(s, 'advanced'))
  const simple = recorded(advanced, (s) => setSetupMode(s, 'simple'))

  expect(afterStart(simple)).toEqual(['Switched to an advanced setup', 'Switched to a simple setup'])
  expect(recorded(simple, (s) => setSetupMode(s, 'simple')).history).toBe(simple.history)
  expect(newest(simple)).toEqual({ version: 11, what: 'Switched to a simple setup', when: 'today' })
})

test('the proxy is set, changed and removed, each a version, and a space after it is none', () => {
  const set = recorded(started(), (s) => setInstallProxy(s, 'http://proxy.acme.com:3128'))
  const spaced = recorded(set, (s) => setInstallProxy(s, 'http://proxy.acme.com:3128 '))
  const changed = recorded(spaced, (s) => setInstallProxy(s, 'http://proxy2.acme.com:3128'))
  const removed = recorded(changed, (s) => setInstallProxy(s, '  '))

  expect(afterStart(set)).toEqual(['Set the proxy'])
  expect(spaced.history).toBe(set.history)
  expect(afterStart(changed)).toEqual(['Set the proxy', 'Changed the proxy'])
  expect(afterStart(removed)).toEqual(['Set the proxy', 'Changed the proxy', 'Removed the proxy'])
})

// A live setup that pulls its images from the company's registry.
const withRegistry = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, install: { ...s.install, registry: { source: 'company', address: 'artifactory.acme.com/netops' } },
})

test('the registry address changed is a version, and a space after it is none', () => {
  const live = withRegistry(started())
  const changed = recorded(live, (s) => setRegistryAddress(s, 'artifactory.acme.com/netops-mirror'))

  expect(afterStart(changed)).toEqual(['Changed the registry address'])
  expect(recorded(changed, (s) => setRegistryAddress(s, 'artifactory.acme.com/netops-mirror ')).history)
    .toBe(changed.history)
})

// A closing slash is not part of the address as the install command uses it, so no image changes.
test('a closing slash added to or dropped from the registry address is no version', () => {
  const live = withRegistry(started())
  const slash = recorded(live, (s) => setRegistryAddress(s, 'artifactory.acme.com/netops/'))
  expect(slash.history).toBe(live.history)
  const slashes = recorded(slash, (s) => setRegistryAddress(s, ' artifactory.acme.com/netops// '))
  expect(slashes.history).toBe(live.history)
  expect(recorded(slashes, (s) => setRegistryAddress(s, 'artifactory.acme.com/netops')).history)
    .toBe(live.history)
  // Another address is still a version.
  expect(afterStart(recorded(slash, (s) => setRegistryAddress(s, 'artifactory.acme.com/other/'))))
    .toEqual(['Changed the registry address'])
})

test('pulling from New Relic\'s registry or the company\'s instead changes where the images come from', () => {
  const live = withRegistry(started())
  const back = recorded(live, (s) => setRegistrySource(s, 'new-relic'))
  const again = recorded(back, (s) => setRegistrySource(s, 'company'))

  expect(afterStart(back)).toEqual(["Switched to New Relic's registry"])
  expect(afterStart(again)).toEqual(["Switched to New Relic's registry", "Switched to your company's registry"])
  // An address typed while New Relic's registry is the one in use changes nothing yet.
  expect(recorded(back, (s) => setRegistryAddress(s, 'other.acme.com/x')).history).toBe(back.history)
})

// Traps wait for Save changes like flow and syslog, so a version is made, and dated, at the save.
const traps = (on: boolean): Change => (s) => setTraps(s, on)

test('traps turned on and off are versions made at Save changes, and none before it', () => {
  const live = started()
  const waiting = recorded(live, traps(true))
  const on = recorded(live, save(traps(true)))
  const off = recorded(on, save(traps(false)))

  expect(waiting.history).toBe(live.history)
  expect(afterStart(on)).toEqual(['Turned traps on'])
  expect(newest(on)).toEqual({ version: 10, what: 'Turned traps on', when: 'today' })
  expect(afterStart(off)).toEqual(['Turned traps on', 'Turned traps off'])
  // The same answer saved again is no change, and an answer put back before the save is none either.
  expect(recorded(on, save(traps(true))).history).toBe(on.history)
  expect(recorded(live, save(traps(true), traps(false))).history).toBe(live.history)
})

test('traps saved with other changes are a version beside theirs, and Discard leaves none', () => {
  const live = started()
  const both = recorded(live, save(syslog(false), traps(true)))
  expect(afterStart(both)).toEqual(expect.arrayContaining(['Stopped collecting syslog', 'Turned traps on']))
  expect(afterStart(both)).toHaveLength(2)
  const discarded = recorded(live, traps(true), discardLiveMonitor)
  expect(discarded.history).toBe(live.history)
  expect(discarded.monitor.traps).toBe(false)
})

test('step 2\'s button names the traps answer it saves, and the line goes once it is saved', () => {
  const live = started()
  expect(liveSaveLine(setTraps(live, true))).toBe('Applies at once, with no restarts. Turns traps on.')
  expect(liveSaveLine(setSyslog(setTraps(live, true), false)))
    .toBe('Applies at once, with no restarts. Stops collecting syslog; turns traps on.')
  expect(liveSaveLine(save(traps(true))(live))).toBeNull()
  expect(liveSaveLine(setTraps(save(traps(true))(live), false)))
    .toBe('Applies at once, with no restarts. Turns traps off.')
})

test('devices moved to ping only are one version, and moved back another, counted as they are moved', () => {
  const live = started()
  const moved = recorded(live, (s) => withPingOnly(s, 58))
  const back = recorded(moved, (s) => (
    { ...s, review: { ...s.review, pingOnly: s.review.pingOnly.slice(1) } }
  ))

  expect(afterStart(moved)).toEqual(['Moved 58 devices to ping only'])
  expect(afterStart(back)).toEqual(['Moved 58 devices to ping only', 'Moved 1 device back to SNMP'])
  expect(newest(back)).toEqual({ version: 11, what: 'Moved 1 device back to SNMP', when: 'today' })
})

test('devices moved both ways in one change are told moved to ping only first, then back', () => {
  const live = started()
  const ids = withPingOnly(live, 5).review.pingOnly
  const pingOnly = (list: string[]): Change => (s) => ({ ...s, review: { ...s.review, pingOnly: list } })
  const moved = recorded(live, pingOnly(ids.slice(0, 3)))
  const swapped = recorded(moved, pingOnly(ids.slice(2)))

  expect(afterStart(swapped)).toEqual([
    'Moved 3 devices to ping only', 'Moved 2 devices to ping only', 'Moved 2 devices back to SNMP',
  ])
})

test('the offline count changed is "Offline after: 3 → 5 missed pings in a row", and undone says it again', () => {
  const five = recorded(started(), (s) => setOfflineAfter(s, 5))
  const three = recorded(five, (s) => setOfflineAfter(s, 3))
  const one = recorded(three, (s) => setOfflineAfter(s, 1))

  expect(afterStart(five)).toEqual(['Offline after: 3 → 5 missed pings in a row'])
  expect(afterStart(three)).toEqual([
    'Offline after: 3 → 5 missed pings in a row', 'Offline after: 5 → 3 missed pings in a row',
  ])
  expect(newest(one).what).toBe('Offline after: 3 → 1 missed ping in a row')
  expect(newest(one).when).toBe('today')
})

test('the offline count comes after the polling defaults and before a profile\'s own polling', () => {
  const live = started()
  const edited = recorded(live, (s) => setOfflineAfter(setDefault(s, 'ping', { on: true, seconds: 120 }), 4))

  expect(afterStart(edited)).toEqual([
    'Set the Ping default to every 2 min', 'Offline after: 3 → 4 missed pings in a row',
  ])
})

// Clusters, once live. Each is told from the clusters in force before a change and after it, so what a
// cluster of step 2 says is in force at the save of step 2 (a new cluster at the save that puts it in
// force), and a rename or a removal at once. A save of step 2 that changes only a cluster is one that
// applyLiveMonitor takes (sameAnswers, logic/discovery.ts, compares the clusters), so each of these
// tests saves as step 2's button does (`save`).

const DATA_CENTER_RANGES = '10.10.0.0/20\n10.10.16.0/21'
const NEVER = '10.10.8.61-10.10.8.110'

// An advanced setup with the cluster Data center, on its ranges and the setup's credentials, with
// nothing of its own.
const addDataCenter: Change = (s) => saveCluster(
  { ...s, mode: 'advanced' },
  { ...newClusterDraft(), name: 'Data center', targetsText: DATA_CENTER_RANGES },
)

// The advanced setup alone, for the tests that add the cluster after go live.
const advanced: Change = (s) => ({ ...s, mode: 'advanced' })

// Step 2's cluster with the fields of `patch` laid over it, saved as the cluster screen saves it.
const editCluster = (patch: Partial<Cluster>, id = 'data-center'): Change => (s) => {
  const kept = s.monitor.clusters.find((c) => c.id === id)
  if (kept === undefined) throw new Error(`step 2 has no cluster ${id}`)
  return saveCluster(s, { ...kept, ...patch })
}

// Removing a cluster and renaming one, which are in force at once.
const dropCluster = (id: string): Change => (s) => removeCluster(s, id)
const renameTo = (id: string, name: string): Change => (s) => renameCluster(s, id, name)

// Step 2 with the edits laid over it, in turn, put in the snapshot in force as it stands. It is only for
// the sample before its first discovery is done, which a save (applyLiveMonitor) does not take.
const putStep2InForce = (...edits: Change[]): Change => (s) => {
  const step2 = edits.reduce((now, edit) => edit(now), s)
  return { ...step2, discovery: { ...step2.discovery, snapshot: snapshotOfStep2(step2) } }
}

// The sample started with the clusters the edit adds already in force. Start discovery takes no cluster
// into the snapshot of a first discovery that is done (phase 09 owns clusters added later), so the
// snapshot takes step 2 as a save does, and monitoring starts with it as its baseline.
const startedWithClusters = (edit: Change): NetworkAgentState =>
  recorded(putStep2InForce(edit)(readyToStart()), startRoles)

// What the history says after the versions the start already had, from the one before `from`.
const after = (s: NetworkAgentState, from: NetworkAgentState): string[] =>
  whats(s).slice(whats(from).length)

const inDataCenter = (what: string): string => `${what} in the cluster Data center`

test('Data center\'s Never scan is one version, then flow and syslog move onto its machines', () => {
  const live = startedWithClusters(addDataCenter)
  const lists = recorded(live, save(editCluster({ neverScanText: NEVER })))
  const on = recorded(lists, save(editCluster({
    flow: true, flowRate: '4,000', syslog: true, syslogRate: '800',
  })))

  expect(afterStart(live)).toEqual([])
  expect(afterStart(lists)).toEqual([inDataCenter(`Stopped scanning ${NEVER}`)])
  expect(after(on, lists)).toEqual([
    "Moved Data center's flow onto its own machines", "Moved Data center's syslog onto its own machines",
  ])
  expect(setupHistory(on).slice(-3).every(({ when }) => when === 'today')).toBe(true)
})

test('a volume changed while it keeps the kind, a line taken off and the kind moved back are versions', () => {
  const on = recorded(startedWithClusters(addDataCenter), save(editCluster({
    neverScanText: NEVER, flow: true, flowRate: '4,000', syslog: true, syslogRate: '800',
  })))
  const flowUp = recorded(on, save(editCluster({ flowRate: '5,000', neverScanText: '' })))
  const flowOff = recorded(flowUp, save(editCluster({ flow: false })))
  const syslogUp = recorded(flowOff, save(editCluster({ syslogRate: '1,200' })))
  const syslogOff = recorded(syslogUp, save(editCluster({ syslog: false })))

  expect(after(flowUp, on)).toEqual([
    inDataCenter(`Started scanning ${NEVER}`),
    'Expected flow in the cluster Data center: 4,000 → 5,000 records a second',
  ])
  expect(after(flowOff, flowUp)).toEqual(["Moved Data center's flow back to the setup's machines"])
  expect(after(syslogUp, flowOff)).toEqual([
    'Expected syslog in the cluster Data center: 800 → 1,200 messages a second',
  ])
  expect(after(syslogOff, syslogUp)).toEqual(["Moved Data center's syslog back to the setup's machines"])
})

test('a cluster added after go live is "Added the cluster" alone, and its lists are told from the next save', () => {
  const live = startedWith(advanced)
  const added = recorded(live, save(addDataCenter))
  const listed = recorded(added, save(editCluster({ neverScanText: NEVER })))
  const removed = recorded(listed, dropCluster('data-center'))

  expect(afterStart(added)).toEqual(['Added the cluster Data center'])
  expect(after(listed, added)).toEqual([inDataCenter(`Stopped scanning ${NEVER}`)])
  // A removal is in force at once, with no save of step 2, and says nothing of what the cluster kept.
  expect(after(removed, listed)).toEqual(['Removed the cluster Data center'])
  expect(removed.discovery.snapshot).toBe(listed.discovery.snapshot)
})

test('a cluster that comes with lists and flow is only "Added the cluster", and one that goes only "Removed"', () => {
  const kept: Partial<Cluster> = {
    neverScanText: NEVER, flow: true, flowRate: '4,000', syslog: true, syslogRate: '800',
  }
  const full: Change = (s) => saveCluster(advanced(s), {
    ...newClusterDraft(), name: 'Data center', targetsText: DATA_CENTER_RANGES, ...kept,
  })
  const added = recorded(startedWith(advanced), save(full))

  expect(afterStart(added)).toEqual(['Added the cluster Data center'])
  expect(after(recorded(added, dropCluster('data-center')), added)).toEqual([
    'Removed the cluster Data center',
  ])
})

test('a cluster that step 2 holds and has not saved, and a field it has not saved, are no version', () => {
  const live = startedWith(advanced)
  const unsaved = recorded(live, addDataCenter)
  const withCluster = startedWithClusters(addDataCenter)
  const edited = recorded(withCluster, editCluster({ neverScanText: NEVER, flow: true, flowRate: '4,000' }))

  expect(unsaved.monitor.clusters).toHaveLength(1)
  expect(afterStart(unsaved)).toEqual([])
  expect(edited.monitor.clusters[0].neverScanText).toBe(NEVER)
  expect(afterStart(edited)).toEqual([])
  expect(edited.history).toBe(withCluster.history)
})

test('a tick, and a change that leaves the snapshot and the clusters as they are, add no version', () => {
  const live = startedWithClusters(addDataCenter)

  expect(recorded(live, (s) => ({ ...s })).history).toBe(live.history)
  expect(recorded(live, save()).history).toBe(live.history)
})

// West stores, in a range of its own, added to an advanced setup.
const addWest: Change = (s) => saveCluster(
  { ...s, mode: 'advanced' }, { ...newClusterDraft(), name: 'West stores', targetsText: '10.20.0.0/16' },
)
const westOwn: Partial<Cluster> = {
  credentials: 'own', ownCredentials: [{ ...SAMPLE_CREDENTIALS[0], id: 'west-stores-cred-1' }],
  nextCredentialSeq: 2,
}
const edited = (patch: Partial<Cluster>): Change => editCluster(patch, 'west-stores')

test('a cluster renamed is told at once, by its old and its new name, and its id stays', () => {
  const live = startedWithClusters(addWest)
  const renamed = recorded(live, renameTo('west-stores', 'Pacific stores'))

  expect(afterStart(renamed)).toEqual(['Renamed the cluster West stores to Pacific stores'])
  expect(renamed.monitor.clusters[0].id).toBe('west-stores')
  // A name with spaces round it, put back, is no rename.
  expect(recorded(renamed, renameTo('west-stores', ' Pacific stores ')).history).toBe(renamed.history)
})

test('ranges are "Changed West stores\' ranges" once saved, and a line order, blank line or repeat is none', () => {
  const live = startedWithClusters(addWest)
  const longer = recorded(live, save(edited({ targetsText: '10.20.0.0/16\n10.21.0.0/16' })))
  const same = recorded(longer, save(edited({ targetsText: '\n10.21.0.0/16\n 10.20.0.0/16 \n10.21.0.0/16' })))
  const shorter = recorded(same, save(edited({ targetsText: '10.21.0.0/16' })))

  expect(afterStart(longer)).toEqual(["Changed West stores' ranges"])
  expect(same.history).toBe(longer.history)
  expect(after(shorter, same)).toEqual(["Changed West stores' ranges"])
})

test('the cluster\'s own credentials and the setup\'s are told as a switch, each way', () => {
  const live = startedWithClusters(addWest)
  const own = recorded(live, save(edited(westOwn)))
  const setup = recorded(own, save(edited({ credentials: 'setup' })))

  expect(afterStart(own)).toEqual(['Switched West stores to its own credentials'])
  expect(after(setup, own)).toEqual(["Switched West stores to the setup's credentials"])
})

test('one save tells a cluster\'s versions in the order of its line, then another cluster\'s, then the removed', () => {
  const live = startedWithClusters((s) => addDataCenter(addWest(s)))
  const saved = recorded(live, save(
    renameTo('west-stores', 'Pacific stores'),
    editCluster({
      flow: true, flowRate: '4,000', syslog: true, syslogRate: '800', neverScanText: NEVER,
    }),
    edited({ ...westOwn, targetsText: '10.20.0.0/16\n10.21.0.0/16' }),
  ))

  expect(afterStart(saved)).toEqual([
    'Renamed the cluster West stores to Pacific stores',
    "Changed Pacific stores' ranges",
    "Switched Pacific stores to its own credentials",
    inDataCenter(`Stopped scanning ${NEVER}`),
    "Moved Data center's flow onto its own machines",
    "Moved Data center's syslog onto its own machines",
  ])
  const gone = recorded(saved, save(dropCluster('west-stores'), (s) => saveCluster(s, {
    ...newClusterDraft(), name: 'North', targetsText: '10.30.0.0/16',
  }), editCluster({ neverScanText: '' })))
  expect(after(gone, saved)).toEqual([
    inDataCenter(`Started scanning ${NEVER}`), 'Added the cluster North', 'Removed the cluster Pacific stores',
  ])
})

// The line under step 2's button, before a save. Most of its tests put a never-scan range of the setup
// with the cluster's changes, since the line names the setup's own first.
const SETUP_NEVER = neverScan('10.64.60.0/24')
const lineAfter = (live: NetworkAgentState, ...edits: Change[]): string | null =>
  liveSaveLine(edits.reduce((s, edit) => edit(s), live))

test('the line names a cluster\'s changes after the setup\'s own, in the present tense', () => {
  const live = startedWithClusters(addDataCenter)

  expect(lineAfter(live, SETUP_NEVER, editCluster({
    neverScanText: NEVER, flow: true, flowRate: '4,000',
  }))).toBe(
    'Applies at once, with no restarts. Stops scanning 10.64.60.0/24; stops scanning 10.10.8.61-10.10.8.110 ' +
    "in the cluster Data center; moves Data center's flow onto its own machines.",
  )
  // The line is the versions' words: the save that follows records the same changes.
  const saved = recorded(live, save(SETUP_NEVER, editCluster({ neverScanText: NEVER, flow: true, flowRate: '4,000' })))
  expect(afterStart(saved)).toEqual([
    'Stopped scanning 10.64.60.0/24', inDataCenter(`Stopped scanning ${NEVER}`),
    "Moved Data center's flow onto its own machines",
  ])
})

test('the line names a new cluster, a switch of credentials and counts the changes past three', () => {
  const live = startedWithClusters(addWest)

  expect(lineAfter(live, SETUP_NEVER, edited(westOwn), (s) => saveCluster(s, {
    ...newClusterDraft(), name: 'Data center', targetsText: DATA_CENTER_RANGES,
  }))).toBe(
    'Applies at once, with no restarts. Stops scanning 10.64.60.0/24; switches West stores to its own ' +
    'credentials; adds the cluster Data center.',
  )
  expect(lineAfter(live, SETUP_NEVER, edited({
    ...westOwn, targetsText: '10.20.0.0/16\n10.21.0.0/16', neverScanText: NEVER,
  }))).toBe(
    "Applies at once, with no restarts. Stops scanning 10.64.60.0/24; changes West stores' ranges; " +
    'switches West stores to its own credentials; and 1 more.',
  )
})

test('a rename and a removal are in force at once, so the line has no word for them, and a saved step is quiet', () => {
  const live = startedWithClusters((s) => addDataCenter(addWest(s)))

  expect(lineAfter(live, SETUP_NEVER, renameTo('west-stores', 'Pacific stores'), dropCluster('data-center')))
    .toBe('Applies at once, with no restarts. Stops scanning 10.64.60.0/24.')
  expect(lineAfter(recorded(live, save(SETUP_NEVER, edited({ neverScanText: NEVER }))))).toBeNull()
})

// A save that changes only a cluster is a save (applyLiveMonitor, with sameAnswers comparing the
// clusters), so it has its versions in the history and its line under the button, with no change of the
// setup's own beside it.

test('a save that changes only a cluster has its versions, and the line under the button names them', () => {
  const live = startedWithClusters(addDataCenter)
  const change = editCluster({ neverScanText: NEVER, flow: true, flowRate: '4,000' })

  expect(lineAfter(live, change)).toBe(
    'Applies at once, with no restarts. Stops scanning 10.10.8.61-10.10.8.110 in the cluster Data center; ' +
    "moves Data center's flow onto its own machines.",
  )
  expect(afterStart(recorded(live, save(change)))).toEqual([
    inDataCenter(`Stopped scanning ${NEVER}`), "Moved Data center's flow onto its own machines",
  ])
})

// A cluster's own credentials edited while it stays on its own are in the credentials fingerprint
// (04 Task 1), so that save says what a change of the setup's list says. The switch to its own list, and
// back, is the cluster's own version alone, whatever the fingerprint does.
const rotated: Partial<Cluster> = {
  ownCredentials: [{ id: 'west-stores-cred-1', version: 'v2c', community: 'rotated-ro-9Xk4' }],
}
const addedToOwn: Partial<Cluster> = {
  ownCredentials: [
    ...(westOwn.ownCredentials ?? []),
    { id: 'west-stores-cred-2', version: 'v2c', community: 'second-ro-3Lm8' },
  ],
  nextCredentialSeq: 3,
}

test('a cluster\'s own credentials edited or added to, staying its own, are "Changed the SNMP credentials"', () => {
  const live = startedWithClusters((s) => edited(westOwn)(addWest(s)))
  const edit = edited(rotated)
  const line = 'Applies at once, with no restarts. Changes the SNMP credentials.'

  expect(lineAfter(live, edit)).toBe(line)
  expect(afterStart(recorded(live, save(edit)))).toEqual(['Changed the SNMP credentials'])
  expect(lineAfter(live, edited(addedToOwn))).toBe(line)
  expect(afterStart(recorded(live, save(edited(addedToOwn))))).toEqual(['Changed the SNMP credentials'])
})

test('a switch of the cluster to its own credentials, and back, is the switch alone', () => {
  const live = startedWithClusters(addWest)
  const own = recorded(live, save(edited(westOwn)))
  const back = recorded(own, save(edited({ credentials: 'setup' })))

  expect(lineAfter(live, edited(westOwn)))
    .toBe('Applies at once, with no restarts. Switches West stores to its own credentials.')
  expect(afterStart(own)).toEqual(['Switched West stores to its own credentials'])
  expect(after(back, own)).toEqual(["Switched West stores to the setup's credentials"])
})

test('the setup\'s credentials edited in place are still "Changed the SNMP credentials" with a cluster on its own', () => {
  const live = startedWithClusters((s) => edited(westOwn)(addWest(s)))
  const rotatedSetup = recorded(live, save(rotateCommunity('rotated-setup-1Zq7')))

  expect(afterStart(rotatedSetup)).toEqual(['Changed the SNMP credentials'])
})

// One save that does a cluster's own change and edits a list in place tells both: the credentials
// version, which comes before the clusters', and the cluster's own. The credentials the setup tries are
// compared apart from each cluster's own list, so a cluster that switches, comes or goes with a list
// does not hide an edit made beside it. The setup's list is edited in place here, as the other test above.
const ROTATED_SETUP = 'rotated-setup-1Zq7'
const CHANGED = 'Changed the SNMP credentials'
const LINE = 'Applies at once, with no restarts.'

test('a save that switches a cluster to its own credentials, or back, and edits the setup\'s list tells both', () => {
  const toOwn = startedWithClusters(addWest)
  const toSetup = startedWithClusters((s) => edited(westOwn)(addWest(s)))
  const [own, setup] = [edited(westOwn), edited({ credentials: 'setup' })]

  expect(afterStart(recorded(toOwn, save(own, rotateCommunity(ROTATED_SETUP))))).toEqual([
    CHANGED, 'Switched West stores to its own credentials',
  ])
  expect(afterStart(recorded(toSetup, save(setup, rotateCommunity(ROTATED_SETUP))))).toEqual([
    CHANGED, "Switched West stores to the setup's credentials",
  ])
  // The line under the button says the same.
  expect(lineAfter(toOwn, own, rotateCommunity(ROTATED_SETUP))).toBe(
    `${LINE} Changes the SNMP credentials; switches West stores to its own credentials.`,
  )
})

test('a save that removes a cluster with its own list and rotates the setup\'s community tells the rotation', () => {
  const live = startedWithClusters((s) => edited(westOwn)(addWest(s)))
  // The removal acts at once and the snapshot keeps the cluster, so the save that follows has both.
  const removed = recorded(live, dropCluster('west-stores'))
  const saved = recorded(removed, save(rotateCommunity(ROTATED_SETUP)))

  expect(afterStart(removed)).toEqual(['Removed the cluster West stores'])
  expect(lineAfter(removed, rotateCommunity(ROTATED_SETUP))).toBe(`${LINE} Changes the SNMP credentials.`)
  expect(after(saved, removed)).toEqual([CHANGED])
  // The same as one change, and with the removal alone saving nothing more.
  expect(afterStart(recorded(live, save(dropCluster('west-stores'), rotateCommunity(ROTATED_SETUP))))).toEqual([
    CHANGED, 'Removed the cluster West stores',
  ])
  expect(afterStart(recorded(live, save(dropCluster('west-stores'))))).toEqual(['Removed the cluster West stores'])
})

test('a save that adds a cluster with a list of its own and rotates the setup\'s community tells both', () => {
  const live = startedWithClusters(addDataCenter)
  const addOwn: Change = (s) => saveCluster(s, {
    ...newClusterDraft(), name: 'West stores', targetsText: '10.20.0.0/16', ...westOwn,
  })

  expect(afterStart(recorded(live, save(addOwn, rotateCommunity(ROTATED_SETUP))))).toEqual([
    CHANGED, 'Added the cluster West stores',
  ])
  expect(lineAfter(live, addOwn, rotateCommunity(ROTATED_SETUP))).toBe(
    `${LINE} Changes the SNMP credentials; adds the cluster West stores.`,
  )
  // Without the rotation the cluster's list is the cluster's own version alone.
  expect(afterStart(recorded(live, save(addOwn)))).toEqual(['Added the cluster West stores'])
})

// Another cluster's own list edited in place is the same: a switch beside it does not hide it.
const dataCenterOwn: Partial<Cluster> = {
  credentials: 'own', ownCredentials: [{ ...SAMPLE_CREDENTIALS[0], id: 'data-center-cred-1' }], nextCredentialSeq: 2,
}
const dataCenterRotated: Partial<Cluster> = {
  ownCredentials: [{ id: 'data-center-cred-1', version: 'v2c', community: 'dc-rotated-5Qw1' }],
}

test('a switch of one cluster and an own list of another edited in place in one save tells both', () => {
  const live = startedWithClusters((s) => editCluster(dataCenterOwn)(addDataCenter(addWest(s))))
  const saved = recorded(live, save(edited(westOwn), editCluster(dataCenterRotated)))

  expect(afterStart(saved)).toEqual([CHANGED, 'Switched West stores to its own credentials'])
  // Each alone says what it did, and the switch alone is no edit.
  expect(afterStart(recorded(live, save(edited(westOwn))))).toEqual(['Switched West stores to its own credentials'])
  expect(afterStart(recorded(live, save(editCluster(dataCenterRotated))))).toEqual([CHANGED])
})

// A snapshot made before the credentials were kept one by one has only the fingerprint of them all, which
// can't tell a switch from an edit beside it, so there the switch is told alone, as it was.
test('a snapshot with no fingerprint for each credential tells a switch beside an edit as the switch alone', () => {
  const live = startedWithClusters(addWest)
  if (live.discovery.snapshot === null) throw new Error('the demo has no snapshot in force')
  const snapshot = { ...live.discovery.snapshot, credentialFingerprints: undefined }
  const oldInForce = withBaseline(
    { ...live, discovery: { ...live.discovery, snapshot } }, { credentialFingerprints: undefined },
  )

  expect(afterStart(recorded(oldInForce, save(edited(westOwn), rotateCommunity(ROTATED_SETUP))))).toEqual([
    'Switched West stores to its own credentials',
  ])
  expect(afterStart(recorded(oldInForce, save(rotateCommunity(ROTATED_SETUP))))).toEqual([CHANGED])
})

// Every change that step 2 can save has words in the history, bar one: a cluster removed. It acts at once
// and is told when it happens, and the snapshot keeps the cluster until the next save, so a save that
// holds only a removal has nothing more to say (see after this list). Every other change has its words,
// so the line under the button names at least one: a cluster's own credentials edited while it stays on
// its own, which had none, are "Changes the SNMP credentials" now (see above).
const SAVED_CHANGES: ReadonlyArray<readonly [string, Change]> = [
  ['a range of the setup', addRange('10.20.0.0/16')],
  ['the setup\'s never-scan list', SETUP_NEVER],
  ['syslog off', syslog(false)],
  ['a community of the setup, edited in place', rotateCommunity('rotated-setup-1Zq7')],
  ['a community of the setup, added', addCommunity('another-ro-5Tp2')],
  ['a cluster\'s ranges', edited({ targetsText: '10.20.0.0/16\n10.21.0.0/16' })],
  ['a cluster\'s never-scan list', edited({ neverScanText: NEVER })],
  ['a cluster\'s flow', edited({ flow: true, flowRate: '4,000' })],
  ['a cluster\'s syslog', edited({ syslog: true, syslogRate: '800' })],
  ['a cluster\'s own credentials, edited in place', edited(rotated)],
  ['a cluster\'s own credentials, one more', edited(addedToOwn)],
  ['a new cluster', (s) => saveCluster(s, { ...newClusterDraft(), name: 'North', targetsText: '10.30.0.0/16' })],
]

test.each(SAVED_CHANGES)('the line for %s names the change', (_what, change) => {
  const live = startedWithClusters((s) => edited(westOwn)(addWest(s)))
  const line = lineAfter(live, change)

  expect(line).not.toBeNull()
  expect(line).not.toBe('Applies at once, with no restarts.')
  expect(line).toMatch(/^Applies at once, with no restarts\. \S.*\.$/)
})

// A cluster's own Never scan counts as the setup's does (04 Task 1b): its lines are versions "in the
// cluster", and the line under the button says it starts scanning what a line taken off brings back. A
// range of the setup's inside a cluster's ranges is the cluster's, so a cluster's Never scan holds it back.
test('a cluster\'s own Never scan taken off is a scan, in the line and the version', () => {
  const stopped = recorded(startedWithClusters(addDataCenter), save(editCluster({ neverScanText: NEVER })))
  const off = editCluster({ neverScanText: '' })

  expect(liveMonitorAction(off(stopped))).toBe('discover')
  expect(lineAfter(stopped, off)).toBe(
    `Applies at once, with no restarts. Starts scanning ${NEVER} in the cluster Data center.`,
  )
  expect(after(recorded(stopped, save(off)), stopped)).toEqual([inDataCenter(`Started scanning ${NEVER}`)])
})

test('a range of the setup inside a cluster\'s ranges adds nothing to scan, whatever its Never scan holds', () => {
  const live = startedWithClusters(addWest)
  const held = recorded(live, save(edited({ neverScanText: '10.20.5.0/24' })))

  expect(lineAfter(held, addRange('10.20.5.0/24'))).toBe(
    "Applies at once, with no restarts. Adds 10.20.5.0/24 to what's monitored.",
  )
  expect(lineAfter(held, addRange('10.99.0.0/16'))).toBe('Applies at once, with no restarts. Scans 10.99.0.0/16.')
})

// A cluster removed acts at once (removeCluster), and the snapshot keeps it until the next save, so step 2
// differs from what is saved with nothing to say: the button is on, the line is its first sentence alone,
// and saving adds no version, since "Removed the cluster" was told when the cluster went. A rename, which
// is in force at once as well, leaves step 2 as saved, so the button is off and there is no line.
test('a save that only removes a cluster has the first sentence alone, and adds no version', () => {
  const live = startedWithClusters((s) => addDataCenter(addWest(s)))
  const removed = recorded(live, dropCluster('data-center'))
  const line = 'Applies at once, with no restarts.'

  expect(afterStart(removed)).toEqual(['Removed the cluster Data center'])
  expect(liveMonitorAction(removed)).toBe('save')
  expect(liveSaveLine(removed)).toBe(line)
  expect(lineAfter(live, dropCluster('west-stores'))).toBe(line)
  // Saving it changes the snapshot and tells nothing more.
  const saved = recorded(removed, save())
  expect(saved.history).toBe(removed.history)
  expect(liveSaveLine(saved)).toBeNull()
  // The same with a cluster that has credentials of its own.
  const own = startedWithClusters((s) => edited(westOwn)(addWest(s)))
  expect(lineAfter(own, dropCluster('west-stores'))).toBe(line)
  // A rename alone leaves nothing to save.
  const renamed = recorded(live, renameTo('west-stores', 'Pacific stores'))
  expect(liveMonitorAction(renamed)).toBe('none')
  expect(liveSaveLine(renamed)).toBeNull()
})

// An SNMPv3 credential kept in a secret manager is told in no words of its own: the credentials'
// fingerprint covers where each credential is kept and, while one is kept, the manager (vault and
// project included), so moving one in or out, or changing the manager, is "Changed the SNMP
// credentials" when step 2 is saved, whatever the secret's name. The live fleet is a simple setup, whose
// fill keeps cred-2 in New Relic, so the test makes it advanced first (a simple setup can't keep one).
const keepCred2: Change = (s) =>
  replaceCredential(s, { id: 'cred-2', version: 'v3', secretName: SAMPLE_SECRET.name })
const toAzure: Change = (s) => setSecretVaultName(setSecretManagerKind(s, 'azure'), 'acme-netops')

test('cred-2 kept in the secret manager, and a change of manager, are "Changed the SNMP credentials"', () => {
  const advanced = { ...liveFleet(), mode: 'advanced' as const }
  const kept = recorded(advanced, save(keepCred2))
  expect(liveSaveLine(keepCred2(advanced))).toBe('Applies at once, with no restarts. Changes the SNMP credentials.')
  expect(after(kept, advanced)).toEqual([CHANGED])
  expect(newest(kept)).toMatchObject({ what: CHANGED, when: 'today' })

  // Another cloud is another set of settings on every machine, so it is a version as well, and the same
  // change in a setup that kept the secret from the start is the one version.
  const azure = recorded(kept, save(toAzure))
  expect(after(azure, kept)).toEqual([CHANGED])
  const fromStart = secretLive()
  expect(after(recorded(fromStart, save(toAzure)), fromStart)).toEqual([CHANGED])
})

test('cred-2 moved out of the secret manager is a version too, and a save that changes nothing is none', () => {
  const fromStart = secretLive()
  const typed: Change = (s) => replaceCredential(s, SAMPLE_CREDENTIALS[1])
  expect(after(recorded(fromStart, save(typed)), fromStart)).toEqual([CHANGED])
  expect(after(recorded(fromStart, save()), fromStart)).toEqual([])
})

// The same when the secret is kept in a cluster's own list and the setup's list keeps none (the own-list
// path of credentialsDiffer, history.ts): another manager is another set of settings on the machines that
// read the cluster's secret, so it is a version. With no credential kept in a secret manager anywhere the
// manager is read by nothing, so changing it is none.
const westSecret: Partial<Cluster> = {
  credentials: 'own', ownCredentials: [{ id: 'west-stores-cred-1', version: 'v3', secretName: SAMPLE_SECRET.name }],
  nextCredentialSeq: 2,
}

test("a change of secret manager, with the secret kept in a cluster's own list, is \"Changed the SNMP credentials\"", () => {
  const kept = startedWithClusters((s) => edited(westSecret)(addWest(s)))
  const azure = recorded(kept, save(toAzure))
  expect(afterStart(kept)).toEqual([])
  expect(afterStart(azure)).toEqual([CHANGED])
  expect(liveSaveLine(toAzure(kept))).toBe('Applies at once, with no restarts. Changes the SNMP credentials.')

  const none = startedWithClusters(addWest)
  expect(liveMonitorAction(toAzure(none))).toBe('none')
  expect(recorded(none, save(toAzure)).history).toBe(none.history)
})
