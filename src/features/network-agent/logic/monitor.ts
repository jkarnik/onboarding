import {
  LAB_POLLING_DEFAULTS, LAB_TARGETS_TEXT, SAMPLE_CLUSTERS, SAMPLE_CREDENTIALS, SAMPLE_IP_EXCLUSION,
  SAMPLE_SECRET, SAMPLE_TARGETS_TEXT,
} from '../data/sampleData'
import type {
  Cluster, ExclusionRule, MonitorState, NetworkAgentState, ReviewState,
} from '../types'
import { clusterOverlaps, keptVolumeProblem } from './clusters'
import { credentialProblem, newCredential, type SnmpCredential } from './credentials'
import { seqPastIds } from './ids'
import { ruleKey } from './ruleKey'
import { neverScanSkips, runsOf, scannedRuns, sizeOfRuns } from './scanRuns'
import { secretManagerProblem } from './secretManagers'
import { setupIdNumber } from './setupNames'
import {
  discoveryEstimate, ipToNumber, parseTargets, parseVolume, type TargetEntry, type TargetProblem,
} from './targets'

// parseVolume lives in targets.ts, where clusters.ts reads it without importing this file; it is
// re-exported here so the code that imports it from monitor.ts doesn't change.
export { parseVolume } from './targets'

// Step 2, "Tell us what to monitor": the ranges to scan and never scan, the SNMP credentials to
// try, and the flow and syslog questions. Every function here is pure. A reducer takes the whole
// Network Agent state and gives back the next one. When nothing would change it gives back the very
// state it was handed, so the store can skip the save.

// Whether two values hold the same data. State is JSON-safe, so its JSON can be compared. Equal
// objects with their keys in another order compare as different, which at worst means a new state
// is returned where the old one could have been. Exported for the cluster edits (clusterEdits.ts),
// which edit a cluster as these reducers edit the setup.
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// `base` with `change` laid over it, or `base` itself when it already holds every value in `change`.
// Lists compare by identity, so a new list always counts as a change. The monitor slice and a cluster
// (clusterEdits.ts) are both patched with it.
export function patched<T extends object>(base: T, change: Partial<T>): T {
  const keys = Object.keys(change) as Array<keyof T>
  return keys.every((key) => base[key] === change[key]) ? base : { ...base, ...change }
}

// The state with `change` laid over its monitor slice, or `s` itself when the slice already holds
// every value in `change`.
function patchMonitor(s: NetworkAgentState, change: Partial<MonitorState>): NetworkAgentState {
  const monitor = patched(s.monitor, change)
  return monitor === s.monitor ? s : { ...s, monitor }
}

// The first value of the credential counter that is past every id of the form "cred-3" in the
// list, so a new credential never gets an id that is already in use. 1 for an empty list.
export function seqPast(credentials: SnmpCredential[]): number {
  return seqPastIds(credentials.map(({ id }) => id), 'cred')
}

export function setTargetsText(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { targetsText: text })
}

export function setNeverScanText(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { neverScanText: text })
}

// Whether a line of the list is this address alone: a single address, or a range of just that one.
export function isOwnEntry(entries: readonly TargetEntry[], address: number): boolean {
  return entries.some((entry) => entry.start === address && entry.end === address)
}

// One address on its own line at the end of step 2's main list, as an Add of the traps' New devices puts
// it there. The list as typed is kept, less the blank space after its last line. The very state comes
// back for something that is no single address, and for an address that already has a line of its own;
// one that only a range covers gets its own line all the same, as that is what says it was added. Saving
// it is applyLiveMonitor's (discovery.ts, which imports this file, so the two are put together in
// addSender, logic/traps.ts).
export function addTargetAddress(s: NetworkAgentState, address: string): NetworkAgentState {
  const number = ipToNumber(address)
  if (number === null) return s
  const text = s.monitor.targetsText
  if (isOwnEntry(parseTargets(text).entries, number)) return s
  const kept = text.trimEnd()
  return setTargetsText(s, kept === '' ? address : `${kept}\n${address}`)
}

