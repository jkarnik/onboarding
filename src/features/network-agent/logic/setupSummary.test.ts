import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_CREDENTIALS } from '../data/sampleData'
import type { MonitorState, NetworkAgentState } from '../types'
import {
  EXTRA_SCAN_TICKS, advanceExtraScan, applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery,
} from './discovery'
import { addExclusionRule, excludeDevices } from './exclusions'
import { failMachine } from './failover'
import { flowDevices, setDeviceKept, setInterfaceKept } from './flowSources'
import { connectAgentNow } from './install'
import {
  fillSampleMonitor, removeCredential, setFlow, setNeverScanText, setSyslog, setTargetsText,
} from './monitor'
import { setOverride } from './polling'
import { saveCustomizedProfile } from './profileEditor'
import { REPLACE_WAIT_TICKS, startReplacement } from './recovery'
import { startSetup } from './setup'
import { setupSummary } from './setupSummary'
import type { SummarySection } from './setupSummary'
import { advance } from './simulation'
import { customizedOf, idsOf, liveOver, running, upgrading, withoutRules } from './testStates'

// The tests of the setup summary (the page behind Edit once the agent is live): what each of its four
// sections says, on the presenter's sample, 9,870 devices in 12 collectors on three machines. The
// lines of What to monitor are what is saved (the snapshot discovery keeps), so the tests that change
// an answer save it, as the live step 2's button does (`saved`), and a few edit step 2 and do not.

// One section of the summary, by its id.
function section(s: NetworkAgentState, id: SummarySection['id']): SummarySection {
  const found = setupSummary(s).find((one) => one.id === id)
  if (found === undefined) throw new Error(`The summary has no "${id}" section`)
  return found
}

// The one line of the Devices section.
const devicesLine = (s: NetworkAgentState): string => section(s, 'devices').lines[0]

// The sample with step 2 changed and then saved, as the live step 2's button does. The changes in the
// tests that use it only narrow what is scanned or change the other answers, so no scan of added ranges
// starts and the lines are the section's four.
function saved(change: Partial<MonitorState>): NetworkAgentState {
  const s = running()
  return applyLiveMonitor({ ...s, monitor: { ...s.monitor, ...change } })
}

test('the sample, live on three machines: the four sections, their lines and their links', () => {
  expect(setupSummary(running())).toEqual([
    {
      id: 'machines',
      title: 'Machines',
      lines: [
        'nyc-netagent-01 · 1 vCPU / 1 GB · Online',
        'nyc-netagent-02 · 4 vCPU / 8 GB · Online',
        'nyc-netagent-03 · 4 vCPU / 8 GB · Online',
      ],
      links: [],
    },
    {
      id: 'monitor',
      title: 'What to monitor',
      lines: [
        '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
        'Never scan: none',
        '2 credentials',
        'Flow and syslog listeners on',
      ],
      notes: [],
      links: [{ label: 'Edit', to: '/network-agent/setup/monitor', name: 'Edit what to monitor' }],
    },
    {
      id: 'devices',
      title: 'Devices, profiles and flow',
      lines: [
        '9,870 devices monitored · 3 exclusion rules · 0 customized profiles · 0 flow interfaces dropped',
      ],
      links: [
        { label: 'Edit devices', to: '/network-agent/devices' },
        { label: 'Edit profiles', to: '/network-agent/profiles' },
        { label: 'Edit flow', to: '/network-agent/devices?tab=flow' },
      ],
    },
    {
      id: 'plan',
      title: 'Deployment plan',
      lines: ['9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3 machines'],
      links: [{ label: 'View plan', to: '/network-agent/setup/go-live' }],
    },
  ])
})

// The links of one section as the words and the address.
const linksOf = (s: NetworkAgentState, id: SummarySection['id']) =>
  section(s, id).links.map(({ label, to }) => [label, to])

