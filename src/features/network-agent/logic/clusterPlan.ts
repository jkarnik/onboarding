import type { Cluster, NetworkAgentState } from '../types'
import { clustersInForce, deviceCluster, keptVolume } from './clusters'
import { listenersInForce } from './discovery'
import { monitoredPingResponders } from './exclusions'
import {
  ALERT_AT, COLLECTOR_LIMIT, FLOW_PER_MACHINE, PING_LOAD, SYSLOG_PER_MACHINE, groupUse, loadsInCluster,
  totalLoad,
} from './load'
import { oncePerState } from './memo'
import { placesOf } from './places'
import { buildUnits, packUnits, splitsOf } from './plan'
import type { PlacedLoad, PlanSplit } from './plan'
import type { DataKind } from './sizing'

// Step 6, "Go live", for clusters: what each cluster in force needs on machines of its own. A cluster's
// SNMP polling is planned as the setup's is (plan.ts packs its ranges into collectors that take
// COLLECTOR_LIMIT each), over the devices that sit in it, and the flow and syslog it keeps get
// machines by the same figures per machine as the setup's. Clusters named together on a machine
// share it for SNMP polling, as one group (clusterGroups), and each of a cluster's SNMP polling
// machines takes a block of its plan (clusterShares), read from the places of the role (places.ts).
// Every function here is pure. This file imports nothing from sizing.ts but its type, because
// sizing.ts imports this one for the totals and the rows of the table.

// What one cluster needs: the devices in it that are monitored and what they load together, how many
// SNMP polling machines that takes, and how many machines take the flow and the syslog it keeps.
export interface ClusterPlan {
  readonly cluster: Cluster
  readonly devices: number
  readonly load: number
  readonly machines: number
  readonly flowMachines: number
  readonly syslogMachines: number
}

// Whether the cluster keeps this kind of data on machines of its own: it said Yes, and the setup
// collects the kind (in force, as listenersInForce has it). A kind the setup doesn't collect is never
// kept, whatever the cluster still says.
export function keepsKind(s: NetworkAgentState, c: Cluster, kind: DataKind): boolean {
  return c[kind] && listenersInForce(s)[kind]
}

const PER_MACHINE: Readonly<Record<DataKind, number>> = {
  flow: FLOW_PER_MACHINE,
  syslog: SYSLOG_PER_MACHINE,
}

// Whether a cluster is small enough to share a machine with another small one: its load is at most
// half of what one machine takes, and it keeps neither flow nor syslog on machines of its own (those
// machines are its alone). The Demo's "Connect a cluster's machine" offers the small clusters together
// by the same measure, as does its "Grow the small store clusters" (roleCapacity.ts), and step 6 tells
// a small cluster it can share (ClusterCommands.tsx).
export function canShare(s: NetworkAgentState, plan: ClusterPlan): boolean {
  return plan.load <= COLLECTOR_LIMIT / 2
    && !keepsKind(s, plan.cluster, 'flow') && !keepsKind(s, plan.cluster, 'syslog')
}

// How many machines a cluster's flow or syslog takes: none for a kind it doesn't keep, its volume over
// what one machine takes, rounded up, and one for a Yes whose volume can't be read yet (keptVolume
// says 0), because the address it will have needs a machine to live on, as with the setup's own.
function kindMachines(s: NetworkAgentState, c: Cluster, kind: DataKind): number {
  if (!keepsKind(s, c, kind)) return 0
  const volume = keptVolume(c, kind)
  return volume > 0 ? Math.ceil(volume / PER_MACHINE[kind]) : 1
}

// Whether one machine is too small to be shared by these clusters: their plans' loads together
// are at ALERT_AT or more of what one machine takes (groupUse), the condition that raises "need more
// than this machine takes" for a group of one machine (roleCapacity.ts). An id that is no plan
// counts for nothing. Read from the plans' loads and not from the settled roles, as settling asks it
// (roles.ts): a cluster's own machine comes before a machine it shares only while this is true.
export function tooSmallToShare(
  plans: readonly ClusterPlan[], clusterIds: readonly string[],
): boolean {
  const sharing = plans.filter(({ cluster }) => clusterIds.includes(cluster.id))
  return groupUse(totalLoad(sharing), 1) >= ALERT_AT
}

// How many times as much each device of a cluster the Demo's "Grow the small store clusters" has grown
// (`fleet.grownClusters`) loads: the stores' devices send four times what they did.
const GROWN_LOAD = 4

// A device a cluster's machines carry, and how it is monitored, which decides whether polling half as
// often would lighten it.
type ClusterLoad = PlacedLoad & { readonly mode: 'snmp' | 'ping' }

