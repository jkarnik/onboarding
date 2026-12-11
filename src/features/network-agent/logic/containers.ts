import type { MachineRole, NetworkAgentState } from '../types'
import { clusterPlans, clusterShareAt, clusterShares, keepsKind } from './clusterPlan'
import { clustersInForce, keptVolume } from './clusters'
import { takeAnswersInForce } from './discovery'
import { placeClusters, placesOf } from './places'
import { collectorPlan } from './plan'
import type { PlannedCollector } from './plan'
import { MACHINE_ROLES, clusterRoleFill, roleFill, roleOf } from './roles'
import { VOLUME_NOUN, roleLoads, roleNeeds, volumeText } from './sizing'
import type { DataKind } from './sizing'
import { countOf } from './targets'

// Step 6, "Go live": the containers. Each machine that does work runs one worker container, and
// monitoring starts with the machines that are in; the rest start as they join. The failover
// machine runs none until it is needed. Only how far each container has got is saved
// (NetworkAgentState.fleet.containers in types.ts): its ticks since it started, by a key made of
// the role, the slot and the machine. Whether a container waits, is ready, starting or running,
// and the share of the work it has, are worked out from the roles and the plan each time. It must
// not import the store or the normalizers: the normalizer of the fleet imports
// CONTAINER_START_TICKS from here. Every function here is pure.

// How many ticks a container is "Starting" after it starts: 6 ticks of 500 ms, which is 3 s, as
// long as a round 1 collector takes. At this count it is "Running" and stays there, so the ticks of
// a started container go from 0 up to this number and no further.
export const CONTAINER_START_TICKS = 6

// The key a container is saved under in NetworkAgentState.fleet.containers: its role, a dash, the
// slot its machine holds in the role (from 0), `@` and the machine's name, as in
// `snmp-0@nyc-netagent-01`. A machine that takes another slot, or another role, has another key, so
// its container starts again. The normalizer of a saved state accepts this shape only.
export function containerKey(role: MachineRole, slot: number, machine: string): string {
  return `${role}-${slot}@${machine}`
}

// How far the container of a machine has come. `waiting`: the machine holds no role, or is offline,
// so it runs nothing. `ready`: it holds a role and monitoring has not been started. `starting`:
// monitoring is started and its container has had fewer than CONTAINER_START_TICKS ticks since it
// started. `running`: it has had them all. `standby`: the machine is the failover one, which stands
// in for any machine and has no work, and so no container, until one is lost.
export type ContainerStatus = 'waiting' | 'ready' | 'starting' | 'running' | 'standby'

// Whether a machine has joined and is connected, which is when it can do the work of its role. An
// offline machine keeps its role and its slot (settleRoles) but runs nothing while it is down.
export function isConnected(s: NetworkAgentState, name: string): boolean {
  return s.machines.some((machine) => machine.name === name && machine.status === 'connected')
}

// The key of every container the roles ask for: one for each machine that does work and is
// connected, in the order of the roles and the slots. The failover machine has none, because it
// runs nothing until it is needed.
function containerKeys(s: NetworkAgentState): string[] {
  return MACHINE_ROLES.filter((role) => role !== 'failover').flatMap((role) =>
    s.fleet.roles[role].flatMap((name, slot) =>
      isConnected(s, name) ? [containerKey(role, slot, name)] : [],
    ),
  )
}

// The status of the container on a machine. A key with no entry yet is a container that has only
// now been given its role, say by a machine that has just joined: it is starting, at no ticks, and
// the next tick saves it. A name that is no machine waits, like a machine with no role.
export function containerStatus(s: NetworkAgentState, name: string): ContainerStatus {
  const held = roleOf(s, name)
  if (held === null || !isConnected(s, name)) return 'waiting'
  if (held.role === 'failover') return 'standby'
  if (!s.golive.started) return 'ready'
  const ticks = s.fleet.containers[containerKey(held.role, held.slot, name)] ?? 0
  return ticks >= CONTAINER_START_TICKS ? 'running' : 'starting'
}

// What a machine takes of the work, for the screen to say and the diagrams to draw. `role` and
// `slot` are where it stands, as roleOf gives them, so the slot is its place in the role's list,
// the setup's and the clusters' together (places.ts). An SNMP machine has `devices` and the
// `ranges` they sit in, as the setup's plan or its clusters' plans give them (snmpShare). A Ping
// only machine has `devices` and no ranges, as the devices that are only pinged are shared out
// whole. A flow or syslog machine has `perSecond`, the records or messages a second it takes.
// `text` says it in words. The failover machine takes none.
export interface MachineShare {
  role: MachineRole
  slot: number
  devices?: number
  ranges?: string[]
  perSecond?: number
  text: string
}

