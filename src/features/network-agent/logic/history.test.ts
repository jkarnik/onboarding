import { afterEach, expect, test, vi } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { DraftProgress, NetworkAgentState } from '../types'
import { setMonitorMode, setPolling } from './devices'
import * as discovery from './discovery'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { addExclusionRule, removeExclusionRule, rulePreviews } from './exclusions'
import { startMonitoring } from './golive'
import { recordVersions, seedVersions, setupHistory } from './history'
import { connectAgentNow } from './install'
import { addMachine } from './machines'
import {
  addCredential, removeCredential, setFlow, setSyslog, setTargetsText,
} from './monitor'
import { saveCustomizedProfile } from './profileEditor'
import { resetProfile, setProfilePolling } from './profiles'
import { failMachine, restoredText, startReplacement } from './recovery'
import { addScheduled, ignoreScheduled, triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import {
  ALL_DEVICES, DC_IDS, HQ_IDS, LINKWAVE_IDS, SAMPLE_RULE_VERSIONS, customizedOf, discovered, fullJourney,
  idsOf, readyToStart, recorded, sampleReady, settle, settleRecorded, withMachines,
} from './testStates'
import type { Change } from './testStates'
import { offerUpgrade, upgradeAll } from './upgrade'

// The saved setup's version history is worked out from facts the state already holds, in the order of
// the journey, until the setup goes live. From then on it is a log that only grows (recordVersions).
// These tests walk the journey with the real reducers and read the history after each step. States
// built here without `recorded` have no log, so they read the history worked out from the state.
// Nothing here ticks a clock: the "when" of a version is fixed text.

afterEach(() => {
  vi.restoreAllMocks()
})

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The versions after the first one that starts with `text`. A test names where it begins reading by
// what a version says, not by how many versions come before it, so a version added ahead of it
// breaks no test.
function after(s: NetworkAgentState, text: string): string[] {
  const list = whats(s)
  const at = list.findIndex((what) => what.startsWith(text))
  if (at < 0) throw new Error(`No version starts with "${text}": ${list.join(' | ')}`)
  return list.slice(at + 1)
}

// What comes after the discovery and the sample's three rules, which make a version each right after it
// in every journey here (the fill in step 2 sets them), is what most of these tests are about. And what
// comes after the start.
const afterDiscovery = (s: NetworkAgentState): string[] => after(s, SAMPLE_RULE_VERSIONS[2])
const afterStart = (s: NetworkAgentState): string[] => after(s, 'Started monitoring')

// The sample journey: readyToStart (in testStates: installed, step 2, discovery, the sample's three
// rules, a Polycom rule, the Ruckus ICX switches customized and the Ruckus 8200's pull request merged,
// still a draft), then the start, two more machines and the 14 devices of a scheduled discovery added.
// Nothing here is recorded either.
function sampleJourney(): NetworkAgentState {
  const grown = withMachines(startMonitoring(readyToStart()), 2)
  return addScheduled(triggerScheduledDiscovery(grown), ALL_DEVICES)
}

// The same journey as the app saves it: recorded from the press of Start monitoring on, so it has a
// log, which holds the thirteen versions.
const recordedJourney = (): NetworkAgentState =>
  recorded(
    readyToStart(), startMonitoring, (s) => withMachines(s, 2), triggerScheduledDiscovery,
    (s) => addScheduled(s, ALL_DEVICES),
  )

// What the versions say, and when, newest last.
const whens = (s: NetworkAgentState): string[] => setupHistory(s).map(({ when }) => when)

// The last version of the history.
function newest(s: NetworkAgentState) {
  const history = setupHistory(s)
  return history[history.length - 1]
}

test('the sample journey has thirteen versions, in the order it happened', () => {
  const journey = sampleJourney()

  expect(setupHistory(journey)).toEqual([
    { version: 1, what: 'Installed the agent on nyc-netagent-01', when: '14 days ago' },
    {
      version: 2, when: '13 days ago',
      what: 'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    },
    { version: 3, what: 'Discovered 10,214 devices', when: '12 days ago' },
    // The sample's three rules, in the order of the list: a version each, named for the devices it
    // removes (the printers, the cameras, and the lab's devices of several kinds).
    { version: 4, what: SAMPLE_RULE_VERSIONS[0], when: '11 days ago' },
    { version: 5, what: SAMPLE_RULE_VERSIONS[1], when: '10 days ago' },
    { version: 6, what: SAMPLE_RULE_VERSIONS[2], when: '9 days ago' },
    { version: 7, what: 'Excluded phones by MAC vendor Polycom', when: '8 days ago' },
    { version: 8, what: 'Customized the Ruckus ICX profile', when: '7 days ago' },
    {
      version: 9, when: '6 days ago',
      what: 'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
    },
    // The start has no count: how many devices started then is not kept, and how many can start
    // today would mislead, with two more machines joined since.
    { version: 10, what: 'Started monitoring', when: '5 days ago' },
    { version: 11, what: 'nyc-netagent-02 joined', when: '4 days ago' },
    { version: 12, what: 'nyc-netagent-03 joined', when: '3 days ago' },
    { version: 13, what: 'Added 14 devices', when: '2 days ago' },
  ])
})

test('a demo with nothing installed has no versions, and one that has only installed has one', () => {
  expect(setupHistory(initialState())).toEqual([])
  expect(setupHistory(connectAgentNow(startSetup(initialState())))).toEqual([
    { version: 1, what: 'Installed the agent on nyc-netagent-01', when: '2 days ago' },
  ])
})

test('step 2 is a version once discovery has started, and the discovery once it is done', () => {
  const filled = sampleReady()
  const running = startDiscovery(filled)
  const done = skipDiscovery(running)

  // Filling in step 2 saves nothing of its own until the customer moves on with Start discovery. The
  // three rules the fill sets are the only other versions, and they say "devices": no discovery has
  // told yet what they remove.
  expect(whats(filled)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Excluded devices with hostnames containing printer',
    'Excluded devices by MAC vendor Axis Communications',
    'Excluded devices by range 10.10.30.0/24',
  ])
  // Once discovery has started the devices in its scope are fixed, so the rules are named for them.
  expect(whats(running)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    ...SAMPLE_RULE_VERSIONS,
  ])
  // And nothing else is made up: no choices, no profiles, no start.
  expect(whats(done)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    'Discovered 10,214 devices',
    ...SAMPLE_RULE_VERSIONS,
  ])
})

test('a discovery that found no device saves no version', () => {
  const empty = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '192.168.50.0/24')))

  expect(empty.discovery.status).toBe('done')
  // The sample's rules are still the customer's, though they remove nothing from what was found.
  expect(whats(empty)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 1 range, 2 credentials, flow and syslog',
    'Excluded devices with hostnames containing printer',
    'Excluded devices by MAC vendor Axis Communications',
    'Excluded devices by range 10.10.30.0/24',
  ])
})

