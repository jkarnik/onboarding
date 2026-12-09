import type { Cluster, NetworkAgentState } from '../types'
import type { Device } from './inventory'
import type { DataKind } from './sizing'
import {
  formatCount, inTargets, ipToNumber, parseTargets, parseVolume, type TargetEntry,
} from './targets'

// Step 2's clusters: groups of addresses that are told apart by name. Every function here is pure. The
// only code this file runs from another is targets.ts: monitor.ts, discovery.ts and exclusions.ts
// import this file, so it must not import any of them back (the types it takes from inventory.ts and
// sizing.ts are erased at build time, so they don't count).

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

// The cluster a device sits in, by its address, or null when it is in none.
export function deviceCluster(device: Device, s: NetworkAgentState): Cluster | null {
  const address = ipToNumber(device.ip)
  return address === null ? null : clusterOfAddress(address, s.monitor.clusters)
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
