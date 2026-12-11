import type { MachineRole, NetworkAgentState } from '../types'

// Step 6, "Go live", for clusters: whose work each place of a role does. A role's list in
// `s.fleet.roles` holds the setup's machines and the clusters' together. An index in that list is a
// place; a slot is counted per owner (the setup's own machines, or one cluster's), in the order of
// the places, and builds the addresses. With no clusters the two are the same, which is all revision 2
// and phase 12 knew. `roleOf`'s slot, a container's key and a takeover's slot stay the place. This file
// imports nothing but the types, so any file can read the places, clusterPlan.ts among them, which
// may not import roles.ts. Every function here is pure.

// The names of the machines named for the cluster (its id in their `clusters`), in the order they
// joined, those that hold no role included.
export function clusterMachines(s: NetworkAgentState, clusterId: string): string[] {
  return s.machines.filter(({ clusters }) => clusters.includes(clusterId)).map(({ name }) => name)
}

// The clusters each place of the role works for, in list order: its machine's clusters, `[]` for a
// machine of no cluster and for a name that is no machine. While a failover machine stands in at a
// place, which is when a takeover names it (`by`) with the place's role and slot, the place works for
// the clusters of the machine that failed there, so it stays its cluster's. Settling keeps the slot
// in step with the place as the places close up, and ends the takeover with the place (settleRoles).
function clustersByPlace(s: NetworkAgentState, role: MachineRole): ReadonlyArray<readonly string[]> {
  const clustersOf = new Map<string, readonly string[]>()
  for (const { name, clusters } of s.machines) if (!clustersOf.has(name)) clustersOf.set(name, clusters)
  return s.fleet.roles[role].map((name, place) => {
    const takeover = s.recovery.takeovers.find(
      ({ by, role: taken, slot }) => by === name && taken === role && slot === place,
    )
    return clustersOf.get(takeover === undefined ? name : takeover.failed) ?? []
  })
}

// The clusters a place of `s.fleet.roles[role]` works for (clustersByPlace), and `[]` for a place
// past the end of the list.
export function placeClusters(
  s: NetworkAgentState, role: MachineRole, place: number,
): readonly string[] {
  return clustersByPlace(s, role)[place] ?? []
}

// The places of the role that work for the cluster (its id among their clusters) or, with null, for
// the setup's own (no clusters), in list order: the owner's slot i is the i-th. A cluster's own
// places, those that work for it alone, come before the ones it shares with other clusters, each
// group in list order: when a machine named for the cluster alone and a machine shared with others
// both poll for it, which settling allows only while the shared machine is too small for its
// clusters (roles.ts), the cluster's own takes the slot first, whenever it joined, so the shared
// machine polls the cluster only while the cluster has fewer machines of its own than it needs (spec
// §5, "Sharing and splitting"). A kind that is never shared, flow and syslog, has only its own, so
// its slots are in list order.
export function placesOf(
  s: NetworkAgentState, role: MachineRole, clusterId: string | null,
): number[] {
  const works = clustersByPlace(s, role).flatMap((clusters, place) => {
    const does = clusterId === null ? clusters.length === 0 : clusters.includes(clusterId)
    return does ? [{ place, shared: clusters.length > 1 }] : []
  })
  return [...works.filter(({ shared }) => !shared), ...works.filter(({ shared }) => shared)]
    .map(({ place }) => place)
}
