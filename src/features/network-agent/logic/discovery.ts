import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import { FIRST_MACHINE } from '../data/sampleData'
import { eventDevices } from '../data/scheduled'
import type {
  Cluster, DiscoverySnapshot, DraftProgress, ExtraScan, ListenerAnswers, MonitorState,
  NetworkAgentState, SnapshotCluster,
} from '../types'
import { clustersInForce, credentialsInForce } from './clusters'
import { credentialProblem } from './credentials'
import type { SnmpCredential } from './credentials'
import { acceptsMatch, answersInForce, credentialMatch, matchKey } from './deviceCredentials'
import { buildInventory, ipFromNumber } from './inventory'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { extraFlowListenerOn, parseVolume, startDiscoveryProblem } from './monitor'
import { stepIndex } from './setup'
import { formatCount, inTargets, ipToNumber, parseTargets } from './targets'
import type { TargetEntry } from './targets'

// Step 3, "Discover": a simulated discovery of the Acme Retail network, about an hour and a half of
// work shown in half a minute. Only the progress is saved (see DiscoveryState in types.ts). Which
// devices have been found, and every number the screen shows, is worked out from the snapshot and
// the tick count by a function here, so the same ticks always give the same screen: there is no
// randomness and no clock. Every reducer is pure. When nothing would change it gives back the very
// state it was handed, so the store can skip the save.

// The design's sample, three /16 ranges (196,608 addresses), takes 60 ticks of the 500 ms ticker
// and is shown as 90 minutes. A scan of another size takes ticks and shows minutes in proportion,
// the ticks kept between 4 and 120 so a tiny scan still shows some progress and a huge one ends.
const SAMPLE_IPS = 196608
const SAMPLE_TICKS = 60
const SAMPLE_MINUTES = 90
const MIN_TICKS = 4
const MAX_TICKS = 120

// Devices that answer a ping but not SNMP: the sample has 542 more of them than the 10,214 that do.
const PING_ONLY_DEVICES = 542
// Step 4's rows show this where a device has no profile yet and one is being drafted for its model.
// Once the model is monitoring with its draft, they show the draft's name instead.
export const BUILDING_PROFILE = 'Building a profile automatically'

// How many ticks a scan of this many addresses takes.
export function discoveryTicksFor(ipCount: number): number {
  const ticks = Math.round((SAMPLE_TICKS * ipCount) / SAMPLE_IPS)
  return Math.min(MAX_TICKS, Math.max(MIN_TICKS, ticks))
}

// A target line the scan found no device behind: the line as typed, and what to tell the customer.
export interface SeparateNetwork {
  text: string
  message: string
}

// What a snapshot covers, worked out once and kept. The ranges are read once for the snapshot, not
// on every tick. The cache is keyed by all the scan depends on (scopeKey): the snapshot's two texts, its
// clusters' ranges and never-scan lists and the lists of credentials they try, and the matches the
// snapshot kept for its credentials. It holds the last one used: a discovery runs over one snapshot at
// a time. Devices are found in order, so what has been found at any tick is the first so many of `devices`.
interface Scope {
  /** How many addresses the scan visits: every target once, less the never-scan addresses. */
  ipCount: number
  /** How many ticks the scan takes. */
  totalTicks: number
  /** The inventory devices the scan visits (scopeRuns) that answer to a credential, in inventory order. */
  devices: ReadonlyArray<Readonly<Device>>
  /** `unrecognizedIn[n]` is how many of the first n devices are of a model with no profile. */
  unrecognizedIn: Uint32Array
  /**
   * The different models with no profile that the devices are of, each once. Their number is how many
   * device models the banner counts, and their drafts are what it waits for.
   */
  newModels: ReadonlyArray<DraftModelId>
  /** The targets that hold no device, in the order they were typed. */
  separateNetworks: SeparateNetwork[]
}

// The address of each inventory device as a number, in inventory order. The inventory never
// changes, so this is worked out once.
let inventoryAddresses: number[] | null = null

function addressesOfInventory(): number[] {
  if (inventoryAddresses === null) {
    inventoryAddresses = buildInventory().map((device) => ipToNumber(device.ip) ?? -1)
  }
  return inventoryAddresses
}

const separateNetworkMessage = (text: string): string =>
  `${text} didn't answer from ${FIRST_MACHINE.name}. It looks like a separate network. ` +
  'Install an agent inside it.'

// The targets that hold no device of the inventory: nothing in them answers from the agent's
// machine, so they look like a separate network that needs an agent of its own. A line that none of
// `scanned` holds is not scanned (the never-scan lists take it off whole), so it can't be one. A line
// typed twice is told once.
function separateNetworksIn(targets: TargetEntry[], scanned: readonly Run[]): SeparateNetwork[] {
  const addresses = addressesOfInventory()
  const networks: SeparateNetwork[] = []
  for (const entry of targets) {
    const hasDevice = addresses.some((address) => address >= entry.start && address <= entry.end)
    if (hasDevice || intersectRuns([[entry.start, entry.end]], scanned).length === 0) continue
    if (networks.some((network) => network.text === entry.text)) continue
    networks.push({ text: entry.text, message: separateNetworkMessage(entry.text) })
  }
  return networks
}

// The parts of a scope that follow from its devices alone: the devices, how many of the first n are of a
// model with no profile, and which models those are. They are worked out again for the devices that are
// left when a scan of added ranges holds some back.
type DevicesPart = Pick<Scope, 'devices' | 'unrecognizedIn' | 'newModels'>

function devicesPart(devices: ReadonlyArray<Readonly<Device>>): DevicesPart {
  const unrecognizedIn = new Uint32Array(devices.length + 1)
  devices.forEach((device, i) => {
    unrecognizedIn[i + 1] = unrecognizedIn[i] + (device.draftModelId === null ? 0 : 1)
  })
  const models = new Set(devices.map((device) => device.draftModelId).filter((id) => id !== null))
  return { devices, unrecognizedIn, newModels: [...models] }
}

// A cluster of a snapshot with its ranges and its own never-scan list as step 2 reads them.
interface ClusterRanges {
  cluster: SnapshotCluster
  entries: TargetEntry[]
  neverScan: TargetEntry[]
}

function clustersOf({ clusters }: DiscoverySnapshot): ClusterRanges[] {
  return (clusters ?? []).map((cluster) => ({
    cluster,
    entries: parseTargets(cluster.targetsText).entries,
    neverScan: parseTargets(cluster.neverScanText).entries,
  }))
}

// Whether the device is tried with a credential that it accepts: the setup's list, or the cluster's own
// when its address is in a cluster that has one, by the matches the snapshot kept. A snapshot that kept
// none (a save made before they were kept) says nothing about credentials, so every device is found.
function answersToCredential(
  device: Readonly<Device>, address: number, snapshot: DiscoverySnapshot, clusters: readonly ClusterRanges[],
): boolean {
  const { credentialMatches } = snapshot
  if (credentialMatches === undefined) return true
  const own = clusters.find(({ entries }) => inTargets(entries, address))?.cluster
  const ids = own?.credentialIds ?? snapshot.credentialIds
  const owner = own?.credentialIds ? own.id : null
  return ids.some((id) => acceptsMatch(device, credentialMatches[matchKey(owner, id)] ?? ''))
}