test.each([
  [0, ['2 days ago']],
  [1, ['3 days ago', '2 days ago']],
  [2, ['4 days ago', '3 days ago', '2 days ago']],
  [5, ['7 days ago', '6 days ago', '5 days ago', '4 days ago', '3 days ago', '2 days ago']],
])('with %i machines joined after the first, the days run back from 2 days ago', (more, days) => {
  const history = setupHistory(withMachines(connectAgentNow(startSetup(initialState())), more))

  expect(history.map(({ when }) => when)).toEqual(days)
  expect(history.map(({ version }) => version)).toEqual(days.map((_, i) => i + 1))
})

// The state after machines were replaced: their names in the saved list, oldest first, which is what
// the history reads for its "Replaced ..." versions.
const replacedIn = (s: NetworkAgentState, ...machines: string[]): NetworkAgentState => ({
  ...s, recovery: { ...s.recovery, replaced: machines },
})

test('a replacement is the newest version and says today, and the others keep their days', () => {
  const journey = sampleJourney()
  const before = setupHistory(journey)
  const after = setupHistory(replacedIn(journey, 'nyc-netagent-02'))

  expect(after).toHaveLength(14)
  expect(after.slice(0, 13)).toEqual(before)
  expect(after[13]).toEqual({ version: 14, what: 'Replaced nyc-netagent-02', when: 'today' })
  // The version it was restored from is the one just before it, saved 2 days ago.
  expect(after.find(({ version }) => version === 13)).toEqual({
    version: 13, what: 'Added 14 devices', when: '2 days ago',
  })
})

// The version names the machine that was replaced, whichever it was.
test.each(['nyc-netagent-01', 'nyc-netagent-03', 'nyc-netagent-09'])('a replacement names %s', (machine) => {
  const history = setupHistory(replacedIn(sampleJourney(), machine))

  expect(history[history.length - 1]).toMatchObject({ what: `Replaced ${machine}`, when: 'today' })
})

// `restored` is the message about the last replacement and lasts until the next failure. The versions
// come from the saved list of the machines replaced, which stays.
test('the message about the last replacement is not a version: the saved list of machines is', () => {
  const journey = sampleJourney()
  const message = {
    ...journey, recovery: { ...journey.recovery, restored: { version: 13, machine: 'nyc-netagent-02' } },
  }

  expect(setupHistory(message)).toEqual(setupHistory(journey))
  expect(whats(message)).not.toContain('Replaced nyc-netagent-02')
})

// A machine replaced twice is listed twice, and each time is a version of its own, both saved today.
test('two replacements are two versions, both today, the second even for the same machine', () => {
  const twice = replacedIn(sampleJourney(), 'nyc-netagent-02', 'nyc-netagent-02')
  const history = setupHistory(twice)

  expect(history.slice(13)).toEqual([
    { version: 14, what: 'Replaced nyc-netagent-02', when: 'today' },
    { version: 15, what: 'Replaced nyc-netagent-02', when: 'today' },
  ])
  expect(history.slice(0, 13)).toEqual(setupHistory(sampleJourney()))
})

test('the history of a state is worked out once, and reading it changes nothing', () => {
  const journey = sampleJourney()
  const saved = JSON.stringify(journey)

  expect(setupHistory(journey)).toBe(setupHistory(journey))
  expect(JSON.stringify(journey)).toBe(saved)
  // An equal copy is another state: it is worked out on its own, to the same history.
  const copy = { ...journey }
  expect(setupHistory(copy)).not.toBe(setupHistory(journey))
  expect(setupHistory(copy)).toEqual(setupHistory(journey))
})

test.each<[string, Change, string]>([
  ['flow only', (s) => setSyslog(s, false), '3 ranges, 2 credentials, flow'],
  ['syslog only', (s) => setFlow(s, false), '3 ranges, 2 credentials, syslog'],
  ['neither', (s) => setSyslog(setFlow(s, false), false), '3 ranges, 2 credentials'],
  ['one range', (s) => setTargetsText(s, '10.10.0.0/16'), '1 range, 2 credentials, flow and syslog'],
  ['one credential', (s) => removeCredential(s, 'cred-2'), '3 ranges, 1 credential, flow and syslog'],
  // A credential that is not filled in is not one discovery tries, so it is not counted.
  ['an unfinished credential', (s) => addCredential(s, 'v2c'), '3 ranges, 2 credentials, flow and syslog'],
])('step 2 with %s', (_case, change, said) => {
  expect(whats(startDiscovery(change(sampleReady())))[1]).toBe(`Chose what to monitor: ${said}`)
})

// Step 2 is not locked once discovery has started: the customer can come back and change it. The
// version says what discovery ran on, so it holds still until Start discovery is pressed again.
test.each<[string, Change, string]>([
  ['the ranges', (s) => setTargetsText(s, '10.10.0.0/16'), '1 range, 2 credentials, flow and syslog'],
  ['a credential', (s) => removeCredential(s, 'cred-2'), '3 ranges, 1 credential, flow and syslog'],
  ['flow', (s) => setFlow(s, false), '3 ranges, 2 credentials, syslog'],
  ['syslog', (s) => setSyslog(s, false), '3 ranges, 2 credentials, flow'],
])('changing %s in step 2 after Start discovery changes nothing until it is pressed again', (
  _case, change, then,
) => {
  const running = startDiscovery(sampleReady())
  const edited = change(running)

  expect(edited.monitor).not.toEqual(running.monitor)
  expect(whats(edited)).toEqual(whats(running))
  expect(whats(edited)[1]).toBe('Chose what to monitor: 3 ranges, 2 credentials, flow and syslog')
  expect(whats(startDiscovery(edited))[1]).toBe(`Chose what to monitor: ${then}`)
})

test('emptying step 2 after Start discovery does not unsave the version', () => {
  const running = startDiscovery(sampleReady())
  const emptied = removeCredential(removeCredential(setTargetsText(running, ''), 'cred-1'), 'cred-2')

  // With no range and no credential left, Start discovery would not run again either.
  expect(startDiscovery(emptied)).toBe(emptied)
  expect(whats(emptied)).toEqual(whats(running))
})

test.each([
  ['mac-vendor', 'Polycom', 'Excluded phones by MAC vendor Polycom'],
  ['mac-vendor', 'Zebra Technologies', 'Excluded printers by MAC vendor Zebra Technologies'],
  // Cisco makes switches, routers, firewalls and phones, so one word for them is "devices".
  ['mac-vendor', 'Cisco Systems', 'Excluded devices by MAC vendor Cisco Systems'],
  // After "by" the kind of rule is in lower case, and "MAC" above keeps its capitals as an acronym.
  ['range', '10.64.21.14', 'Excluded switches by range 10.64.21.14'],
  // A rule that removes nothing has no kind of device to name.
  ['hostname', 'no-such-host', 'Excluded devices with hostnames containing no-such-host'],
] as const)('a %s rule for %s reads "%s"', (kind, value, said) => {
  expect(afterDiscovery(addExclusionRule(discovered(), kind, value))).toEqual([said])
})

