import type { Cluster, FleetState, NetworkAgentState, RemovedCluster } from '../types'
import { keepsKind } from './clusterPlan'
import {
  clusterIdFor, clusterOverlaps, clustersInForce, heldKindsOf, type ClusterOverlap,
} from './clusters'
import { credentialProblem, newCredential, type SnmpCredential } from './credentials'
import { foundDevices, listenersInForce } from './discovery'
import { ruleMatches } from './exclusions'
import {
  FIX_LINES, movedById, NEED_CREDENTIAL, NEED_FLOW_VOLUME, NEED_SYSLOG_VOLUME, NEED_TARGET, patched,
  replacedById, sameJson, withoutId,
} from './monitor'
import type { DataKind } from './sizing'
import { inTargets, ipToNumber, parseTargets, parseVolume } from './targets'

// Editing step 2's clusters. Every function here is pure. The first group works on one cluster, the
// draft the cluster screen edits, and gives back that cluster itself when nothing would change; the
// second group takes the whole Network Agent state and gives back the next one, or the very state it
// was handed when it can't apply, so the store can skip the save. The state's credential reducers are
// the cluster-level ones applied to the cluster with that id. The cluster screen's draft and Save
// cluster come last. The edits of a credential list and the patching of an object are monitor.ts's, so
// the setup and a cluster are edited by the same code.

// A cluster's own credentials, as the setup's are edited (logic/monitor.ts): a new one is added at the
// end with the id `${cluster.id}-cred-${n}` from the cluster's counter, which moves on, so an id is not
// handed out twice even after its credential is removed. This works whichever list the cluster is
// using, so a draft can build its own list before it switches to it.
export function addOwnCredential(c: Cluster, version: SnmpCredential['version']): Cluster {
  const credential = newCredential(`${c.id}-cred-${c.nextCredentialSeq}`, version)
  return {
    ...c,
    ownCredentials: [...c.ownCredentials, credential],
    nextCredentialSeq: c.nextCredentialSeq + 1,
  }
}

// Puts the credential in the place of the one with the same id, at the same position. An id that is
// not in the list, or a credential that is no different, changes nothing.
export function replaceOwnCredential(c: Cluster, credential: SnmpCredential): Cluster {
  const ownCredentials = replacedById(c.ownCredentials, credential)
  return ownCredentials === null ? c : { ...c, ownCredentials }
}

// Moves a credential one place up (-1) or down (1), because credentials are tried in list order. One
// already at that end of the list, or an id that is not in it, changes nothing.
export function moveOwnCredential(c: Cluster, credentialId: string, by: -1 | 1): Cluster {
  const ownCredentials = movedById(c.ownCredentials, credentialId, by)
  return ownCredentials === null ? c : { ...c, ownCredentials }
}

export function removeOwnCredential(c: Cluster, credentialId: string): Cluster {
  const ownCredentials = withoutId(c.ownCredentials, credentialId)
  return ownCredentials === null ? c : { ...c, ownCredentials }
}

// The state with step 2's cluster `id` edited by `edit`, or `s` itself when there is no such cluster
// or `edit` gave the cluster back as it was.
function editCluster(
  s: NetworkAgentState,
  id: string,
  edit: (c: Cluster) => Cluster,
): NetworkAgentState {
  const { clusters } = s.monitor
  const i = clusters.findIndex((c) => c.id === id)
  if (i < 0) return s
  const edited = edit(clusters[i])
  if (edited === clusters[i]) return s
  return { ...s, monitor: { ...s.monitor, clusters: clusters.map((c, j) => (j === i ? edited : c)) } }
}

const patchCluster = (s: NetworkAgentState, id: string, change: Partial<Cluster>) =>
  editCluster(s, id, (c) => patched(c, change))

const NEED_NAME = 'Enter a name.'
const NAME_TAKEN = 'Another cluster has this name.'

// What is wrong with the name a cluster would have, or null. A name is read trimmed, and two names
// that differ only in case are the same. `exceptId` is the cluster being renamed, which may keep its
// own name.
export function clusterNameProblem(
  s: NetworkAgentState,
  name: string,
  exceptId?: string,
): string | null {
  const wanted = name.trim().toLowerCase()
  if (wanted === '') return NEED_NAME
  const taken = s.monitor.clusters.some(
    (c) => c.id !== exceptId && c.name.trim().toLowerCase() === wanted,
  )
  return taken ? NAME_TAKEN : null
}