function buildScope(snapshot: DiscoverySnapshot): Scope {
  const clusters = clustersOf(snapshot)
  const targets = parseTargets(snapshot.targetsText).entries
  const scanned = scannedRuns(targets, parseTargets(snapshot.neverScanText).entries, clusters)
  const addresses = addressesOfInventory()
  const devices = buildInventory().filter(
    (device, i) =>
      inRuns(scanned, addresses[i]) && answersToCredential(device, addresses[i], snapshot, clusters),
  )
  const ipCount = sizeOfRuns(scanned)
  return {
    ipCount,
    totalTicks: discoveryTicksFor(ipCount),
    ...devicesPart(devices),
    // The callout looks at the lines of the main list and of the clusters.
    separateNetworks: separateNetworksIn(
      [...targets, ...clusters.flatMap(({ entries }) => entries)], scanned,
    ),
  }
}

// Everything buildScope reads of a snapshot, as one text: the texts, the clusters' ranges and never-scan
// lists, the lists of credentials, and the matches. Two snapshots with the same key have the same scope.
function scopeKey(snapshot: DiscoverySnapshot): string {
  const { targetsText, neverScanText, credentialIds, credentialMatches, clusters } = snapshot
  return JSON.stringify([
    targetsText, neverScanText, credentialIds, credentialMatches ?? null,
    clusters?.map(
      ({ id, targetsText: ranges, neverScanText: skipped, credentialIds: own }) => [id, ranges, skipped, own],
    ) ?? null,
  ])
}

let cached: { snapshot: DiscoverySnapshot; key: string; scope: Scope } | null = null

function scopeOf(snapshot: DiscoverySnapshot): Scope {
  if (cached !== null && cached.snapshot === snapshot) return cached.scope
  const key = scopeKey(snapshot)
  if (cached !== null && cached.key === key) {
    cached = { ...cached, snapshot }
    return cached.scope
  }
  const scope = buildScope(snapshot)
  cached = { snapshot, key, scope }
  return scope
}

// The credential lists a snapshot tries, as one text: the setup's ids in the order they are tried, and
// each cluster's id with the ids of its own list, null while it tries the setup's.
type ClusterLists = ReadonlyArray<readonly [id: string, own: readonly string[] | null]>

const listsKey = (setup: readonly string[], clusters: ClusterLists): string =>
  JSON.stringify([setup, clusters])

const completeIds = (list: readonly SnmpCredential[]): string[] =>
  list.filter((c) => credentialProblem(c) === null).map((c) => c.id)

// The lists the snapshot tried, and the same lists as they stand in force (step 2's own, less what it has
// dropped since: credentialsInForce and clustersInForce). They are the same text until something is removed.
const listsOfSnapshot = (snapshot: DiscoverySnapshot): string =>
  listsKey(snapshot.credentialIds, (snapshot.clusters ?? []).map((c) => [c.id, c.credentialIds] as const))

const listsInForce = oncePerState((s): string => listsKey(
  completeIds(credentialsInForce(s)),
  clustersInForce(s).map(
    (c) => [c.id, c.credentials === 'own' ? completeIds(c.ownCredentials) : null] as const,
  ),
))

let inForceCached: { scope: Scope; key: string; result: Scope } | null = null

// The scope once the first discovery is done, with the devices that no longer answer to any credential in
// force taken out: a device is kept only when a credential the snapshot lists for it, looked up by id in
// step 2 as it stands, is one it accepts (answersInForce, which asks the matches the snapshot kept, so a
// credential edited in place moves nothing). So a credential, a cluster or a cluster's own credential
// removed from step 2 stops finding its devices at once, as it stops answering to them (answeredTo),
// and one added, or moved in the list, waits for Save, because the snapshot's list is what is in force.
// Before the first discovery is done step 2 changes nothing here, a snapshot that kept no matches says
// nothing about credentials, and with nothing removed the scope comes back as it is.
function scopeInForce(scope: Scope, snapshot: DiscoverySnapshot, s: NetworkAgentState): Scope {
  if (s.discovery.status !== 'done' || snapshot.credentialMatches === undefined) return scope
  const key = listsInForce(s)
  if (key === listsOfSnapshot(snapshot)) return scope
  if (inForceCached !== null && inForceCached.scope === scope && inForceCached.key === key) {
    return inForceCached.result
  }
  const result = { ...scope, ...devicesPart(scope.devices.filter((device) => answersInForce(device, s))) }
  inForceCached = { scope, key, result }
  return result
}

// How many ticks the discovery over this snapshot takes.
export function snapshotTicks(snapshot: DiscoverySnapshot): number {
  return scopeOf(snapshot).totalTicks
}

// The devices the discovery over this snapshot finds once it is done, in the order it finds them: the
// inventory devices inside its ranges and outside its never-scan list. They are fixed from the moment
// the discovery starts, where foundDevices lists only the first so many of them as it goes, and they
// hold none of the devices of a scheduled discovery that the customer added.
export function snapshotDevices(snapshot: DiscoverySnapshot): ReadonlyArray<Readonly<Device>> {
  return scopeOf(snapshot).devices
}

// Whether two lists of credential ids are the same ids in the same order. Null is a cluster that tries
// the setup's credentials, and is the same only as null.
function sameIds(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b
  return a.length === b.length && a.every((id, i) => id === b[i])
}

// Whether two snapshots keep the same clusters, by id, each `same` as its counterpart: a cluster added
// or removed is a difference, and the order of the list is not one. A snapshot made before clusters
// were kept has none to compare, and that counts as the same.
function sameClusters(
  a: DiscoverySnapshot,
  b: DiscoverySnapshot,
  same: (x: SnapshotCluster, y: SnapshotCluster) => boolean,
): boolean {
  if (a.clusters === undefined || b.clusters === undefined) return true
  const others = b.clusters
  return a.clusters.length === others.length && a.clusters.every((x) => {
    const y = others.find(({ id }) => id === x.id)
    return y !== undefined && same(x, y)
  })
}

// Whether two snapshots try the same credentials: the setup's and each cluster's own list, by id and in
// order. A credential edited in place is the same here, and only the fingerprint tells it.
function sameCredentialLists(a: DiscoverySnapshot, b: DiscoverySnapshot): boolean {
  return sameIds(a.credentialIds, b.credentialIds) &&
    sameClusters(a, b, (x, y) => sameIds(x.credentialIds, y.credentialIds))
}

// What a cluster scans, as step 2 reads it: its ranges and its own Never scan list, each the same lines
// whatever their order.
const sameClusterScan = (x: SnapshotCluster, y: SnapshotCluster): boolean =>
  sameLines(x.targetsText, y.targetsText) && sameLines(x.neverScanText, y.neverScanText)

// Whether two snapshots scan the same network the same way: the same ranges, the same never-scan
// list and the same credentials in the same order, and the same clusters, each with the same ranges, the
// same never-scan list of its own and the same list of credentials. The ranges and the never-scan lists
// are compared as the lines step 2 reads (sameLines), as step 2 compares them once the first discovery is
// done: in another order, with a line typed twice, or with blank lines or spaces, they are the same. The
// flow and syslog answers, a cluster's own too, and a cluster's IP exclusions are left out, because they
// scan nothing: listeners take in what devices send.
function sameScan(a: DiscoverySnapshot, b: DiscoverySnapshot): boolean {
  return (
    sameLines(a.targetsText, b.targetsText) &&
    sameLines(a.neverScanText, b.neverScanText) &&
    sameCredentialLists(a, b) &&
    sameClusters(a, b, sameClusterScan)
  )
}