// "Hostname contains lab" is the Review screen's label, and "by hostname contains lab" is not a
// sentence, so a hostname rule reads "with hostnames containing lab" after the devices it removes.
// The other kinds keep "by …". The value stays as the customer typed it, capitals included, less
// the spaces around it; and taking the rule away reads the same way.
test('a hostname rule reads "with hostnames containing", and the value stays as typed', () => {
  const ruled = addExclusionRule(discovered(), 'hostname', ' Lab-SW ')

  expect(afterDiscovery(ruled)).toEqual(['Excluded devices with hostnames containing Lab-SW'])
  expect(afterDiscovery(addExclusionRule(discovered(), 'hostname', 'lab'))).toEqual([
    'Excluded devices with hostnames containing lab',
  ])
  expect(whats(ruled).join('\n')).not.toMatch(/by hostname/)
})

test('taking a hostname rule away reads "Stopped excluding devices with hostnames containing …"', () => {
  // The sample's rules are rule-1 to rule-3 and the Polycom rule from before go live is rule-4, so this
  // one is rule-5.
  const ruled = recorded(recordedJourney(), (s) => addExclusionRule(s, 'hostname', 'lab'))
  const removed = recorded(ruled, (s) => removeExclusionRule(s, 'rule-5'))

  expect(newest(ruled).what).toBe('Excluded devices with hostnames containing lab')
  expect(newest(removed).what).toBe('Stopped excluding devices with hostnames containing lab')
})

test('each rule is a version in the order the rules were added', () => {
  const printers = addExclusionRule(discovered(), 'mac-vendor', 'Zebra Technologies')

  expect(afterDiscovery(addExclusionRule(printers, 'mac-vendor', 'Polycom'))).toEqual([
    'Excluded printers by MAC vendor Zebra Technologies',
    'Excluded phones by MAC vendor Polycom',
  ])
})

test('a rule is named for the devices it removes, so an earlier rule takes its devices first', () => {
  const base = discovered()
  const host = foundDevices(base).find(({ ip }) => ip === '10.64.21.14')?.hostname ?? ''
  const range = (s: NetworkAgentState) => addExclusionRule(s, 'range', '10.64.21.14')
  const hostname = (s: NetworkAgentState) => addExclusionRule(s, 'hostname', host)

  expect(host).not.toBe('')
  expect(afterDiscovery(hostname(range(base)))).toEqual([
    'Excluded switches by range 10.64.21.14',
    `Excluded devices with hostnames containing ${host}`,
  ])
  expect(afterDiscovery(range(hostname(base)))).toEqual([
    `Excluded switches with hostnames containing ${host}`,
    'Excluded devices by range 10.64.21.14',
  ])
})

// A rule is named for the devices of the first discovery, the ones in its scope. They are all there
// from the moment a discovery starts, though it has found none yet, so the noun does not change while
// it runs.
test('a rule keeps its noun while the discovery runs again, before it has found a device', () => {
  const ruled = addExclusionRule(discovered(), 'mac-vendor', 'Polycom')
  // Another list of credentials is a new scan over the same ranges: it starts again, at no ticks.
  const again = startDiscovery(removeCredential(ruled, 'cred-2'))
  const underway = advanceDiscovery(advanceDiscovery(again))

  expect(again.discovery).toMatchObject({ status: 'running', ticks: 0 })
  expect(foundDevices(again)).toEqual([])
  expect(foundDevices(underway).length).toBeGreaterThan(0)
  expect(foundDevices(underway).length).toBeLessThan(10214)
  for (const s of [again, underway, skipDiscovery(again)]) {
    expect(whats(s)).toContain('Excluded phones by MAC vendor Polycom')
  }
})

test('a rule is named for what it removed from the first discovery, so added devices do not rename it', () => {
  // The two Linkwave routers a scheduled discovery finds are in a range the first discovery has no
  // device in, so a rule for that range removes none of its devices.
  const found = triggerScheduledDiscovery(startMonitoring(discovered()))
  const ruled = addExclusionRule(found, 'range', '10.10.40.0/24')
  // The event is a version once every one of its devices is decided, so the other 12 are ignored.
  const added = ignoreScheduled(addScheduled(ruled, LINKWAVE_IDS), [...DC_IDS, ...HQ_IDS])

  expect(afterDiscovery(ruled)).toEqual(['Excluded devices by range 10.10.40.0/24', 'Started monitoring'])
  expect(rulePreviews(ruled).map(({ removes }) => removes)).toEqual([38, 242, 64, 0])
  // Now the routers are among the devices found and the rule removes both of them, as access points,
  // yet the rule is still named for the first discovery.
  expect(foundDevices(added).filter(({ ip }) => ip.startsWith('10.10.40.'))).toHaveLength(2)
  expect(rulePreviews(added).map(({ removes }) => removes)).toEqual([38, 242, 64, 2])
  // The 12 ignored devices are excluded by hand, which is a version of its own after the rules.
  expect(afterDiscovery(added)).toEqual([
    'Excluded devices by range 10.10.40.0/24', 'Excluded 12 devices by hand', 'Started monitoring',
    'Added 2 devices',
  ])
})

test('device choices are one version that counts the devices, and none while there are none', () => {
  const base = discovered()
  const [a, b, c] = idsOf(foundDevices(base))

  expect(afterDiscovery(base)).toEqual([])
  expect(afterDiscovery(setMonitorMode(base, [a, b], 'ignored'))).toEqual([
    'Changed how 2 devices are monitored',
  ])
  expect(afterDiscovery(setMonitorMode(base, [a], 'ping'))).toEqual([
    'Changed how 1 device is monitored',
  ])
  // A polling interval is a choice too, and a device with two choices is still one device.
  const chosen = setPolling(setMonitorMode(base, [a, b], 'ignored'), [b, c], 120)
  expect(afterDiscovery(chosen)).toEqual(['Changed how 3 devices are monitored'])
  // A device set back to the default is no longer a choice, so it leaves the count.
  const back = setMonitorMode(setMonitorMode(base, [a], 'ignored'), [a], 'snmp')
  expect(afterDiscovery(back)).toEqual([])
})

test.each([
  ['ruckus-icx', 'Customized the Ruckus ICX profile'],
  ['cisco-asa', 'Customized the Cisco ASA profile'],
  ['cradlepoint-ibr900', 'Customized the Cradlepoint IBR900 profile'],
  // A name that does not end with a kind of device is named whole.
  ['eaton-9px', 'Customized the Eaton 9PX UPS profile'],
  ['cisco-ip-phone-8800', 'Customized the Cisco IP Phone 8800 series profile'],
  // A draft is named as the Profiles table names it: with "(draft)" until its pull request merges.
  ['northlink-lte-200', 'Customized the Northlink LTE-200 (draft) profile'],
])('customizing %s reads "%s"', (id, said) => {
  const saved = saveCustomizedProfile(discovered(), id, customizedOf(100, 2))

  expect(afterDiscovery(saved)).toEqual([said])
})

test('a customized draft loses its "(draft)" when its pull request merges', () => {
  const saved = saveCustomizedProfile(discovered(), 'ruckus-icx-8200-48pf', customizedOf(110, 1))

  expect(afterDiscovery(saved)).toEqual(['Customized the RUCKUS ICX 8200-48PF (draft) profile'])
  expect(afterDiscovery(mergeDraftPr(saved, 'ruckus-icx-8200-48pf'))).toEqual([
    'Customized the RUCKUS ICX 8200-48PF profile',
    'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
  ])
})