// What a cluster's SNMP polling machines carry: the monitored devices in it, which are polled with
// SNMP or only pinged, and the devices that answer only ping that the customer chose in it, which
// load PING_LOAD each. A device in a cluster is on the cluster's machines whatever way it is
// monitored, so none of these is in the setup's Ping only count (pingOnlyCount, sizing.ts). The loads
// of a grown cluster are GROWN_LOAD times as much, which is read here and nowhere else: the cluster's
// plan, its group and step 6 all come from these, while what a machine takes (capacityAtSettings)
// averages the devices' own loads and does not change.
function loadsOf(s: NetworkAgentState, c: Cluster): ClusterLoad[] {
  const responders = monitoredPingResponders(s)
    .filter((responder) => deviceCluster(responder, s)?.id === c.id)
    .map((device): ClusterLoad => ({ device, mode: 'ping', load: PING_LOAD }))
  const loads = [...loadsInCluster(s, c.id), ...responders]
  if (!s.fleet.grownClusters.includes(c.id)) return loads
  return loads.map((entry) => ({ ...entry, load: entry.load * GROWN_LOAD }))
}

// How many machines the loads take when they are packed as the setup's are, and how many they would
// take if every SNMP device were polled half as often (a device that is only pinged loads the same).
const machinesFor = (loads: readonly ClusterLoad[]): number =>
  packUnits(buildUnits(loads, COLLECTOR_LIMIT), COLLECTOR_LIMIT).length
const machinesAtHalf = (loads: readonly ClusterLoad[]): number =>
  machinesFor(loads.map((entry) => (entry.mode === 'snmp' ? { ...entry, load: entry.load / 2 } : entry)))

// What one of a cluster's SNMP polling machines takes of it, or several clusters' together: the
// devices and the ranges they sit in, in the order of the clusters and then of the addresses, and what
// they load together, which a grown cluster's devices send more of than the count says (loadsOf).
export interface ClusterShare {
  readonly devices: number
  readonly ranges: readonly string[]
  readonly load: number
}

interface Detail {
  readonly plan: ClusterPlan
  readonly splits: ReadonlyArray<Readonly<PlanSplit>>
  readonly atHalf: number
  // The plan's collectors, one for each of its SNMP polling machines, in the plan's order.
  readonly blocks: ReadonlyArray<ClusterShare>
}

// Each cluster in force, planned, in the order of clustersInForce. Worked out once for each state and
// shared, so every part of it is read-only.
const detailsOf = oncePerState((s): ReadonlyArray<Readonly<Detail>> =>
  clustersInForce(s).map((cluster) => {
    const loads = loadsOf(s, cluster)
    const units = buildUnits(loads, COLLECTOR_LIMIT)
    const packed = packUnits(units, COLLECTOR_LIMIT)
    const plan: ClusterPlan = {
      cluster,
      devices: loads.length,
      load: totalLoad(loads),
      machines: packed.length,
      flowMachines: kindMachines(s, cluster, 'flow'),
      syslogMachines: kindMachines(s, cluster, 'syslog'),
    }
    const blocks = packed.map((ranges): ClusterShare => ({
      devices: ranges.reduce((sum, { devices }) => sum + devices, 0),
      ranges: ranges.map(({ cidr }) => cidr),
      load: totalLoad(ranges),
    }))
    return { plan, splits: splitsOf(units), atHalf: machinesAtHalf(loads), blocks }
  }))

// The plan of each cluster in force, in its order. A cluster with no device has no SNMP polling machine
// (`machines` is 0). The list is new on each call and its plans are the ones shared for the state.
export function clusterPlans(s: NetworkAgentState): ClusterPlan[] {
  return detailsOf(s).map(({ plan }) => plan)
}

// The ranges of the clusters in force that are too big for one machine and are split across several,
// cluster by cluster, each in address order, as the setup's own are (collectorPlan's splits).
export const clusterSplits = oncePerState(
  (s): ReadonlyArray<Readonly<PlanSplit>> => detailsOf(s).flatMap(({ splits }) => splits),
)

// How many SNMP polling machines the clusters in force together would need if every SNMP device were
// polled half as often.
export function clusterWhatIf(s: NetworkAgentState): number {
  return detailsOf(s).reduce((sum, { atHalf }) => sum + atHalf, 0)
}

// What each place of SNMP polling that works for a cluster in force takes, by its index in the
// role's list: for each cluster it works for, the block of the cluster's plan at its slot, the k-th
// of the cluster's places (placesOf, places.ts) taking block k, as the setup's slot k takes
// collector k (containers.ts). A cluster too big for one machine gives each of its machines a
// block, a machine clusters share takes a block of each, and a place past the plan's blocks takes
// none of them. A cluster's own machines are its first places (placesOf), so a machine it shares with
// others takes a block of it only once its own machines have theirs. A block that no place has yet
// waits for its machine. `clusters` are the ids of the clusters whose block the place takes, which
// are the ones it polls for: a shared machine that takes none of a cluster's blocks does not poll for
// it. Worked out once for each state and shared.
export interface PlaceShare extends ClusterShare {
  readonly clusters: readonly string[]
}