// A short text that changes whenever the text it is given does: 32 bits of FNV-1a as hexadecimal digits.
function fingerprintOf(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(16)
}

// What tells one credential from another, field by field in a fixed order, so that the same credential
// built again with its keys in another order is the same.
function credentialParts(c: SnmpCredential): string[] {
  if (c.version === 'v2c') return [c.version, c.id, c.community]
  return [c.version, c.id, c.user, c.authProtocol, c.authPassphrase, c.privProtocol, c.privPassphrase]
}

// The complete credentials a cluster tries of its own: none for a cluster on the setup's list.
const completeOwn = (c: Cluster): SnmpCredential[] =>
  c.credentials === 'own' ? c.ownCredentials.filter((own) => credentialProblem(own) === null) : []

// A cluster as the snapshot keeps it: its number and answers as typed, and for its credentials null
// while it tries the setup's, else only the ids of its own complete ones in the order they are tried.
function snapshotCluster(c: Cluster): SnapshotCluster {
  const { id, seq, targetsText, neverScanText, excludeText, flow, flowRate, syslog, syslogRate } = c
  return {
    id, seq, targetsText, neverScanText, excludeText,
    credentialIds: c.credentials === 'own' ? completeOwn(c).map((own) => own.id) : null,
    flow, flowRate, syslog, syslogRate,
  }
}

// The fingerprint of the credentials step 2 tries: the setup's complete ones, then, for each cluster
// with a list of its own, its id and its own complete ones, so one edited in place anywhere changes it.
// A setup whose clusters all try the setup's list has the fingerprint it had before clusters.
function credentialsFingerprintOf(complete: readonly SnmpCredential[], clusters: readonly Cluster[]): string {
  const setup = complete.map(credentialParts)
  const own = clusters
    .filter((c) => c.credentials === 'own')
    .map((c) => [c.id, completeOwn(c).map(credentialParts)])
  return fingerprintOf(JSON.stringify(own.length === 0 ? setup : [setup, own]))
}

// Which of the sample's credentials each complete credential is, for the snapshot's `credentialMatches`.
function credentialMatchesOf(
  complete: readonly SnmpCredential[], clusters: readonly Cluster[],
): Record<string, string> {
  const matches: Record<string, string> = {}
  for (const c of complete) matches[matchKey(null, c.id)] = credentialMatch(c)
  for (const cluster of clusters) {
    for (const c of completeOwn(cluster)) matches[matchKey(cluster.id, c.id)] = credentialMatch(c)
  }
  return matches
}

// Step 2 as a snapshot: the ranges and the never-scan list as typed, the ids of the complete
// credentials in the order they are tried, and the flow and syslog answers. It also keeps a fingerprint
// of those credentials, which changes when one is edited in place, whether the extra flow listener is
// on, the two expected volumes as typed, and each cluster's answers (snapshotCluster, which keeps only
// the ids of a cluster's own complete credentials, whose own complete credentials the fingerprint
// covers as well as the setup's). The secrets are kept nowhere: what the credentials found is kept
// as the match each one is (credentialMatches, types.ts), which is what the devices found and each
// device's answer come from. It is what a discovery runs over (startDiscovery), and what saving step 2
// after the first discovery takes as the one in force (applyLiveMonitor). From then on, the difference
// between it and the snapshot in force is what step 2's button would save (liveSaveLine in history.ts
// words it once live).
export function snapshotOfStep2(s: NetworkAgentState): DiscoverySnapshot {
  const { targetsText, neverScanText, credentials, flow, syslog, flowRate, syslogRate, clusters } = s.monitor
  const complete = credentials.filter((c) => credentialProblem(c) === null)
  return {
    targetsText,
    neverScanText,
    credentialIds: complete.map((c) => c.id),
    flow,
    syslog,
    credentialsFingerprint: credentialsFingerprintOf(complete, clusters),
    extraFlowListener: extraFlowListenerOn(s.monitor),
    flowRate,
    syslogRate,
    clusters: clusters.map(snapshotCluster),
    credentialMatches: credentialMatchesOf(complete, clusters),
  }
}

// "Start discovery": takes a snapshot of step 2 and starts the clock. It does nothing while
// startDiscoveryProblem has something to say, so the snapshot always has a range to scan and a
// complete credential. Only the complete credentials go in the snapshot, by id and in list order,
// the order they are tried in. Step 2 offers it until the first discovery is done, so pressing it
// again is the customer coming back to the step while it runs. If step 2 is as it was (the same lines
// in another order, or with blank lines or spaces, are as it was), a discovery that is under way or
// done is left alone. If only the flow or syslog answer changed, or the extra flow listener, or an
// expected volume, or a credential was edited in place, or a cluster's IP exclusions or flow and syslog
// answers, the discovery goes on as it was and the snapshot takes the new answers, because they scan
// nothing and the same credentials are tried. If the ranges, the never-scan list (a cluster's included)
// or the credentials listed changed, a new discovery starts from the new snapshot, and a setup that had
// moved past Discover goes back to it, so that what follows reviews this discovery's results. The
// drafts are not touched: profiles already built stay built.
// Once the first discovery is done, before go live as after, step 2's button saves it with
// applyLiveMonitor instead, which never starts a new discovery, so what was found stays found.
export function startDiscovery(s: NetworkAgentState): NetworkAgentState {
  if (startDiscoveryProblem(s) !== null) return s
  const snapshot = snapshotOfStep2(s)
  const current = s.discovery.snapshot
  const fresh: NetworkAgentState = {
    ...s,
    discovery: { status: 'running', ticks: 0, snapshot, extraScan: null },
  }
  if (s.discovery.status === 'idle' || current === null) return fresh
  if (sameScan(current, snapshot)) return takeUnscanned(s, current, snapshot)
  const pastDiscover = s.status === 'setup' && stepIndex(s.currentStep) > stepIndex('discover')
  return pastDiscover ? { ...fresh, currentStep: 'discover' } : fresh
}

// The clusters of `kept` with the answers that scan nothing taken from the cluster of the same id in
// `now`: its IP exclusions and its flow and syslog answers with their volumes. A cluster that only one of
// them has is left as it is, and so are a cluster's ranges, Never scan and credentials. If `kept` has the
// answers already, the same list comes back.
function takeClusterAnswers(
  kept: SnapshotCluster[] | undefined, now: SnapshotCluster[] | undefined,
): SnapshotCluster[] | undefined {
  if (kept === undefined || now === undefined) return kept
  const taken = kept.map((cluster) => {
    const answers = now.find(({ id }) => id === cluster.id)
    if (answers === undefined) return cluster
    const { excludeText, flow, flowRate, syslog, syslogRate } = answers
    const same = cluster.excludeText === excludeText && cluster.flow === flow &&
      cluster.flowRate === flowRate && cluster.syslog === syslog && cluster.syslogRate === syslogRate
    return same ? cluster : { ...cluster, excludeText, flow, flowRate, syslog, syslogRate }
  })
  return taken.every((cluster, i) => cluster === kept[i]) ? kept : taken
}