// What a cluster is before it has a name or a number: no ranges, the setup's credentials, empty Never
// scan and exclusion lists and no flow or syslog of its own. It has no id either, `''`, which no saved
// cluster has: the cluster screen edits it as the draft of a new cluster, and Save cluster gives it its
// id and number (saveCluster).
export function newClusterDraft(): Cluster {
  return {
    id: '',
    name: '',
    seq: 0,
    targetsText: '',
    neverScanText: '',
    excludeText: '',
    credentials: 'setup',
    ownCredentials: [],
    nextCredentialSeq: 1,
    flow: false,
    flowRate: '',
    syslog: false,
    syslogRate: '',
  }
}

// The ids a new cluster can't have: those of the setup's clusters, and those of the clusters removed
// after go live while a machine was still named for them (`fleet.removedClusters`), because the machine
// would take a new cluster of the same id over and quietly poll for it.
const takenIds = (s: NetworkAgentState): string[] => [
  ...s.monitor.clusters.map((c) => c.id), ...Object.keys(s.fleet.removedClusters),
]

// Adds a cluster at the end of the list: its id comes from its name, its number from the counter,
// which moves on and never back, even once the cluster is removed. A name that has a problem adds
// nothing.
export function addCluster(s: NetworkAgentState, name: string): NetworkAgentState {
  if (clusterNameProblem(s, name) !== null) return s
  const { clusters, nextClusterSeq } = s.monitor
  const cluster: Cluster = {
    ...newClusterDraft(),
    id: clusterIdFor(name, takenIds(s)),
    name: name.trim(),
    seq: nextClusterSeq,
  }
  return {
    ...s,
    monitor: { ...s.monitor, clusters: [...clusters, cluster], nextClusterSeq: nextClusterSeq + 1 },
  }
}

// Gives the cluster a new name and keeps its id, which its machines and addresses are tied to. A name
// that has a problem changes nothing.
export function renameCluster(s: NetworkAgentState, id: string, name: string): NetworkAgentState {
  if (clusterNameProblem(s, name, id) !== null) return s
  return patchCluster(s, id, { name: name.trim() })
}

// The kinds of data a cluster kept on machines of its own, in the order flow, syslog: those it keeps now,
// as its plan has them in force (keepsKind), and those its machines have held since monitoring started
// (`fleet.heldKinds`) while the setup still collects them, which is where its devices were pointed.
// None for an id that is no cluster in force.
function keptKinds(s: NetworkAgentState, id: string): DataKind[] {
  const cluster = clustersInForce(s).find((c) => c.id === id)
  if (cluster === undefined) return []
  const [held, collected] = [heldKindsOf(s, id), listenersInForce(s)]
  const kinds: readonly DataKind[] = ['flow', 'syslog']
  return kinds.filter((kind) => keepsKind(s, cluster, kind) || (collected[kind] && held.includes(kind)))
}

// The record of the kinds a cluster's machines held, without the cluster's entry.
function withoutHeld(heldKinds: FleetState['heldKinds'], id: string): FleetState['heldKinds'] {
  if (!Object.prototype.hasOwnProperty.call(heldKinds, id)) return heldKinds
  return Object.fromEntries(Object.entries(heldKinds).filter(([key]) => key !== id))
}

