import type { Cluster, NetworkAgentState, PollSetting } from '../types'
import { clustersInForce, keptVolume } from './clusters'
import { credentialProblem } from './credentials'
import { expectedVolumes, extraScanView, foundDevices, liveMonitorAction, savedMonitor } from './discovery'
import { clusterExclusions, clusterTaking, excludeCounts, ruleMatches, rulePreviewsIn } from './exclusions'
import { flowDevices, interfaceKept, isFlowLive } from './flowSources'
import { commandAddress, installVersion, regionLocked } from './install'
import { machineGroups } from './machineGroups'
import { isMachineFailed } from './machines'
import { intervalWords, missedPingsWords, overrideOf } from './polling'
import { profileRows } from './profiles'
import { addressSpan } from './routing'
import { discoveryLine } from './scheduled'
import { commandSecrets, managerWords, secretCredentials } from './secretManagers'
import { FLOW_PATH, setupPath } from './setup'
import { NO_VOLUME, ROLE_LABELS, VOLUME_NOUN, provisionHeader, volumeText } from './sizing'
import type { DataKind } from './sizing'
import { countOf, countTargetLines, formatCount, parseTargets } from './targets'
import type { TargetEntry } from './targets'
import { trapsInForce } from './traps'

// The setup summary: what the page behind Edit says once the agent is live. It has a section for each
// part of the setup (its name, how it was installed, the machines by role, what to monitor, the devices
// excluded, the profiles and how they poll, flow while it is live, and the deployment plan), a few lines
// of plain words and the links to the step or page that changes that part. Nothing here is saved. Every
// line is worked out from the state each time, and a number is the one the screen of that step shows for
// the same state, taken from a function that screen calls and not counted again here. What to monitor says
// the answers of step 2 that are saved (answersOf), which are the ones in effect, as the plan is. Every
// function here is pure.

// One section of the page. `links` are the ways to the steps and pages that change it, each with the
// words it is shown with and the address it opens. `name` is what a screen reader calls the link when
// its words alone would not say what it edits ("Edit"). Name, Install and Machines have no links: the
// page edits the name in a field of its own, Edit address on the Images line of Install is the page's
// own, and so are the commands that add a machine (one for each cluster in force too) and the banner of
// a machine that stopped responding, with its Replace machine.
// `notes` are the lines that change while the page is open, or tell of something not saved yet, which
// the page keeps in one live region of its own so that a screen reader says them when their words
// change. Only What to monitor has them (the scan of added ranges, and the note about changes in step 2
// that are not saved). It has the field even when it holds nothing, so that the region is on the page
// before a note comes to it; the other sections have none.
export interface SummarySection {
  id: 'name' | 'install' | 'machines' | 'monitor' | 'excluded' | 'profiles' | 'flow' | 'plan'
  title: string
  lines: string[]
  notes?: string[]
  links: Array<{ label: string; to: string; name?: string }>
}

// A line of the summary's lists, a range or an address, as step 2 holds it.
const textsOf = (entries: readonly TargetEntry[]): string => entries.map(({ text }) => text).join(', ')

// What the install settings of step 1 say now, one line each: the setup's type, the data region (with
// the note that it is locked once a machine has connected, as step 1 says it), the proxy, and, in an
// advanced setup only, where the machines get the images. A simple setup shows no registry at all, as
// step 1 doesn't. The company's registry is its address, as the command names it (trimmed, no closing
// slash), with the version the machines run now (installVersion); a company registry with no address
// yet says so. The page puts Edit address at the end of the Images line, for the company's registry.
const REGION_LOCK = 'Locked: machines send their data there'

function installLines(s: NetworkAgentState): string[] {
  const { region, proxy, registry } = s.install
  const where = region ?? 'not chosen'
  const images = registry.source === 'new-relic'
    ? "New Relic's registry"
    : registry.address.trim() === ''
      ? "your company's registry · no address yet"
      : `${commandAddress(registry.address)} (version ${installVersion(s)})`
  return [
    `Setup type: ${s.mode === 'advanced' ? 'Advanced' : 'Simple'}`,
    regionLocked(s) ? `Data region: ${where} · ${REGION_LOCK}` : `Data region: ${where}`,
    `Proxy: ${proxy.trim() === '' ? 'none' : proxy.trim()}`,
    ...(s.mode === 'advanced' ? [`Images: ${images}`] : []),
  ]
}