// The block of the plan that a slot of the setup's SNMP polling takes, or null for a slot the plan
// has no block for: slot k, the k-th of the setup's places in the role's list (placesOf,
// places.ts), takes collector k. The plan can shrink under the roles, say when polling is slowed,
// and the roles are settled on the next tick.
function blockAt(s: NetworkAgentState, slot: number): Readonly<PlannedCollector> | null {
  const { collectors } = collectorPlan(s)
  return slot < collectors.length ? collectors[slot] : null
}

// What a place of the setup's SNMP polling takes: the block of its slot (blockAt), its devices and
// its ranges, and nothing at a place that is not the setup's or a slot the plan has no block for.
function setupShareAt(
  s: NetworkAgentState, place: number,
): { devices: number; ranges: readonly string[] } {
  const slot = placesOf(s, 'snmp', null).indexOf(place)
  const block = slot === -1 ? null : blockAt(s, slot)
  if (block === null) return { devices: 0, ranges: [] }
  return { devices: block.devices, ranges: block.ranges.map(({ cidr }) => cidr) }
}

// The share of the SNMP machine at a place of the role: a place of a cluster's takes the blocks of
// its clusters' plans at its slots (clusterShareAt, clusterPlan.ts), "868 devices" for West's
// machine and West's and North's together for a machine they share, which is its clusterShares
// entry, and a place of the setup's takes the block of its slot of the setup's plan (setupShareAt).
function snmpShare(s: NetworkAgentState, place: number): MachineShare {
  const { devices, ranges } = clusterShareAt(s, place) ?? setupShareAt(s, place)
  const text = countOf(devices, 'device')
  return { role: 'snmp', slot: place, devices, ranges: [...ranges], text }
}

// The share of a Ping only machine: the devices that are only pinged (roleLoads), shared out over
// the machines that hold the role's slots (roleFill) as the load of flow is (liveShare), so the one
// that is in takes them all until the next joins, and a machine that is down keeps its slot and its
// share. The devices go whole, the first slots taking the odd ones, so none is lost. A slot the
// plan has no place for takes none. A device has no range of its own on the card: they come from
// every subnet, so `ranges` is empty.
function pingShare(s: NetworkAgentState, slot: number): MachineShare {
  const { held } = roleFill(s).ping
  const load = roleLoads(s).ping
  const devices = slot < held ? Math.floor(load / held) + (slot < load % held ? 1 : 0) : 0
  return { role: 'ping', slot, devices, ranges: [], text: countOf(devices, 'device') }
}

// What each machine of flow or of syslog takes now: the load over the machines that hold the
// role's slots (roleFill), whatever their status. A machine that is down keeps its slot until
// another takes over or replaces it, and its share waits for it, so the others do not take it up.
// A slot no machine holds yet takes none: flow raised to 15,000 records a second needs 9 machines,
// so it is 1,875 each with 8 in and 1,667 each once the ninth joins. `perSecond` is null and
// `text` is NO_VOLUME when the load can't be read (a Yes with no number) or no machine holds a
// slot yet. The cards (dataShare) and the diagrams (routing.ts) both say it this way. With an id it
// is a cluster's: its own load (clusterLoad) over its own machines that hold its slots
// (clusterRoleFill), and no share for an id that is no cluster in force.
export function liveShare(
  s: NetworkAgentState, kind: DataKind, clusterId: string | null = null,
): { perSecond: number | null; text: string } {
  const load = clusterId === null ? roleLoads(s)[kind] : clusterLoad(s, kind, clusterId)
  const { held } = clusterId === null ? roleFill(s)[kind] : clusterRoleFill(s, clusterId)[kind]
  const perSecond = load === null || held === 0 ? null : Math.round(load / held)
  return { perSecond, text: volumeText(perSecond, VOLUME_NOUN[kind]) }
}

// What a cluster's own machines carry of a kind of data each second: the volume it keeps
// (keptVolume), which a diagram of the cluster gives as its total. A kind it keeps with a volume
// that can't be read has none, null, as the setup's (roleLoads), and so do a kind it doesn't keep
// and an id that is no cluster in force.
export function clusterLoad(
  s: NetworkAgentState, kind: DataKind, clusterId: string,
): number | null {
  const cluster = clustersInForce(s).find(({ id }) => id === clusterId)
  if (cluster === undefined || !keepsKind(s, cluster, kind)) return null
  const kept = keptVolume(cluster, kind)
  return kept > 0 ? kept : null
}