// The state with the answers that scan nothing taken from `snapshot`, step 2 as it is now, into
// `current`, the snapshot in force: the flow and syslog answers, the extra flow listener, the
// fingerprint of the credentials, with the matches they have (they change together, so a credential
// edited in place is taken whole) and the expected volumes as typed, and each cluster's IP exclusions,
// flow and syslog answers and volumes (takeClusterAnswers). What `snapshot` scans is not read:
// Start discovery and takeUnscannedAnswers call this only when it scans what `current` does (sameScan),
// and takeAnswersInForce whatever it scans. If `current` has them already, the same state comes back.
function takeUnscanned(
  s: NetworkAgentState,
  current: DiscoverySnapshot,
  snapshot: DiscoverySnapshot,
): NetworkAgentState {
  const {
    flow, syslog, credentialsFingerprint, credentialMatches, extraFlowListener, flowRate, syslogRate,
  } = snapshot
  const clusters = takeClusterAnswers(current.clusters, snapshot.clusters)
  const same =
    current.flow === flow &&
    current.syslog === syslog &&
    current.credentialsFingerprint === credentialsFingerprint &&
    current.extraFlowListener === extraFlowListener &&
    current.flowRate === flowRate &&
    current.syslogRate === syslogRate &&
    clusters === current.clusters
  if (same) return s
  const edited = current.credentialsFingerprint !== credentialsFingerprint
  const taken = {
    ...current, flow, syslog, credentialsFingerprint, extraFlowListener, flowRate, syslogRate,
    ...(clusters === current.clusters ? {} : { clusters }),
    ...(edited ? { credentialMatches } : {}),
  }
  return { ...s, discovery: { ...s.discovery, snapshot: taken } }
}

// What pressing Start discovery again would do for a step 2 that scans what the snapshot does, and
// nothing else: the snapshot takes step 2's flow and syslog answers, extra flow listener, expected
// volumes, credentials fingerprint and each cluster's IP exclusions and flow and syslog answers
// (takeUnscanned). Start monitoring does it first (golive.ts). The setup's stepper reaches step 6 from
// a step 2 that was edited without a press of its button, so without this the collectors would start on
// the answers the customer had changed since, with the new ones waiting to be saved. The same state
// comes back with no snapshot, for a step 2 that can't start a discovery, and for one that scans
// something else (a cluster's Never scan included). Step 6's start does not use it (takeAnswersInForce
// below).
export function takeUnscannedAnswers(s: NetworkAgentState): NetworkAgentState {
  const current = s.discovery.snapshot
  if (current === null || startDiscoveryProblem(s) !== null) return s
  const snapshot = snapshotOfStep2(s)
  return sameScan(current, snapshot) ? takeUnscanned(s, current, snapshot) : s
}

// What Start monitoring in step 6 takes into the snapshot (startRoles): the answers in force, the ones
// the plan on the screen is sized by (listenersInForce, expectedVolumes), and not step 2's draft. From
// the first discovery done on, the snapshot is what is in force (savedMonitor), and the start asks for
// a discovery that is done (canStartRoles), so at the press there is nothing to take, a credential
// edited in place included (savedMonitor lays it over the snapshot's), and the same state comes back:
// an edit waiting in step 2 is neither started by the press nor used up by it. Before that
// (savedMonitor is null: while the first discovery runs) the answers in force are step 2's own, so a
// listener, the extra flow listener, a volume or a credential edited in place since Start discovery is
// taken whatever else step 2 holds, a range added since or a step 2 that can't start a discovery
// included, because the plan never counted the ranges and does count these. What is scanned stays as
// the snapshot has it, so a range added waits for step 2's own button. The credentials fingerprint goes
// with the credentials the snapshot lists, the setup's and each cluster's own: it is taken only while
// step 2 lists the same ones, or a credential added since would leave a fingerprint no step 2 matches
// again. The same state comes back with no snapshot.
export function takeAnswersInForce(s: NetworkAgentState): NetworkAgentState {
  const current = s.discovery.snapshot
  if (current === null || savedMonitor(s) !== null) return s
  const inForce = snapshotOfStep2(s)
  const sameCredentials = sameCredentialLists(current, inForce)
  const { credentialsFingerprint, credentialMatches } = sameCredentials ? inForce : current
  return takeUnscanned(s, current, { ...inForce, credentialsFingerprint, credentialMatches })
}

// One tick of a discovery that is running: it is done on the tick that makes the last one it needs.
export function advanceDiscovery(s: NetworkAgentState): NetworkAgentState {
  const { status, ticks, snapshot } = s.discovery
  if (status !== 'running' || snapshot === null) return s
  const total = scopeOf(snapshot).totalTicks
  const next = ticks + 1
  if (next >= total) return { ...s, discovery: { ...s.discovery, status: 'done', ticks: total } }
  return { ...s, discovery: { ...s.discovery, ticks: next } }
}

// The presenter's "skip discovery to the end": a running discovery is done at once, with the
// ticks it would have made. Anything else comes back unchanged.
export function skipDiscovery(s: NetworkAgentState): NetworkAgentState {
  const { status, snapshot } = s.discovery
  if (status !== 'running' || snapshot === null) return s
  const ticks = scopeOf(snapshot).totalTicks
  return { ...s, discovery: { ...s.discovery, status: 'done', ticks } }
}

// Everything the Discover screen shows. `fraction` runs from 0 to 1, `timeLeft` is a line like
// "About 1 h 12 min left" ("" before discovery starts), and `summary` is the line for the banner once
// discovery is done ("" until then; it says the profiles are still being drafted until the drafts of
// the device models are monitoring, see summaryLine). Nothing arrives from flow or syslog before go
// live, so the screen counts no senders. Before discovery starts every number is 0 and every text and
// list is empty.
export interface DiscoveryView {
  fraction: number
  timeLeft: string
  ipCount: number
  ipsScanned: number
  responding: number
  snmpReachable: number
  identified: number
  found: number
  separateNetworks: SeparateNetwork[]
  summary: string
}

function emptyView(): DiscoveryView {
  return {
    fraction: 0,
    timeLeft: '',
    ipCount: 0,
    ipsScanned: 0,
    responding: 0,
    snmpReachable: 0,
    identified: 0,
    found: 0,
    separateNetworks: [],
    summary: '',
  }
}

const PROFILE_NAMES = new Map(STANDARD_PROFILES.map((profile) => [profile.id, profile.name]))
const DRAFT_NAMES = new Map(DRAFT_MODELS.map((model) => [model.id, model.draftName]))
const STANDARD_NAMES = new Map(
  DRAFT_MODELS.map((model) => [model.id, `${model.vendor} ${model.model}`]),
)

// What a model is called: its vendor and model, "RUCKUS ICX 8200-48PF". This is the one place the name
// is made, and it is the name of the model's profile once its pull request has merged and the profile
// is a standard one, and the heading of the model's card on step 5. The name of the draft is this and
// " (draft)" (a test keeps the models' data to that). A model that is not in DRAFT_MODELS has none, "".
// It is kept here, beside profileNameOf which needs it, because drafts.ts imports this file and so
// this file cannot import drafts.ts.
export function standardNameOf(modelId: DraftModelId): string {
  return STANDARD_NAMES.get(modelId) ?? ''
}

// A model's pull request has merged only once the model is monitoring, which is when the pull request
// is open. A merged flag saved at an earlier stage is not a merge, and every reader ignores it too.
// It is kept here, beside standardNameOf, as this file cannot import drafts.ts, which exports it too.
export function isMerged(progress: DraftProgress): boolean {
  return progress.stage === 'monitoring' && progress.merged
}