// Adds an empty credential of this version at the end of the list. It gets the counter's id, and
// the counter moves on, so an id is not handed out twice even after its credential is removed.
export function addCredential(
  s: NetworkAgentState,
  version: SnmpCredential['version'],
): NetworkAgentState {
  const { credentials, nextCredentialSeq } = s.monitor
  return patchMonitor(s, {
    credentials: [...credentials, newCredential(`cred-${nextCredentialSeq}`, version)],
    nextCredentialSeq: nextCredentialSeq + 1,
  })
}

// The three edits of a list of credentials that go by id, on the list alone: the setup's here, and a
// cluster's own list in clusterEdits.ts. Each gives back the new list, or null when nothing would
// change, so the caller hands back what it was given.
//
// The list with `item` in the place of the one with the same id, at the same position. An id that is
// not in the list, or an item that is no different, changes nothing.
export function replacedById<T extends { id: string }>(list: readonly T[], item: T): T[] | null {
  const i = list.findIndex((o) => o.id === item.id)
  if (i < 0 || sameJson(list[i], item)) return null
  return list.map((o, j) => (j === i ? item : o))
}

// The list with the item moved one place up (-1) or down (1), because credentials are tried in list
// order. One already at that end of the list, or an id that is not in it, changes nothing.
export function movedById<T extends { id: string }>(
  list: readonly T[],
  id: string,
  direction: -1 | 1,
): T[] | null {
  const from = list.findIndex((o) => o.id === id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= list.length) return null
  const moved = [...list]
  moved[from] = list[to]
  moved[to] = list[from]
  return moved
}

// The list without the item. An id that is not in it changes nothing.
export function withoutId<T extends { id: string }>(list: readonly T[], id: string): T[] | null {
  return list.some((o) => o.id === id) ? list.filter((o) => o.id !== id) : null
}

// Puts the credential in the place of the one with the same id, at the same position in the list.
export function replaceCredential(
  s: NetworkAgentState,
  credential: SnmpCredential,
): NetworkAgentState {
  const credentials = replacedById(s.monitor.credentials, credential)
  return credentials === null ? s : patchMonitor(s, { credentials })
}

// Moves a credential one place up (-1) or down (1).
export function moveCredential(
  s: NetworkAgentState,
  id: string,
  direction: -1 | 1,
): NetworkAgentState {
  const credentials = movedById(s.monitor.credentials, id, direction)
  return credentials === null ? s : patchMonitor(s, { credentials })
}

// Takes a credential out of the list.
export function removeCredential(s: NetworkAgentState, id: string): NetworkAgentState {
  const credentials = withoutId(s.monitor.credentials, id)
  return credentials === null ? s : patchMonitor(s, { credentials })
}

// "Collect flow from your devices?" Yes plans flow machines, each receiving at an address of its
// own. No plans none, and there is no flow address.
export function setFlow(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { flow: on })
}

// "Collect syslog from your devices?"
export function setSyslog(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { syslog: on })
}

// "Receive SNMP traps from your devices?" Yes has the machines that poll with SNMP receive them. There
// is no volume to ask for, because traps are sized with SNMP polling, by devices. The answer is kept as
// given even while it can't be in force (see trapsInForce, logic/traps.ts).
export function setTraps(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { traps: on })
}

// "Expected flow records per second" and "Expected syslog messages per second": the text as typed,
// whatever it says, so half a number stays on the screen while the customer types. Whether it is a
// number is volumeProblem's to say, and startDiscoveryProblem holds discovery back on it. The text
// stays when its answer goes back to No, so the number is there if the customer says Yes again.
export function setFlowRate(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { flowRate: text })
}

export function setSyslogRate(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { syslogRate: text })
}