// The links keep a customer out of the setup wizard where there is a page of its own: once live, Edit
// devices and Edit profiles open the live Devices and Profiles pages. The wizard's steps stay for the
// parts that have no other page, and each has a way back to the summary (the setup frame). Flow has the
// Flow tab of the live Devices page.
test('live: Edit devices, Edit profiles and Edit flow open the live pages, the other links keep their steps', () => {
  expect(linksOf(running(), 'devices')).toEqual([
    ['Edit devices', '/network-agent/devices'],
    ['Edit profiles', '/network-agent/profiles'],
    ['Edit flow', '/network-agent/devices?tab=flow'],
  ])
  expect(linksOf(running(), 'plan')).toEqual([['View plan', '/network-agent/setup/go-live']])
})

// The link into What to monitor says only "Edit", and a list of the page's links would not say of what.
test('the link into What to monitor is named for what it edits, and shows only Edit', () => {
  const [edit] = section(running(), 'monitor').links
  expect(edit).toEqual({ label: 'Edit', to: '/network-agent/setup/monitor', name: 'Edit what to monitor' })
  // The other links say what they edit in their own words.
  for (const { name } of [...section(running(), 'devices').links, ...section(running(), 'plan').links]) {
    expect(name).toBeUndefined()
  }
})

// The Flow tab of Review and customize is there while flow is turned on, so the link is too: by what is
// saved, which is what the agents run on, and not by an edit of step 2 that is not saved yet.
test('Edit flow is offered while flow is saved on, and goes with the save that turns flow off', () => {
  const labels = (s: NetworkAgentState) => linksOf(s, 'devices').map(([label]) => label)
  expect(labels(running())).toEqual(['Edit devices', 'Edit profiles', 'Edit flow'])
  expect(labels(saved({ syslog: false }))).toContain('Edit flow')
  expect(labels(saved({ flow: false }))).toEqual(['Edit devices', 'Edit profiles'])
})

test('Edit flow follows what is saved, not an edit of step 2 that is not saved', () => {
  const labels = (s: NetworkAgentState) => linksOf(s, 'devices').map(([label]) => label)
  expect(labels(setFlow(running(), false))).toContain('Edit flow')
  expect(labels(setFlow(saved({ flow: false }), true))).not.toContain('Edit flow')
})

// Before monitoring starts there are no live pages to open (they are empty until discovery is done),
// so the links are the tabs of Review and customize. The page is not reached then; the lines of the
// section are worked out for any state, and so are its links.
test('before monitoring has started, the links open the tabs of Review and customize', () => {
  const filled = fillSampleMonitor(startSetup(initialState()))
  expect(linksOf(filled, 'devices')).toEqual([
    ['Edit devices', '/network-agent/setup/review?tab=devices'],
    ['Edit profiles', '/network-agent/setup/review?tab=profiles'],
    ['Edit flow', '/network-agent/setup/review?tab=flow'],
  ])
})

test('a machine that is being upgraded says so, in the words the fleet rows use', () => {
  expect(section(upgrading(running(), 'nyc-netagent-02'), 'machines').lines).toEqual([
    'nyc-netagent-01 · 1 vCPU / 1 GB · Online',
    'nyc-netagent-02 · 4 vCPU / 8 GB · Upgrading to 2.4.1',
    'nyc-netagent-03 · 4 vCPU / 8 GB · Online',
  ])
})

test('a machine is listed with its own size', () => {
  const s = running()
  const machines = s.machines.map((m, i) => (i === 1 ? { ...m, vcpu: 8, memoryGb: 16 } : m))
  expect(section({ ...s, machines }, 'machines').lines).toEqual([
    'nyc-netagent-01 · 1 vCPU / 1 GB · Online',
    'nyc-netagent-02 · 8 vCPU / 16 GB · Online',
    'nyc-netagent-03 · 4 vCPU / 8 GB · Online',
  ])
})

test('one machine is one line', () => {
  expect(section(running(1), 'machines').lines).toEqual(['nyc-netagent-01 · 1 vCPU / 1 GB · Online'])
})