const sharesByPlace = oncePerState((s): ReadonlyMap<number, PlaceShare> => {
  const shares = new Map<
    number, { devices: number; ranges: string[]; load: number; clusters: string[] }
  >()
  for (const { plan, blocks } of detailsOf(s)) {
    placesOf(s, 'snmp', plan.cluster.id).forEach((place, slot) => {
      const share = shares.get(place) ?? { devices: 0, ranges: [], load: 0, clusters: [] }
      if (slot < blocks.length) {
        share.devices += blocks[slot].devices
        share.ranges.push(...blocks[slot].ranges)
        share.load += blocks[slot].load
        share.clusters.push(plan.cluster.id)
      }
      shares.set(place, share)
    })
  }
  return shares
})

// The share of the place of SNMP polling at this index of the role's list (sharesByPlace), or null
// for a place that works for no cluster in force, which takes a block of the setup's plan instead. It
// says which clusters the place polls for (`clusters`), and what they load there (`load`), which is the
// figure the group's alert reads (groupUse), so a machine's row reads the same one.
export function clusterShareAt(s: NetworkAgentState, place: number): PlaceShare | null {
  return sharesByPlace(s).get(place) ?? null
}

// How many devices each machine at a place of a cluster's SNMP polling polls, by its name: the
// devices of its share (clusterShareAt), 868 for West's one machine and 1,720 for a machine West
// and North share. A failover machine standing in at such a place is one. A machine at no such
// place, the setup's own or a cluster's flow or syslog machine, has no entry. The record is new on
// each call.
export function clusterShares(s: NetworkAgentState): Record<string, number> {
  const shares: Record<string, number> = {}
  const byPlace = sharesByPlace(s)
  s.fleet.roles.snmp.forEach((name, place) => {
    const share = byPlace.get(place)
    if (share !== undefined) shares[name] = share.devices
  })
  return shares
}

// A group of the clusters in force for SNMP polling: clusters that share machines (spec §4), or one
// cluster alone. `clusterIds` and `label`, their names joined by " + " ("West + North"), are in the
// order of the clusters in force; `devices` and `load` are their plans' added up; `machines` are
// the machines that hold the clusters' slots of SNMP polling, the first of each one's places as
// many as its plan needs, in list order and each once; and `needs` is what their plans count, a
// machine for each cluster's whether they share it or not (spec §4, "the plan counts one machine
// for each cluster"): 2 for West + North.
export interface ClusterGroup {
  clusterIds: string[]
  label: string
  devices: number
  load: number
  machines: string[]
  needs: number
}

// The plans of the clusters in force put in groups: a list that names several of them links them,
// and clusters linked to one another through any number of lists are one group. A cluster that no
// list links to another is a group of its own. The groups, and the plans in each, are in the order
// of the plans, which is the order of the clusters in force; an id that is no cluster in force
// links nothing.
function grouped(
  plans: readonly ClusterPlan[], lists: ReadonlyArray<readonly string[]>,
): ClusterPlan[][] {
  let groups = plans.map((plan) => [plan])
  for (const list of lists) {
    const linked = groups.filter((group) => group.some(({ cluster }) => list.includes(cluster.id)))
    if (linked.length < 2) continue
    const merged = plans.filter((plan) => linked.some((group) => group.includes(plan)))
    groups = [...groups.filter((group) => !linked.includes(group)), merged]
  }
  return groups.sort((a, b) => plans.indexOf(a[0]) - plans.indexOf(b[0]))
}

// The clusters in force by group, in their order. Clusters are one group while one place of SNMP
// polling takes blocks of them together (sharesByPlace), a machine named `-e NR_CLUSTERS=west,north`
// that polls both, so a shared machine that is down, or that the failover machine stands in for,
// keeps its group, and one that stops polling a cluster, because the cluster has machines of its own
// by now, no longer joins them. Sharing is for SNMP polling only: a machine named for several
// clusters only polls them (settleRoles). The list is new on each call.
export function clusterGroups(s: NetworkAgentState): ClusterGroup[] {
  const { snmp } = s.fleet.roles
  const polled = [...sharesByPlace(s).values()].map(({ clusters }) => clusters)
  return grouped(clusterPlans(s), polled).map((plans) => {
    const held = new Set(plans.flatMap(
      ({ cluster, machines }) => placesOf(s, 'snmp', cluster.id).slice(0, machines),
    ))
    return {
      clusterIds: plans.map(({ cluster }) => cluster.id),
      label: plans.map(({ cluster }) => cluster.name).join(' + '),
      devices: plans.reduce((sum, { devices }) => sum + devices, 0),
      load: totalLoad(plans),
      machines: [...held].sort((a, b) => a - b).map((place) => snmp[place]),
      needs: plans.reduce((sum, { machines }) => sum + machines, 0),
    }
  })
}