// The presenter's shortcut: fills step 2 with a sample, in place of whatever was there. The first
// setup gets Production's (fillProductionSample), and any other the Lab's (fillLabSample), so the
// button fills each setup of an account with the sample that fits it. It sets step 2's own answers
// and the IP exclusions step 2 makes, and nothing of step 4's (addSampleExclusionRules adds those).
// Production's also turns traps on, and in an advanced setup gives it Acme's four clusters. It only
// works during setup, and on a step 2 that is already filled in, IP exclusion included, it changes
// nothing.
export function fillSampleMonitor(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup') return s
  return isFirstSetup(s) ? fillProductionSample(s) : fillLabSample(s)
}

// Whether this is the setup Production's sample belongs in: the first, which is how the names of a
// setup's machines take it too (machineName in setupNames.ts), so an id that doesn't read as
// `setup-N` is the first's.
function isFirstSetup(s: NetworkAgentState): boolean {
  const seq = setupIdNumber(s.id)
  return seq === null || seq === 1
}

// The sample's credentials and secret manager as the fill sets them, the credentials as copies so the
// saved state never shares an object with the sample data. In an advanced setup the SNMPv3 user (cred-2)
// is kept in the sample's secret manager, AWS Secrets Manager: only the secret's name is saved, and the
// manager is AWS with no vault or project. A simple setup has no secret manager to choose, so its fill
// types the user in and leaves the manager as the customer has it. Production's and the Lab's both fill
// this, since both fill the sample's credentials.
function sampleKeeping(s: NetworkAgentState): Pick<MonitorState, 'credentials' | 'secretManager'> {
  if (s.mode !== 'advanced') {
    return { credentials: SAMPLE_CREDENTIALS.map((c) => ({ ...c })), secretManager: s.monitor.secretManager }
  }
  const credentials = SAMPLE_CREDENTIALS.map((c): SnmpCredential =>
    c.version === 'v3' ? { id: c.id, version: 'v3', secretName: SAMPLE_SECRET.name } : { ...c },
  )
  return { credentials, secretManager: { kind: SAMPLE_SECRET.kind, vaultName: '', projectId: '' } }
}

// The sample's four clusters as the fill puts them in an advanced setup: copies, so the saved state
// never shares an object with the sample data.
function sampleClusters(): Cluster[] {
  return SAMPLE_CLUSTERS.map((c) => ({
    ...c, ownCredentials: c.ownCredentials.map((credential) => ({ ...credential })),
  }))
}

// Production's sample: the sample ranges and credentials, flow and syslog on with 12,000 flow
// records and 3,000 syslog messages a second expected, and traps on. Its IP exclusion (10.10.30.0/24,
// the lab's 64 devices) is set along with them, in place of the IP exclusions there were: it is a
// `range` rule, which lives in the review slice with the rules of step 4 (see withSampleIpExclusion).
// An advanced setup also gets the four clusters (SAMPLE_CLUSTERS) in place of the ones it had, with
// the cluster counter past them, and Data center keeps part of the flow and syslog on machines of its
// own. A simple setup has no clusters to give, and keeps the ones it has. Neither counter moves back.
function fillProductionSample(s: NetworkAgentState): NetworkAgentState {
  const { credentials, secretManager } = sampleKeeping(s)
  const clusters = s.mode === 'advanced' ? sampleClusters() : s.monitor.clusters
  const monitor: MonitorState = {
    targetsText: SAMPLE_TARGETS_TEXT,
    neverScanText: '',
    credentials,
    // The counter has to be past the sample's ids, and it never moves back.
    nextCredentialSeq: Math.max(s.monitor.nextCredentialSeq, seqPast(credentials)),
    flow: true,
    syslog: true,
    flowRate: '12,000',
    syslogRate: '3,000',
    clusters,
    nextClusterSeq: Math.max(s.monitor.nextClusterSeq, ...clusters.map(({ seq }) => seq + 1)),
    traps: true,
    secretManager,
  }
  const review = withSampleIpExclusion(s.review)
  return sameJson(monitor, s.monitor) && sameJson(review, s.review) ? s : { ...s, monitor, review }
}