// The profile a device is listed with. A device of a model with no profile shows "Building a profile
// automatically" until the model is monitoring with its draft, and the draft's name from then on,
// "(draft)" included until the draft's pull request merges and the profile is a standard one.
export function profileNameOf(device: Readonly<Device>, drafts: NetworkAgentState['drafts']): string {
  if (device.profileId !== null) return PROFILE_NAMES.get(device.profileId) ?? device.profileId
  const model = device.draftModelId
  if (model === null || drafts[model].stage !== 'monitoring') return BUILDING_PROFILE
  if (isMerged(drafts[model])) return standardNameOf(model)
  return DRAFT_NAMES.get(model) ?? BUILDING_PROFILE
}

// Whether the draft of every one of these models is monitoring, which is when its profile is drafted.
const draftsMonitoring = (
  models: ReadonlyArray<DraftModelId>,
  drafts: NetworkAgentState['drafts'],
): boolean => models.every((id) => drafts[id].stage === 'monitoring')

// The banner line for a discovery that is done: how many devices were found, and how many device models
// with no profile got one drafted for them. A scan that met none leaves that part out. The profiles are
// still being drafted when the scan ends, so the line says the models are getting them until the draft
// of every model in the scan is monitoring. A model outside the scan is not waited for.
function summaryLine(
  found: number,
  newModels: ReadonlyArray<DraftModelId>,
  drafts: NetworkAgentState['drafts'],
): string {
  const devices = `Discovery finished: ${formatCount(found)} ${found === 1 ? 'device' : 'devices'} found`
  const models = newModels.length
  if (models === 0) return devices
  const built = draftsMonitoring(newModels, drafts)
  if (models === 1) {
    const result = built ? 'got a profile' : 'is getting a profile'
    return `${devices}. 1 device model ${result} drafted automatically`
  }
  const results = built ? 'got profiles' : 'are getting profiles'
  return `${devices}. ${models} device models ${results} drafted automatically`
}

// Minutes as the screen writes them: "45 min", "1 h" or "1 h 12 min".
function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

// The line for the time left. The scan is shown as lasting SAMPLE_MINUTES for the sample's size and
// in proportion for another, at least a minute, which is the least the step 2 estimate shows too.
// The ticks used up take their share of it.
function timeLeftText(done: boolean, made: number, scope: Scope): string {
  if (done) return 'Finished'
  const shown = Math.max(1, (scope.ipCount * SAMPLE_MINUTES) / SAMPLE_IPS)
  const left = (shown * (scope.totalTicks - made)) / scope.totalTicks
  return left < 1 ? 'Less than a minute left' : `About ${duration(Math.round(left))} left`
}

// How far along a discovery is. Devices are found in inventory order at an even rate, so after
// `made` of `total` ticks the first `made / total` of the devices in scope are found. A discovery
// that is done has made them all. Whole numbers throughout: a count multiplies before it divides,
// which is exact for numbers this small, where a fraction multiplied back up could land just under
// a whole number. Null before discovery starts. While a scan of added ranges is under way, the scope
// here is without what that scan has not found out yet (withoutHeldBack): its devices, its addresses and
// the separate networks among its ranges. So what is found, and every number and callout worked out from
// it, is the same for every reader.
interface Progress {
  scope: Scope
  done: boolean
  made: number
  found: number
}

function progressOf(s: NetworkAgentState): Progress | null {
  const { status, ticks, snapshot } = s.discovery
  if (status === 'idle' || snapshot === null) return null
  const scope = withoutHeldBack(scopeInForce(scopeOf(snapshot), snapshot, s), snapshot, s.discovery.extraScan)
  const done = status === 'done'
  const made = done ? scope.totalTicks : Math.min(ticks, scope.totalTicks)
  const found = Math.floor((made * scope.devices.length) / scope.totalTicks)
  return { scope, done, made, found }
}

// The devices found so far. These are the first so many of the inventory devices in scope, in
// inventory order, which is the order a discovery finds them in, and then the devices of the scheduled
// discovery that the customer has decided about, in the order of the data: those added, and those
// ignored, which are excluded by the customer (see ignoreScheduled in scheduled.ts), found but not
// monitored, and step 4 lists them as "Excluded by you". The event's devices are not in the inventory,
// so none is listed twice, and they are there whatever the progress of the discovery, so one started
// again does not lose them. A device the scheduled discovery found and nobody has decided about yet is
// only in the review list and is not here. No device in the list is outside the snapshot's targets.
// The devices inside the ranges of a scan of added ranges that is still under way are not here yet,
// because that scan has not found them (see "Live editing of step 2" below).
export function foundDevices(s: NetworkAgentState): ReadonlyArray<Readonly<Device>> {
  const progress = progressOf(s)
  const fromDiscovery = progress === null ? [] : progress.scope.devices.slice(0, progress.found)
  const decided = eventDevices(s).filter(({ id }) => s.scheduled.decisions[id] !== undefined)
  return decided.length === 0 ? fromDiscovery : [...fromDiscovery, ...decided]
}

// Everything the Discover screen shows for this state, worked out from the snapshot and the tick,
// so the screen holds no logic. It reads the discovery slice, and the drafts slice for the names of
// profiles and for when the banner can say they are built. While the first discovery runs, editing
// step 2 changes nothing here until Start discovery is pressed. Once it is done, saving step 2
// (applyLiveMonitor) takes a new snapshot, and everything here follows it, and a scan of added ranges
// that is still under way is not counted yet: the numbers are those of the devices found, the same as
// foundDevices lists, over the addresses the first discovery scanned, and the ranges called out are the
// first discovery's. Once that scan has ended, its addresses count, a range of it that nothing answers in
// is called out, and its devices count.
export function discoveryView(s: NetworkAgentState): DiscoveryView {
  const progress = progressOf(s)
  if (progress === null) return emptyView()
  const { scope, done, made, found } = progress
  const total = scope.totalTicks
  const unrecognized = scope.unrecognizedIn[found]
  return {
    fraction: made / total,
    timeLeft: timeLeftText(done, made, scope),
    ipCount: scope.ipCount,
    ipsScanned: Math.floor((made * scope.ipCount) / total),
    responding: found + Math.round((PING_ONLY_DEVICES * found) / buildInventory().length),
    snmpReachable: found,
    identified: found - unrecognized,
    found,
    // A target that nothing answers in is called out once a quarter of the scan is done. One in the ranges
    // of a scan of added ranges that is still under way is not in the scope yet (withoutHeldBack).
    separateNetworks: made * 4 >= total ? [...scope.separateNetworks] : [],
    summary: done ? summaryLine(found, scope.newModels, s.drafts) : '',
  }
}

// Live editing of step 2: changing what to monitor once the first discovery is done, whether monitoring
// has started or not (going back to step 2 after discovery). The first discovery can't be started again
// for this, because nothing is found while it runs: steps 4 to 6 would lose what they review, and once
// live a plan with no devices has no collectors, so every collector would stop. So the discovery stays
// done, and saving takes the new step 2 as the snapshot in force, with the ticks that snapshot needs.
// What it no longer scans is no longer found at once, and the plan re-sizes without it. What it newly
// scans, a range or address that was added or an entry taken off the never-scan list, is scanned by
// itself for EXTRA_SCAN_TICKS ticks, and its devices join those found when that ends. Everything found
// before stays found, so no collector that polls the same devices stops. A cluster's lists go the same
// way: its ranges are scanned like the main list's, its own Never scan list takes off only addresses of
// its own ranges (scopeRuns), so an entry taken off it is scanned and one added is saved. A cluster's IP
// exclusions, flow and syslog scan nothing: they are changes to save, taken in with the other answers. Before the first discovery is
// done, step 2 is still taken by Start discovery (startDiscovery).