// The machines by group, a line to each group that has machines in it, in the order of step 6's table
// (machineGroups): "SNMP polling · 12 machines". Without clusters the groups are the roles, in the
// order roles are given out. With them a group is the setup's own or a cluster's, or the clusters that
// share machines, and its label says so: "SNMP polling · West + North · 1 machine", "Flow · Data
// center · 3 machines". A machine is in the role the control plane gave it, and keeps it while it is
// down, so a stopped machine is counted here too; only machines that joined are counted (`names`).
// The flow and syslog lines end with the addresses devices send that kind of data to, as step 6 and the
// Overview draw them, said together as a span: "Flow · 8 machines · 10.20.0.31 to 10.20.0.38 UDP 9995"
// (addressSpan).
function roleLines(s: NetworkAgentState, names: readonly string[]): string[] {
  const joined = new Set(names)
  return machineGroups(s).flatMap(({ label, names: held, addresses: where }) => {
    const count = held.filter((name) => joined.has(name)).length
    if (count === 0) return []
    const span = addressSpan(where)
    const parts = [label, countOf(count, 'machine')]
    return [(span === null ? parts : [...parts, span]).join(' · ')]
  })
}

// The machines by role, then a line for each machine that has stopped responding (step 8), in the order
// they joined: "nyc-netagent-02 · stopped responding". The page puts Replace machine beside it, finding
// the machine by the name the line starts with. Machines are counted by name, once each.
function machineLines(s: NetworkAgentState): string[] {
  const names = [...new Set(s.machines.map(({ name }) => name))]
  const stopped = names.filter((name) => isMachineFailed(s, name))
  return [...roleLines(s, names), ...stopped.map((name) => `${name} · stopped responding`)]
}

// The answers of step 2 that the lines of What to monitor state. Once the first discovery is done they
// are the saved ones, live or not: the snapshot that discovery keeps, which each save of step 2 takes
// anew (applyLiveMonitor), read as savedMonitor reads it. It is what the agents run on, and what the plan
// is worked out from. Step 2's own fields may hold an edit that is not saved yet, so they are not read
// then. Until the first discovery is done nothing is saved, and the fields are the answers, even if a
// discovery that has not ended has taken a snapshot of them. `credentials` is how many are tried, the
// snapshot's complete ones: savedMonitor lists only those still in step 2, so a credential removed there
// and not saved would drop out of the count.
interface Answers {
  targetsText: string
  neverScanText: string
  credentials: number
  flow: boolean
  syslog: boolean
}

function answersOf(s: NetworkAgentState): Answers {
  const saved = savedMonitor(s)
  const { snapshot } = s.discovery
  if (saved !== null && snapshot !== null) {
    const { targetsText, neverScanText, flow, syslog } = saved
    return { targetsText, neverScanText, credentials: snapshot.credentialIds.length, flow, syslog }
  }
  const { targetsText, neverScanText, credentials, flow, syslog } = s.monitor
  const complete = credentials.filter((c) => credentialProblem(c) === null)
  return { targetsText, neverScanText, credentials: complete.length, flow, syslog }
}

// What is scanned, as step 2 reads the box: ranges (a CIDR or start–end) counted apart from single
// addresses, then each line as typed, in order. A count of 0 is left out.
function rangesLine({ targetsText }: Answers): string {
  const { entries } = parseTargets(targetsText)
  const { ranges, ips } = countTargetLines(targetsText)
  const counts = [
    ranges > 0 ? countOf(ranges, 'range') : null,
    ips > 0 ? countOf(ips, 'IP') : null,
  ].filter((count) => count !== null)
  return counts.length === 0 ? 'No ranges or IPs' : `${counts.join(' and ')}: ${textsOf(entries)}`
}

// What is never scanned, as step 2 reads the box, or "none".
function neverScanLine({ neverScanText }: Answers): string {
  const { entries } = parseTargets(neverScanText)
  return `Never scan: ${entries.length === 0 ? 'none' : textsOf(entries)}`
}

// How many credentials are tried: the complete ones, as a discovery takes them (an unfinished one is not
// tried, so it is not counted).
const credentialsLine = ({ credentials }: Answers): string => countOf(credentials, 'credential')

// Where the credentials kept in a secret manager are, while any in force is (commandSecrets, which the
// commands and the firewall rule read too): "Secret manager: AWS Secrets Manager · snmp/acme-retail-v3",
// the manager as the customer reads it and then the names of the secrets, trimmed and in list order, which
// is all New Relic holds of them. A secret with no name yet is left out, and the manager stands alone when
// none has one. Null when no credential in force is kept in one, which a simple setup never has.
function secretManagerLine(s: NetworkAgentState): string | null {
  const manager = commandSecrets(s)
  if (manager === null) return null
  const names = secretCredentials(s).map(({ secretName }) => secretName.trim()).filter((name) => name !== '')
  const where = names.length === 0 ? managerWords(manager) : `${managerWords(manager)} · ${names.join(', ')}`
  return `Secret manager: ${where}`
}