// Removes the cluster. Its number is not given again. Before go live the machines set up for it lose
// its id too, and one left with none is the setup's: a cluster added later under the same name gets the
// same id, and would silently take those machines over. After go live the machines are left as they
// are, still named for it, and the state records what it was and what it kept on machines of its own
// (`fleet.removedClusters`), so the machines can be told what they were set up for, they hold no role
// (settleRoles), and its id is not given again. A cluster no machine is named for leaves no record, and
// its id is free. Once the first discovery is done, a removal acts at once and Discard doesn't bring
// the cluster back (clustersInForce, logic/clusters.ts). The kinds its machines held (`fleet.heldKinds`)
// go with it, after they are counted in what it kept.
export function removeCluster(s: NetworkAgentState, id: string): NetworkAgentState {
  const cluster = s.monitor.clusters.find((c) => c.id === id)
  if (cluster === undefined) return s
  const monitor = { ...s.monitor, clusters: s.monitor.clusters.filter((c) => c.id !== id) }
  const heldKinds = withoutHeld(s.fleet.heldKinds, id)
  const fleet = heldKinds === s.fleet.heldKinds ? s.fleet : { ...s.fleet, heldKinds }
  if (!s.machines.some((m) => m.clusters.includes(id))) return { ...s, monitor, fleet }
  if (s.golive.started) {
    const gone: RemovedCluster = { name: cluster.name, kept: keptKinds(s, id) }
    const removedClusters = { ...s.fleet.removedClusters, [id]: gone }
    return { ...s, monitor, fleet: { ...fleet, removedClusters } }
  }
  const machines = s.machines.map((m) =>
    m.clusters.includes(id) ? { ...m, clusters: m.clusters.filter((c) => c !== id) } : m)
  return { ...s, monitor, machines, fleet }
}

// The cluster's ranges, its own Never scan list and its own IP exclusions, each as typed, one CIDR,
// dash range or IP to a line. Whether the lines are right is for step 2 to say.
export function setClusterTargets(s: NetworkAgentState, id: string, text: string): NetworkAgentState {
  return patchCluster(s, id, { targetsText: text })
}

export function setClusterNeverScan(s: NetworkAgentState, id: string, text: string): NetworkAgentState {
  return patchCluster(s, id, { neverScanText: text })
}

export function setClusterExclude(s: NetworkAgentState, id: string, text: string): NetworkAgentState {
  return patchCluster(s, id, { excludeText: text })
}

// Whether the cluster keeps its flow or syslog on machines of its own, and the volume it expects, the
// text as typed. A rate stays when its answer goes back to No, as the setup's do, so the number is
// there if the customer says Yes again.
export function setClusterFlow(s: NetworkAgentState, id: string, on: boolean): NetworkAgentState {
  return patchCluster(s, id, { flow: on })
}

export function setClusterFlowRate(s: NetworkAgentState, id: string, text: string): NetworkAgentState {
  return patchCluster(s, id, { flowRate: text })
}

export function setClusterSyslog(s: NetworkAgentState, id: string, on: boolean): NetworkAgentState {
  return patchCluster(s, id, { syslog: on })
}

export function setClusterSyslogRate(s: NetworkAgentState, id: string, text: string): NetworkAgentState {
  return patchCluster(s, id, { syslogRate: text })
}

// Whether the cluster tries the setup's credentials or its own list. Its own list is kept when it goes
// back to the setup's.
export function setClusterCredentials(
  s: NetworkAgentState,
  id: string,
  source: Cluster['credentials'],
): NetworkAgentState {
  return patchCluster(s, id, { credentials: source })
}

// The cluster's own credentials, edited on the cluster with this id as addOwnCredential and the rest
// edit a draft.
export function addClusterCredential(
  s: NetworkAgentState,
  id: string,
  version: SnmpCredential['version'],
): NetworkAgentState {
  return editCluster(s, id, (c) => addOwnCredential(c, version))
}

export function replaceClusterCredential(
  s: NetworkAgentState,
  id: string,
  credential: SnmpCredential,
): NetworkAgentState {
  return editCluster(s, id, (c) => replaceOwnCredential(c, credential))
}

export function moveClusterCredential(
  s: NetworkAgentState,
  id: string,
  credentialId: string,
  by: -1 | 1,
): NetworkAgentState {
  return editCluster(s, id, (c) => moveOwnCredential(c, credentialId, by))
}

export function removeClusterCredential(
  s: NetworkAgentState,
  id: string,
  credentialId: string,
): NetworkAgentState {
  return editCluster(s, id, (c) => removeOwnCredential(c, credentialId))
}

// The cluster screen's draft: a copy of one of the setup's clusters, or newClusterDraft's, that the
// screen edits and that nothing else sees until Save cluster.

// The id Save cluster would give the draft's cluster, shown on the screen: the cluster's own for one of
// the setup's clusters, which keeps its id for good, and else the one its name gives (clusterIdFor)
// beside the ids taken (takenIds), which changes as the name does.
export function clusterIdShown(s: NetworkAgentState, draft: Cluster): string {
  if (s.monitor.clusters.some((c) => c.id === draft.id)) return draft.id
  return clusterIdFor(draft.name, takenIds(s))
}