// A machine that stopped responding (step 8) says Offline in the words of its row in the Machines table,
// one tick after it fails, which drops the collectors that were saved under its name as a tick does in
// the app. It is still one of the setup's machines, so it keeps its line and its place. The new machine
// joins under its name, so the line reads Online again once the wait is over.
test('a machine that has stopped responding says Offline, and Online again once it is replaced', () => {
  const failed = advance(failMachine(running(), 'nyc-netagent-02'))
  expect(section(failed, 'machines').lines).toEqual([
    'nyc-netagent-01 · 1 vCPU / 1 GB · Online',
    'nyc-netagent-02 · 4 vCPU / 8 GB · Offline',
    'nyc-netagent-03 · 4 vCPU / 8 GB · Online',
  ])

  let s = startReplacement(failed, 'nyc-netagent-02')
  expect(section(s, 'machines').lines[1]).toBe('nyc-netagent-02 · 4 vCPU / 8 GB · Offline')
  for (let i = 0; i < REPLACE_WAIT_TICKS; i++) s = advance(s)
  expect(section(s, 'machines').lines[1]).toBe('nyc-netagent-02 · 4 vCPU / 8 GB · Online')
})

// The page is for a setup that is live. Before monitoring has started there is no fleet to report on,
// so a machine that has connected is not listed yet.
test('before monitoring has started, no machine is listed', () => {
  const connected = connectAgentNow(startSetup(initialState()))
  expect(connected.machines).toHaveLength(1)
  expect(section(connected, 'machines').lines).toEqual([])
})

// What to monitor on the sample as it is saved.
const SAMPLE_MONITOR_LINES = [
  '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
  'Never scan: none',
  '2 credentials',
  'Flow and syslog listeners on',
]

test('what to monitor with one of each: the singular forms', () => {
  const s = saved({
    targetsText: '10.10.0.0/16',
    neverScanText: '10.10.5.0/24',
    credentials: [SAMPLE_CREDENTIALS[0]],
    syslog: false,
  })
  expect(section(s, 'monitor').lines).toEqual([
    '1 range: 10.10.0.0/16',
    'Never scan: 10.10.5.0/24',
    '1 credential',
    'Flow listener on',
  ])
})

// Single IPs are counted apart from ranges, a count of 0 is left out, and a line is shown as typed. The
// addresses are inside the sample's ranges, so saving them scans nothing new.
test.each([
  ['an address alone', '10.10.5.20', '1 IP: 10.10.5.20'],
  ['a range and an address', '10.10.0.0/16\n10.10.5.20', '1 range and 1 IP: 10.10.0.0/16, 10.10.5.20'],
  [
    'ranges of both kinds and addresses, in the order typed, with spaces and blank lines',
    ' 10.10.1.1-10.10.1.200 \n10.200.0.1\n\n10.64.0.0/16\n10.200.0.2',
    '2 ranges and 2 IPs: 10.10.1.1-10.10.1.200, 10.200.0.1, 10.64.0.0/16, 10.200.0.2',
  ],
])('the ranges line: %s', (_name, targetsText, line) => {
  expect(section(saved({ targetsText }), 'monitor').lines[0]).toBe(line)
})

test('the never-scan line lists its entries as typed, and says none when there are none', () => {
  const never = (neverScanText: string) => section(saved({ neverScanText }), 'monitor').lines[1]
  expect(never('')).toBe('Never scan: none')
  expect(never('10.10.5.0/24\n10.64.9.9\n10.200.0.1-10.200.0.9')).toBe(
    'Never scan: 10.10.5.0/24, 10.64.9.9, 10.200.0.1-10.200.0.9',
  )
})

test('the credentials line counts the credentials saved, a new one once it is', () => {
  const third = { id: 'cred-3', version: 'v2c' as const, community: 'acme-ro-9Kx4' }
  const s = saved({ credentials: [...SAMPLE_CREDENTIALS, third] })
  expect(section(s, 'monitor').lines[2]).toBe('3 credentials')
})