// The review slice with the sample's IP exclusion as step 2's only one. The rules of step 4 (every
// kind but `range`) are left as they are, and so is the order of the list. A `range` rule that is
// the sample's, however it was typed (ruleKey), stays as it is. The other `range` rules go, and
// when none is left the sample's is added at the end, under the next id, with the counter moving on
// one. The fill never reaches into step 4: those rules are made there.
function withSampleIpExclusion(review: ReviewState): ReviewState {
  const sampleKey = ruleKey('range', SAMPLE_IP_EXCLUSION)
  const rules = review.rules.filter(
    ({ kind, value }) => kind !== 'range' || ruleKey(kind, value) === sampleKey,
  )
  if (rules.some(({ kind }) => kind === 'range')) return { ...review, rules }
  const added: ExclusionRule = {
    id: `rule-${review.nextRuleSeq}`, kind: 'range', value: SAMPLE_IP_EXCLUSION,
  }
  return { ...review, rules: [...rules, added], nextRuleSeq: review.nextRuleSeq + 1 }
}

// The Lab's sample, for a second setup: its two ranges (LAB_TARGETS_TEXT) and the sample's
// credentials, no flow and no syslog, no IP exclusion, and SNMP polled every 300 seconds with Ping as
// it starts (LAB_POLLING_DEFAULTS), which are step 5's defaults and so are set here along with step 2.
// Its flow and syslog volumes are blank, as they are when the answers are No. Step 2's IP exclusions
// are taken away, and the rules of step 4 stay, with the rule counter where it is and what the customer
// chose for single devices. Discovery finds 68 devices, and the plan is 1 SNMP machine and the
// failover machine.
function fillLabSample(s: NetworkAgentState): NetworkAgentState {
  const { credentials, secretManager } = sampleKeeping(s)
  const monitor: MonitorState = {
    targetsText: LAB_TARGETS_TEXT,
    neverScanText: '',
    credentials,
    nextCredentialSeq: Math.max(s.monitor.nextCredentialSeq, seqPast(credentials)),
    flow: false,
    syslog: false,
    flowRate: '',
    syslogRate: '',
    // The Lab is the small sample: it puts no cluster in the setup, advanced or not, and leaves the ones
    // it has as they are, and it keeps trap collection off. Only Production's fill turns traps on and
    // gives clusters.
    clusters: s.monitor.clusters,
    nextClusterSeq: s.monitor.nextClusterSeq,
    traps: false,
    secretManager,
  }
  const rules = s.review.rules.filter(({ kind }) => kind !== 'range')
  const review = { ...s.review, rules }
  const defaults = {
    ping: { ...LAB_POLLING_DEFAULTS.ping }, snmp: { ...LAB_POLLING_DEFAULTS.snmp },
  }
  const polling = { ...s.polling, defaults }
  return sameJson(monitor, s.monitor) && sameJson(review, s.review) && sameJson(polling, s.polling)
    ? s
    : { ...s, monitor, review, polling }
}

// What step 2 knows about the ranges typed so far. `entries` and `problems` are the lines of the
// targets box that could and could not be read, and `excluded` is the same for the never-scan box:
// the setup's own boxes, which the targets section shows. `ipCount` is how many addresses discovery
// would visit: the setup's targets and every cluster's ranges, each address once, less the setup's
// never-scan addresses everywhere and each cluster's own never-scan addresses inside its own ranges.
// `skipped` is how many target addresses those lists take off, so `ipCount` and `skipped` add up to
// every target address once. `neverScanSkipped` is how many of them the setup's own never-scan list takes
// off, wherever the target is (the setup's or a cluster's): the number under the setup's Never scan box,
// which is 0 while that box holds nothing, whatever the clusters' own lists skip. `estimate` is how long `ipCount` takes, like "≈1 h 30 min", or '' with
// nothing to scan.
export interface MonitorTargets {
  entries: TargetEntry[]
  problems: TargetProblem[]
  excluded: { entries: TargetEntry[]; problems: TargetProblem[] }
  ipCount: number
  skipped: number
  neverScanSkipped: number
  estimate: string
}

