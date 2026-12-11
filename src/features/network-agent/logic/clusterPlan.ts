import type { Cluster, DiscoverySnapshot, NetworkAgentState } from '../types'
import { clustersInForce, deviceCluster, keptVolume } from './clusters'
import { listenersInForce, snapshotDevices, snapshotPingResponders } from './discovery'
import { monitoredPingResponders } from './exclusions'
import {
  ALERT_AT, COLLECTOR_LIMIT, FLOW_PER_MACHINE, PING_LOAD, SYSLOG_PER_MACHINE, groupUse, loadsInCluster,
  totalLoad,
} from './load'
import type { LoadedDevice } from './load'
import { oncePerState } from './memo'
import { buildUnits, packUnits, splitsOf } from './packing'
import type { PlacedLoad, PlanSplit } from './packing'
import { placesOf } from './places'
import type { DataKind } from './sizing'
import { inTargets, ipToNumber, parseTargets } from './targets'
import type { TargetEntry } from './targets'

// Step 6, "Go live", for clusters: what each cluster in force needs on machines of its own. A cluster's
// SNMP polling is planned as the setup's is (packing.ts packs its ranges into collectors that
// take COLLECTOR_LIMIT each), over the devices that sit in it, and the flow and syslog it keeps get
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

// What a cluster's SNMP polling machines carry: the monitored devices in it (loadsInCluster), which are
// polled with SNMP or only pinged, and the devices that answer only ping that the customer chose in it
// (respondersIn), which load PING_LOAD each. A device in a cluster is on the cluster's machines
// whatever way it is monitored, so none of these is in the setup's Ping only count (pingOnlyCount,
// sizing.ts), except a device carried over, which the setup's machines still poll (carriedOver).
function respondersIn(s: NetworkAgentState, c: Cluster): ClusterLoad[] {
  return monitoredPingResponders(s)
    .filter((responder) => deviceCluster(responder, s)?.id === c.id)
    .map((device): ClusterLoad => ({ device, mode: 'ping', load: PING_LOAD }))
}