// The normalizer keeps a saved profile only under the id of a profile in use, so only a state built by
// hand holds one under another id. The history cannot name it, and passes it over.
test('a saved profile that is not one of the profiles in use is passed over', () => {
  const base = discovered()
  const withStray = (customized: NetworkAgentState['profiles']['customized']): NetworkAgentState => ({
    ...base, profiles: { ...base.profiles, customized },
  })

  expect(afterDiscovery(withStray({ 'no-such-profile': customizedOf(5, 1) }))).toEqual([])
  expect(afterDiscovery(withStray({
    'no-such-profile': customizedOf(5, 1), 'ruckus-icx': customizedOf(113, 3),
  }))).toEqual(['Customized the Ruckus ICX profile'])
})

test('each customized profile is a version, in the order they were saved, and an interval is none', () => {
  const base = discovered()
  const ruckus = saveCustomizedProfile(base, 'ruckus-icx', customizedOf(113, 3))
  const both = saveCustomizedProfile(ruckus, 'northlink-lte-200', customizedOf(40, 5))

  // Neither the order of the Profiles table (drafts first) nor the alphabet.
  expect(afterDiscovery(both)).toEqual([
    'Customized the Ruckus ICX profile',
    'Customized the Northlink LTE-200 (draft) profile',
  ])
  expect(whats(setProfilePolling(base, 'ruckus-icx', 120))).toEqual(whats(base))
})

test('each merged pull request is a version, in the order of the models, merged or not', () => {
  const built = discovered()
  // The models merge in either order; the history keeps the order of the catalog.
  const merged = mergeDraftPr(mergeDraftPr(built, 'northlink-lte-200'), 'ruckus-icx-8200-48pf')
  // A merged flag on a model that is not monitoring is not a merge.
  const early: DraftProgress = { stage: 'draft', ticksInStage: 0, merged: true }
  const flagged = { ...built, drafts: { ...built.drafts, 'voltrix-pdu-24': early } }

  expect(afterDiscovery(merged)).toEqual([
    'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
    'PR #483 merged: Northlink LTE-200 is a standard profile',
  ])
  expect(afterDiscovery(built)).toEqual([])
  expect(afterDiscovery(flagged)).toEqual([])
})

// The start has no count. How many devices started then is not kept, and how many can start today
// would mislead: it grows with every machine that joins after the start.
test('starting monitoring is a version with no count, whatever machines have joined since', () => {
  const started = startMonitoring(discovered())

  expect(afterDiscovery(started)).toEqual(['Started monitoring'])
  expect(afterDiscovery(withMachines(started, 2))).toEqual([
    'Started monitoring', 'nyc-netagent-02 joined', 'nyc-netagent-03 joined',
  ])
  expect(afterDiscovery(discovered())).toEqual([])
})

test('one device found reads in the singular', () => {
  const single = setTargetsText(sampleReady(), '10.64.21.14')

  // The one address is an IP and not a range, so step 2 counts it so (and counts no range).
  expect(whats(skipDiscovery(startDiscovery(single)))).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 1 IP, 2 credentials, flow and syslog',
    'Discovered 1 device',
    // The sample's rules remove nothing from it, so none of them has a kind of device to name.
    'Excluded devices with hostnames containing printer',
    'Excluded devices by MAC vendor Axis Communications',
    'Excluded devices by range 10.10.30.0/24',
  ])
})

test('the devices a scheduled discovery adds are one version, and the discovery still counts 10,214', () => {
  const found = triggerScheduledDiscovery(startMonitoring(discovered()))

  const ignoredExcept = (s: NetworkAgentState, ids: readonly string[]) =>
    ignoreScheduled(addScheduled(s, ids), ALL_DEVICES.filter((id) => !ids.includes(id)))

  expect(afterStart(found)).toEqual([])
  // The event is one version, made once every one of its 14 devices has a decision.
  expect(afterStart(ignoredExcept(found, DC_IDS))).toEqual(['Added 9 devices'])
  expect(afterStart(ignoredExcept(found, [DC_IDS[0]]))).toEqual(['Added 1 device'])
  expect(afterStart(addScheduled(found, DC_IDS))).toEqual([])
  // Ignoring a device is no addition, and only the devices added are counted. It excludes the device,
  // a version of its own (historyByHand.test.ts) that this worked-out history puts with the rules.
  expect(afterStart(ignoreScheduled(found, DC_IDS))).toEqual([])
  expect(afterStart(addScheduled(ignoreScheduled(found, DC_IDS), HQ_IDS))).toEqual([])
  expect(afterStart(ignoredExcept(ignoreScheduled(found, DC_IDS), HQ_IDS))).toEqual(['Added 3 devices'])
  expect(whats(addScheduled(found, DC_IDS))).toContain('Discovered 10,214 devices')
})

test('the upgrade is a version once every machine that has joined runs the new version', () => {
  const three = withMachines(startMonitoring(discovered()), 2)
  const names = three.machines.map(({ name }) => name)
  const upgraded = (done: string[]): NetworkAgentState => ({
    ...three, upgrade: { ...three.upgrade, offered: true, done },
  })

  expect(whats(upgraded(names))).toEqual([...whats(three), 'Upgraded to 2.4.1'])
  // One machine is still to go, or the machines done are not the ones that joined.
  expect(whats(upgraded(names.slice(0, 2)))).toEqual(whats(three))
  expect(whats(upgraded(['nyc-netagent-09']))).toEqual(whats(three))
  // A name in the list that never joined does not matter.
  expect(whats(upgraded([...names, 'nyc-netagent-09']))).toEqual([...whats(three), 'Upgraded to 2.4.1'])
})

test('every kind of version has its place in the journey, and a replacement comes last', () => {
  const journey = sampleJourney()
  const [a, b] = idsOf(foundDevices(journey))
  const names = journey.machines.map(({ name }) => name)
  const full: NetworkAgentState = {
    ...setMonitorMode(journey, [a, b], 'ignored'),
    upgrade: { ...journey.upgrade, offered: true, done: names },
    recovery: { ...journey.recovery, replaced: ['nyc-netagent-03'] },
  }

  expect(setupHistory(full).map(({ what, when }) => [what, when])).toEqual([
    ['Installed the agent on nyc-netagent-01', '16 days ago'],
    ['Chose what to monitor: 3 ranges, 2 credentials, flow and syslog', '15 days ago'],
    ['Discovered 10,214 devices', '14 days ago'],
    [SAMPLE_RULE_VERSIONS[0], '13 days ago'],
    [SAMPLE_RULE_VERSIONS[1], '12 days ago'],
    [SAMPLE_RULE_VERSIONS[2], '11 days ago'],
    ['Excluded phones by MAC vendor Polycom', '10 days ago'],
    ['Changed how 2 devices are monitored', '9 days ago'],
    ['Customized the Ruckus ICX profile', '8 days ago'],
    ['PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile', '7 days ago'],
    ['Started monitoring', '6 days ago'],
    ['nyc-netagent-02 joined', '5 days ago'],
    ['nyc-netagent-03 joined', '4 days ago'],
    ['Added 14 devices', '3 days ago'],
    ['Upgraded to 2.4.1', '2 days ago'],
    ['Replaced nyc-netagent-03', 'today'],
  ])
})

