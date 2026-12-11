import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_CREDENTIALS } from '../data/sampleData'
import type { Cluster, MonitorState, NetworkAgentState } from '../types'
import { startRoles } from './containers'
import {
  EXTRA_SCAN_TICKS, advanceExtraScan, applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery,
} from './discovery'
import { mergeDraftPr } from './drafts'
import {
  addExclusionRule, excludeDevices, excludingRule, includeDevice, removeExclusionRule,
} from './exclusions'
import { failMachine } from './failover'
import { flowDevices, setDeviceKept, setInterfaceKept } from './flowSources'
import { joinMachine } from './joining'
import {
  addCredential, removeCredential, replaceCredential, setFlow, setFlowRate, setNeverScanText, setSyslog,
  setSyslogRate, setTargetsText,
} from './monitor'
import { setDefault, setOverride } from './polling'
import { saveCustomizedProfile } from './profileEditor'
import { REPLACE_WAIT_TICKS, startReplacement } from './recovery'
import { setSecretManagerKind, setSecretProjectId, setSecretVaultName } from './secretManagers'
import { discoveryLine, runDiscoveryNow, triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import { setupSummary } from './setupSummary'
import type { SummarySection } from './setupSummary'
import { renameSetup } from './setups'
import { advance } from './simulation'
import { provisionHeader } from './sizing'
import {
  connectInRegion, customizedOf, dcJoined, discovered, filledSample, fleetOf, idsOf, liveOver, nameOf,
  pollEvery, running, savedAs, secretLive, settle, testCluster, withCluster, withClustersLive,
  withoutRules,
} from './testStates'

beforeEach(() => localStorage.clear())

// The tests of the setup summary (the page behind Edit once the agent is live): what each of its seven
// sections says. Most run on the started Acme fleet, the presenter's sample with the 23 machines its plan
// asks for, each holding its role. The lines of What to monitor are what is saved (the snapshot discovery
// keeps), so the tests that change an answer save it, as the live step 2's button does (`saved`), and a
// few edit step 2 and do not.

// One section of the summary, by its id.
function section(s: NetworkAgentState, id: SummarySection['id']): SummarySection {
  const found = setupSummary(s).find((one) => one.id === id)
  if (found === undefined) throw new Error(`The summary has no "${id}" section`)
  return found
}

// The sample with step 2 changed and then saved, as the live step 2's button does. The changes in the
// tests that use it only narrow what is scanned or change the other answers, so no scan of added ranges
// starts.
function saved(change: Partial<MonitorState>): NetworkAgentState {
  const s = running()
  return applyLiveMonitor({ ...s, monitor: { ...s.monitor, ...change } })
}

// The started Acme fleet: the sample with discovery done, the 23 machines its plan asks for joined (12
// SNMP polling, 8 flow, 2 syslog and 1 failover, each with its role), and monitoring started. It is built
// once, since a state is never changed and every test makes its own from it.
let fleet: NetworkAgentState | null = null
function acme(): NetworkAgentState {
  fleet ??= startRoles(fleetOf(23))
  return fleet
}

test('the sections in order', () => {
  expect(setupSummary(acme())).toEqual([
    { id: 'name', title: 'Name', lines: ['Acme Retail – Production'], links: [] },
    {
      id: 'install',
      title: 'Install',
      lines: [
        'Setup type: Simple',
        'Data region: US · Locked: machines send their data there',
        'Proxy: none',
      ],
      links: [{ label: 'Edit', to: '/network-agent/setup/install', name: 'Edit install settings' }],
    },
    {
      id: 'machines',
      title: 'Machines',
      lines: [
        'SNMP polling · 12 machines',
        'Flow · 8 machines · 10.20.0.31 to 10.20.0.38 UDP 9995',
        'Syslog · 2 machines · 10.20.0.41 to 10.20.0.42 UDP 514',
        'Failover · 1 machine',
      ],
      links: [],
    },
    {
      id: 'monitor',
      title: 'What to monitor',
      lines: [
        '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
        'Never scan: none',
        'IP exclusions: 10.10.30.0/24 · 64 devices',
        '2 credentials',
        'Flow: on · 12,000 records a second expected',
        'Syslog: on · 3,000 messages a second expected',
        'Traps: off',
        'Last discovery: during setup · Next: tomorrow at 02:14',
      ],
      notes: [],
      links: [{ label: 'Edit', to: '/network-agent/setup/monitor', name: 'Edit what to monitor' }],
    },
    {
      id: 'excluded',
      title: 'Excluded devices',
      lines: ['344 devices excluded · 2 rules · 0 by you · 0 exceptions'],
      links: [{ label: 'Edit', to: '/network-agent/setup/exclude', name: 'Edit excluded devices' }],
    },
    {
      id: 'profiles',
      title: 'Profiles and polling',
      lines: [
        'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 1 min',
        '3 Local profiles',
      ],
      links: [{ label: 'Edit', to: '/network-agent/setup/review', name: 'Edit profiles and polling' }],
    },
    {
      id: 'flow',
      title: 'Flow',
      lines: ['Keeping 222 interfaces · dropping 0'],
      links: [{ label: 'Edit', to: '/network-agent/flow', name: 'Edit flow' }],
    },
    {
      id: 'plan',
      title: 'Deployment plan',
      lines: ['Provision 23 machines · 1 vCPU / 1 GB each'],
      links: [{ label: 'View plan', to: '/network-agent/setup/go-live' }],
    },
  ])
})

// The name is the setup's own. The page edits it in a field of its own, so the section has no link.
test('the name section is the setup\'s name', () => {
  expect(section(acme(), 'name')).toEqual({
    id: 'name', title: 'Name', lines: ['Acme Retail – Production'], links: [],
  })
  expect(section(renameSetup(acme(), 'Acme Retail – Lab'), 'name').lines).toEqual(['Acme Retail – Lab'])
})

// The lines of Machines on the started Acme fleet: a line for each role that has machines, in the order
// roles are given out, and the addresses devices send to on the flow and syslog ones, as a span.
const ROLE_LINES = [
  'SNMP polling · 12 machines',
  'Flow · 8 machines · 10.20.0.31 to 10.20.0.38 UDP 9995',
  'Syslog · 2 machines · 10.20.0.41 to 10.20.0.42 UDP 514',
  'Failover · 1 machine',
]

test('machines by role, with the addresses', () => {
  expect(section(acme(), 'machines').lines).toEqual(ROLE_LINES)
  // Each setup keeps addresses of its own, and the lines say the setup's.
  const second = { ...acme(), id: 'setup-2' }
  expect(section(second, 'machines').lines.slice(1, 3)).toEqual([
    'Flow · 8 machines · 10.20.1.31 to 10.20.1.38 UDP 9995',
    'Syslog · 2 machines · 10.20.1.41 to 10.20.1.42 UDP 514',
  ])
})

test('a role with no machine in it has no line, and one machine is "1 machine"', () => {
  // The first twelve machines to join poll SNMP, and the thirteenth is the first flow machine.
  expect(section(fleetOf(3), 'machines').lines).toEqual(['SNMP polling · 3 machines'])
  expect(section(fleetOf(13), 'machines').lines).toEqual([
    'SNMP polling · 12 machines', 'Flow · 1 machine · 10.20.0.31 UDP 9995',
  ])
})

// The roles follow the plan. With flow saved off the plan needs no flow machine, so the eight give up
// their role once the ticks settle it, and wait with the failover machine.
test('a role that is turned off has no line, and its machines wait as failover machines', () => {
  const off = settle(applyLiveMonitor(setFlow(acme(), false)))
  expect(section(off, 'machines').lines).toEqual([
    'SNMP polling · 12 machines',
    'Syslog · 2 machines · 10.20.0.41 to 10.20.0.42 UDP 514',
    'Failover · 9 machines',
  ])
})

// A machine is given its role once discovery is done, so before that none is in a role.
test('a machine that holds no role has no line', () => {
  const connected = connectInRegion(startSetup(initialState()))
  expect(connected.machines).toHaveLength(1)
  expect(section(connected, 'machines').lines).toEqual([])
})

// With clusters, the lines go by group (machineGroups): the setup's own and each cluster's, as the
// rows of step 6's table are, each with its machines and, for flow and syslog, the addresses they hold.
test('with a cluster that keeps flow and syslog, the lines go by group', () => {
  // Data center's machines are in, and the setup's own: the first and 20 more, 4 more than its plan
  // asks for, which wait as failover machines.
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  expect(section(s, 'machines').lines).toEqual([
    'SNMP polling · Data center · 3 machines',
    'SNMP polling · Devices in no cluster · 9 machines',
    'Flow · Data center · 3 machines · 10.30.1.31 to 10.30.1.33 UDP 9995',
    'Flow · Other devices · 5 machines · 10.20.0.31 to 10.20.0.35 UDP 9995',
    'Syslog · Data center · 1 machine · 10.30.1.41 UDP 514',
    'Syslog · Other devices · 2 machines · 10.20.0.41 to 10.20.0.42 UDP 514',
    'Failover · 5 machines',
  ])
})

test('two clusters that share a machine have one line', () => {
  const s = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  expect(section(s, 'machines').lines).toEqual([
    'SNMP polling · West + North · 1 machine',
    'SNMP polling · Devices in no cluster · 1 machine',
  ])
})

test("a cluster whose machines haven't joined has no line", () => {
  expect(section(withClustersLive(), 'machines').lines).toEqual([
    'SNMP polling · Devices in no cluster · 1 machine',
  ])
})

// A machine that stopped responding (step 8) keeps its role and its slot, so the role lines still count
// it, and it has a line of its own after them. The page puts Replace machine beside that line.
test('a stopped machine has its own line', () => {
  const down = failMachine(acme(), nameOf(2))
  expect(section(down, 'machines').lines).toEqual([...ROLE_LINES, 'nyc-netagent-02 · stopped responding'])
})

test('stopped machines are listed in the order they joined', () => {
  const down = failMachine(failMachine(acme(), nameOf(5)), nameOf(2))
  expect(section(down, 'machines').lines.slice(ROLE_LINES.length)).toEqual([
    'nyc-netagent-02 · stopped responding', 'nyc-netagent-05 · stopped responding',
  ])
})

// The replacement joins under the machine's name once its wait is over, and the line goes with it.
test('the line of a stopped machine goes once the machine is replaced', () => {
  let s = startReplacement(advance(failMachine(acme(), nameOf(2))), nameOf(2))
  expect(section(s, 'machines').lines).toContain('nyc-netagent-02 · stopped responding')
  for (let i = 0; i < REPLACE_WAIT_TICKS; i++) s = advance(s)
  expect(section(s, 'machines').lines).toEqual(ROLE_LINES)
})

// What to monitor on the sample as it is saved: the answers that scan (the ranges, never scan and the
// credentials), with what step 2's IP exclusions remove between never scan and the credentials, then the
// flow and syslog answers with their volumes, and the last discovery.
const SAMPLE_ANSWERS = [
  '3 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16',
  'Never scan: none',
  '2 credentials',
]
const IP_EXCLUSIONS_LINE = 'IP exclusions: 10.10.30.0/24 · 64 devices'
const FLOW_LINE = 'Flow: on · 12,000 records a second expected'
const SYSLOG_LINE = 'Syslog: on · 3,000 messages a second expected'
const TRAPS_LINE = 'Traps: off'
const LAST_DISCOVERY = 'Last discovery: during setup · Next: tomorrow at 02:14'
const SAMPLE_MONITOR_LINES = [
  SAMPLE_ANSWERS[0], SAMPLE_ANSWERS[1], IP_EXCLUSIONS_LINE, SAMPLE_ANSWERS[2], FLOW_LINE, SYSLOG_LINE,
  TRAPS_LINE, LAST_DISCOVERY,
]

// A line of What to monitor, found by the words it starts with ("Flow", "Never scan") and not by its
// place, so a line added elsewhere in the section shifts none of the tests that read another.
const RANGES = /^(No ranges or IPs|\d+ (ranges?|IPs?)\b)/
const CREDENTIALS = /^\d+ credentials?$/
function monitorLine(s: NetworkAgentState, start: string | RegExp): string {
  const found = section(s, 'monitor').lines.find((line) =>
    typeof start === 'string' ? line.startsWith(start) : start.test(line))
  if (found === undefined) throw new Error(`What to monitor has no line that starts ${String(start)}`)
  return found
}

// The answers of step 2 that say what is scanned: the ranges, Never scan and the credentials. The IP
// exclusions line between them is the rules' and not an answer.
const answersOf = (s: NetworkAgentState): string[] => [
  monitorLine(s, RANGES), monitorLine(s, 'Never scan'), monitorLine(s, CREDENTIALS),
]

// The flow and syslog lines, as a pair.
const dataLines = (s: NetworkAgentState): string[] => [monitorLine(s, 'Flow'), monitorLine(s, 'Syslog')]

test('what to monitor with one of each: the singular forms', () => {
  const s = saved({
    targetsText: '10.10.0.0/16',
    neverScanText: '10.10.5.0/24',
    credentials: [SAMPLE_CREDENTIALS[0]],
    syslog: false,
  })
  expect(answersOf(s)).toEqual(['1 range: 10.10.0.0/16', 'Never scan: 10.10.5.0/24', '1 credential'])
  expect(dataLines(s)).toEqual([FLOW_LINE, 'Syslog: off'])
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
  expect(monitorLine(saved({ targetsText }), RANGES)).toBe(line)
})

test('the never-scan line lists its entries as typed, and says none when there are none', () => {
  const never = (neverScanText: string) => monitorLine(saved({ neverScanText }), 'Never scan')
  expect(never('')).toBe('Never scan: none')
  expect(never('10.10.5.0/24\n10.64.9.9\n10.200.0.1-10.200.0.9')).toBe(
    'Never scan: 10.10.5.0/24, 10.64.9.9, 10.200.0.1-10.200.0.9',
  )
})

test('the credentials line counts the credentials saved, a new one once it is', () => {
  const third = { id: 'cred-3', version: 'v2c' as const, community: 'acme-ro-9Kx4' }
  const s = saved({ credentials: [...SAMPLE_CREDENTIALS, third] })
  expect(monitorLine(s, CREDENTIALS)).toBe('3 credentials')
})

// A credential kept in a secret manager has a line of its own right after the credentials line, while one
// is in force (commandSecrets): the manager as the customer reads it, then the secrets' names, which are
// all New Relic holds of them. It follows step 2 as it stands, as the commands do, and a simple setup has
// no such line, since its credentials are all kept in New Relic. The advanced fill keeps cred-2 in AWS.
const SECRET_LINE = 'Secret manager: AWS Secrets Manager · snmp/acme-retail-v3'
let kept: NetworkAgentState | null = null
function secretAcme(): NetworkAgentState {
  kept ??= secretLive()
  return kept
}
const lineAfterCredentials = (s: NetworkAgentState): string => {
  const { lines } = section(s, 'monitor')
  return lines[lines.indexOf(monitorLine(s, CREDENTIALS)) + 1]
}
const hasSecretLine = (s: NetworkAgentState): boolean =>
  section(s, 'monitor').lines.some((line) => line.startsWith('Secret manager:'))

test('a credential kept in a secret manager has a line after the credentials, a simple setup none', () => {
  const s = secretAcme()
  expect(monitorLine(s, CREDENTIALS)).toBe('2 credentials')
  expect(lineAfterCredentials(s)).toBe(SECRET_LINE)
  expect(section(s, 'monitor').lines).toHaveLength(section(acme(), 'monitor').lines.length + 1)
  expect(hasSecretLine(acme())).toBe(false)
  expect(lineAfterCredentials(acme())).toBe(FLOW_LINE)
})

test.each([
  ['Azure', (s: NetworkAgentState) => setSecretVaultName(setSecretManagerKind(s, 'azure'), 'acme-netops'),
    'Secret manager: Azure Key Vault acme-netops · snmp/acme-retail-v3'],
  ['GCP', (s: NetworkAgentState) => setSecretProjectId(setSecretManagerKind(s, 'gcp'), 'acme-net-prod'),
    'Secret manager: GCP Secret Manager, project acme-net-prod · snmp/acme-retail-v3'],
  ['Azure with no vault name yet', (s: NetworkAgentState) => setSecretManagerKind(s, 'azure'),
    'Secret manager: Azure Key Vault · snmp/acme-retail-v3'],
])('the secret manager line names %s the way its commands do', (_name, change, line) => {
  expect(lineAfterCredentials(change(secretAcme()))).toBe(line)
})

test('several secrets are named together in the order of the list, and a secret with no name yet is left out', () => {
  const third = replaceCredential(addCredential(secretAcme(), 'v3'), {
    id: 'cred-3', version: 'v3', secretName: ' snmp/acme-core-v3 ',
  })
  expect(lineAfterCredentials(applyLiveMonitor(third)))
    .toBe('Secret manager: AWS Secrets Manager · snmp/acme-retail-v3, snmp/acme-core-v3')
  const nameless = replaceCredential(secretAcme(), { id: 'cred-2', version: 'v3', secretName: '  ' })
  expect(lineAfterCredentials(nameless)).toBe('Secret manager: AWS Secrets Manager')
})

test('the secret manager line goes once nothing in force is kept in one', () => {
  const back = replaceCredential(secretAcme(), {
    id: 'cred-2', version: 'v3', user: 'nr-poller', authProtocol: 'SHA',
    authPassphrase: 'Acme-auth-2026', privProtocol: 'AES', privPassphrase: 'Acme-priv-2026',
  })
  expect(hasSecretLine(back)).toBe(false)
})

// A credential held only by step 2 isn't in force (commandSecrets), so the line, which says the answers in
// effect as the others do, doesn't name it before step 2 is saved.
test('a secret added in step 2 and not saved is not in the line', () => {
  const added = replaceCredential(addCredential(secretAcme(), 'v3'), {
    id: 'cred-3', version: 'v3', secretName: 'snmp/acme-core-v3',
  })
  expect(lineAfterCredentials(added)).toBe(SECRET_LINE)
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
  [true, true, FLOW_LINE, SYSLOG_LINE],
  [true, false, FLOW_LINE, 'Syslog: off'],
  [false, true, 'Flow: off', SYSLOG_LINE],
  [false, false, 'Flow: off', 'Syslog: off'],
])('the flow and syslog lines with flow %s and syslog %s', (flow, syslog, flowLine, syslogLine) => {
  expect(dataLines(saved({ flow, syslog }))).toEqual([flowLine, syslogLine])
})

const UNSAVED = "Step 2 has changes that aren't saved."

// The notes of What to monitor: the lines that can change while the page is open (the scan of added
// ranges, and the note about changes that are not saved). The page keeps them in a live region of their
// own, so they are no part of `lines`. The section has the field even when it holds nothing.
const notesOf = (s: NetworkAgentState): string[] | undefined => section(s, 'monitor').notes

// The one line of Excluded devices.
const excludedLine = (s: NetworkAgentState): string => section(s, 'excluded').lines[0]

// The lines are what is saved, the answers that are in effect, as the devices and the plan are. Step 2
// holds the edit, and a note says so, until the edit is saved.
test('step 2 edited and not saved: the lines show what is saved, and a note says there are changes', () => {
  // The 10.64 range, which holds 6,950 of the devices, is taken out of step 2's box and nothing more.
  const edited = setTargetsText(running(), '10.10.0.0/16\n10.200.0.0/16')
  expect(section(edited, 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES)
  expect(notesOf(edited)).toEqual([UNSAVED])
  expect(excludedLine(edited)).toMatch(/^344 devices excluded · /)

  const done = applyLiveMonitor(edited)
  expect(answersOf(done)).toEqual(['2 ranges: 10.10.0.0/16, 10.200.0.0/16', 'Never scan: none', '2 credentials'])
  expect(notesOf(done)).toEqual([])
  expect(excludedLine(done)).toMatch(/^104 devices excluded · /)
})

// Every kind of change step 2 can save is one, and none of them shows in the lines before it is saved.
const UNSAVED_EDITS: Array<[string, (s: NetworkAgentState) => NetworkAgentState]> = [
  ['a range added', (s) => setTargetsText(s, `${s.monitor.targetsText}\n10.20.0.0/16`)],
  ['an entry added to never scan', (s) => setNeverScanText(s, '10.10.5.0/24')],
  ['a credential removed', (s) => removeCredential(s, 'cred-2')],
  ['flow turned off', (s) => setFlow(s, false)],
  ['syslog turned off', (s) => setSyslog(s, false)],
  ['the flow volume changed', (s) => setFlowRate(s, '15,000')],
  ['the syslog volume changed', (s) => setSyslogRate(s, '4,000')],
]

test.each(UNSAVED_EDITS)('%s, not saved: the lines stay as saved and a note says so', (_name, edit) => {
  expect(section(edit(running()), 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES)
  expect(notesOf(edit(running()))).toEqual([UNSAVED])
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
// lines of the section, with the added range among the ranges. Nothing is found in that range, so the
// rest of the lines are the sample's.
test.each(WHILE_RUNNING)('the scan of an added range is a note after the answers, after %s ticks', (ticks) => {
  const s = scanned(running(), '10.20.0.0/16', ticks)
  expect(section(s, 'monitor').lines).toEqual(SAMPLE_MONITOR_LINES.map((line) =>
    line === SAMPLE_ANSWERS[0] ? '4 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16, 10.20.0.0/16' : line))
  expect(notesOf(s)).toEqual(['Discovering new devices in 10.20.0.0/16…'])
})

test('a scan that ends with nothing found says no new devices', () => {
  const ended = scanned(running(), '10.20.0.0/16', EXTRA_SCAN_TICKS)
  expect(notesOf(ended)).toEqual(['No new devices in 10.20.0.0/16.'])
})

test('a scan lists its ranges together, and its devices count in Excluded devices once it ends', () => {
  // This demo scans 10.10.0.0/16 only (3,024 devices found, 104 of them excluded by the rules).
  // 10.64.0.0/16 holds 7,190 more, the stores' 6,950 and their 240 cameras, and 10.30.0.0/16 none.
  const base = liveOver('10.10.0.0/16\n10.200.0.0/16')
  const during = scanned(base, '10.64.0.0/16\n10.30.0.0/16', EXTRA_SCAN_TICKS - 1)
  expect(scanNote(during)).toBe('Discovering new devices in 10.64.0.0/16, 10.30.0.0/16…')
  expect(excludedLine(during)).toMatch(/^104 devices excluded · /)

  const ended = advanceExtraScan(during)
  expect(scanNote(ended)).toBe('Found 7,190 new devices in 10.64.0.0/16, 10.30.0.0/16.')
  expect(excludedLine(ended)).toMatch(/^344 devices excluded · /)
})

test('one device found is "1 new device"', () => {
  const [device] = foundDevices(liveOver()).filter(({ ip }) => ip.startsWith('10.64.'))
  const ended = scanned(liveOver('10.10.0.0/16\n10.200.0.0/16'), device.ip, EXTRA_SCAN_TICKS)
  expect(scanNote(ended)).toBe(`Found 1 new device in ${device.ip}.`)
})

test('a save that adds nothing to scan leaves no scan line', () => {
  const syslogOff = applyLiveMonitor(setSyslog(running(), false))
  expect(section(syslogOff, 'monitor').lines).toEqual(
    SAMPLE_MONITOR_LINES.map((line) => (line === SYSLOG_LINE ? 'Syslog: off' : line)),
  )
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

test('what to monitor ends with the volumes, the traps and the last discovery', () => {
  const { lines } = section(acme(), 'monitor')
  expect(lines.slice(lines.indexOf(FLOW_LINE))).toEqual([FLOW_LINE, SYSLOG_LINE, TRAPS_LINE, LAST_DISCOVERY])
})

// The last line is the Overview's (discoveryLine), so it follows a discovery that has run and one that
// the customer has started.
test('the last line is the Overview\'s line about the last discovery', () => {
  const lastLine = (s: NetworkAgentState) => {
    const { lines } = section(s, 'monitor')
    return lines[lines.length - 1]
  }
  const scheduled = triggerScheduledDiscovery(acme())
  expect(lastLine(scheduled)).toBe(discoveryLine(scheduled))
  expect(lastLine(scheduled)).toBe(
    'Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at 02:14',
  )
  const started = runDiscoveryNow(acme())
  expect(lastLine(started)).toBe(discoveryLine(started))
  expect(lastLine(started)).toBe('Discovering… 0%')
})

// The volumes are the ones sizing reads: the ones entered in step 2 that are saved, so an edit that is
// not saved yet moves nothing.
test('the volumes are the saved ones, as entered', () => {
  const edited = setFlowRate(acme(), '15,000')
  expect(monitorLine(edited, 'Flow')).toBe(FLOW_LINE)
  expect(notesOf(edited)).toEqual([UNSAVED])

  const done = applyLiveMonitor(edited)
  expect(monitorLine(done, 'Flow')).toBe('Flow: on · 15,000 records a second expected')
  expect(notesOf(done)).toEqual([])
})

test('a volume of 1 is "1 record a second" and "1 message a second"', () => {
  const one = applyLiveMonitor(setSyslogRate(setFlowRate(acme(), '1'), '1'))
  expect(dataLines(one)).toEqual([
    'Flow: on · 1 record a second expected', 'Syslog: on · 1 message a second expected',
  ])
})

// Only a save from before volumes were asked for leaves a Yes with no volume that can be read.
test('a Yes with no volume that can be read says so', () => {
  const s = savedAs(acme(), { flowRate: '', syslogRate: '' })
  expect(dataLines(s)).toEqual([
    'Flow: on · volume not entered', 'Syslog: on · volume not entered',
  ])
})

// The line of step 2's IP exclusions: the ranges as typed, joined as never scan's are, and the devices
// they take. The rules of step 4 (hostname, MAC vendor) are Excluded devices' and not in it.
const ipLine = (s: NetworkAgentState): string => monitorLine(s, 'IP exclusions')

test('what to monitor names step 2\'s IP exclusions and what they take', () => {
  // On the sample: right after Never scan, and no line of exclusion rules.
  const { lines } = section(acme(), 'monitor')
  expect(lines.slice(lines.indexOf('Never scan: none'))).toEqual([
    'Never scan: none', 'IP exclusions: 10.10.30.0/24 · 64 devices', SAMPLE_ANSWERS[2], FLOW_LINE, SYSLOG_LINE,
    TRAPS_LINE, LAST_DISCOVERY,
  ])
  expect(lines.some((line) => line.startsWith('Exclusion rules'))).toBe(false)

  // Two ranges are listed as Never scan's entries are, with the devices of both. The second range holds
  // 240 devices, some of which the sample's rules before it take first, so it adds 232 to the 64.
  const two = addExclusionRule(acme(), 'range', '10.64.60.0/24')
  expect(ipLine(two)).toBe('IP exclusions: 10.10.30.0/24, 10.64.60.0/24 · 296 devices')
  const none = withoutRules(acme())
  expect(ipLine(addExclusionRule(none, 'range', '10.64.60.0/24'))).toBe(
    'IP exclusions: 10.64.60.0/24 · 240 devices',
  )

  // None says none, and the rules of step 4 alone leave it so.
  expect(ipLine(none)).toBe('IP exclusions: none')
  expect(ipLine(addExclusionRule(none, 'hostname', 'printer'))).toBe('IP exclusions: none')
  expect(ipLine(addExclusionRule(none, 'mac-vendor', 'Axis Communications'))).toBe('IP exclusions: none')
})

test('the IP exclusions line counts what the ranges remove, as the rows of step 2 do', () => {
  const none = withoutRules(acme())
  // A range where nothing is found removes no device, and one address removes one.
  expect(ipLine(addExclusionRule(none, 'range', '10.99.0.0/24'))).toBe(
    'IP exclusions: 10.99.0.0/24 · 0 devices',
  )
  const [first] = foundDevices(none)
  expect(ipLine(addExclusionRule(none, 'range', first.ip))).toBe(`IP exclusions: ${first.ip} · 1 device`)
})

// A cluster's own IP exclusions (04 Task 3b) take its devices out, so the line names them too, as step 4's
// line does ("Data center's 10.10.0.0/28"), and counts their devices with the setup's. The 15 devices at
// 10.10.0.1 to 10.10.0.15 are in the Data center's ranges and no rule or range of step 2 takes them.
const DC_EXCLUDED = '10.10.0.0/28'
const dataCenter = (more: Partial<Cluster> = {}): Cluster =>
  testCluster('data-center', 'Data center', '10.10.0.0/20', { excludeText: DC_EXCLUDED, ...more })
const withClusterSaved = (s: NetworkAgentState, ...clusters: Cluster[]): NetworkAgentState =>
  applyLiveMonitor(clusters.reduce(withCluster, s))

test('the IP exclusions line names a cluster\'s lines and counts their devices with the setup\'s', () => {
  const live = withClusterSaved(acme(), dataCenter())

  expect(ipLine(live)).toBe(`IP exclusions: 10.10.30.0/24, Data center's ${DC_EXCLUDED} · 79 devices`)
  // The devices they take are excluded devices too, and no rule's.
  expect(excludedLine(live)).toBe('359 devices excluded · 2 rules · 0 by you · 0 exceptions')
  // A cluster alone is named alone, and a cluster with no line adds nothing.
  const none = withoutRules(acme())
  expect(ipLine(withClusterSaved(none, dataCenter()))).toBe(`IP exclusions: Data center's ${DC_EXCLUDED} · 15 devices`)
  expect(ipLine(withClusterSaved(none, dataCenter({ excludeText: '' })))).toBe('IP exclusions: none')
  expect(ipLine(withClusterSaved(acme(), dataCenter({ excludeText: '' })))).toBe(IP_EXCLUSIONS_LINE)
})

test('two clusters\' lines are named one by one, in the order of the clusters, each by its own name', () => {
  const store = testCluster('west-stores', 'West stores', '10.64.0.0/16', { excludeText: '10.64.60.0/24\n10.64.61.5' })
  const live = withClusterSaved(withoutRules(acme()), dataCenter(), store)

  // 15 devices of the Data center's line and the 240 that 10.64.60.0/24 holds; no device is at 10.64.61.5.
  expect(ipLine(live)).toBe(
    `IP exclusions: Data center's ${DC_EXCLUDED}, West stores' 10.64.60.0/24, West stores' 10.64.61.5 · 255 devices`,
  )
})

// Before the first discovery is done the cluster's lines are as typed in step 2 and no device is counted,
// as for the setup's.
test('the IP exclusions line names a cluster\'s lines without devices while discovery is not done', () => {
  const filled = withCluster(withoutRules(filledSample(startSetup(initialState()))), dataCenter())

  expect(filled.discovery.status).not.toBe('done')
  expect(ipLine(filled)).toBe(`IP exclusions: Data center's ${DC_EXCLUDED}`)
})

// Until discovery is done no device is found, so there is nothing to count and the line says the ranges only.
test('the IP exclusions line leaves the devices off while discovery is not done', () => {
  const filled = filledSample(startSetup(initialState()))
  expect(filled.discovery.status).not.toBe('done')
  expect(ipLine(filled)).toBe('IP exclusions: 10.10.30.0/24')
  const none = withoutRules(filled)
  expect(ipLine(none)).toBe('IP exclusions: none')
  expect(ipLine(addExclusionRule(none, 'range', '10.64.60.0/24'))).toBe('IP exclusions: 10.64.60.0/24')
  expect(ipLine(skipDiscovery(startDiscovery(filled)))).toBe(IP_EXCLUSIONS_LINE)
})

// Once the first discovery is done, the answers in force are the snapshot's, live or not: step 2's own
// fields then hold an edit that is not saved, which a note tells of. Until then nothing is saved and the
// fields are the answers, while the discovery runs as well.
test('after the first discovery What to monitor is what is saved, before monitoring has started too', () => {
  const filled = filledSample(startSetup(initialState()))
  expect(answersOf(filled)).toEqual(SAMPLE_ANSWERS)
  expect(answersOf(setTargetsText(filled, '10.10.0.0/16'))[0]).toBe('1 range: 10.10.0.0/16')
  const rate = setFlowRate(filled, '15,000')
  expect(monitorLine(rate, 'Flow')).toBe('Flow: on · 15,000 records a second expected')

  const discovering = startDiscovery(filled)
  expect(discovering.discovery.status).toBe('running')
  expect(answersOf(setTargetsText(discovering, '10.10.0.0/16'))[0]).toBe('1 range: 10.10.0.0/16')

  const done = skipDiscovery(discovering)
  expect(done.status).toBe('setup')
  const edited = setFlowRate(setTargetsText(done, '10.10.0.0/16'), '15,000')
  expect(answersOf(edited)).toEqual(SAMPLE_ANSWERS)
  expect(monitorLine(edited, 'Flow')).toBe(FLOW_LINE)
  expect(notesOf(edited)).toEqual([UNSAVED])

  const applied = applyLiveMonitor(edited)
  expect(answersOf(applied)[0]).toBe('1 range: 10.10.0.0/16')
  expect(monitorLine(applied, 'Flow')).toBe('Flow: on · 15,000 records a second expected')
  expect(notesOf(applied)).not.toContain(UNSAVED)
})

// A rule of step 4 for a hostname that nothing found has, so it removes no device.
const NO_DEVICES_RULE = ['hostname', 'no-such-host'] as const

test('excluded devices count rules, yours and exceptions', () => {
  const base = acme()
  const found = foundDevices(base)
  const stay = found.filter((device) => excludingRule(base, device) === null)
  const byRule = found.filter((device) => excludingRule(base, device) !== null)
  // The rules counted are step 4's two (the hostname and the MAC vendor), not step 2's IP exclusion,
  // though the 344 devices include the 64 that one takes.
  expect(excludedLine(base)).toBe('344 devices excluded · 2 rules · 0 by you · 0 exceptions')

  // Two devices the customer excludes themselves are two more, and no rule's.
  const yours = excludeDevices(base, idsOf(stay.slice(0, 2)))
  expect(excludedLine(yours)).toBe('346 devices excluded · 2 rules · 2 by you · 0 exceptions')
  expect(ipLine(yours)).toBe(IP_EXCLUSIONS_LINE)

  // Including a device a rule excludes makes it an exception to the rule, and monitors it.
  const exception = includeDevice(base, byRule[0].id)
  expect(excludedLine(exception)).toBe('343 devices excluded · 2 rules · 0 by you · 1 exception')

  const both = addExclusionRule(includeDevice(yours, byRule[0].id), ...NO_DEVICES_RULE)
  expect(excludedLine(both)).toBe('345 devices excluded · 3 rules · 2 by you · 1 exception')
})

// The rules in the count are the ones step 4 makes. A range is step 2's IP exclusion, which the line of
// What to monitor says, though its devices are in the first number, as step 4's count line has them.
test('excluded devices counts the rules made in step 4', () => {
  const base = acme()
  expect(excludedLine(base)).toBe('344 devices excluded · 2 rules · 0 by you · 0 exceptions')
  // A range added is no rule here, and a hostname rule is.
  const rules = (s: NetworkAgentState) => excludedLine(s).split(' · ')[1]
  expect(rules(addExclusionRule(base, 'range', '10.99.0.0/24'))).toBe('2 rules')
  expect(rules(addExclusionRule(base, ...NO_DEVICES_RULE))).toBe('3 rules')
  // With only IP exclusions there are no rules, and their devices are still excluded.
  const ipOnly = addExclusionRule(withoutRules(acme()), 'range', '10.10.30.0/24')
  expect(excludedLine(ipOnly)).toBe('64 devices excluded · 0 rules · 0 by you · 0 exceptions')
})

// Including a device that a cluster's IP exclusions take makes it an exception to them, as including one a
// rule excludes does, and it is one only while a line holds it.
test('an exception to a cluster\'s IP exclusions is counted, and only while the line holds the device', () => {
  const live = withClusterSaved(acme(), dataCenter())
  const [taken] = foundDevices(live).filter(({ ip }) => ip === '10.10.0.1')
  const exception = includeDevice(live, taken.id)

  expect(exception.review.included).toEqual([taken.id])
  expect(excludedLine(exception)).toBe('358 devices excluded · 2 rules · 0 by you · 1 exception')
  expect(ipLine(exception)).toBe(`IP exclusions: 10.10.30.0/24, Data center's ${DC_EXCLUDED} · 78 devices`)
  // The line is taken off the cluster (and the change saved): the device is no exception to anything.
  const gone = withClusterSaved(acme(), dataCenter({ excludeText: '' }))
  const lineless = { ...gone, review: { ...gone.review, included: [taken.id] } }
  expect(excludedLine(lineless)).toBe('344 devices excluded · 2 rules · 0 by you · 0 exceptions')
})

// A device made an exception stays on the list when its rule goes, so it is an exception again if the
// rule returns, but it is an exception to nothing meanwhile, and the line does not count it.
test('an exception is counted only while a rule still excludes the device', () => {
  const base = acme()
  const device = foundDevices(base).find((one) => excludingRule(base, one) !== null)
  if (device === undefined) throw new Error('No device is excluded by a rule on the sample')
  const rule = excludingRule(base, device)
  if (rule === null) throw new Error('The device has no rule')

  const exception = includeDevice(base, device.id)
  expect(excludedLine(exception)).toMatch(/ · 1 exception$/)

  const gone = removeExclusionRule(exception, rule.id)
  expect(gone.review.included).toEqual([device.id])
  expect(excludedLine(gone)).toMatch(/ · 0 exceptions$/)

  const back = addExclusionRule(gone, rule.kind, rule.value)
  expect(excludedLine(back)).toMatch(/ · 1 exception$/)

  // Another rule that matches the device keeps it an exception, to that rule.
  const second = addExclusionRule(exception, 'range', device.ip)
  expect(excludedLine(removeExclusionRule(second, rule.id))).toMatch(/ · 1 exception$/)
})

test('excluded devices with one of each, and with none: the singular forms', () => {
  const none = withoutRules(acme())
  expect(excludedLine(none)).toBe('0 devices excluded · 0 rules · 0 by you · 0 exceptions')
  const alone = excludeDevices(addExclusionRule(none, ...NO_DEVICES_RULE), idsOf(foundDevices(none)).slice(0, 1))
  expect(excludedLine(alone)).toBe('1 device excluded · 1 rule · 1 by you · 0 exceptions')
})

// A choice about a device is kept for a later discovery, but it is not among the devices excluded until
// the device is found.
test('a decision about a device that is not found yet counts once the device is found', () => {
  const store = flowDevices(running()).find(({ ip }) => ip.startsWith('10.64.'))
  if (store === undefined) throw new Error('No flow sender sits in 10.64.0.0/16')
  const base = liveOver('10.10.0.0/16\n10.200.0.0/16')
  const decided = { ...base, review: { ...base.review, excluded: [store.deviceId] } }
  expect(excludedLine(decided)).toBe('104 devices excluded · 2 rules · 0 by you · 0 exceptions')
  const found = scanned(decided, '10.64.0.0/16', EXTRA_SCAN_TICKS)
  expect(excludedLine(found)).toBe('345 devices excluded · 2 rules · 1 by you · 0 exceptions')
})

// The lines of Profiles and polling: the polling line (the defaults and the offline count), then the
// profiles with their own polling and the Local profiles, each left out at 0.
const profileLines = (s: NetworkAgentState): string[] => section(s, 'profiles').lines
const DEFAULTS = 'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 1 min'

test('profiles and polling', () => {
  expect(profileLines(acme())).toEqual([DEFAULTS, '3 Local profiles'])
  // An interval is worded as step 5 words it: seconds below a minute, and minutes from there.
  expect(profileLines(setDefault(acme(), 'ping', { on: true, seconds: 120 }))[0]).toBe(
    'Polling: Ping every 2 min · offline after 3 missed pings in a row · SNMP every 1 min',
  )
  expect(profileLines(setDefault(acme(), 'snmp', { on: true, seconds: 300 }))[0]).toBe(
    'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 5 min',
  )
  const quick = setDefault(
    setDefault(acme(), 'ping', { on: true, seconds: 10 }), 'snmp', { on: true, seconds: 30 },
  )
  expect(profileLines(quick)[0]).toBe(
    'Polling: Ping every 10 s · offline after 3 missed pings in a row · SNMP every 30 s',
  )
  // SNMP turned off says so, and Ping stays on. Ping is always on, so asking for it off changes nothing.
  expect(profileLines(setDefault(acme(), 'ping', { on: false, seconds: 60 }))[0]).toBe(DEFAULTS)
  expect(profileLines(setDefault(acme(), 'snmp', { on: false, seconds: 60 }))[0]).toBe(
    'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP off',
  )
})

test('profiles with their own polling are counted once each, and one set back to the default is not', () => {
  const one = setOverride(acme(), 'ruckus-icx', 'snmp', 120)
  expect(profileLines(one)).toEqual([DEFAULTS, '1 profile with its own polling', '3 Local profiles'])
  // A second kind on the same profile is still one profile; another profile makes two.
  expect(profileLines(setOverride(one, 'ruckus-icx', 'ping', 30))[1]).toBe('1 profile with its own polling')
  const two = setOverride(one, 'cisco-catalyst-9300', 'ping', 30)
  expect(profileLines(two)[1]).toBe('2 profiles with their own polling')
  expect(profileLines(setOverride(one, 'ruckus-icx', 'snmp', 'default'))).toEqual([DEFAULTS, '3 Local profiles'])
})

// An interval is kept for a profile that no device uses, but the Profiles table lists only the profiles
// in use, so it is not there to be seen and is not counted until a device uses the profile.
test('a profile with its own polling is counted while a device uses it, as the Profiles table lists it', () => {
  // The Ruckus R series sit in the stores' range, which this demo has not scanned yet.
  const set = setOverride(liveOver('10.10.0.0/16\n10.200.0.0/16'), 'ruckus-r-series', 'snmp', 120)
  expect(profileLines(set).join('\n')).not.toContain('own polling')
  expect(profileLines(scanned(set, '10.64.0.0/16', EXTRA_SCAN_TICKS))).toContain(
    '1 profile with its own polling',
  )
})

// A draft is Local until the library takes it. A copy of a standard profile is a Local profile too, and
// the greyed row of the standard profile it extends is not one more.
test('the Local profiles are the drafts and the copies the customer saved', () => {
  const copied = saveCustomizedProfile(acme(), 'ruckus-icx', customizedOf(114, 4))
  expect(profileLines(copied)).toEqual([DEFAULTS, '4 Local profiles'])
  // An interval set for the copied profile is one profile's own polling, not two rows'.
  expect(profileLines(setOverride(copied, 'ruckus-icx', 'snmp', 120))).toEqual([
    DEFAULTS, '1 profile with its own polling', '4 Local profiles',
  ])
  const taken = mergeDraftPr(
    mergeDraftPr(mergeDraftPr(acme(), 'ruckus-icx-8200-48pf'), 'northlink-lte-200'), 'voltrix-pdu-24',
  )
  expect(profileLines(taken)).toEqual([DEFAULTS])
  expect(profileLines(saveCustomizedProfile(taken, 'ruckus-icx', customizedOf(114, 4)))).toEqual([
    DEFAULTS, '1 Local profile',
  ])
})

const sectionIds = (s: NetworkAgentState): string[] => setupSummary(s).map(({ id }) => id)

test('no Flow section while flow is off', () => {
  expect(sectionIds(acme())).toContain('flow')
  const off = applyLiveMonitor(setFlow(acme(), false))
  expect(sectionIds(off)).toEqual(['name', 'install', 'machines', 'monitor', 'excluded', 'profiles', 'plan'])
  // Syslog alone leaves it off, and flow back on brings it back.
  expect(sectionIds(applyLiveMonitor(setSyslog(acme(), false)))).toContain('flow')
  expect(sectionIds(applyLiveMonitor(setFlow(off, true)))).toContain('flow')
})

// The Flow section is there when the Flow page is (isFlowLive): flow is not live until monitoring has
// started, even with the answer Yes saved.
test('no Flow section before monitoring has started, though flow is on', () => {
  const found = discovered()
  expect(found.golive.started).toBe(false)
  expect(found.monitor.flow).toBe(true)
  expect(sectionIds(found)).not.toContain('flow')
  expect(sectionIds(startRoles(found))).toContain('flow')
})

// By what is saved, which the agents run on, and not by an edit of step 2 that is not saved yet.
test('the Flow section follows what is saved, not an edit of step 2 that is not saved', () => {
  expect(sectionIds(setFlow(acme(), false))).toContain('flow')
  const off = applyLiveMonitor(setFlow(acme(), false))
  expect(sectionIds(setFlow(off, true))).not.toContain('flow')
})

test('the Flow section says how many interfaces are kept and how many are dropped', () => {
  const flowLine = (s: NetworkAgentState) => section(s, 'flow').lines
  const base = acme()
  const [first, second] = flowDevices(base)
  expect(flowLine(base)).toEqual(['Keeping 222 interfaces · dropping 0'])
  const one = setInterfaceKept(base, first.interfaces[0].id, false)
  expect(flowLine(one)).toEqual(['Keeping 221 interfaces · dropping 1'])
  // All six interfaces of another device.
  expect(flowLine(setDeviceKept(one, second.deviceId, false))).toEqual(['Keeping 215 interfaces · dropping 7'])
  const none = flowDevices(base).reduce((now, { deviceId }) => setDeviceKept(now, deviceId, false), base)
  expect(flowLine(setInterfaceKept(none, first.interfaces[0].id, true))).toEqual([
    'Keeping 1 interface · dropping 221',
  ])
})

test('flow dropped on a device that is not found yet counts once it is, as on the Flow page', () => {
  const store = flowDevices(running()).find(({ ip }) => ip.startsWith('10.64.'))
  if (store === undefined) throw new Error('No flow sender sits in 10.64.0.0/16')
  const dropped = (s: NetworkAgentState) => section(s, 'flow').lines[0].split(' · ')[1]
  const base = setDeviceKept(liveOver('10.10.0.0/16\n10.200.0.0/16'), store.deviceId, false)
  expect(dropped(base)).toBe('dropping 0')
  expect(dropped(scanned(base, '10.64.0.0/16', EXTRA_SCAN_TICKS - 1))).toBe('dropping 0')
  expect(dropped(scanned(base, '10.64.0.0/16', EXTRA_SCAN_TICKS))).toBe('dropping 6')
})

test('the plan line is step 6\'s', () => {
  const s = acme()
  expect(section(s, 'plan').lines).toEqual([provisionHeader(s)])
  expect(provisionHeader(s)).toBe('Provision 23 machines · 1 vCPU / 1 GB each')
})

// The line re-sizes with the plan: flow saved off needs no flow machine (12 + 2 + 1), polling half as
// often needs fewer SNMP machines, and dropping flow at the edge cuts ingest and not machines.
test('the plan line re-sizes after a change', () => {
  const planLines = (s: NetworkAgentState) => section(s, 'plan').lines
  const off = applyLiveMonitor(setFlow(acme(), false))
  expect(planLines(off)).toEqual(['Provision 15 machines · 1 vCPU / 1 GB each'])
  const slow = pollEvery(acme(), 120)
  expect(planLines(slow)).toEqual([provisionHeader(slow)])
  expect(planLines(slow)).not.toEqual(planLines(acme()))
  const dropped = flowDevices(acme()).reduce((now, { deviceId }) => setDeviceKept(now, deviceId, false), acme())
  expect(planLines(dropped)).toEqual(planLines(acme()))
})

// Five sections open a step or the Flow page with the one word Edit, so each is named for what it edits,
// as a list of the page's links would not say of what. No link opens a tab: step 5 is one screen.
test('every Edit link is named for what it edits, and none opens a tab', () => {
  const links = setupSummary(acme()).flatMap((one) => one.links)
  expect(links.map(({ label, name }) => [label, name])).toEqual([
    ['Edit', 'Edit install settings'],
    ['Edit', 'Edit what to monitor'],
    ['Edit', 'Edit excluded devices'],
    ['Edit', 'Edit profiles and polling'],
    ['Edit', 'Edit flow'],
    ['View plan', undefined],
  ])
  for (const { to } of links) expect(to).not.toContain('?tab=')
})

// The links lead to the setup's steps, whether or not monitoring has started: no live page stands in
// for them. The Flow section is the one that is not there before: flow is not live until monitoring
// has started (isFlowLive), as the nav's Flow link is not.
test('the links are the same before monitoring has started, but for the Flow section, which is not there', () => {
  const linksOf = (s: NetworkAgentState) => setupSummary(s).map(({ id, links }) => [id, links])
  const filled = filledSample(startSetup(initialState()))
  expect(sectionIds(filled)).not.toContain('flow')
  expect(linksOf(filled)).toEqual(linksOf(acme()).filter(([id]) => id !== 'flow'))
})