// How long the scan of added ranges takes: 6 ticks of 500 ms, which is 3 s, about as long as a
// collector takes to start.
export const EXTRA_SCAN_TICKS = 6

// What saving step 2 would do now. `none`: nothing, because step 2 says what is in force already, or
// step 2 can't be saved (startDiscoveryProblem has something to say), or the first discovery is not done.
// `save`: the changes apply at once. `discover`: they add something to scan, which is scanned.
export type LiveMonitorAction = 'none' | 'save' | 'discover'

// The first and last address of a stretch of addresses, both included.
type Run = readonly [first: number, last: number]

// Runs of addresses in order, where runs that overlap or touch make one.
function joinRuns(runs: readonly Run[]): Run[] {
  const sorted = runs.map(([first, last]): [number, number] => [first, last]).sort((a, b) => a[0] - b[0])
  const joined: Array<[number, number]> = []
  for (const [start, end] of sorted) {
    const last = joined[joined.length - 1]
    if (last !== undefined && start <= last[1] + 1) last[1] = Math.max(last[1], end)
    else joined.push([start, end])
  }
  return joined
}

// The lines as runs of addresses in order, where lines that overlap or touch make one run.
function runsOf(entries: readonly TargetEntry[]): Run[] {
  return joinRuns(entries.map(({ start, end }): Run => [start, end]))
}

// The addresses of `from` that none of `taken` holds. Both are runs in order, none touching another,
// and so is what comes back.
function minusRuns(from: readonly Run[], taken: readonly Run[]): Run[] {
  const left: Run[] = []
  for (const [first, last] of from) {
    let next = first
    for (const [start, end] of taken) {
      if (end < next) continue
      if (start > last) break
      if (start > next) left.push([next, start - 1])
      next = end + 1
      if (next > last) break
    }
    if (next <= last) left.push([next, last])
  }
  return left
}

// The addresses that both hold.
const intersectRuns = (a: readonly Run[], b: readonly Run[]): Run[] => minusRuns(a, minusRuns(a, b))

// Whether an address, as a number, is in one of the runs.
const inRuns = (runs: readonly Run[], address: number): boolean =>
  runs.some(([first, last]) => address >= first && address <= last)

// The ranges of a snapshot's clusters, as step 2 reads them.
const clusterEntries = (clusters: readonly SnapshotCluster[] | undefined): TargetEntry[] =>
  (clusters ?? []).flatMap((c) => parseTargets(c.targetsText).entries)

// The addresses scanned, from the lines of the main list, the setup's never-scan list and the clusters:
// the main list's ranges less the clusters' ranges (an address of a cluster belongs to the cluster, inside
// a range of the main list or not), the clusters' ranges each less its own never-scan list, and all of
// them less the setup's never-scan list. So a cluster's never-scan list takes off only addresses of its
// own ranges, wherever the main list reaches (minusRuns leaves an entry outside them with nothing to
// take), while the setup's takes off an address wherever it is. An address that two clusters hold, which
// step 2 is to refuse, belongs to the first in the list.
function scannedRuns(
  main: readonly TargetEntry[], neverScan: readonly TargetEntry[], clusters: readonly ClusterRanges[],
): Run[] {
  let held: Run[] = []
  const own = clusters.flatMap((c) => {
    const ranges = runsOf(c.entries)
    const mine = minusRuns(ranges, held)
    held = joinRuns([...held, ...ranges])
    return minusRuns(mine, runsOf(c.neverScan))
  })
  return minusRuns(joinRuns([...minusRuns(runsOf(main), held), ...own]), runsOf(neverScan))
}

// The addresses a snapshot scans (scannedRuns).
function scopeRuns(snapshot: DiscoverySnapshot): Run[] {
  const { targetsText, neverScanText } = snapshot
  return scannedRuns(
    parseTargets(targetsText).entries, parseTargets(neverScanText).entries, clustersOf(snapshot),
  )
}

// A run of addresses written as a line: the entry as typed when the run is all of it, else the run as
// "first-last" ("10.11.0.0-10.11.255.255"), or the one address.
function lineOf([first, last]: Run, entry: TargetEntry): string {
  if (first === entry.start && last === entry.end) return entry.text
  if (first === last) return ipFromNumber(first)
  return `${ipFromNumber(first)}-${ipFromNumber(last)}`
}

// A never-scan entry of a snapshot, with the addresses it can take off: any, for the setup's (null), and
// only those of its own ranges for a cluster's.
type NeverScanEntry = readonly [entry: TargetEntry, reach: readonly Run[] | null]

// The never-scan entries of a snapshot: the setup's, then each cluster's in the order of the clusters.
function neverScanEntries({ neverScanText, clusters }: DiscoverySnapshot): NeverScanEntry[] {
  const own = (clusters ?? []).flatMap((c) => {
    const reach = runsOf(parseTargets(c.targetsText).entries)
    return parseTargets(c.neverScanText).entries.map((entry): NeverScanEntry => [entry, reach])
  })
  return [...parseTargets(neverScanText).entries.map((entry): NeverScanEntry => [entry, null]), ...own]
}

// What saving adds to what is scanned, as lines to scan: the addresses that the new snapshot scans and
// the old one did not. A range or address added, a range made wider, and an entry taken off the
// never-scan list all add some, a cluster's too (a range of its own, one made wider, or an entry of its
// own never-scan list taken off, which names only the addresses of its own ranges), as the main list's
// do; a line whose addresses were scanned already adds none, whichever list held it. Each stretch is
// named by the entry of step 2 that holds it, the never-scan entries taken off first (the setup's, then
// the clusters') and then the ranges in the order they were typed, the main list's and then the
// clusters', so that nothing that was found is ever scanned again.
function addedRanges(before: DiscoverySnapshot, after: DiscoverySnapshot): string[] {
  let left = minusRuns(scopeRuns(after), scopeRuns(before))
  const ranges = [...parseTargets(after.targetsText).entries, ...clusterEntries(after.clusters)]
  const entries = [...neverScanEntries(before), ...ranges.map((entry): NeverScanEntry => [entry, null])]
  const lines: string[] = []
  for (const [entry, reach] of entries) {
    const span: Run[] = [[entry.start, entry.end]]
    const pieces = intersectRuns(reach === null ? span : intersectRuns(span, reach), left)
    lines.push(...pieces.map((piece) => lineOf(piece, entry)))
    left = minusRuns(left, pieces)
  }
  return lines
}

// Whether saving would scan any address of a line of step 2 (a range or address as typed): the line
// holds one that the new snapshot scans and the old one did not. A line put in can, and so can a range
// made wider; an address inside a range that is scanned already cannot.
export function scannedBySave(
  before: DiscoverySnapshot,
  after: DiscoverySnapshot,
): (line: string) => boolean {
  const added = minusRuns(scopeRuns(after), scopeRuns(before))
  return (line) => intersectRuns(runsOf(parseTargets(line).entries), added).length > 0
}

// The lines of a text as step 2 reads them, each once: trimmed, a blank one left out, and one typed
// twice counted once.
const linesIn = (text: string): Set<string> =>
  new Set(parseTargets(text).entries.map((entry) => entry.text))

// Whether two texts hold the same lines as step 2 reads them: the same entries, whatever their order. The
// ranges and the never-scan list are read as a whole, for the addresses they hold, so putting them in
// another order, a line typed twice and blank lines or spaces round a line are not a difference.
function sameLines(a: string, b: string): boolean {
  const [first, second] = [linesIn(a), linesIn(b)]
  return first.size === second.size && [...first].every((line) => second.has(line))
}