// From go live on the history is a log that only grows. Before it the setup is a draft and the
// history is worked out from it, so nothing is saved.
test('before go live nothing is recorded: the setup is a draft', () => {
  const draft = recorded(
    discovered(),
    (s) => addExclusionRule(s, 'mac-vendor', 'Polycom'),
    (s) => saveCustomizedProfile(s, 'ruckus-icx', customizedOf(113, 3)),
  )

  expect(draft.golive.started).toBe(false)
  expect(draft.history.versions).toEqual([])
  expect(whats(draft)).toContain('Excluded phones by MAC vendor Polycom')
})

test('the log starts at go live and holds the versions worked out then, read as they were before', () => {
  const draft = readyToStart()
  const live = recorded(draft, startMonitoring)

  expect(live.history.versions).toEqual(seedVersions(live))
  expect(live.history.versions).toHaveLength(10)
  expect(setupHistory(live)).toEqual(setupHistory(startMonitoring(draft)))
  expect(setupHistory(live)).toEqual([
    { version: 1, what: 'Installed the agent on nyc-netagent-01', when: '11 days ago' },
    {
      version: 2, when: '10 days ago',
      what: 'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    },
    { version: 3, what: 'Discovered 10,214 devices', when: '9 days ago' },
    { version: 4, what: SAMPLE_RULE_VERSIONS[0], when: '8 days ago' },
    { version: 5, what: SAMPLE_RULE_VERSIONS[1], when: '7 days ago' },
    { version: 6, what: SAMPLE_RULE_VERSIONS[2], when: '6 days ago' },
    { version: 7, what: 'Excluded phones by MAC vendor Polycom', when: '5 days ago' },
    { version: 8, what: 'Customized the Ruckus ICX profile', when: '4 days ago' },
    {
      version: 9, when: '3 days ago',
      what: 'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
    },
    { version: 10, what: 'Started monitoring', when: '2 days ago' },
  ])
})

test('each version in the log is saved under its step and its key', () => {
  const live = recorded(readyToStart(), startMonitoring)

  expect(live.history.versions).toEqual([
    { step: 'installed', key: 'installed', what: 'Installed the agent on nyc-netagent-01', today: false },
    {
      step: 'chose', key: 'chose', today: false,
      what: 'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    },
    { step: 'discovered', key: 'discovered', what: 'Discovered 10,214 devices', today: false },
    { step: 'excluded', key: 'rule-1', what: SAMPLE_RULE_VERSIONS[0], today: false },
    { step: 'excluded', key: 'rule-2', what: SAMPLE_RULE_VERSIONS[1], today: false },
    { step: 'excluded', key: 'rule-3', what: SAMPLE_RULE_VERSIONS[2], today: false },
    { step: 'excluded', key: 'rule-4', what: 'Excluded phones by MAC vendor Polycom', today: false },
    { step: 'customized', key: 'ruckus-icx', what: 'Customized the Ruckus ICX profile', today: false },
    {
      step: 'mergedPullRequests', key: 'ruckus-icx-8200-48pf', today: false,
      what: 'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
    },
    { step: 'started', key: 'started', what: 'Started monitoring', today: false },
  ])
})

test('the seed names each machine and each replacement, and only a replacement is saved today', () => {
  const seed = seedVersions(replacedIn(sampleJourney(), 'nyc-netagent-02', 'nyc-netagent-02'))

  expect(seed.slice(10)).toEqual([
    { step: 'joined', key: 'nyc-netagent-02', what: 'nyc-netagent-02 joined', today: false },
    { step: 'joined', key: 'nyc-netagent-03', what: 'nyc-netagent-03 joined', today: false },
    { step: 'addedLater', key: 'addedLater', what: 'Added 14 devices', today: false },
    { step: 'replaced', key: '0', what: 'Replaced nyc-netagent-02', today: true },
    { step: 'replaced', key: '1', what: 'Replaced nyc-netagent-02', today: true },
  ])
  expect(seed.filter(({ today }) => today)).toHaveLength(2)
})

// An edit after go live is a version of its own, at the end, and says today. The versions before it keep
// their numbers, texts and dates, where the history worked out from the state would put it among them.
test('a rule added while live is the newest version, today', () => {
  const live = recordedJourney()
  const before = setupHistory(live)
  const ruled = recorded(live, (s) => addExclusionRule(s, 'mac-vendor', 'Zebra Technologies'))
  const history = setupHistory(ruled)

  expect(history).toHaveLength(14)
  expect(history.slice(0, 13)).toEqual(before)
  expect(history[13]).toEqual({
    version: 14, what: 'Excluded printers by MAC vendor Zebra Technologies', when: 'today',
  })
  // Worked out from the state it would sit after the sample's three rules and the Polycom rule.
  expect(whats({ ...ruled, history: { versions: [] } }).indexOf(history[13].what)).toBe(7)
})

test('removing it adds a version, and nothing else changes', () => {
  const ruled = recorded(recordedJourney(), (s) => addExclusionRule(s, 'mac-vendor', 'Zebra Technologies'))
  const removed = recorded(ruled, (s) => removeExclusionRule(s, 'rule-5'))

  expect(setupHistory(removed)).toHaveLength(15)
  expect(setupHistory(removed).slice(0, 14)).toEqual(setupHistory(ruled))
  expect(newest(removed)).toEqual({
    version: 15, what: 'Stopped excluding printers by MAC vendor Zebra Technologies', when: 'today',
  })
})

test('removing a rule from before go live adds a version, and the version it made stays', () => {
  const removed = recorded(recordedJourney(), (s) => removeExclusionRule(s, 'rule-4'))

  expect(whats(removed)).toContain('Excluded phones by MAC vendor Polycom')
  expect(newest(removed)).toEqual({
    version: 14, what: 'Stopped excluding phones by MAC vendor Polycom', when: 'today',
  })
})

test('a profile customized while live and then Reset adds a version each time', () => {
  const saved = recorded(recordedJourney(), (s) => saveCustomizedProfile(s, 'cisco-asa', customizedOf(100, 2)))
  const reset = recorded(saved, (s) => resetProfile(s, 'cisco-asa'))

  expect(newest(saved)).toEqual({ version: 14, what: 'Customized the Cisco ASA profile', when: 'today' })
  expect(setupHistory(reset).slice(0, 14)).toEqual(setupHistory(saved))
  expect(newest(reset)).toEqual({ version: 15, what: 'Reset the Cisco ASA profile', when: 'today' })
  // The Ruckus ICX profile was customized before go live. Reset adds a version for it too, and the
  // version that customized it stays.
  const icx = recorded(reset, (s) => resetProfile(s, 'ruckus-icx'))
  expect(newest(icx).what).toBe('Reset the Ruckus ICX profile')
  expect(whats(icx)).toContain('Customized the Ruckus ICX profile')
})

test('a version keeps the text it was saved with when its draft profile becomes a standard one', () => {
  const draft = recorded(recordedJourney(), (s) => saveCustomizedProfile(s, 'northlink-lte-200', customizedOf(40, 5)))
  const merged = recorded(draft, (s) => mergeDraftPr(s, 'northlink-lte-200'))

  expect(newest(draft).what).toBe('Customized the Northlink LTE-200 (draft) profile')
  expect(whats(merged).slice(0, 14)).toEqual(whats(draft))
  expect(newest(merged).what).toBe('PR #483 merged: Northlink LTE-200 is a standard profile')
  // Worked out from the state, the profile has lost its "(draft)".
  expect(whats({ ...merged, history: { versions: [] } })).toContain('Customized the Northlink LTE-200 profile')
})

test('a machine that joins after the upgrade is appended after it, and the upgrade stays', () => {
  const upgraded = recorded(recordedJourney(), (s) => settle(upgradeAll(offerUpgrade(s))))
  const grown = recorded(upgraded, addMachine)

  expect(newest(upgraded).what).toBe('Upgraded to 2.4.1')
  expect(whats(grown).slice(-2)).toEqual(['Upgraded to 2.4.1', 'nyc-netagent-04 joined'])
  // Worked out from the state, the new machine joined on the new version, as a machine that joins
  // once the upgrade is on offer does (upgradeOnJoin, machines.ts), so the upgrade still shows.
  expect(whats({ ...grown, history: { versions: [] } })).toContain('Upgraded to 2.4.1')
})

test('a PR that merges while live is appended after "Started monitoring"', () => {
  const live = recorded(discovered(), startMonitoring)
  const merged = recorded(live, (s) => mergeDraftPr(s, 'ruckus-icx-8200-48pf'))
  const prText = 'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile'

  expect(afterStart(merged)).toEqual([prText])
  // It is not an edit and nothing today came before it, so it is dated: the newest, 2 days ago.
  expect(whens(merged).slice(-2)).toEqual(['3 days ago', '2 days ago'])
  expect(afterDiscovery({ ...merged, history: { versions: [] } })).toEqual([prText, 'Started monitoring'])
})

// Step 2 and the first discovery are frozen once live: they save no new "Chose what to monitor" or
// "Discovered ...". Changing step 2 then is a live change of its own (phase 10b, see historyLive.test.ts),
// with versions of its own: here, the two ranges that step 2 no longer holds.
test('step 2 and discovery are frozen once live: running them again adds only the live edits', () => {
  const live = recordedJourney()
  const again = recorded(live, (s) => setTargetsText(s, '10.10.0.0/16'), startDiscovery, skipDiscovery)
  const kept = live.history.versions.length

  expect(again.discovery.snapshot?.targetsText).toBe('10.10.0.0/16')
  expect(again.history.versions.slice(0, kept)).toEqual(live.history.versions)
  expect(again.history.versions.slice(kept).map(({ step, what }) => [step, what])).toEqual([
    ['liveEdits', 'Stopped monitoring 10.64.0.0/16'],
    ['liveEdits', 'Stopped monitoring 10.200.0.0/16'],
  ])
  // Worked out from the state, step 2 and the discovery would say what they ran on now.
  expect(whats({ ...again, history: { versions: [] } })).not.toEqual(whats(live))
})

test('a device choice changed while live is a version, and counts the devices that changed', () => {
  const live = recordedJourney()
  const [a, b, c, d, e] = idsOf(foundDevices(live))
  const one = recorded(live, (s) => setMonitorMode(s, [a], 'ping'))

  expect(newest(one)).toEqual({ version: 14, what: 'Changed how 1 device is monitored', when: 'today' })
  // Two more devices: the version counts the devices that changed, not all that have a choice.
  const three = recorded(one, (s) => setMonitorMode(s, [b, c], 'ignored'))
  expect(newest(three).what).toBe('Changed how 2 devices are monitored')
  // Devices added (d, e), changed (b) and removed (a, back to the default) all count; c did not change.
  const mixed = recorded(three, (s) =>
    setMonitorMode(setMonitorMode(setMonitorMode(s, [a], 'snmp'), [b], 'ping'), [d, e], 'ignored'))
  expect(newest(mixed).what).toBe('Changed how 4 devices are monitored')
  expect(setupHistory(mixed)).toHaveLength(16)
  // Every choice taken back is a difference like any other: the device that had a choice is counted.
  const back = recorded(one, (s) => setMonitorMode(s, [a], 'snmp'))
  expect(back.review.settings).toEqual({})
  expect(newest(back)).toEqual({ version: 15, what: 'Changed how 1 device is monitored', when: 'today' })
  expect(setupHistory(back).slice(0, 14)).toEqual(setupHistory(one))
})

// The recorder compares the choices themselves, by value, and not how many devices have one. So a
// device that keeps its choice but gets another value is a version, though the count stays the same.
test('a choice given another value while live is a version, though the count of choices is the same', () => {
  const live = recordedJourney()
  const [a] = idsOf(foundDevices(live))
  const ping = recorded(live, (s) => setMonitorMode(s, [a], 'ping'))
  const ignored = recorded(ping, (s) => setMonitorMode(s, [a], 'ignored'))

  expect(Object.keys(ignored.review.settings)).toEqual([a])
  expect(setupHistory(ignored)).toHaveLength(15)
  expect(newest(ignored)).toEqual({ version: 15, what: 'Changed how 1 device is monitored', when: 'today' })
  // The polling interval is part of the choice too.
  const slower = recorded(ignored, (s) => setPolling(s, [a], 300))
  expect(newest(slower)).toEqual({ version: 16, what: 'Changed how 1 device is monitored', when: 'today' })
})

// Equal choices are no difference, whether the list of them is the same object or an equal copy.
test('choices that are the same by value add no version, whatever object holds them', () => {
  const live = recordedJourney()
  const [a] = idsOf(foundDevices(live))
  const one = recorded(live, (s) => setMonitorMode(s, [a], 'ping'))
  const copied = recorded(one, (s) => ({
    ...s, review: { ...s.review, settings: Object.fromEntries(Object.entries(s.review.settings)) },
  }))

  expect(copied.review.settings).not.toBe(one.review.settings)
  expect(copied.history).toBe(one.history)
  expect(recorded(one, (s) => setMonitorMode(s, [a], 'ping'))).toBe(one)
})

// "Customized the ... profile" is a version each time the customer saves the profile with a change. The
// saved copy is compared by value, so a save that changes nothing is no version.
test('a profile saved again with a change is a version again, and saved as it was is none', () => {
  const live = recordedJourney()
  const first = recorded(live, (s) => saveCustomizedProfile(s, 'cisco-asa', customizedOf(100, 2)))
  const again = recorded(first, (s) => saveCustomizedProfile(s, 'cisco-asa', customizedOf(101, 2)))

  expect(setupHistory(again).slice(-2)).toEqual([
    { version: 14, what: 'Customized the Cisco ASA profile', when: 'today' },
    { version: 15, what: 'Customized the Cisco ASA profile', when: 'today' },
  ])
  // An equal copy of the saved profile is no change.
  const copy = recorded(again, (s) => ({
    ...s, profiles: { ...s.profiles, customized: { ...s.profiles.customized, 'cisco-asa': customizedOf(101, 2) } },
  }))
  expect(copy.profiles.customized['cisco-asa']).not.toBe(again.profiles.customized['cisco-asa'])
  expect(copy.history).toBe(again.history)
  // A polling interval set in the Profiles table does not save the profile.
  expect(recorded(again, (s) => setProfilePolling(s, 'cisco-asa', 120)).history).toBe(again.history)
})

test('a profile customized before go live and saved again while live adds its version again', () => {
  const live = recordedJourney()
  const again = recorded(live, (s) => saveCustomizedProfile(s, 'ruckus-icx', customizedOf(114, 3)))

  expect(whats(again).filter((what) => what === 'Customized the Ruckus ICX profile')).toHaveLength(2)
  expect(newest(again)).toEqual({ version: 14, what: 'Customized the Ruckus ICX profile', when: 'today' })
  expect(setupHistory(again).slice(0, 13)).toEqual(setupHistory(live))
})

test('a choice made before go live is in the seed, and one made after counts only its own devices', () => {
  const [a, b, c] = idsOf(foundDevices(discovered()))
  const choices = recorded(setMonitorMode(readyToStart(), [a, b], 'ignored'), startMonitoring)

  expect(whats(choices)).toContain('Changed how 2 devices are monitored')
  const more = recorded(choices, (s) => setMonitorMode(s, [c], 'ping'))
  expect(newest(more)).toEqual({ version: 12, what: 'Changed how 1 device is monitored', when: 'today' })
})

// The devices of a scheduled discovery are decided one at a time. The event is one version, saved when
// the last device is decided, so it is not a version for each press of Add.
test('the scheduled discovery is one version, saved when its last device is decided', () => {
  let now = recorded(discovered(), startMonitoring, triggerScheduledDiscovery)

  for (const id of ALL_DEVICES.slice(0, -1)) {
    now = recorded(now, (s) => addScheduled(s, [id]))
    expect(afterStart(now)).toEqual([])
  }
  now = recorded(now, (s) => addScheduled(s, ALL_DEVICES.slice(-1)))
  expect(afterStart(now)).toEqual(['Added 14 devices'])
  // Deciding again changes nothing.
  expect(recorded(now, (s) => addScheduled(s, ALL_DEVICES))).toBe(now)
})

test('the scheduled discovery counts the devices added, and saves no addition if none was', () => {
  const found = recorded(discovered(), startMonitoring, triggerScheduledDiscovery)
  const [first, ...rest] = ALL_DEVICES
  const mostly = recorded(found, (s) => ignoreScheduled(s, [first]), (s) => addScheduled(s, rest))
  const none = recorded(found, (s) => ignoreScheduled(s, ALL_DEVICES))

  // Ignoring excludes the devices by hand, a version for each press, and the addition counts only
  // the devices added.
  expect(afterStart(mostly)).toEqual(['Excluded 1 device by hand', 'Added 13 devices'])
  expect(afterStart(none)).toEqual(['Excluded 14 devices by hand'])
  expect(mostly.history.versions.filter(({ step }) => step === 'addedLater')).toHaveLength(1)
  expect(none.history.versions.filter(({ step }) => step === 'addedLater')).toHaveLength(0)
})

// A version made after one that says today says today too, so the dated versions stay together at the
// front and the days still run back from "2 days ago".
test('a dated version never follows a today one', () => {
  const live = recordedJourney()
  const upgrade: Change = (s) => settle(upgradeAll(offerUpgrade(s)))
  const ruled = recorded(live, (s) => addExclusionRule(s, 'mac-vendor', 'Zebra Technologies'))
  const upgraded = recorded(ruled, upgrade)

  // Alone, the upgrade is dated like the versions before it.
  expect(newest(recorded(live, upgrade))).toMatchObject({ what: 'Upgraded to 2.4.1', when: '2 days ago' })
  expect(newest(upgraded)).toEqual({ version: 15, what: 'Upgraded to 2.4.1', when: 'today' })
  expect(whens(upgraded)).toEqual([...whens(live), 'today', 'today'])
  // A machine that joins after a rule is today too, and one change that makes both keeps the journey order.
  const both = recorded(live, (s) => addMachine(addExclusionRule(s, 'mac-vendor', 'Zebra Technologies')))
  expect(whats(both).slice(-2)).toEqual([
    'Excluded printers by MAC vendor Zebra Technologies', 'nyc-netagent-04 joined',
  ])
  expect(whens(both).slice(-2)).toEqual(['today', 'today'])
})

test('replacements recorded while live are versions of their own, both today, at the end', () => {
  const live = recordedJourney()
  const first = recorded(live, (s) => replacedIn(s, 'nyc-netagent-02'))
  const second = recorded(first, (s) => replacedIn(s, ...s.recovery.replaced, 'nyc-netagent-02'))
  const grown = recorded(second, addMachine)

  expect(second.history.versions.slice(-2)).toEqual([
    { step: 'replaced', key: '0', what: 'Replaced nyc-netagent-02', today: true },
    { step: 'replaced', key: '1', what: 'Replaced nyc-netagent-02', today: true },
  ])
  expect(setupHistory(second).slice(13)).toEqual([
    { version: 14, what: 'Replaced nyc-netagent-02', when: 'today' },
    { version: 15, what: 'Replaced nyc-netagent-02', when: 'today' },
  ])
  // A machine that joins after them is today as well, and the replacements keep their places.
  expect(whats(grown).slice(-3)).toEqual([
    'Replaced nyc-netagent-02', 'Replaced nyc-netagent-02', 'nyc-netagent-04 joined',
  ])
  expect(newest(grown).when).toBe('today')
})

test('a Reset empties the log, and so does a load that replaces it', () => {
  const live = recordedJourney()
  const reset = initialState()
  const loaded = { ...live, history: { versions: live.history.versions.slice(0, 3) } }

  expect(live.history.versions).toHaveLength(13)
  expect(recordVersions(live, reset)).toBe(reset)
  expect(reset.history.versions).toEqual([])
  expect(setupHistory(reset)).toEqual([])
  // A load keeps the log it was given, whatever the state it replaced had, even when it is live.
  expect(recordVersions(live, loaded)).toBe(loaded)
  expect(setupHistory(loaded)).toHaveLength(3)
})

test('recordVersions returns next itself when nothing is recorded', () => {
  const live = recordedJourney()
  const same = { ...live }
  const unkept = { ...live, monitor: { ...live.monitor, syslog: !live.monitor.syslog } }
  const draft = readyToStart()
  const edited = addExclusionRule(draft, 'mac-vendor', 'Zebra Technologies')

  expect(recordVersions(live, live)).toBe(live)
  expect(recordVersions(live, same)).toBe(same)
  expect(recordVersions(live, unkept)).toBe(unkept)
  expect(recordVersions(draft, edited)).toBe(edited)
  // What is recorded comes back in a new state, and the two it was made from are not changed.
  const ruled = addExclusionRule(live, 'mac-vendor', 'Zebra Technologies')
  const saved = recordVersions(live, ruled)
  expect(saved).not.toBe(ruled)
  expect(ruled.history).toBe(live.history)
  expect(live.history.versions).toHaveLength(13)
  expect(saved.history.versions).toHaveLength(14)
})

// A save from before the log has none and may be live already. The first change after that starts the
// log from the versions worked out from the state before the change, and appends the change to them.
test('an old save that is live and has no log starts its log from the state before the change', () => {
  const old = sampleJourney()
  const ruled = addExclusionRule(old, 'mac-vendor', 'Zebra Technologies')
  const quiet = { ...old, monitor: { ...old.monitor, flow: false } }

  expect(old.history.versions).toEqual([])
  expect(recordVersions(old, quiet)).toBe(quiet)
  expect(recordVersions(old, ruled).history.versions).toEqual([
    ...seedVersions(old),
    { step: 'excluded', key: 'rule-5', what: 'Excluded printers by MAC vendor Zebra Technologies', today: true },
  ])
})

// A tick compares the state before it with the state after it, and the state after is the one before on
// the tick that follows. The devices are passed over once for each state, whatever the number of times
// it is compared or read.
test('the versions of a state are worked out once, however often it is compared or read', () => {
  const prev = { ...recordedJourney() }
  const next = { ...prev, review: { ...prev.review, rules: [...prev.review.rules] } }
  const passes = vi.spyOn(discovery, 'snapshotDevices')

  recordVersions(prev, next)
  expect(passes).toHaveBeenCalledTimes(2)
  recordVersions(prev, next)
  recordVersions(next, prev)
  expect(passes).toHaveBeenCalledTimes(2)
  const later = { ...next }
  recordVersions(next, later)
  expect(passes).toHaveBeenCalledTimes(3)
  // The history of a state with no log is its own pass, once, however often it is read.
  const unrecorded = { ...later, history: { versions: [] } }
  setupHistory(unrecorded)
  setupHistory(unrecorded)
  expect(passes).toHaveBeenCalledTimes(4)
})

// The store records every tick, and the demo ticks on its own. A rolling upgrade takes many ticks, and
// the one version it makes is saved on the tick it ends, once: no tick before it and none after it
// records anything.
test('recording every tick of a rolling upgrade saves its one version, as recording the end does', () => {
  const started = recorded(recordedJourney(), (s) => upgradeAll(offerUpgrade(s)))
  const everyTick = settleRecorded(started)
  const endOnly = recorded(started, settle)

  expect(started.history.versions).toHaveLength(13)
  expect(everyTick.history.versions).toHaveLength(14)
  expect(everyTick.history.versions).toEqual(endOnly.history.versions)
  expect(newest(everyTick)).toEqual({ version: 14, what: 'Upgraded to 2.4.1', when: '2 days ago' })
  // A settled demo records nothing more.
  expect(settleRecorded(everyTick)).toBe(everyTick)
})

// A machine that stops responding during the roll is passed over, so it is not on the new version.
// The upgrade is over, and saved, when its replacement joins, which is on the new version. That is
// before "Replaced nyc-netagent-01": the journey puts the upgrade first.
test('a machine that fails in the roll: the upgrade is saved when its replacement joins', () => {
  const rolling = recorded(recordedJourney(), settle, (s) => upgradeAll(offerUpgrade(s)))
  const rolled = settleRecorded(recorded(rolling, (s) => failMachine(s, 'nyc-netagent-01')))
  expect(rolled.upgrade.done).toEqual(['nyc-netagent-02', 'nyc-netagent-03'])
  expect(whats(rolled)).not.toContain('Upgraded to 2.4.1')

  const mended = settleRecorded(recorded(rolled, (s) => startReplacement(s, 'nyc-netagent-01')))
  expect(whats(mended).slice(-2)).toEqual(['Upgraded to 2.4.1', 'Replaced nyc-netagent-01'])
})

// One saved change dates all its versions alike. The join of the replacement ends the upgrade and is a
// replacement, so it saves both, and both say today, though an upgrade alone is dated. The sentence on
// the Overview ("Restored from your saved setup (version 13, ...)") cites the newest version before
// them, which keeps its day: the upgrade is not a dated version that comes after it and pushes it a
// day further back, to "3 days ago".
test('the join that ends a roll saves the upgrade and the replacement both today', () => {
  const rolling = recorded(recordedJourney(), settle, (s) => upgradeAll(offerUpgrade(s)))
  const rolled = settleRecorded(recorded(rolling, (s) => failMachine(s, 'nyc-netagent-01')))
  expect(setupHistory(rolled)).toHaveLength(13)
  const mended = settleRecorded(recorded(rolled, (s) => startReplacement(s, 'nyc-netagent-01')))

  expect(setupHistory(mended).slice(-3)).toEqual([
    { version: 13, what: 'Added 14 devices', when: '2 days ago' },
    { version: 14, what: 'Upgraded to 2.4.1', when: 'today' },
    { version: 15, what: 'Replaced nyc-netagent-01', when: 'today' },
  ])
  expect(mended.history.versions.slice(-2).map(({ today }) => today)).toEqual([true, true])
  expect(mended.recovery.restored).toEqual({ version: 13, machine: 'nyc-netagent-01' })
  expect(restoredText(mended)).toBe(
    'Restored from your saved setup (version 13, saved 2 days ago). No re-discovery needed.',
  )
})

// A single IP is counted apart from the ranges ("3 ranges, 1 IP"), and a count of none is left out.
test.each([
  ['an IP among the ranges', '10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16\n10.64.21.14', '3 ranges, 1 IP'],
  ['two IPs beside a range', '10.64.0.0/16\n10.64.21.14\n10.64.21.15', '1 range, 2 IPs'],
  ['a start-end range and an IP', '10.64.21.10-10.64.21.20\n10.64.21.14', '1 range, 1 IP'],
  ['only IPs, so no range', '10.64.21.14\n10.64.21.15', '2 IPs'],
  ['one IP and nothing else', '10.64.21.14', '1 IP'],
])('step 2 with %s counts the IPs apart from the ranges', (_case, targets, said) => {
  const chosen = whats(startDiscovery(setTargetsText(sampleReady(), targets)))[1]

  expect(chosen).toBe(`Chose what to monitor: ${said}, 2 credentials, flow and syslog`)
})

// The spec's example: a replacement is restored from the newest version before it, "saved 2 days ago".
// It named version 14 for the journey before the sample came with three exclusion rules of its own. The
// sample journey with every kind of version in it (the sample's three rules, a Polycom rule, a choice
// for two devices, a customized profile, the pull requests of all three models the discovery finds) and
// the two more machines, the 14 devices added and the upgrade done after go live makes 17.
test("the spec's example: the full journey, recorded from go live, ends at version 17, 2 days ago", () => {
  const full = fullJourney()

  expect(full.history.versions).toHaveLength(17)
  expect(newest(full)).toEqual({ version: 17, what: 'Upgraded to 2.4.1', when: '2 days ago' })
  expect(setupHistory(full).find(({ version }) => version === 1)?.when).toBe('18 days ago')
  expect(full.history.versions.every(({ today }) => !today)).toBe(true)
  // A replacement then comes after version 17, today, and version 17 keeps its date.
  const replaced = recorded(full, (s) => replacedIn(s, 'nyc-netagent-02'))
  expect(setupHistory(replaced).slice(-2)).toEqual([
    { version: 17, what: 'Upgraded to 2.4.1', when: '2 days ago' },
    { version: 18, what: 'Replaced nyc-netagent-02', when: 'today' },
  ])
})
