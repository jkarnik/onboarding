import type { Cluster, NetworkAgentState } from '../types'
import { clusterIdFor } from './clusters'
import { newCredential, type SnmpCredential } from './credentials'

// Editing step 2's clusters. Every function here is pure. The first group works on one cluster, the
// draft the cluster screen edits, and gives back that cluster itself when nothing would change; the
// second group takes the whole Network Agent state and gives back the next one, or the very state it
// was handed when it can't apply, so the store can skip the save. The state's credential reducers are
// the cluster-level ones applied to the cluster with that id.

// Whether two values hold the same data. State is JSON-safe, so its JSON can be compared.
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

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
  const i = c.ownCredentials.findIndex((o) => o.id === credential.id)
  if (i < 0 || sameJson(c.ownCredentials[i], credential)) return c
  return { ...c, ownCredentials: c.ownCredentials.map((o, j) => (j === i ? credential : o)) }
}

// Moves a credential one place up (-1) or down (1), because credentials are tried in list order. One
// already at that end of the list, or an id that is not in it, changes nothing.
export function moveOwnCredential(c: Cluster, credentialId: string, by: -1 | 1): Cluster {
  const from = c.ownCredentials.findIndex((o) => o.id === credentialId)
  const to = from + by
  if (from < 0 || to < 0 || to >= c.ownCredentials.length) return c
  const moved = [...c.ownCredentials]
  moved[from] = c.ownCredentials[to]
  moved[to] = c.ownCredentials[from]
  return { ...c, ownCredentials: moved }
}

export function removeOwnCredential(c: Cluster, credentialId: string): Cluster {
  if (!c.ownCredentials.some((o) => o.id === credentialId)) return c
  return { ...c, ownCredentials: c.ownCredentials.filter((o) => o.id !== credentialId) }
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

// The cluster with `change` laid over it, or the cluster itself when it already holds every value.
function patched(c: Cluster, change: Partial<Cluster>): Cluster {
  const keys = Object.keys(change) as Array<keyof Cluster>
  return keys.every((key) => c[key] === change[key]) ? c : { ...c, ...change }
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

// Adds a cluster at the end of the list: its id comes from its name, its number from the counter,
// which moves on and never back, even once the cluster is removed. It starts with no ranges, the
// setup's credentials, empty Never scan and exclusion lists and no flow or syslog of its own. A name
// that has a problem adds nothing.
export function addCluster(s: NetworkAgentState, name: string): NetworkAgentState {
  if (clusterNameProblem(s, name) !== null) return s
  const { clusters, nextClusterSeq } = s.monitor
  const cluster: Cluster = {
    id: clusterIdFor(name, clusters.map((c) => c.id)),
    name: name.trim(),
    seq: nextClusterSeq,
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

// Removes the cluster. Its number is not given again, and its id is free for a new cluster.
export function removeCluster(s: NetworkAgentState, id: string): NetworkAgentState {
  if (!s.monitor.clusters.some((c) => c.id === id)) return s
  return { ...s, monitor: { ...s.monitor, clusters: s.monitor.clusters.filter((c) => c.id !== id) } }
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