// The share of the flow or syslog machine at a place of the role: the live share of the kind
// (liveShare) for whoever the place works for, the setup or a cluster (placeClusters, places.ts),
// the same for each of their machines.
function dataShare(s: NetworkAgentState, role: DataKind, place: number): MachineShare {
  const [clusterId = null] = placeClusters(s, role, place)
  const { perSecond, text } = liveShare(s, role, clusterId)
  return perSecond === null ? { role, slot: place, text } : { role, slot: place, perSecond, text }
}

// The share of the work a machine takes, or null for a machine that holds no role. A Ping only
// machine takes the devices that are only pinged (pingShare), as an SNMP one takes its block, and
// a cluster's flow or syslog machine takes its cluster's live share (dataShare).
export function machineShare(s: NetworkAgentState, name: string): MachineShare | null {
  const held = roleOf(s, name)
  if (held === null) return null
  const { role, slot } = held
  if (role === 'snmp') return snmpShare(s, slot)
  if (role === 'ping') return pingShare(s, slot)
  if (role === 'failover') return { role, slot, text: 'none; stands in for any machine' }
  return dataShare(s, role, slot)
}

// How many devices the machines that are in can take now: the blocks of the plan held by the SNMP
// machines that are connected, each the block of its slot of the setup's (blockAt), 710 with only
// the first; the shares of the clusters' SNMP machines that are connected (clusterShares), each the
// blocks of its clusters' plans at its slots, 868 with West's one machine; and the devices the
// connected Ping only machines share. A block with no machine yet waits for one, a cluster's for
// one of the cluster's own, and the devices that are only pinged wait until a Ping only machine
// joins.
export function fitsNow(s: NetworkAgentState): number {
  const { snmp } = s.fleet.roles
  const polled = placesOf(s, 'snmp', null).reduce((total, place, slot) => {
    const block = isConnected(s, snmp[place]) ? blockAt(s, slot) : null
    return block === null ? total : total + block.devices
  }, 0)
  const shares = clusterShares(s)
  const inClusters = Object.keys(shares).reduce(
    (total, name) => (isConnected(s, name) ? total + shares[name] : total), polled,
  )
  return s.fleet.roles.ping.reduce((total, name, slot) => {
    const share = isConnected(s, name) ? pingShare(s, slot) : null
    return share === null ? total : total + (share.devices ?? 0)
  }, inClusters)
}

// Whether every machine that does work is in: each slot the plan needs of SNMP polling, ping only,
// flow and syslog has a connected machine, and so does each slot every cluster in force needs of
// its SNMP polling, flow and syslog (clusterRoleFill). The failover machine stands in for any of
// them and is not needed. What the plan needs is known once discovery is done, which the caller
// has asked.
function everyMachineIn(s: NetworkAgentState): boolean {
  const fill = roleFill(s)
  const setupIn = MACHINE_ROLES.filter((role) => role !== 'failover').every(
    (role) => fill[role].connected === fill[role].need,
  )
  return setupIn && clustersInForce(s).every(({ id }) =>
    Object.values(clusterRoleFill(s, id)).every(({ connected, need }) => connected === need),
  )
}

// The label of the main button of step 6. While a machine that does work is still to join it says
// that monitoring starts with what fits now, the devices of the machines that are in (710 with only
// the first). Once every one is in, the clusters' too, it counts all the devices the plan monitors
// (9,870): the ones the setup's plan polls with SNMP, the ones that are only pinged and the ones in
// the clusters' plans (clusterPlans). The screen asks canStartRoles first: until discovery is done
// the plan isn't known, so there is nothing true for this to say.
export function startRolesLabel(s: NetworkAgentState): string {
  if (everyMachineIn(s)) {
    const inClusters = clusterPlans(s).reduce((sum, { devices }) => sum + devices, 0)
    const all = collectorPlan(s).devices + roleLoads(s).ping + inClusters
    return `Start monitoring (${countOf(all, 'device')})`
  }
  return `Start monitoring what fits now (${countOf(fitsNow(s), 'device')})`
}