type Lines = ReturnType<typeof parseTargets>

// A cluster of step 2 with its three lists read. The clusters here are step 2's own, as typed, and not
// the ones in force (clustersInForce): these ask what Start discovery and Save would do.
interface ClusterRead {
  cluster: Cluster
  ranges: Lines
  neverScan: Lines
  exclude: Lines
}

const readClusters = (s: NetworkAgentState): ClusterRead[] =>
  s.monitor.clusters.map((cluster) => ({
    cluster,
    ranges: parseTargets(cluster.targetsText),
    neverScan: parseTargets(cluster.neverScanText),
    exclude: parseTargets(cluster.excludeText),
  }))

// A cluster's two lists, as the scan reads them (scannedRuns cuts its Never scan down to its ranges).
const listsOf = ({ ranges, neverScan }: ClusterRead) => ({
  entries: ranges.entries, neverScan: neverScan.entries,
})

// How many addresses of the cluster's own ranges discovery would visit: the setup's never-scan list
// and the cluster's own both take addresses off.
const clusterIpCount = (read: ClusterRead, setupNever: TargetEntry[]): number =>
  sizeOfRuns(scannedRuns([], setupNever, [listsOf(read)]))

function targetsFrom(s: NetworkAgentState, reads: readonly ClusterRead[]): MonitorTargets {
  const { entries, problems } = parseTargets(s.monitor.targetsText)
  const excluded = parseTargets(s.monitor.neverScanText)
  const ipCount = sizeOfRuns(scannedRuns(entries, excluded.entries, reads.map(listsOf)))
  // Every target address counted without the never-scan lists, less the ones that are left.
  const targets = [...entries, ...reads.flatMap((read) => read.ranges.entries)]
  const skipped = sizeOfRuns(runsOf(targets)) - ipCount
  const neverScanSkipped = neverScanSkips(targets, excluded.entries)
  return {
    entries, problems, excluded, ipCount, skipped, neverScanSkipped, estimate: discoveryEstimate(ipCount),
  }
}

export function monitorTargets(s: NetworkAgentState): MonitorTargets {
  return targetsFrom(s, readClusters(s))
}

// What to tell the customer under a volume box that holds something wrong, or null when it holds a
// volume. An empty box is wrong too, but whether a Yes without a number holds discovery back is for
// startDiscoveryProblem to say.
export function volumeProblem(text: string): string | null {
  return parseVolume(text) === null ? 'Enter a whole number above 0.' : null
}

// The sentences startDiscoveryProblem gives. All but the second are exported, so the cluster screen
// says what step 2 says (clusterEdits.ts), and so are the three about a cluster, which name it.
export const NEED_TARGET = 'Add at least one IP range or address.'
const ALL_NEVER_SCAN = 'Every address you listed is on the never-scan list.'
export const FIX_LINES = 'Fix the lines marked in red.'
export const NEED_CREDENTIAL = 'Add at least one complete SNMP credential.'
export const NEED_FLOW_VOLUME = 'Enter the flow records you expect each second.'
export const NEED_SYSLOG_VOLUME = 'Enter the syslog messages you expect each second.'
export const clusterNoRanges = (name: string) => `Give ${name} its ranges, or remove it.`
export const clusterAllNeverScan = (name: string) =>
  `Every address you listed for ${name} is on the never-scan list.`
export const CLUSTERS_OVERLAP = "Clusters can't overlap. Fix the cluster marked in Clusters."
export const clusterNoCredential = (name: string) =>
  `Give ${name} a complete credential, or use the setup's.`