// What Save cluster is held back for, worded for the customer, or null when it can be pressed. These
// are the cluster's own problems, in the order the customer meets them, and the first is returned: its
// name (its own may stay), something to scan, a line to correct in its ranges, its Never scan list or its
// IP exclusions, its own list with no complete credential, and a Yes with no volume to go with it (flow
// first), asked only of a kind step 2 collects. The words are step 2's (logic/monitor.ts).
//
// An overlap with another cluster, and clusters keeping more than the setup expects, are not here. Step
// 2 holds Start discovery back on them (the setup's own figure can cause the second), and the screen
// shows them as typed (draftOverlap, withClusterDraft).
export function clusterProblem(s: NetworkAgentState, draft: Cluster): string | null {
  const name = clusterNameProblem(s, draft.name, draft.id)
  if (name !== null) return name
  const ranges = parseTargets(draft.targetsText)
  // A line that can't be read isn't a range, so a box with only such lines is short of a range first;
  // beside one good line, the lines to correct come next.
  if (ranges.entries.length === 0) return NEED_TARGET
  const lists = [ranges, parseTargets(draft.neverScanText), parseTargets(draft.excludeText)]
  if (lists.some((list) => list.problems.length > 0)) return FIX_LINES
  if (draft.credentials === 'own' && !draft.ownCredentials.some((c) => credentialProblem(c) === null)) {
    return NEED_CREDENTIAL
  }
  const { monitor } = s
  if (monitor.flow && draft.flow && parseVolume(draft.flowRate) === null) return NEED_FLOW_VOLUME
  if (monitor.syslog && draft.syslog && parseVolume(draft.syslogRate) === null) return NEED_SYSLOG_VOLUME
  return null
}

// The clusters with this one in the place of the one with its id, or at the end when none has it.
function placed(clusters: readonly Cluster[], cluster: Cluster): Cluster[] {
  return clusters.some((c) => c.id === cluster.id)
    ? clusters.map((c) => (c.id === cluster.id ? cluster : c))
    : [...clusters, cluster]
}

// The credentials with their ids made again from the cluster's id, each keeping its number, so that
// "-cred-2" becomes "data-center-cred-2". An own credential's id embeds its cluster's id, which a
// saved cluster keeps for good (renameCluster), but a new cluster's draft has none while its own
// credentials are added, and its final id depends on a name that is still being typed. Save cluster is
// the one time the ids are tied to it, and the credentials come out as the setup's own would.
function reidCredentials(id: string, credentials: readonly SnmpCredential[]): SnmpCredential[] {
  return credentials.map((c) => {
    const n = /-cred-(\d+)$/.exec(c.id)?.[1]
    return n === undefined ? c : { ...c, id: `${id}-cred-${n}` }
  })
}

// Save cluster. While clusterProblem says something the state comes back as it was. A draft of one of
// the setup's clusters goes in its place, with the name trimmed and its id and number kept, and the
// very state comes back when nothing differs. Any other draft is a new cluster at the end: its id comes
// from its trimmed name, its number from the counter, which moves on and never back, and its own
// credentials' ids are made again from the new id (reidCredentials).
export function saveCluster(s: NetworkAgentState, draft: Cluster): NetworkAgentState {
  if (clusterProblem(s, draft) !== null) return s
  const { clusters, nextClusterSeq } = s.monitor
  const name = draft.name.trim()
  const kept = clusters.find((c) => c.id === draft.id)
  if (kept !== undefined) {
    const edited: Cluster = { ...draft, name, seq: kept.seq }
    if (sameJson(edited, kept)) return s
    return { ...s, monitor: { ...s.monitor, clusters: placed(clusters, edited) } }
  }
  const id = clusterIdFor(name, takenIds(s))
  const added: Cluster = {
    ...draft, id, name, seq: nextClusterSeq, ownCredentials: reidCredentials(id, draft.ownCredentials),
  }
  return {
    ...s,
    monitor: { ...s.monitor, clusters: placed(clusters, added), nextClusterSeq: nextClusterSeq + 1 },
  }
}

