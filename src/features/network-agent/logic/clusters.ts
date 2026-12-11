import type { Cluster, NetworkAgentState } from '../types'
import type { SnmpCredential } from './credentials'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import type { DataKind } from './sizing'
import {
  formatCount, inTargets, ipToNumber, parseTargets, parseVolume, type TargetEntry,
} from './targets'

// Step 2's clusters: groups of addresses that are told apart by name. Every function here is pure. The
// only code this file runs from another is targets.ts and memo.ts: monitor.ts, discovery.ts and
// exclusions.ts import this file, so it must not import any of them back (the types it takes from
// credentials.ts, inventory.ts and sizing.ts are erased at build time, so they don't count).

// The id a new cluster gets from its name: lowercase letters and digits, every run of anything else a
// single hyphen, none at either end ("West stores" gives "west-stores"). A name with nothing to keep
// gives "cluster". An id in `taken` gets "-2", "-3" and so on, the first number that is free.
export function clusterIdFor(name: string, taken: readonly string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cluster'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

// A cluster that overlaps one before it in the list: `otherEntry` is the first line of the earlier
// cluster, as typed, that shares an address with it.
export interface ClusterOverlap {
  clusterId: string
  otherName: string
  otherEntry: string
}

// The lines of a cluster's ranges that are targets. A line that isn't one is for step 2 to mark.
const entriesOf = (c: Cluster): TargetEntry[] => parseTargets(c.targetsText).entries

// Whether two entries share an address.
const meet = (a: TargetEntry, b: TargetEntry): boolean => a.start <= b.end && b.start <= a.end

// One overlap for each cluster that shares an address with an earlier one, the earliest such cluster
// and its first such line. The earlier cluster is the one that keeps the addresses.
export function clusterOverlaps(clusters: readonly Cluster[]): ClusterOverlap[] {
  const entries = clusters.map(entriesOf)
  const overlaps: ClusterOverlap[] = []
  clusters.forEach((later, i) => {
    for (let j = 0; j < i; j++) {
      const shared = entries[j].find((other) => entries[i].some((mine) => meet(mine, other)))
      if (shared === undefined) continue
      overlaps.push({ clusterId: later.id, otherName: clusters[j].name, otherEntry: shared.text })
      return
    }
  })
  return overlaps
}

// What to say under a cluster's ranges that overlap an earlier cluster's.
export function overlapMessage(o: ClusterOverlap): string {
  return `Overlaps ${o.otherName} (${o.otherEntry}). Clusters can't overlap.`
}

// The cluster whose ranges hold the address (as a number), or null when none does. Clusters that
// overlap are for step 2 to refuse, and until then the first in the list has the address.
export function clusterOfAddress(address: number, clusters: readonly Cluster[]): Cluster | null {
  return clusters.find((c) => inTargets(entriesOf(c), address)) ?? null
}

// Whether the first discovery is done with a snapshot to go by, which is when step 2's answers in
// force are the ones last saved (savedMonitor, discovery.ts, has the same rule; it is read from the
// state here, because discovery.ts imports this file and this file can't import it back).
// deviceCredentials.ts reads the matches of the credentials from it.
export const savedSnapshot = (s: NetworkAgentState) =>
  s.discovery.status === 'done' ? s.discovery.snapshot : null

// The setup's credentials in force: step 2's own until the first discovery is done, and then the ones
// the snapshot lists, in its order. A credential added since isn't in force, and one removed since
// isn't brought back, as savedMonitor treats them; one edited in place stays as edited, because the
// snapshot keeps an id and a fingerprint and not the secret. What decides which credential a device
// answers to reads this and not step 2's list, so a credential added, reordered or edited in place
// moves nothing before step 2 is saved, while one removed acts at once.
export const credentialsInForce = oncePerState((s): readonly SnmpCredential[] => {
  const saved = savedSnapshot(s)
  if (saved === null) return s.monitor.credentials
  return saved.credentialIds.flatMap((id) => s.monitor.credentials.filter((c) => c.id === id))
})

// The clusters in force: step 2's own until the first discovery is done, and also with a snapshot
// saved before it kept clusters. After that, the snapshot's clusters in its order, each with the
// answers it saved (its number, ranges, Never scan and exclusion lines, flow and syslog) laid over the
// cluster of step 2 with the same id, which gives its name, credential counter and credential values
// (the snapshot keeps only ids). The number is the saved one, so a cluster removed and added again
// under the same name before Save keeps the number its addresses were built from. A cluster added
// since isn't in force, and one removed since isn't brought back. The same list comes back for the
// same state: the devices ask for it one by one.
export const clustersInForce = oncePerState((s): readonly Cluster[] => {
  const saved = savedSnapshot(s)
  if (saved === null || saved.clusters === undefined) return s.monitor.clusters
  return saved.clusters.flatMap((kept) => {
    const own = s.monitor.clusters.find((c) => c.id === kept.id)
    if (own === undefined) return []
    const { seq, targetsText, neverScanText, excludeText, flow, flowRate, syslog, syslogRate, credentialIds } =
      kept
    return [{
      ...own,
      seq, targetsText, neverScanText, excludeText, flow, flowRate, syslog, syslogRate,
      credentials: credentialIds === null ? 'setup' : 'own',
      ownCredentials: (credentialIds ?? []).flatMap((id) => own.ownCredentials.filter((c) => c.id === id)),
    }]
  })
})

// Each cluster in force with its ranges read, once for a state: deviceCluster is asked about every
// device, and a cluster's lines are parsed only once for all of them.
const rangesInForce = oncePerState((s) =>
  clustersInForce(s).map((cluster) => ({ cluster, entries: entriesOf(cluster) })))

// The cluster a device sits in, by its address, in the clusters in force (step 4, step 6 and the
// overview see them as saved; step 2's own screens read step 2's clusters), or null when it is in
// none. As in clusterOfAddress, the first cluster that holds the address has it. Only the address is read,
// so a device that answers only ping (an id, an address) has a cluster too.
export function deviceCluster(
  device: Readonly<Pick<Device, 'ip'>>, s: NetworkAgentState,
): Cluster | null {
  const address = ipToNumber(device.ip)
  if (address === null) return null
  return rangesInForce(s).find(({ entries }) => inTargets(entries, address))?.cluster ?? null
}

// The kinds of data machines of the cluster's own have held since monitoring started, in the order flow,
// syslog (`fleet.heldKinds`): none for an id with no record. A key that every object has is no cluster id.
export function heldKindsOf(s: NetworkAgentState, id: string): readonly DataKind[] {
  const { heldKinds } = s.fleet
  return Object.prototype.hasOwnProperty.call(heldKinds, id) ? heldKinds[id] : []
}

// What a cluster's volume of each kind is counted in, as the sentence of keptVolumeProblem says it.
// (sizing.ts has these words too, but this file may not import it.)
const KEPT_NOUN: Readonly<Record<DataKind, string>> = {
  flow: 'flow records',
  syslog: 'syslog messages',
}

// How much of a kind of data a cluster keeps on machines of its own, a second: its volume when it
// answered Yes and the volume is a whole number above 0 (parseVolume), else 0.
export function keptVolume(c: Cluster, kind: DataKind): number {
  const kept = kind === 'flow' ? c.flow : c.syslog
  return kept ? parseVolume(kind === 'flow' ? c.flowRate : c.syslogRate) ?? 0 : 0
}

// Step 2's check that the clusters don't keep more than the setup expects, on step 2's own answers.
// Flow is checked first, then syslog, and the first kind that is over gives its sentence; null when
// none is. A kind the setup doesn't collect, or whose own volume doesn't read yet (step 2 says so
// first), isn't checked. Keeping all of it is fine.
export function keptVolumeProblem(s: NetworkAgentState): string | null {
  const { monitor } = s
  for (const kind of ['flow', 'syslog'] as const) {
    const total = monitor[kind] ? parseVolume(kind === 'flow' ? monitor.flowRate : monitor.syslogRate) : null
    if (total === null) continue
    const kept = monitor.clusters.reduce((sum, c) => sum + keptVolume(c, kind), 0)
    if (kept > total) {
      return `Clusters keep ${formatCount(kept)} ${KEPT_NOUN[kind]} a second, more than the ${formatCount(total)} expected in all.`
    }
  }
  return null
}

// A cluster's name owning something: "Data center's", and "West stores'" with an apostrophe alone
// after a final s. The ranges, exclusions and machines of a cluster are named with it.
export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`
}