// Why Start discovery can't be pressed yet, worded for the customer, or null when it can. Only the
// first problem is returned, in the order the customer meets them: something to scan, then lines
// to correct in any box of the setup or of a cluster, then the clusters (a cluster with no ranges,
// clusters that overlap, a cluster with its own list and no complete credential in it), then a
// credential, then the vault or project a secret manager needs once a credential is kept in it
// (secretManagerProblem), then a Yes without its volume (flow first), and last the clusters keeping
// more than the setup expects. One complete credential is enough, so an unfinished one beside it does
// not hold this back. A No needs no volume, whatever its box still holds.
export function startDiscoveryProblem(s: NetworkAgentState): string | null {
  const reads = readClusters(s)
  const { entries, problems, excluded, ipCount } = targetsFrom(s, reads)
  // A range that can't be read is a mistake to fix, not a missing range, so it is not counted in
  // what follows, wherever it is typed.
  if (problems.length === 0 && reads.every(({ ranges }) => ranges.problems.length === 0)) {
    // A cluster whose ranges are all never-scanned, by its own list or the setup's, is named: it is
    // the one to fix, and the other ranges scanning does not make up for it.
    const bare = reads.find(
      (read) => read.ranges.entries.length > 0 && clusterIpCount(read, excluded.entries) === 0,
    )
    if (bare !== undefined) return clusterAllNeverScan(bare.cluster.name)
    // Nothing to scan. Either nothing is typed in any box of ranges, or the never-scan list takes off
    // every address that is, and the second case says so.
    if (ipCount === 0) {
      return entries.length === 0 && reads.every(({ ranges }) => ranges.entries.length === 0)
        ? NEED_TARGET
        : ALL_NEVER_SCAN
    }
  }
  const lists = reads.flatMap(({ ranges, neverScan, exclude }) => [ranges, neverScan, exclude])
  if (problems.length > 0 || excluded.problems.length > 0 || lists.some((l) => l.problems.length > 0)) {
    return FIX_LINES
  }
  const empty = reads.find(({ ranges }) => ranges.entries.length === 0)
  if (empty !== undefined) return clusterNoRanges(empty.cluster.name)
  if (clusterOverlaps(s.monitor.clusters).length > 0) return CLUSTERS_OVERLAP
  const uncredentialed = s.monitor.clusters.find(
    (c) => c.credentials === 'own' && !c.ownCredentials.some((o) => credentialProblem(o) === null),
  )
  if (uncredentialed !== undefined) return clusterNoCredential(uncredentialed.name)
  if (!s.monitor.credentials.some((c) => credentialProblem(c) === null)) return NEED_CREDENTIAL
  const secretProblem = secretManagerProblem(s)
  if (secretProblem !== null) return secretProblem
  const { flow, flowRate, syslog, syslogRate } = s.monitor
  if (flow && parseVolume(flowRate) === null) return NEED_FLOW_VOLUME
  if (syslog && parseVolume(syslogRate) === null) return NEED_SYSLOG_VOLUME
  return keptVolumeProblem(s)
}

// Why a live step 2 can't be applied while a credential in it is unfinished, or null when none is: "Finish or
// remove the unfinished SNMP credential." (credentials when there are several), counted over the setup's list
// and the own list of each cluster that uses one. Start discovery lets an unfinished credential stand beside a
// complete one, because it takes only the complete ones, so its words (NEED_CREDENTIAL, "Add at least one
// complete...") would be false here; but applying the change does the same dropping: it takes the unfinished
// credential out of the tried list, and the devices that answered to it no longer answer to any. A cluster's
// own list that the cluster isn't using is not in force, so it is not asked about.
export function unfinishedCredentialProblem(s: NetworkAgentState): string | null {
  const unfinished = (list: readonly SnmpCredential[]) => list.filter((c) => credentialProblem(c) !== null).length
  const count = unfinished(s.monitor.credentials) +
    s.monitor.clusters.reduce((n, c) => n + (c.credentials === 'own' ? unfinished(c.ownCredentials) : 0), 0)
  if (count === 0) return null
  return `Finish or remove the unfinished SNMP credential${count === 1 ? '' : 's'}.`
}