// The machines that hold the slots of flow or of syslog, the setup's own or, with an id, a
// cluster's, in slot order, and whether each is connected. Each slot receives at an address of its
// own (addressIp, routing.ts), so these are the holders of the kind's addresses. They are at the
// first `need` of the owner's places in the role's list (placesOf, places.ts), by the setup's need
// (roleNeeds) or the cluster's (clusterRoleFill): a machine past them, which the next settling
// gives up, holds none, so a mistyped volume that plans thousands of machines lists only the ones
// that joined, and the setup's slots and a cluster's are never held by each other's machines. A
// holder that is down keeps its slot and its address. A kind that is off, or that the cluster
// doesn't keep, has no slots, whatever its roles still list: that gives null, as an id that is no
// cluster in force does. The start (canStartRoles) and the addresses the screens show (addresses
// and clusterAddresses, routing.ts) both read the holders here, so they cannot disagree.
export function addressHolders(
  s: NetworkAgentState, kind: DataKind, clusterId: string | null = null,
): Array<{ name: string; connected: boolean }> | null {
  const need = clusterId === null ? roleNeeds(s)[kind] : clusterRoleFill(s, clusterId)[kind].need
  if (need === 0) return null
  const list = s.fleet.roles[kind]
  return placesOf(s, kind, clusterId)
    .slice(0, need)
    .map((place) => ({ name: list[place], connected: isConnected(s, list[place]) }))
}

// Whether a machine of flow or of syslog is in: one that holds a slot of a kind that is on, the
// setup's or a cluster's, and is connected, whatever its slot, since each receives at its own
// address.
function dataMachineIn(s: NetworkAgentState): boolean {
  const owners = [null, ...clustersInForce(s).map(({ id }) => id)]
  return owners.some((owner) => (['flow', 'syslog'] as const).some(
    (kind) => addressHolders(s, kind, owner)?.some(({ connected }) => connected) === true,
  ))
}

// Whether the customer can start monitoring now: it has not started, discovery is done, and
// something fits, which is a device, polled or only pinged, on a machine that is in or a flow or
// syslog machine that is.
// Starting is once: after it, the containers that are up are not started again, and the machines
// that join later start on their own.
export function canStartRoles(s: NetworkAgentState): boolean {
  if (s.golive.started || s.discovery.status !== 'done') return false
  return fitsNow(s) > 0 || dataMachineIn(s)
}

// Starts monitoring: the setup is finished (`status` is live), and the container of every machine that
// does work and is connected starts, at no ticks. The machines still to join start on their own when
// they do. The step 2 answers it starts with, the discovery's snapshot, are kept as the baseline that
// later changes to step 2 are compared with, and they are the answers in force that the screen sized
// the plan by (takeAnswersInForce), so the press starts what step 6 showed: the answers step 2 saved,
// as discovery is done by the time it can start, and never an edit of step 2 that is not saved, which
// the screen did not show and which stays waiting for step 2's own button. Round 1's start took step
// 2's as the customer left it instead. The go-live part is marked started, with the baseline. If
// monitoring cannot be started, the same state comes back.
export function startRoles(s: NetworkAgentState): NetworkAgentState {
  if (!canStartRoles(s)) return s
  const taken = takeAnswersInForce(s)
  const containers: Record<string, number> = {}
  for (const key of containerKeys(taken)) containers[key] = 0
  const golive = { started: true, baseline: taken.discovery.snapshot }
  return { ...taken, status: 'live', golive, fleet: { ...taken.fleet, containers } }
}

// One tick of the containers once monitoring has started. Every container the roles ask for is
// saved under its key. One that is new there is added at no ticks, and each one below
// CONTAINER_START_TICKS goes up by one tick, the new one too, so a container is starting for
// CONTAINER_START_TICKS ticks from when its machine is given the role, whether the start or a
// machine that joined later gave it. The keys that no container has now are dropped, so a machine
// that took another slot or role starts again under its new key and the old entry goes, and one
// that went offline loses its entry and starts again when it is back. Before the start, or with
// nothing to change, the same state comes back, so the store skips the write.
export function advanceContainers(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started) return s
  const before = s.fleet.containers
  const after: Record<string, number> = {}
  for (const key of containerKeys(s)) {
    after[key] = Math.min((before[key] ?? 0) + 1, CONTAINER_START_TICKS)
  }
  const keys = Object.keys(after)
  const unchanged =
    keys.length === Object.keys(before).length && keys.every((key) => after[key] === before[key])
  return unchanged ? s : { ...s, fleet: { ...s.fleet, containers: after } }
}