// The state with the draft in the place of the cluster with its id, or at the end, as typed and unchecked
// (not trimmed, not renamed, no number). It is only for the screen to ask what the clusters would
// keep with the draft in them (keptVolumeProblem, logic/clusters.ts); nothing saves it.
export function withClusterDraft(s: NetworkAgentState, draft: Cluster): NetworkAgentState {
  return { ...s, monitor: { ...s.monitor, clusters: placed(s.monitor.clusters, draft) } }
}

// The overlap of the draft's ranges with another cluster's, for the screen to show under them, or null
// when none does. The setup's other clusters come first and the draft last, so it is the draft that
// overlaps, and it names the first cluster, in the setup's order, that shares an address with it. A
// draft of a saved cluster is not held against its saved self.
export function draftOverlap(s: NetworkAgentState, draft: Cluster): ClusterOverlap | null {
  const others = s.monitor.clusters.filter((c) => c.id !== draft.id)
  return clusterOverlaps([...others, draft]).find((o) => o.clusterId === draft.id) ?? null
}

// How many devices each line of the draft's Exclude IP ranges takes out, as step 2's IP exclusions say
// it once devices are found, or null until the first discovery is done. There is one entry for each
// line that can be read, in order, with the line as typed. A line takes the devices found inside the
// draft's own ranges that it is the first of the draft's lines to hold, less those that come before an
// exclusion, as in step 4: the exceptions, the devices the customer excluded, and the devices a rule
// of step 4's list matches. That list also holds the setup's step 2 IP exclusions as `range` rules, so a
// device they cover is left out of the count. A line outside the draft's ranges takes none, because it
// covers only this cluster. The lines of the draft's Never scan list are not counted: they are never
// scanned, so no device of theirs is found.
export function draftExcludeCounts(
  s: NetworkAgentState,
  draft: Cluster,
): Array<{ entry: string; removes: number }> | null {
  if (s.discovery.status !== 'done') return null
  const lines = parseTargets(draft.excludeText).entries
  const ranges = parseTargets(draft.targetsText).entries
  const { included, excluded, rules } = s.review
  const exceptions = new Set(included)
  const byCustomer = new Set(excluded)
  const removes = lines.map(() => 0)
  for (const device of foundDevices(s)) {
    const address = ipToNumber(device.ip)
    if (address === null || !inTargets(ranges, address)) continue
    if (exceptions.has(device.id) || byCustomer.has(device.id)) continue
    if (rules.some((rule) => ruleMatches(rule, device))) continue
    const first = lines.findIndex((line) => inTargets([line], address))
    if (first >= 0) removes[first]++
  }
  return lines.map((line, i) => ({ entry: line.text, removes: removes[i] }))
}

// Step 2's line for a cluster: its name, its first range as typed with how many more it has, and what it
// has of its own, of the kinds step 2 collects. A cluster with its own credentials says so first, then
// the flow and syslog it keeps ("own credentials, flow and syslog"); one that tries the setup's names
// only what it keeps ("own flow and syslog"), and one with nothing of its own is "the setup's
// credentials". Its Never scan list and IP exclusions are not named: they change what is scanned and
// kept, not who polls or receives. A kind the setup doesn't collect is never named, whatever the cluster
// has saved (as keptVolume reads it).
export function clusterLine(s: NetworkAgentState, c: Cluster): string {
  const ranges = parseTargets(c.targetsText).entries
  const shown =
    ranges.length === 0
      ? 'no ranges'
      : `${ranges[0].text}${ranges.length > 1 ? ` + ${ranges.length - 1} more` : ''}`
  const kept = [
    ...(s.monitor.flow && c.flow ? ['flow'] : []),
    ...(s.monitor.syslog && c.syslog ? ['syslog'] : []),
  ]
  const own = c.credentials === 'own'
  let words: string
  if (own) {
    words =
      kept.length === 0 ? 'own credentials'
      : kept.length === 1 ? `own credentials and ${kept[0]}`
      : `own credentials, ${kept.join(' and ')}`
  } else {
    words = kept.length === 0 ? "the setup's credentials" : `own ${kept.join(' and ')}`
  }
  return `${c.name} · ${shown} · ${words}`
}
