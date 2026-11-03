import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { CustomizedProfile, DraftProgress, NetworkAgentState } from '../types'
import { setMonitorMode, setPolling } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { addExclusionRule } from './exclusions'
import { startMonitoring } from './golive'
import { setupHistory } from './history'
import { connectAgentNow } from './install'
import { placement } from './machines'
import {
  addCredential, fillSampleMonitor, removeCredential, setFlow, setSyslog, setTargetsText,
} from './monitor'
import { saveCustomizedProfile } from './profileEditor'
import { setProfilePolling } from './profiles'
import { addScheduled, ignoreScheduled, triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import { DC_IDS, HQ_IDS, LINKWAVE_IDS, idsOf, settle, withMachines } from './testStates'

// The saved setup's version history is worked out from facts the state already holds, in the order of
// the journey, so these tests walk the journey with the real reducers and read the history after
// each step. Nothing here ticks a clock: the "when" of a version is fixed text.

// A demo in setup with the agent installed and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The sample with discovery run to the end and the drafts built, so a pull request can merge.
const discovered = (): NetworkAgentState => settle(skipDiscovery(startDiscovery(sampleReady())))

// A profile as the editor's save gives it. The counts are worked out when it is saved.
const customizedOf = (metrics: number, customMetrics: number): CustomizedProfile => ({
  selection: {
    version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics,
  customMetrics,
})

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The sample journey: installed, step 2, discovery, a Polycom rule, the Ruckus ICX switches
// customized, the Ruckus 8200's pull request merged, the start, two more machines and the 14 devices
// of a scheduled discovery added.
function sampleJourney(): NetworkAgentState {
  const ruled = addExclusionRule(discovered(), 'mac-vendor', 'Polycom')
  const customized = saveCustomizedProfile(ruled, 'ruckus-icx', customizedOf(113, 3))
  const merged = mergeDraftPr(customized, 'ruckus-icx-8200-48pf')
  const grown = withMachines(startMonitoring(merged), 2)
  return addScheduled(triggerScheduledDiscovery(grown), [...DC_IDS, ...HQ_IDS, ...LINKWAVE_IDS])
}

test('the sample journey has ten versions, in the order it happened', () => {
  const journey = sampleJourney()

  expect(setupHistory(journey)).toEqual([
    { version: 1, what: 'Installed the agent on nyc-netagent-01', when: '11 days ago' },
    {
      version: 2, when: '10 days ago',
      what: 'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
    },
    { version: 3, what: 'Discovered 9,870 devices', when: '9 days ago' },
    { version: 4, what: 'Excluded phones by MAC vendor Polycom', when: '8 days ago' },
    { version: 5, what: 'Customized the Ruckus ICX profile', when: '7 days ago' },
    {
      version: 6, when: '6 days ago',
      what: 'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
    },
    // The start counts the devices that can start today, which is more than the 2,280 the first
    // machine alone started: the other two machines have joined since.
    { version: 7, what: 'Started monitoring 4,854 devices', when: '5 days ago' },
    { version: 8, what: 'nyc-netagent-02 joined', when: '4 days ago' },
    { version: 9, what: 'nyc-netagent-03 joined', when: '3 days ago' },
    { version: 10, what: 'Added 14 devices', when: '2 days ago' },
  ])
  expect(placement(journey).startNow).toBe(4854)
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

  // Filling in step 2 saves nothing until the customer moves on with Start discovery.
  expect(whats(filled)).toEqual(['Installed the agent on nyc-netagent-01'])
  expect(whats(running)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 3 ranges, 2 credentials, flow and syslog',
  ])
  // And nothing else is made up: no rules, no choices, no profiles, no start.
  expect(whats(done)).toEqual([...whats(running), 'Discovered 9,870 devices'])
})

test('a discovery that found no device saves no version', () => {
  const empty = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '192.168.50.0/24')))

  expect(empty.discovery.status).toBe('done')
  expect(whats(empty)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 1 range, 2 credentials, flow and syslog',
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

test('a replacement is the newest version and says today, and the others keep their days', () => {
  const journey = sampleJourney()
  const before = setupHistory(journey)
  const replaced = { ...journey, recovery: { ...journey.recovery, restored: 10 } }
  const after = setupHistory(replaced)

  expect(after).toHaveLength(11)
  expect(after.slice(0, 10)).toEqual(before)
  expect(after[10]).toEqual({ version: 11, what: 'Replaced a failed machine', when: 'today' })
  // The version it was restored from is the one just before it, saved 2 days ago.
  expect(after.find(({ version }) => version === 10)).toEqual({
    version: 10, what: 'Added 14 devices', when: '2 days ago',
  })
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

type Change = (s: NetworkAgentState) => NetworkAgentState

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

test.each([
  ['mac-vendor', 'Polycom', 'Excluded phones by MAC vendor Polycom'],
  ['mac-vendor', 'Zebra Technologies', 'Excluded printers by MAC vendor Zebra Technologies'],
  // Cisco makes switches, routers, firewalls and phones, so one word for them is "devices".
  ['mac-vendor', 'Cisco Systems', 'Excluded devices by MAC vendor Cisco Systems'],
  ['range', '10.64.21.14', 'Excluded switches by Range 10.64.21.14'],
  // A rule that removes nothing has no kind of device to name.
  ['hostname', 'no-such-host', 'Excluded devices by Hostname contains no-such-host'],
] as const)('a %s rule for %s reads "%s"', (kind, value, said) => {
  expect(whats(addExclusionRule(discovered(), kind, value)).slice(3)).toEqual([said])
})

test('each rule is a version in the order the rules were added', () => {
  const printers = addExclusionRule(discovered(), 'mac-vendor', 'Zebra Technologies')

  expect(whats(addExclusionRule(printers, 'mac-vendor', 'Polycom')).slice(3)).toEqual([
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
  expect(whats(hostname(range(base))).slice(3)).toEqual([
    'Excluded switches by Range 10.64.21.14',
    `Excluded devices by Hostname contains ${host}`,
  ])
  expect(whats(range(hostname(base))).slice(3)).toEqual([
    `Excluded switches by Hostname contains ${host}`,
    'Excluded devices by Range 10.64.21.14',
  ])
})

test('device choices are one version that counts the devices, and none while there are none', () => {
  const base = discovered()
  const [a, b, c] = idsOf(foundDevices(base))
  const tail = (s: NetworkAgentState) => whats(s).slice(3)

  expect(tail(base)).toEqual([])
  expect(tail(setMonitorMode(base, [a, b], 'ignored'))).toEqual(['Changed how 2 devices are monitored'])
  expect(tail(setMonitorMode(base, [a], 'ping'))).toEqual(['Changed how 1 device is monitored'])
  // A polling interval is a choice too, and a device with two choices is still one device.
  const chosen = setPolling(setMonitorMode(base, [a, b], 'ignored'), [b, c], 120)
  expect(tail(chosen)).toEqual(['Changed how 3 devices are monitored'])
  // A device set back to the default is no longer a choice, so it leaves the count.
  expect(tail(setMonitorMode(setMonitorMode(base, [a], 'ignored'), [a], 'snmp'))).toEqual([])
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

  expect(whats(saved).slice(3)).toEqual([said])
})

test('a customized draft loses its "(draft)" when its pull request merges', () => {
  const saved = saveCustomizedProfile(discovered(), 'ruckus-icx-8200-48pf', customizedOf(110, 1))

  expect(whats(saved).slice(3)).toEqual(['Customized the RUCKUS ICX 8200-48PF (draft) profile'])
  expect(whats(mergeDraftPr(saved, 'ruckus-icx-8200-48pf')).slice(3)).toEqual([
    'Customized the RUCKUS ICX 8200-48PF profile',
    'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
  ])
})

test('each customized profile is a version, in the order they were saved, and an interval is none', () => {
  const base = discovered()
  const ruckus = saveCustomizedProfile(base, 'ruckus-icx', customizedOf(113, 3))
  const both = saveCustomizedProfile(ruckus, 'northlink-lte-200', customizedOf(40, 5))

  // Neither the order of the Profiles table (drafts first) nor the alphabet.
  expect(whats(both).slice(3)).toEqual([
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

  expect(whats(merged).slice(3)).toEqual([
    'PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile',
    'PR #483 merged: Northlink LTE-200 is a standard profile',
  ])
  expect(whats(built)).toHaveLength(3)
  expect(whats(flagged)).toHaveLength(3)
})

test('starting monitoring is a version with the devices that start, 2,280 on the first machine', () => {
  const started = startMonitoring(discovered())

  expect(whats(started).slice(3)).toEqual(['Started monitoring 2,280 devices'])
  expect(whats(discovered())).toHaveLength(3)
})

test('one device found and started reads in the singular', () => {
  const single = setTargetsText(sampleReady(), '10.64.21.14')
  const one = startMonitoring(settle(skipDiscovery(startDiscovery(single))))

  expect(whats(one)).toEqual([
    'Installed the agent on nyc-netagent-01',
    'Chose what to monitor: 1 range, 2 credentials, flow and syslog',
    'Discovered 1 device',
    'Started monitoring 1 device',
  ])
})

test('the devices a scheduled discovery adds are one version, and the discovery still counts 9,870', () => {
  const found = triggerScheduledDiscovery(startMonitoring(discovered()))
  const tail = (s: NetworkAgentState) => whats(s).slice(4)

  expect(tail(found)).toEqual([])
  expect(tail(addScheduled(found, DC_IDS))).toEqual(['Added 9 devices'])
  expect(tail(addScheduled(found, [DC_IDS[0]]))).toEqual(['Added 1 device'])
  // Ignoring a device saves no version, and only the devices added are counted.
  expect(tail(ignoreScheduled(found, DC_IDS))).toEqual([])
  expect(tail(addScheduled(ignoreScheduled(found, DC_IDS), HQ_IDS))).toEqual(['Added 3 devices'])
  expect(whats(addScheduled(found, DC_IDS))[2]).toBe('Discovered 9,870 devices')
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
    recovery: { ...journey.recovery, restored: 12 },
  }

  expect(setupHistory(full).map(({ what, when }) => [what, when])).toEqual([
    ['Installed the agent on nyc-netagent-01', '13 days ago'],
    ['Chose what to monitor: 3 ranges, 2 credentials, flow and syslog', '12 days ago'],
    ['Discovered 9,870 devices', '11 days ago'],
    ['Excluded phones by MAC vendor Polycom', '10 days ago'],
    ['Changed how 2 devices are monitored', '9 days ago'],
    ['Customized the Ruckus ICX profile', '8 days ago'],
    ['PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile', '7 days ago'],
    [expect.stringMatching(/^Started monitoring [\d,]+ devices$/), '6 days ago'],
    ['nyc-netagent-02 joined', '5 days ago'],
    ['nyc-netagent-03 joined', '4 days ago'],
    ['Added 14 devices', '3 days ago'],
    ['Upgraded to 2.4.1', '2 days ago'],
    ['Replaced a failed machine', 'today'],
  ])
})