// Step 2's IP exclusions and the devices they remove together: "IP exclusions: 10.10.30.0/24, Data
// center's 10.10.19.0/27 · 91 devices", the setup's ranges as typed and then each line of each cluster's
// own, named by its cluster as step 4's line names them (clusterExclusions), joined as Never scan's entries
// are, or "none" with no IP exclusion. An IP exclusion counts the devices it is the first rule to match,
// and a cluster's lines the devices they take, less the ones the customer excluded and the exceptions
// (rulePreviewsIn), so this is what the ranges take out and not what the customer did, which Excluded
// devices adds. Until discovery is done no device is found and none is counted, so the line says the
// ranges only (step 4's line for them does the same). The rules of step 4 are Excluded devices'.
function ipExclusionsLine(s: NetworkAgentState): string {
  const rows = rulePreviewsIn(s, 'monitor')
  const { lines, devices } = clusterExclusions(s)
  if (rows.length === 0 && lines.length === 0) return 'IP exclusions: none'
  const ranges = [...rows.map(({ rule }) => rule.value), ...lines].join(', ')
  if (s.discovery.status !== 'done') return `IP exclusions: ${ranges}`
  const removed = rows.reduce((sum, { removes }) => sum + removes, 0) + devices
  return `IP exclusions: ${ranges} · ${countOf(removed, 'device')}`
}

// Flow or syslog, on or off, with the volume the customer expects of it when it is on: "Flow: on · 12,000
// records a second expected". The volume is the one entered in step 2, read as sizing reads it
// (expectedVolumes), so flow dropped on the Flow page leaves it as it is: that cuts ingest, not machines.
// A Yes whose volume can't be read yet says so, in the words of the plan's table.
function dataLine(s: NetworkAgentState, answers: Answers, kind: DataKind): string {
  const label = ROLE_LABELS[kind]
  if (!answers[kind]) return `${label}: off`
  const volume = expectedVolumes(s)[kind]
  if (volume === null) return `${label}: on · ${NO_VOLUME}`
  return `${label}: on · ${volumeText(volume, VOLUME_NOUN[kind])} expected`
}

// "Traps: on" or "Traps: off", beside the flow and syslog lines: whether the setup receives SNMP traps
// (trapsInForce), which the answer alone doesn't say while no device is polled with SNMP.
const trapsLine = (s: NetworkAgentState): string => `Traps: ${trapsInForce(s) ? 'on' : 'off'}`

// What a cluster keeps of one kind on machines of its own: "Flow on its own machines: 4,000 records a
// second", or NO_VOLUME where its volume can't be read (keptVolume is 0 then). A kind the setup doesn't
// collect says nothing, whatever the cluster has saved, as it is not collected and so not kept.
function keptPart(c: Cluster, answers: Answers, kind: DataKind): string[] {
  if (!answers[kind] || !(kind === 'flow' ? c.flow : c.syslog)) return []
  const volume = keptVolume(c, kind)
  const words = volume === 0 ? NO_VOLUME : volumeText(volume, VOLUME_NOUN[kind])
  return [`${ROLE_LABELS[kind]} on its own machines: ${words}`]
}

// A cluster's line in What to monitor, its parts joined with " · " and each left out when the cluster has
// none of it: its name and its ranges as typed (as step 2 reads them), whose credentials it tries, its own
// Never scan lines and IP exclusions (joined as the setup's are), then the flow and syslog it keeps on
// its own machines. The setup's own Flow and Syslog lines are the totals, the clusters' shares included,
// so they don't change.
export function clusterLine(c: Cluster, answers: Answers): string {
  const ranges = parseTargets(c.targetsText).entries
  const never = parseTargets(c.neverScanText).entries
  const excluded = parseTargets(c.excludeText).entries
  return [
    ranges.length === 0 ? `Cluster ${c.name}` : `Cluster ${c.name}: ${textsOf(ranges)}`,
    c.credentials === 'own' ? 'its own credentials' : "the setup's credentials",
    ...(never.length === 0 ? [] : [`Never scan: ${textsOf(never)}`]),
    ...(excluded.length === 0 ? [] : [`IP exclusions: ${textsOf(excluded)}`]),
    ...keptPart(c, answers, 'flow'),
    ...keptPart(c, answers, 'syslog'),
  ].join(' · ')
}