// The loads of a grown cluster are GROWN_LOAD times as much, which is read here and nowhere else (the
// loads of a cluster's devices and of its responders both pass through it, in detailsOf): the cluster's
// plan, its group and step 6 all come from these, while what a machine takes (capacityAtSettings)
// averages the devices' own loads and does not change.
function grownLoads<T extends { readonly load: number }>(
  s: NetworkAgentState, c: Cluster, loads: readonly T[],
): T[] {
  if (!s.fleet.grownClusters.includes(c.id)) return [...loads]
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
// they load together, which a grown cluster's devices send more of than the count says (grownLoads).
export interface ClusterShare {
  readonly devices: number
  readonly ranges: readonly string[]
  readonly load: number
}

// A cluster added or widened after go live (spec §4, "Editing later"): the devices that were monitored
// before keep being polled by the machines that polled them until the cluster's machine for their
// block connects, and the ones monitored for the first time wait for it. The state keeps no record of
// the move, so a device is carried while all of this holds: it is monitored and sits in a cluster in
// force, the discovery go live started with (`golive.baseline`) found it outside that cluster, the
// customer didn't include it by hand (`review.included`), and the slot of the cluster's places that
// its block maps to (sharesByPlace) holds no machine yet. The cost of keeping no record: a device the
// customer included by hand before go live waits, and one that a rule removed and a later change
// lets in is carried.

// What the baseline of go live found, which is read once for each snapshot: the ids of its devices,
// those found by SNMP and those that answer only ping, and the ranges its clusters held.
interface Baseline {
  readonly found: ReadonlySet<string>
  readonly clusters: ReadonlyArray<Readonly<{ id: string; entries: TargetEntry[] }>>
}

const baselines = new WeakMap<DiscoverySnapshot, Baseline>()

function baselineOf(snapshot: DiscoverySnapshot): Baseline {
  let kept = baselines.get(snapshot)
  if (kept === undefined) {
    const found = [...snapshotDevices(snapshot), ...snapshotPingResponders(snapshot)]
    kept = {
      found: new Set(found.map(({ id }) => id)),
      clusters: (snapshot.clusters ?? []).map(
        ({ id, targetsText }) => ({ id, entries: parseTargets(targetsText).entries }),
      ),
    }
    baselines.set(snapshot, kept)
  }
  return kept
}

type Addressed = Readonly<{ id: string; ip: string }>

// Whether the baseline found the device outside the cluster, and so it was polled before by machines
// that are not the cluster's. A device the baseline didn't find, such as one in a range added since, was
// not polled before.
function foundOutside(baseline: Baseline, device: Addressed, clusterId: string): boolean {
  if (!baseline.found.has(device.id)) return false
  const address = ipToNumber(device.ip)
  const was = baseline.clusters.find(({ entries }) => address !== null && inTargets(entries, address))
  return was?.id !== clusterId
}

// The index of the block of a cluster's plan that holds a device's address, which is the slot of the
// cluster's places that polls it, or -1 for an address no block holds. Blocks are the ranges the plan
// cut, so every monitored device of the cluster is in one.
function blockFinder(blocks: ReadonlyArray<ClusterShare>): (device: Addressed) => number {
  const entries = blocks.map(({ ranges }) => parseTargets(ranges.join('\n')).entries)
  return ({ ip }) => {
    const address = ipToNumber(ip)
    return address === null ? -1 : entries.findIndex((held) => inTargets(held, address))
  }
}

// The monitored devices of one cluster whose block has no machine yet, told apart: the ones carried
// over, which the setup's machines still poll (the devices found by discovery, polled with SNMP or only
// pinged, and the devices that answer only ping, each as it is loaded), and the ids of the rest, which
// wait for the machine.
interface Awaiting {
  readonly carried: ReadonlyArray<Readonly<LoadedDevice>>
  readonly carriedResponders: ReadonlyArray<Readonly<ClusterLoad>>
  readonly waiting: readonly string[]
}

const NONE_AWAITING: Awaiting = { carried: [], carriedResponders: [], waiting: [] }

// What a cluster's devices are in the states of their blocks: the block at slot k is polled by the
// cluster's k-th place, so a block whose slot has no place yet has its devices carried or waiting.
function awaitingIn(
  s: NetworkAgentState, cluster: Cluster, blocks: ReadonlyArray<ClusterShare>,
  found: ReadonlyArray<Readonly<LoadedDevice>>, responders: ReadonlyArray<ClusterLoad>,
): Awaiting {
  const placed = placesOf(s, 'snmp', cluster.id).length
  if (placed >= blocks.length) return NONE_AWAITING
  const { baseline } = s.golive
  const before = baseline === null ? null : baselineOf(baseline)
  const included = new Set(s.review.included)
  const blockOf = blockFinder(blocks)
  const fateOf = (device: Addressed): 'polled' | 'carried' | 'waiting' => {
    const slot = blockOf(device)
    if (slot < 0 || slot < placed) return 'polled'
    const carried =
      before !== null && !included.has(device.id) && foundOutside(before, device, cluster.id)
    return carried ? 'carried' : 'waiting'
  }
  const waiting: string[] = []
  const carry = <T extends { readonly device: Addressed }>(loads: ReadonlyArray<T>): T[] =>
    loads.filter(({ device }) => {
      const fate = fateOf(device)
      if (fate === 'waiting') waiting.push(device.id)
      return fate === 'carried'
    })
  return { carried: carry(found), carriedResponders: carry(responders), waiting }
}

interface Detail {
  readonly plan: ClusterPlan
  readonly splits: ReadonlyArray<Readonly<PlanSplit>>
  readonly atHalf: number
  // The plan's collectors, one for each of its SNMP polling machines, in the plan's order.
  readonly blocks: ReadonlyArray<ClusterShare>
  // The devices of the plan whose block has no machine yet: carried over, or waiting.
  readonly awaiting: Awaiting
}

// Each cluster in force, planned, in the order of clustersInForce. Worked out once for each state and
// shared, so every part of it is read-only.
const detailsOf = oncePerState((s): ReadonlyArray<Readonly<Detail>> =>
  clustersInForce(s).map((cluster) => {
    const found = grownLoads(s, cluster, loadsInCluster(s, cluster.id))
    const responders = grownLoads(s, cluster, respondersIn(s, cluster))
    const loads: ClusterLoad[] = [...found, ...responders]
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
    const awaiting = awaitingIn(s, cluster, blocks, found, responders)
    return { plan, splits: splitsOf(units), atHalf: machinesAtHalf(loads), blocks, awaiting }
  }))

// The ids of the devices that were monitored before a cluster in force took them and whose block has
// no machine of the cluster yet: they are still polled by the machines that polled them, and counted
// there, until the machine for their block connects, and then they move to it. They come in the order
// of the clusters, each one's devices found by SNMP discovery first and then those that answer only
// ping. The list is new on each call.
export function carriedOver(s: NetworkAgentState): string[] {
  return detailsOf(s).flatMap(({ awaiting }) =>
    [...awaiting.carried, ...awaiting.carriedResponders].map(({ device }) => device.id))
}

// The carried devices that are polled with SNMP, as the cluster loads them (a grown cluster's at four
// times, grownLoads): the entries the setup's SNMP polling machines carry for the clusters, which the
// setup's plan takes in place of the state's own entries of the same devices (setupSnmpLoads, plan.ts).
// Shared, so read-only.
export const carriedSnmpLoads = oncePerState(
  (s): ReadonlyArray<Readonly<LoadedDevice>> =>
    detailsOf(s).flatMap(({ awaiting }) => awaiting.carried.filter(({ mode }) => mode === 'snmp')),
)

// What the carried devices of these clusters load together, the ones the setup's machines still poll
// for them, as the clusters load them (a grown cluster's at four times, grownLoads): the part of
// a group's load (clusterGroups) that none of the group's machines holds yet, which its alert leaves
// out (roleCapacity.ts). An id that is no cluster in force counts for nothing.
export function carriedLoadIn(s: NetworkAgentState, clusterIds: readonly string[]): number {
  return totalLoad(detailsOf(s)
    .filter(({ plan }) => clusterIds.includes(plan.cluster.id))
    .flatMap(({ awaiting }) => [...awaiting.carried, ...awaiting.carriedResponders]))
}

// How many of the carried devices are only pinged, those moved to ping only or whose profile has SNMP
// off and those that answer only ping: they stay on the setup's Ping only machines (pingOnlyCount,
// sizing.ts).
export const carriedPingOnlyCount = oncePerState((s): number =>
  detailsOf(s).reduce((sum, { awaiting }) => {
    const moved = awaiting.carried.filter(({ mode }) => mode === 'ping').length
    return sum + moved + awaiting.carriedResponders.length
  }, 0))

// How many devices each cluster in force still has carried over, by how the setup's machines poll them
// (carriedOver): `snmp` are polled with SNMP and `ping` are only pinged. Only a cluster with some
// carried is here, in the order of the clusters. Step 6's rows say them (sizing.ts). Shared, so
// read-only.
export interface CarriedDevices {
  readonly cluster: Cluster
  readonly snmp: number
  readonly ping: number
}

export const carriedDevices = oncePerState((s): ReadonlyArray<Readonly<CarriedDevices>> =>
  detailsOf(s).flatMap(({ plan, awaiting }): CarriedDevices[] => {
    const snmp = awaiting.carried.filter(({ mode }) => mode === 'snmp').length
    const ping = awaiting.carried.length - snmp + awaiting.carriedResponders.length
    return snmp + ping === 0 ? [] : [{ cluster: plan.cluster, snmp, ping }]
  }))

// The ids of the cluster's monitored devices that weren't monitored before and wait for the machine for
// their block, which nobody polls until it connects, in the order carriedOver has them. None for an
// id that is no cluster in force, and for a cluster whose blocks all have their machines. A device
// that waits has its credential from the cluster's list at once (answeredTo reads step 2 as saved).
export function clusterWaiting(s: NetworkAgentState, clusterId: string): string[] {
  const detail = detailsOf(s).find(({ plan }) => plan.cluster.id === clusterId)
  return detail === undefined ? [] : [...detail.awaiting.waiting]
}

// The plan of each cluster in force, in its order. A cluster with no device has no SNMP polling machine
// (`machines` is 0). The list is new on each call and its plans are the ones shared for the state.
export function clusterPlans(s: NetworkAgentState): ClusterPlan[] {
  return detailsOf(s).map(({ plan }) => plan)
}

// A cluster in force whose flow or syslog moved onto machines of its own after go live (spec §4,
// "Editing later"): its devices keep sending to the setup's machines until the customer points them
// at the cluster's machines' addresses, as those connect. `kinds` are the kinds still waiting, flow
// then syslog; `held` and `need` add up over them, the places of each kind that are held (capped at
// its need) and the machines it needs (`flowMachines`, `syslogMachines`); and `volume` is the part of
// each kind its machines don't take yet, which the setup's machines keep, 0 for a kind not waiting.
export interface CarriedCluster {
  cluster: Cluster
  kinds: DataKind[]
  held: number
  need: number
  volume: Record<DataKind, number>
}

const DATA_KINDS: readonly DataKind[] = ['flow', 'syslog']

// The clusters in force whose flow or syslog is carried by the setup's machines, in their order. Once
// monitoring has started, a cluster carries a kind that the setup collected when it started
// (`golive.baseline`) and the cluster didn't keep then (it is not among the baseline's clusters, or
// answered No to it), which it keeps now (keepsKind), while fewer of its places of the kind are held
// (placesOf) than it needs. A cluster that kept the kind from the start carries nothing: its devices
// were pointed at its own machines. The state keeps no record of the move, so the carry lasts exactly
// while all of this holds. The cost: a cluster that grows past its machines later shows the carry
// again. Nothing is carried before monitoring starts, nor in a save made before the baseline was kept.
// The list is new on each call.
export function carriedClusters(s: NetworkAgentState): CarriedCluster[] {
  const { baseline } = s.golive
  if (baseline === null) return []
  const before = new Map((baseline.clusters ?? []).map((kept) => [kept.id, kept]))
  return detailsOf(s).flatMap(({ plan }): CarriedCluster[] => {
    const { cluster } = plan
    const carried: CarriedCluster = {
      cluster, kinds: [], held: 0, need: 0, volume: { flow: 0, syslog: 0 },
    }
    for (const kind of DATA_KINDS) {
      const need = kind === 'flow' ? plan.flowMachines : plan.syslogMachines
      const kept = before.get(cluster.id)?.[kind] === true
      if (!baseline[kind] || kept || !keepsKind(s, cluster, kind)) continue
      const held = Math.min(placesOf(s, kind, cluster.id).length, need)
      if (held >= need) continue
      carried.kinds.push(kind)
      carried.held += held
      carried.need += need
      carried.volume[kind] = Math.round(keptVolume(cluster, kind) * (need - held) / need)
    }
    return carried.kinds.length === 0 ? [] : [carried]
  })
}

// The totals of what the clusters' machines don't take yet, by kind, worked out once for each state.
const carriedTotals = oncePerState((s): Readonly<Record<DataKind, number>> => {
  const totals: Record<DataKind, number> = { flow: 0, syslog: 0 }
  for (const { volume } of carriedClusters(s)) {
    for (const kind of DATA_KINDS) totals[kind] += volume[kind]
  }
  return totals
})

// How much of a kind of data a second the clusters' devices still send to the setup's machines, which
// the setup's flow and syslog machines keep carrying until the clusters' own take it (roleLoads,
// sizing.ts): the sum of the clusters' `volume` for the kind, 0 when none is carried.
export function carriedVolume(s: NetworkAgentState, kind: DataKind): number {
  return carriedTotals(s)[kind]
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
// waits for its machine, and none of its devices is on a share: the ones monitored before are carried
// over meanwhile, and the others wait (carriedOver, clusterWaiting). `clusters` are the ids of the
// clusters whose block the place takes, which are the ones it polls for: a shared machine that takes
// none of a cluster's blocks does not poll for it. Worked out once for each state and shared.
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