// Whether an answer the snapshot kept is still the answer. A snapshot made before the answer was kept
// has none to compare, and that counts as the same.
const sameOrUnknown = <T>(kept: T | undefined, now: T | undefined): boolean =>
  kept === undefined || kept === now

// Whether an expected volume the snapshot kept is still the volume. It is compared as the number step 2
// reads, so "12000" is "12,000", and only while the answer is Yes: a number left in the box of a No
// sizes nothing, so changing it is no change to save. A snapshot made before volumes were kept has
// none to compare, and that counts as the same.
const sameVolume = (yes: boolean, kept: string | undefined, now: string | undefined): boolean =>
  !yes || kept === undefined || now === undefined || parseVolume(kept) === parseVolume(now)

// Whether two clusters give the same answers that scan nothing: the same IP exclusions as lines, and the
// same flow and syslog answers, the volumes compared as sameVolume does.
const sameClusterAnswers = (x: SnapshotCluster, y: SnapshotCluster): boolean =>
  sameLines(x.excludeText, y.excludeText) &&
  x.flow === y.flow &&
  x.syslog === y.syslog &&
  sameVolume(x.flow, x.flowRate, y.flowRate) &&
  sameVolume(x.syslog, x.syslogRate, y.syslogRate)

// Whether two snapshots answer step 2 the same way. Unlike sameScan, flow and syslog count, because
// turning a listener off is a change to save, and so do the extra flow listener, a credential edited
// in place, an expected volume, and a cluster added or removed, or one with other ranges, another
// never-scan list, another list of credentials, other IP exclusions or other flow and syslog answers
// (the clusters are matched by id).
function sameAnswers(a: DiscoverySnapshot, b: DiscoverySnapshot): boolean {
  return (
    sameLines(a.targetsText, b.targetsText) &&
    sameLines(a.neverScanText, b.neverScanText) &&
    sameCredentialLists(a, b) &&
    sameClusters(a, b, (x, y) => sameClusterScan(x, y) && sameClusterAnswers(x, y)) &&
    a.flow === b.flow &&
    a.syslog === b.syslog &&
    sameOrUnknown(a.credentialsFingerprint, b.credentialsFingerprint) &&
    sameOrUnknown(a.extraFlowListener, b.extraFlowListener) &&
    sameVolume(a.flow, a.flowRate, b.flowRate) &&
    sameVolume(a.syslog, a.syslogRate, b.syslogRate)
  )
}

// What saving step 2 would do now (see LiveMonitorAction): step 2 as it is, compared with the snapshot
// in force. If it scans something the snapshot did not (addedRanges) that is `discover`, and any other
// difference is `save`. A different order or a blank line is no difference, and a credential that is
// not finished is not tried, so it isn't one either. Before the first discovery is done, with no
// snapshot, or with a step 2 that can't start a discovery, there is nothing to do. The exclusion rules
// (step 4's, not a cluster's IP exclusions, which are step 2's answers and a change to save) are not
// step 2's answers: they apply at once wherever they are edited, so they are never a change here.
export function liveMonitorAction(s: NetworkAgentState): LiveMonitorAction {
  const current = s.discovery.snapshot
  if (s.discovery.status !== 'done' || current === null || startDiscoveryProblem(s) !== null) return 'none'
  const next = snapshotOfStep2(s)
  if (addedRanges(current, next).length > 0) return 'discover'
  return sameAnswers(current, next) ? 'none' : 'save'
}

// A scan of added ranges that has not ended yet, or null.
function scanUnderway(scan: ExtraScan | null): ExtraScan | null {
  return scan !== null && scan.ticks < EXTRA_SCAN_TICKS ? scan : null
}

// The lines of a scan that the snapshot still scans some of. A range that was taken out, or that the
// never-scan list now covers, has nothing left to find.
function stillScanned(lines: readonly string[], snapshot: DiscoverySnapshot): string[] {
  const scanned = scopeRuns(snapshot)
  return lines.filter((line) => intersectRuns(runsOf(parseTargets(line).entries), scanned).length > 0)
}

// The scan once step 2 is saved. A scan under way carries on from where it was with the ranges that are
// still scanned, and none left means no scan. If lines were added, they join what is left of it and the
// whole starts again at no ticks, so the devices it was holding back stay held back until all of them
// are found. The result of a scan that has ended is let go, because a result belongs to the change that
// made it.
function scanAfterSave(
  previous: ExtraScan | null,
  snapshot: DiscoverySnapshot,
  added: readonly string[],
): ExtraScan | null {
  const under = scanUnderway(previous)
  const kept = under === null ? [] : stillScanned(under.ranges, snapshot)
  if (added.length > 0) {
    return { ranges: [...kept, ...added.filter((line) => !kept.includes(line))], ticks: 0 }
  }
  return under === null || kept.length === 0 ? null : { ranges: kept, ticks: under.ticks }
}

// Saves step 2 once the first discovery is done, which is what its button does then, before go live as
// after. The discovery stays done and takes step 2 as its snapshot, with the ticks that snapshot needs,
// so a reload gives the same state back. The devices outside the new ranges and the new never-scan list
// are no longer found at once, and the plan re-sizes. When something is newly scanned, its scan starts
// at no ticks and its devices are not found until it ends (scanAfterSave tells what becomes of a scan
// already under way). With nothing to save, before the first discovery is done, or with a step 2 that
// can't be saved, the same state comes back.
export function applyLiveMonitor(s: NetworkAgentState): NetworkAgentState {
  const action = liveMonitorAction(s)
  const current = s.discovery.snapshot
  if (action === 'none' || current === null) return s
  const snapshot = snapshotOfStep2(s)
  const added = action === 'discover' ? addedRanges(current, snapshot) : []
  const extraScan = scanAfterSave(s.discovery.extraScan, snapshot, added)
  return { ...s, discovery: { ...s.discovery, snapshot, ticks: snapshotTicks(snapshot), extraScan } }
}

// Step 2's answers as the snapshot in force keeps them, laid over step 2 as it is: the ranges and the
// never-scan list as typed, flow, syslog and the extra flow listener (which is only on with flow), the
// two expected volumes as typed, the credentials the snapshot lists, in its order, and its clusters. A
// snapshot keeps a credential as an id and a fingerprint, so a credential added since is not among
// them, but one edited in place stays as edited and one removed is not brought back. The clusters
// follow the same rule (clustersInForce, logic/clusters.ts, which also reads the credentials in force
// for the setup, credentialsInForce): a cluster added since is not among them and one removed is not
// brought back, and a list that is a copy, so Discard changes puts step 2's clusters back as they
// were saved. The id counters are not moved back, and a snapshot made before the extra flow listener,
// the volumes or the clusters were kept leaves those answers as step 2 has them. Null before the first
// discovery is done, when step 2's own answers are the ones in force, or with no snapshot.
export function savedMonitor(s: NetworkAgentState): MonitorState | null {
  const saved = s.discovery.snapshot
  if (s.discovery.status !== 'done' || saved === null) return null
  const { extraFlowListener, flowRate, syslogRate } = s.monitor
  return {
    ...s.monitor,
    targetsText: saved.targetsText,
    neverScanText: saved.neverScanText,
    credentials: [...credentialsInForce(s)],
    clusters: [...clustersInForce(s)],
    flow: saved.flow,
    syslog: saved.syslog,
    extraFlowListener: saved.flow && (saved.extraFlowListener ?? extraFlowListener),
    flowRate: saved.flowRate ?? flowRate,
    syslogRate: saved.syslogRate ?? syslogRate,
  }
}