// What the scan of added ranges says, which goes after the answers: that it is under way while it
// runs, then what it found. The devices in its ranges are not found, and not in the counts of Excluded
// devices, until it ends. Null when no scan was made. Step 3 says the same under its banner, where
// pressing Discover the new ranges leads before go live.
export function scanLine(s: NetworkAgentState): string | null {
  const scan = extraScanView(s)
  if (scan === null) return null
  const ranges = scan.ranges.join(', ')
  if (scan.running) return `Discovering new devices in ${ranges}…`
  if (scan.found === 0) return `No new devices in ${ranges}.`
  return `Found ${countOf(scan.found, 'new device')} in ${ranges}.`
}

const UNSAVED = "Step 2 has changes that aren't saved."

// The lines of What to monitor: the saved answers, with what step 2's IP exclusions remove after Never
// scan and, after the credentials, where the ones kept in a secret manager are, then flow and syslog with
// their volumes and whether traps are on, a line for each cluster in force (clustersInForce, the clusters
// as saved), in list order, and last the Overview's line about the last discovery. A simple setup has no
// cluster, so no such line, and no secret manager.
function monitorLines(s: NetworkAgentState): string[] {
  const answers = answersOf(s)
  const secrets = secretManagerLine(s)
  return [
    rangesLine(answers),
    neverScanLine(answers),
    ipExclusionsLine(s),
    credentialsLine(answers),
    ...(secrets === null ? [] : [secrets]),
    dataLine(s, answers, 'flow'),
    dataLine(s, answers, 'syslog'),
    trapsLine(s),
    ...clustersInForce(s).map((c) => clusterLine(c, answers)),
    discoveryLine(s),
  ]
}

// The notes of What to monitor, which go after the answers: the scan of added ranges if there is one,
// and last a note while step 2 holds a change that saving would apply (liveMonitorAction has something
// to do, which it has only once the first discovery is done), so that the lines are not taken for what
// step 2 shows. They change under the open page, so the page keeps them in a live region
// (SummarySection).
function monitorNotes(s: NetworkAgentState): string[] {
  const notes: string[] = []
  const scan = scanLine(s)
  if (scan !== null) notes.push(scan)
  if (liveMonitorAction(s) !== 'none') notes.push(UNSAVED)
  return notes
}

// How many of the devices found the customer excluded one by one, and how many they made exceptions to
// the rules or to a cluster's IP exclusions. A choice about a device that is not found yet is kept for
// when it is (it stays excluded in later discoveries), and is not among the devices excluded until then,
// so it is not counted here. An exception stays on the list when its rule or line is removed, so that it
// is one again if it returns, but it is an exception only while a rule matches the device or a cluster's
// line holds it (clusterTaking), so it is counted only then.
function decisionCounts(s: NetworkAgentState): { byYou: number; exceptions: number } {
  const { excluded, included, rules } = s.review
  if (excluded.length === 0 && included.length === 0) return { byYou: 0, exceptions: 0 }
  const devices = foundDevices(s)
  const found = new Set(devices.map(({ id }) => id))
  const byYou = excluded.filter((id) => found.has(id)).length
  if (included.length === 0) return { byYou, exceptions: 0 }
  const decided = new Set(included)
  const exceptions = devices.filter(
    (device) => decided.has(device.id) &&
      (rules.some((rule) => ruleMatches(rule, device)) || clusterTaking(s, device) !== null),
  ).length
  return { byYou, exceptions }
}

// Step 4's count of the devices excluded and where the exclusion comes from: "344 devices excluded · 2
// rules · 0 by you · 0 exceptions". The first is the count of step 4 (excludeCounts), a rule's, an IP
// exclusion's or the customer's, and the rest say how many rules step 4 made (the IP exclusions are
// What to monitor's), how many devices the customer excluded themselves and how many a rule excludes
// that they included again.
function excludedLine(s: NetworkAgentState): string {
  const { byYou, exceptions } = decisionCounts(s)
  return [
    `${countOf(excludeCounts(s).excluded, 'device')} excluded`,
    countOf(rulePreviewsIn(s, 'exclude').length, 'rule'),
    `${formatCount(byYou)} by you`,
    countOf(exceptions, 'exception'),
  ].join(' · ')
}

// A default as the line says it: "Ping every 1 min", or "SNMP off" while it is off (Ping is always on).
// The interval is worded as step 5 words it (intervalWords), so the summary says "every 2 min" where the
// defaults panel does.
const defaultWords = (name: string, { on, seconds }: PollSetting): string =>
  on ? `${name} every ${intervalWords(seconds)}` : `${name} off`