// A credential with nothing in it is not tried (a discovery takes the complete ones), so it is not
// counted, and it is no change to save either.
test('an unfinished credential is not counted, and is no change to save', () => {
  const unfinished = { id: 'cred-3', version: 'v2c' as const, community: '' }
  const s = running()
  const typed = { ...s, monitor: { ...s.monitor, credentials: [...s.monitor.credentials, unfinished] } }
  expect(section(typed, 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES)
})

test.each([
  [true, true, 'Flow and syslog listeners on'],
  [true, false, 'Flow listener on'],
  [false, true, 'Syslog listener on'],
  [false, false, 'Flow and syslog listeners off'],
])('the listeners line with flow %s and syslog %s', (flow, syslog, line) => {
  expect(section(saved({ flow, syslog }), 'monitor').lines[3]).toBe(line)
})

const UNSAVED = "Step 2 has changes that aren't saved."

// The notes of What to monitor: the lines that can change while the page is open (the scan of added
// ranges, and the note about changes that are not saved). The page keeps them in a live region of their
// own, so they are no part of `lines`. The section has the field even when it holds nothing.
const notesOf = (s: NetworkAgentState): string[] | undefined => section(s, 'monitor').notes

// While live, the lines are what is saved, the answers that are in effect, as the devices and the plan
// are. Step 2 holds the edit, and the last line says so, until the edit is saved.
test('step 2 edited and not saved: the lines show what is saved, and a note says there are changes', () => {
  // The 10.64 range, which holds 6,950 of the devices, is taken out of step 2's box and nothing more.
  const edited = setTargetsText(running(), '10.10.0.0/16\n10.200.0.0/16')
  expect(section(edited, 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES)
  expect(notesOf(edited)).toEqual([UNSAVED])
  expect(devicesLine(edited)).toMatch(/^9,870 devices monitored · /)

  const done = applyLiveMonitor(edited)
  expect(section(done, 'monitor').lines).toEqual([
    '2 ranges: 10.10.0.0/16, 10.200.0.0/16',
    'Never scan: none',
    '2 credentials',
    'Flow and syslog listeners on',
  ])
  expect(notesOf(done)).toEqual([])
  expect(devicesLine(done)).toMatch(/^2,920 devices monitored · /)
})

// Every kind of change step 2 can save is one, and none of them shows in the lines before it is saved.
const UNSAVED_EDITS: Array<[string, (s: NetworkAgentState) => NetworkAgentState]> = [
  ['a range added', (s) => setTargetsText(s, `${s.monitor.targetsText}\n10.20.0.0/16`)],
  ['an entry added to never scan', (s) => setNeverScanText(s, '10.10.5.0/24')],
  ['a credential removed', (s) => removeCredential(s, 'cred-2')],
  ['flow turned off', (s) => setFlow(s, false)],
  ['syslog turned off', (s) => setSyslog(s, false)],
]

test.each(UNSAVED_EDITS)('%s, not saved: the lines stay as saved and a note says so', (_name, edit) => {
  expect(section(edit(running()), 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES)
  expect(notesOf(edit(running()))).toEqual([UNSAVED])
})

// Before go live nothing is saved yet, so What to monitor is step 2 as it holds it, even once a
// discovery has taken a snapshot of it. The page is not reached then, and the note never shows.
test('before monitoring has started, What to monitor is step 2 as it is', () => {
  const filled = fillSampleMonitor(startSetup(initialState()))
  expect(section(filled, 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES)

  const edited = setTargetsText(skipDiscovery(startDiscovery(filled)), '10.10.0.0/16')
  expect(section(edited, 'monitor').lines).toEqual([
    '1 range: 10.10.0.0/16',
    'Never scan: none',
    '2 credentials',
    'Flow and syslog listeners on',
  ])
})

// A rule for a range where nothing is found, so it removes no device. A standard profile the customer
// saved a copy of is customized. One polled at 120 s instead of 60 s is not: an interval is a setting of
// its row.
const NO_DEVICES_RULE = ['range', '10.99.0.0/24'] as const

// The sample comes with three exclusion rules. The two tests of the singular start from none, which
// leaves all 10,214 devices found monitored.
test('the devices line, as the plan words it: one rule, one customized profile', () => {
  const ruled = addExclusionRule(withoutRules(running()), ...NO_DEVICES_RULE)
  expect(devicesLine(saveCustomizedProfile(ruled, 'ruckus-icx', customizedOf(114, 4)))).toBe(
    '10,214 devices monitored · 1 exclusion rule · 1 customized profile · 0 flow interfaces dropped',
  )
  // An interval for a profile is no customization.
  expect(devicesLine(setOverride(ruled, 'ruckus-icx', 'snmp', 120))).toBe(
    '10,214 devices monitored · 1 exclusion rule · 0 customized profiles · 0 flow interfaces dropped',
  )
})

test('the devices line with one of each: the singular forms', () => {
  const base = withoutRules(running())
  // One device left to monitor, one rule, one customized profile, one interface dropped.
  const alone = excludeDevices(base, idsOf(foundDevices(base)).slice(1))
  const s = setInterfaceKept(
    saveCustomizedProfile(addExclusionRule(alone, ...NO_DEVICES_RULE), 'ruckus-icx', customizedOf(114, 4)),
    flowDevices(base)[0].interfaces[0].id,
    false,
  )
  expect(devicesLine(s)).toBe(
    '1 device monitored · 1 exclusion rule · 1 customized profile · 1 flow interface dropped',
  )
})

test('the devices line with several of each', () => {
  const base = running()
  const [first, second] = flowDevices(base)
  const ruled = addExclusionRule(addExclusionRule(base, ...NO_DEVICES_RULE), 'hostname', 'no-such-host')
  const once = saveCustomizedProfile(ruled, 'ruckus-icx', customizedOf(114, 4))
  const twice = saveCustomizedProfile(once, 'cisco-catalyst-9300', customizedOf(100, 4))
  // One interface of one device, and all six of another.
  const oneDropped = setInterfaceKept(twice, first.interfaces[0].id, false)
  const s = setDeviceKept(oneDropped, second.deviceId, false)
  expect(devicesLine(s)).toBe(
    '9,870 devices monitored · 5 exclusion rules · 2 customized profiles · 7 flow interfaces dropped',
  )
})

test('the devices monitored are those on SNMP or Ping only: not the ones excluded', () => {
  const base = running()
  const ids = idsOf(foundDevices(base))
  const monitored = (s: NetworkAgentState) => devicesLine(s).split(' · ')[0]
  expect(monitored(excludeDevices(base, ids.slice(0, 3)))).toBe('9,867 devices monitored')
  expect(monitored(excludeDevices(base, ids))).toBe('0 devices monitored')
  // The Poly phones with SNMP off are only pinged, which is still monitoring, so all 9,870 count.
  expect(monitored(setOverride(base, 'poly-vvx', 'snmp', 'off'))).toBe('9,870 devices monitored')
  // The 10.10 range holds 3,024 devices, 104 of them excluded by the sample's rules already, and a rule
  // for it takes the other 2,920 out.
  expect(monitored(addExclusionRule(base, 'range', '10.10.0.0/16'))).toBe('6,950 devices monitored')
})

// The state after step 2 gets `added` lines more of ranges, as the live step 2 saves them, and then
// `ticks` ticks of the scan of those.
function scanned(base: NetworkAgentState, added: string, ticks: number): NetworkAgentState {
  let s = applyLiveMonitor(setTargetsText(base, `${base.monitor.targetsText}\n${added}`))
  for (let i = 0; i < ticks; i++) s = advanceExtraScan(s)
  return s
}

// The scan's line, the first note of What to monitor when there is a scan.
const scanNote = (s: NetworkAgentState): string | undefined => notesOf(s)?.[0]

const WHILE_RUNNING = [0, 3, EXTRA_SCAN_TICKS - 1]

// The scan is a note under the answers, which the page keeps in a live region. The answers are the
// four lines, with the added range among the ranges.
test.each(WHILE_RUNNING)('the scan of an added range is a note after the answers, after %s ticks', (ticks) => {
  const s = scanned(running(), '10.20.0.0/16', ticks)
  expect(section(s, 'monitor').lines).toEqual([
    '4 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16, 10.20.0.0/16',
    'Never scan: none',
    '2 credentials',
    'Flow and syslog listeners on',
  ])
  expect(notesOf(s)).toEqual(['Discovering new devices in 10.20.0.0/16…'])
})

test('a scan that ends with nothing found says no new devices', () => {
  const ended = scanned(running(), '10.20.0.0/16', EXTRA_SCAN_TICKS)
  expect(notesOf(ended)).toEqual(['No new devices in 10.20.0.0/16.'])
})

test('a scan lists its ranges together, and its devices count in the devices line once it ends', () => {
  // This demo scans 10.10.0.0/16 only (3,024 devices found, 2,920 of them monitored). 10.64.0.0/16 holds
  // 7,190 more, the stores' 6,950 and their 240 cameras, and 10.30.0.0/16 none.
  const base = liveOver('10.10.0.0/16\n10.200.0.0/16')
  const during = scanned(base, '10.64.0.0/16\n10.30.0.0/16', EXTRA_SCAN_TICKS - 1)
  expect(scanNote(during)).toBe('Discovering new devices in 10.64.0.0/16, 10.30.0.0/16…')
  expect(devicesLine(during)).toMatch(/^2,920 devices monitored · /)

  const ended = advanceExtraScan(during)
  expect(scanNote(ended)).toBe('Found 7,190 new devices in 10.64.0.0/16, 10.30.0.0/16.')
  expect(devicesLine(ended)).toMatch(/^9,870 devices monitored · /)
})

test('one device found is "1 new device"', () => {
  const [device] = foundDevices(liveOver()).filter(({ ip }) => ip.startsWith('10.64.'))
  const ended = scanned(liveOver('10.10.0.0/16\n10.200.0.0/16'), device.ip, EXTRA_SCAN_TICKS)
  expect(scanNote(ended)).toBe(`Found 1 new device in ${device.ip}.`)
})

test('a save that adds nothing to scan leaves no scan line', () => {
  const syslogOff = applyLiveMonitor(setSyslog(running(), false))
  expect(section(syslogOff, 'monitor').lines).toEqual([
    '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
    'Never scan: none',
    '2 credentials',
    'Flow listener on',
  ])
  expect(notesOf(syslogOff)).toEqual([])
})

// The scan of an added range is saved, so it is among the notes, and the note about changes that are not
// saved comes after it.
test('the note about unsaved changes comes after the line about a scan', () => {
  const scanning = scanned(running(), '10.20.0.0/16', 2)
  expect(notesOf(setSyslog(scanning, false))).toEqual([
    'Discovering new devices in 10.20.0.0/16…',
    UNSAVED,
  ])
})

// Only What to monitor has lines that change under the open page, so only it has notes.
test('the other sections have no notes', () => {
  for (const { id, notes } of setupSummary(scanned(running(), '10.20.0.0/16', 2))) {
    if (id !== 'monitor') expect(notes).toBeUndefined()
  }
})

test('flow dropped on a device that is not found yet counts once it is, as on the Flow tab', () => {
  const store = flowDevices(running()).find(({ ip }) => ip.startsWith('10.64.'))
  if (store === undefined) throw new Error('No flow sender sits in 10.64.0.0/16')
  const dropped = (s: NetworkAgentState) => devicesLine(s).split(' · ')[3]
  const base = setDeviceKept(liveOver('10.10.0.0/16\n10.200.0.0/16'), store.deviceId, false)
  expect(dropped(base)).toBe('0 flow interfaces dropped')
  expect(dropped(scanned(base, '10.64.0.0/16', EXTRA_SCAN_TICKS - 1))).toBe('0 flow interfaces dropped')
  expect(dropped(scanned(base, '10.64.0.0/16', EXTRA_SCAN_TICKS))).toBe('6 flow interfaces dropped')
})