// The listener answers in force: the ones the listeners run on, or will start on. Once the first
// discovery is done that is the saved ones (the snapshot's, by savedMonitor), before go live too,
// because a toggle of step 2 that is not saved yet starts and stops nothing and sizes nothing; before
// that, and with no snapshot, it is step 2's own. Outside step 2 everything reads the answers from here
// and never from `s.monitor`, so the plan, the machines' loads, the fleet's rows, the Integrations row,
// the listener note and the Flow tab all agree with what is running, or with what will start.
// Step 2's own screens read the draft. The ranges and the never-scan list need no such helper: nothing
// outside step 2 reads them before they are saved, except liveMonitorAction, which compares them with
// the snapshot on purpose (it is the summary's note that step 2 has changes that are not saved). The
// credentials and the clusters have theirs, credentialsInForce and clustersInForce (logic/clusters.ts),
// because what a device answers to and the cluster it sits in are asked outside step 2.
export function listenersInForce(s: NetworkAgentState): ListenerAnswers {
  const { flow, syslog, extraFlowListener } = savedMonitor(s) ?? s.monitor
  return { flow, syslog, extraFlowListener }
}

// What the customer expects each second, as numbers: `flow` records and `syslog` messages, or null for
// a kind with none.
export interface ExpectedVolumes {
  flow: number | null
  syslog: number | null
}

// The expected volumes in force, which is what sizing reads. A kind answered No has none, and so does
// a Yes whose volume is not a number (parseVolume), which can't have started a discovery. Like the
// listeners, they are the saved ones once the first discovery is done (savedMonitor), so an edit of
// step 2 that is not saved yet moves nothing, and step 2's own before that. It lives here beside
// listenersInForce because savedMonitor does, and discovery.ts already depends on monitor.ts and not
// the other way round.
export function expectedVolumes(s: NetworkAgentState): ExpectedVolumes {
  const { flow, syslog, flowRate, syslogRate } = savedMonitor(s) ?? s.monitor
  return {
    flow: flow ? parseVolume(flowRate) : null,
    syslog: syslog ? parseVolume(syslogRate) : null,
  }
}

// Drops an edit of step 2 once the first discovery is done: step 2 goes back to savedMonitor, and the
// discovery, its scan and the rest of the state stay as they are. Before that Start discovery takes
// step 2 as it is, so there is nothing to drop. With nothing to drop the same state comes back:
// step 2 reads as the snapshot does (a blank line or an unfinished credential is no difference), or all
// that differs is a credential that can't be put back. Unlike saving, it doesn't ask that step 2 can be
// saved, so a step 2 that was emptied, or that has a line that can't be read (which the snapshot never
// has), can be dropped too.
export function discardLiveMonitor(s: NetworkAgentState): NetworkAgentState {
  const monitor = savedMonitor(s)
  const current = s.discovery.snapshot
  if (monitor === null || current === null) return s
  const { targetsText, neverScanText } = s.monitor
  const readsAsSaved =
    sameAnswers(current, snapshotOfStep2(s)) &&
    parseTargets(targetsText).problems.length === 0 &&
    parseTargets(neverScanText).problems.length === 0
  return readsAsSaved || JSON.stringify(monitor) === JSON.stringify(s.monitor) ? s : { ...s, monitor }
}

// Whether a device is inside one of these ranges or addresses, which are lines as step 2 reads them.
function insideLines(lines: readonly string[]): (device: Readonly<Device>) => boolean {
  const entries = parseTargets(lines.join('\n')).entries
  return (device) => inTargets(entries, ipToNumber(device.ip) ?? -1)
}

// The last scope worked out without what a scan holds back, and what it was worked out from. The readers
// of one state ask for it again and again, and the scope of a snapshot is the same object each time
// (scopeOf), so one is kept, as scopeOf keeps its own. The snapshot's addresses follow from the same two
// texts as the scope, so the scope and the scan's ranges are all it depends on.
let heldBack: { scope: Scope; ranges: string; result: Scope } | null = null

// How many addresses these runs hold.
const sizeOfRuns = (runs: readonly Run[]): number =>
  runs.reduce((sum, [first, last]) => sum + (last - first + 1), 0)

// The scope without what a scan of added ranges that has not ended has not found out yet, which leaves it
// as the first discovery had it. The devices inside the scan's ranges are not found, and what follows from
// the devices is worked out again for the ones left. The addresses inside its ranges are not counted as
// scanned, only those the snapshot still scans (a never-scan entry may have taken part of a range since).
// A range of step 2 that overlaps them is not called out as a separate network yet, because it is only
// part scanned, and nothing is said of it until the whole has been tried. So the list of devices found
// and every number and callout the Discover screen shows agree, and none says what the scan has not yet
// found or concluded. With no scan, or one that has ended, the scope comes back as it is.
function withoutHeldBack(scope: Scope, snapshot: DiscoverySnapshot, extraScan: ExtraScan | null): Scope {
  const scan = scanUnderway(extraScan)
  if (scan === null) return scope
  const ranges = scan.ranges.join('\n')
  if (heldBack !== null && heldBack.scope === scope && heldBack.ranges === ranges) return heldBack.result
  const held = insideLines(scan.ranges)
  const heldRuns = runsOf(parseTargets(ranges).entries)
  const result = {
    ...scope,
    ...devicesPart(scope.devices.filter((device) => !held(device))),
    ipCount: sizeOfRuns(minusRuns(scopeRuns(snapshot), heldRuns)),
    separateNetworks: scope.separateNetworks.filter(
      ({ text }) => intersectRuns(runsOf(parseTargets(text).entries), heldRuns).length === 0,
    ),
  }
  heldBack = { scope, ranges, result }
  return result
}

// What the scan of added ranges shows: the ranges it scans, whether it is still running, and how many
// devices it found in them. Nothing is found until it ends, then all of them are, so `found` is 0
// while it runs and after it for ranges that hold no device. Null when there is no scan.
export interface ExtraScanView {
  ranges: string[]
  running: boolean
  found: number
}

// The scan of added ranges as the setup summary shows it, worked out from the saved scan and the
// snapshot in force. Null when no scan has been made, or the last one was let go.
export function extraScanView(s: NetworkAgentState): ExtraScanView | null {
  const { snapshot, extraScan } = s.discovery
  if (snapshot === null || extraScan === null) return null
  const running = scanUnderway(extraScan) !== null
  const inScan = insideLines(extraScan.ranges)
  const found = running ? 0 : scopeInForce(scopeOf(snapshot), snapshot, s).devices.filter(inScan).length
  return { ranges: [...extraScan.ranges], running, found }
}

// One tick of a scan of added ranges that is running: the devices inside its ranges are found on the
// tick that makes the last of EXTRA_SCAN_TICKS. With no scan, or one that has ended, the same state
// comes back, so the store skips the write.
export function advanceExtraScan(s: NetworkAgentState): NetworkAgentState {
  const under = scanUnderway(s.discovery.extraScan)
  if (under === null) return s
  const extraScan = { ...under, ticks: under.ticks + 1 }
  return { ...s, discovery: { ...s.discovery, extraScan } }
}