// The line that says how the setup polls, in one line: "Polling: Ping every 1 min · offline after 3
// missed pings in a row · SNMP every 1 min". The setup's one count of missed pings goes between the two
// defaults, worded as step 5 words it (missedPingsWords), and the same line serves a simple setup and an
// advanced one.
const pollingLine = (s: NetworkAgentState): string => {
  const { defaults, offlineAfter } = s.polling
  return [
    `Polling: ${defaultWords('Ping', defaults.ping)}`,
    `offline after ${missedPingsWords(offlineAfter)} in a row`,
    defaultWords('SNMP', defaults.snmp),
  ].join(' · ')
}

// How the setup polls and what it keeps of its own: the polling line, then how many profiles poll on
// their own and how many are Local, each line left out at 0. The profiles are counted among the rows of the
// Profiles table (profileRows), which are the profiles in use, so the numbers are the ones step 5 shows.
// A profile polls on its own when it has an override, which a Local profile can have as well as a
// standard one. The greyed row of a standard profile the customer customized is a Standard row with an
// id of its own, which no override is kept under, so it is counted in neither.
function profileLines(s: NetworkAgentState): string[] {
  const rows = profileRows(s)
  const own = rows.filter(({ id }) => overrideOf(s, id) !== undefined).length
  const local = rows.filter(({ type }) => type === 'local').length
  const lines = [pollingLine(s)]
  if (own > 0) lines.push(`${countOf(own, 'profile')} with ${own === 1 ? 'its' : 'their'} own polling`)
  if (local > 0) lines.push(countOf(local, 'Local profile'))
  return lines
}

// How many flow interfaces are kept and how many are dropped, among those of the flow senders the Flow
// page lists. A choice for a device that is not found yet is not counted, as flowIngest does not count it.
function flowCounts(s: NetworkAgentState): { kept: number; dropped: number } {
  let kept = 0
  let dropped = 0
  for (const device of flowDevices(s)) {
    for (const { id } of device.interfaces) {
      if (interfaceKept(s, id)) kept++
      else dropped++
    }
  }
  return { kept, dropped }
}

// "Keeping 222 interfaces · dropping 0": the keep and drop choices made on the Flow page.
function flowLine(s: NetworkAgentState): string {
  const { kept, dropped } = flowCounts(s)
  return `Keeping ${countOf(kept, 'interface')} · dropping ${formatCount(dropped)}`
}

// The link of a section that is changed in a step or page of its own: the one word Edit, named for what
// it edits, since the page has several.
const editLink = (to: string, name: string): SummarySection['links'][number] => ({ label: 'Edit', to, name })

// The summary, a section for each part of the setup, in the order the page shows them. Flow is there
// while flow is live (isFlowLive), as the nav's Flow link is: monitoring has started and flow is on in
// the answers in force, and not an edit of step 2 that is not saved. The plan's line is the one over the
// plan in step 6, so it re-sizes with every change that step 6 does.
export function setupSummary(s: NetworkAgentState): SummarySection[] {
  const flow: SummarySection[] = isFlowLive(s) ? [{
    id: 'flow',
    title: 'Flow',
    lines: [flowLine(s)],
    links: [editLink(FLOW_PATH, 'Edit flow')],
  }] : []
  return [
    { id: 'name', title: 'Name', lines: [s.name], links: [] },
    {
      id: 'install',
      title: 'Install',
      lines: installLines(s),
      links: [editLink(setupPath('install'), 'Edit install settings')],
    },
    { id: 'machines', title: 'Machines', lines: machineLines(s), links: [] },
    {
      id: 'monitor',
      title: 'What to monitor',
      lines: monitorLines(s),
      notes: monitorNotes(s),
      links: [editLink(setupPath('monitor'), 'Edit what to monitor')],
    },
    {
      id: 'excluded',
      title: 'Excluded devices',
      lines: [excludedLine(s)],
      links: [editLink(setupPath('exclude'), 'Edit excluded devices')],
    },
    {
      id: 'profiles',
      title: 'Profiles and polling',
      lines: profileLines(s),
      links: [editLink(setupPath('review'), 'Edit profiles and polling')],
    },
    ...flow,
    {
      id: 'plan',
      title: 'Deployment plan',
      lines: [provisionHeader(s)],
      links: [{ label: 'View plan', to: setupPath('go-live') }],
    },
  ]
}
