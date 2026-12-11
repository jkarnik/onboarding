import type { Cluster, NetworkAgentState, RecoveryState } from '../types'
import { keepsKind } from './clusterPlan'
import { clustersInForce, possessive } from './clusters'
import { isConnected, machineShare } from './containers'
import { devicesPolledBy } from './deviceStatus'
import { setupHistory } from './history'
import { isMachineFailed } from './machines'
import { placeClusters } from './places'
import { listOf } from './planText'
import { WORK_WORDS, clusterStandIns, isWorkRole, roleOf, waitingWork } from './roles'
import type { WorkRole } from './roles'
import { addressOfMachine } from './routing'
import type { AddressInfo, AddressKind } from './routing'
import { inOtherNetwork, trapAddressesHeld } from './trapAddresses'
import { standsInFor } from './upgrade'

// A machine that stops responding (step 8), on the roles. While a failover machine is free it takes
// over at once: in the roles it takes the failed machine's role and slot, and with the slot go the
// container, the share of the work and any address the slot holds, so no device is pointed anywhere
// new. The failed machine waits, offline, in the failover list, or in no role when the place is a
// cluster's: there the failover machine stands in until the cluster has a machine again, which takes
// the place back (recovery.ts, settleRoles), and is still the setup's failover machine meanwhile
// (roleFill). Without a free failover machine the failed machine keeps its slot and its work waits,
// for its replacement (recovery.ts), which takes the slot back when it joins, or for a free failover
// machine: one that comes back, joins, or is let go by the plan, or whose part in a rolling upgrade
// is over. At a cluster's place it waits for a machine of the cluster too: a connected one with no
// role takes the place at the next settling (settleRoles), which is what the banner's "set up another
// machine for <cluster>" asks for. A failover machine that stands in for a machine that is upgrading,
// or is upgrading itself (upgrade.ts), is busy, so it is not free. Settling the roles (settleRoles)
// never gives an offline machine a slot it did not hold, nor fills a gap with one. It takes a setup
// machine out of its slot only when the plan drops that slot, and then nothing of it waits; a
// cluster's offline machine also loses its place to a connected machine of the cluster with no role.
// What is saved is the machine's status, the roles and the takeovers (RecoveryState in types.ts), and
// the banners are worked out from them. It must not import the store or the normalizers: recovery.ts
// imports it, and the normalizer of the recovery state imports recovery.ts. It reads who stands in
// from upgrade.ts, which must not import it back. The Demo can also put a cluster in another network than
// the failover machine's (putInOtherNetwork), which records the cluster in `otherNetwork` of the fleet.
// The failover machine can't take over the cluster's addresses then (inOtherNetwork, trapAddresses.ts):
// it never takes a flow or syslog place of the cluster's (outOfReach), so the machine that failed there
// keeps the place and its work waits, and at the cluster's first SNMP polling place it stands in without
// the trap address. Every function here is pure.

// Whether the Demo's "Fail a machine" can fail a machine now: monitoring has started, and the
// machine has joined, is connected and has not failed already.
export function canFailMachine(s: NetworkAgentState, name: string): boolean {
  return s.golive.started && isConnected(s, name) && !isMachineFailed(s, name)
}

// The failover machine that takes over next: the first in the failover list that is connected, has
// not failed and is not busy with a rolling upgrade, or null when none is free. A failed machine
// waits in the list offline, so it is passed over. One that stands in for the machine now upgrading
// (standsInFor, upgrade.ts), or is the machine upgrading, can't take on more work until its part is
// over, so the work waits, and the tick hands it over once the machine is free.
function freeFailover(s: NetworkAgentState): string | null {
  const busy = [standsInFor(s)?.by, s.upgrade.current]
  const free = s.fleet.roles.failover.find(
    (name) => isConnected(s, name) && !isMachineFailed(s, name) && !busy.includes(name),
  )
  return free ?? null
}

// Whether something of a failed machine waits for it: its work, which keeps its slot while no failover
// machine is free to take it or none can (outOfReach), or the trap address of a cluster in another
// network, which it keeps while the failover machine stands in at its place (clusterTrapAddress,
// trapAddresses.ts), so the traps sent there aren't received. It is what the row of the Integrations
// page calls needing attention (needsAttention, summary.ts).
export const workWaits = (s: NetworkAgentState): boolean =>
  waitingWork(s).length > 0 || s.recovery.failed.some((name) => trapAddressesHeld(s, name).length > 0)

// A saved version of the setup as a banner cites it: its number and when it was saved.
interface CitedVersion {
  version: number
  when: string
}

// The newest saved version of the setup and when it was saved, as the history gives them, which are
// the figures of the line a replacement shows (restoredText, recovery.ts), or null for a history
// with no version.
function latestSaved(s: NetworkAgentState): CitedVersion | null {
  const versions = setupHistory(s)
  if (versions.length === 0) return null
  const { version, when } = versions[versions.length - 1]
  return { version, when }
}

// Whether the failover machine can't take over the place: one of flow or syslog that works for a
// cluster in another network than the failover machine's (inOtherNetwork, trapAddresses.ts), whose
// address it can't take. The machine that failed there keeps the place and its address, and its work
// waits until the machine is back or replaced, while the failover machine stays free for any other.
function outOfReach(s: NetworkAgentState, role: WorkRole, slot: number): boolean {
  if (role !== 'flow' && role !== 'syslog') return false
  return placeClusters(s, role, slot).some((id) => inOtherNetwork(s, id))
}

// A failover machine takes over the work of a failed machine: it takes the failed machine's role and
// slot, and the failed machine goes to the end of the failover list, after the failover machines that
// are connected, to wait offline for its replacement. At a cluster's place, of any role, it waits
// offline in no role instead, as a cluster's machine never takes failover: the failover machine stands
// in there only until the cluster has a machine again (clusterStandIns, roles.ts). The takeover is
// recorded, in place of any the failed machine had, with the saved version the work is restored from
// (`saved`), which it keeps. The container is keyed by the slot, so the failover machine's starts as
// the slot's (containers.ts), and a slot of flow or syslog has an address of its own (addresses and
// clusterAddresses, routing.ts), which goes with it while every other slot keeps its own. A place out
// of its reach (outOfReach) is not taken over: the same state comes back.
function takeOver(
  s: NetworkAgentState, failed: string, by: string, saved: CitedVersion | null,
): NetworkAgentState {
  const held = roleOf(s, failed)
  if (held === null || !isWorkRole(held.role) || outOfReach(s, held.role, held.slot)) return s
  const { role, slot } = held
  const waitsAsFailover = placeClusters(s, role, slot).length === 0
  const roles = { ...s.fleet.roles }
  roles[role] = roles[role].map((name, i) => (i === slot ? by : name))
  roles.failover = [
    ...roles.failover.filter((name) => name !== by), ...(waitsAsFailover ? [failed] : []),
  ]
  const takeovers = [
    ...s.recovery.takeovers.filter((takeover) => takeover.failed !== failed),
    { failed, by, role, slot, version: saved?.version ?? null, when: saved?.when ?? null },
  ]
  return { ...s, fleet: { ...s.fleet, roles }, recovery: { ...s.recovery, takeovers } }
}

// Whenever a failover machine is free while a failed machine's work waits, it takes the oldest waiting
// work at once, and the next free one the next oldest, until one or the other runs out: after a
// failure, after a replacement or a machine joins, and on every tick once the roles are settled, so a
// failover machine the plan lets go takes it too. Work out of its reach (outOfReach) is passed over
// and waits on, and the failover machine stays free for the next. The work is restored from the newest
// version saved before the change, which is the state `before` it: a join's own version is saved after
// it. With nothing to take over the same state comes back.
export function takeWaitingWork(
  s: NetworkAgentState, before: NetworkAgentState = s,
): NetworkAgentState {
  const waiting = waitingWork(s)
  if (waiting.length === 0) return s
  const saved = latestSaved(before)
  let now = s
  for (const failed of waiting) {
    const by = freeFailover(now)
    if (by === null) break
    now = takeOver(now, failed, by, saved)
  }
  return now
}

// The Demo's "Fail a machine": a machine stops responding. It works once monitoring has started, on a
// machine that is connected and has not failed already (canFailMachine). The machine goes offline,
// its name goes to the end of `failed`, which is the order the machines failed in, and a free
// failover machine takes over the oldest work that waits (takeWaitingWork): the machine's own, unless
// older work was waiting. Without one the machine keeps its slot and its work waits. The last
// replacement that joined is forgotten (`restored`), because the line about it lasts until the next
// failure. Credentials, the saved setup and its history, the Support switch and a replacement on its
// way are not touched. For any other name, or before the start, the same state comes back, so the
// store skips the save.
export function failMachine(s: NetworkAgentState, name: string): NetworkAgentState {
  if (!canFailMachine(s, name)) return s
  const machines = s.machines.map((machine) =>
    machine.name === name ? { ...machine, status: 'offline' as const } : machine,
  )
  const recovery = { ...s.recovery, failed: [...s.recovery.failed, name], restored: null }
  return takeWaitingWork({ ...s, machines, recovery })
}

// Whether the Demo's "Put a cluster in another network" can put the cluster there now: it is in force
// (clustersInForce), it keeps flow or syslog on machines of its own (keepsKind), as only such a
// cluster has addresses the failover machine could be unable to take, and it is not in the list yet.
export function canPutInOtherNetwork(s: NetworkAgentState, clusterId: string): boolean {
  const cluster = clustersInForce(s).find(({ id }) => id === clusterId)
  if (cluster === undefined || s.fleet.otherNetwork.includes(clusterId)) return false
  return keepsKind(s, cluster, 'flow') || keepsKind(s, cluster, 'syslog')
}

// The Demo's "Put a cluster in another network": the cluster's id joins `otherNetwork`, at the end of
// the list, so the failover machine is in another network than the cluster's machines. Nothing else
// is touched: what it means for a failure is worked out from the list where it is shown. For a
// cluster that can't be put there (canPutInOtherNetwork) the same state comes back, so the store
// skips the save.
export function putInOtherNetwork(s: NetworkAgentState, clusterId: string): NetworkAgentState {
  if (!canPutInOtherNetwork(s, clusterId)) return s
  return { ...s, fleet: { ...s.fleet, otherNetwork: [...s.fleet.otherNetwork, clusterId] } }
}

// The work of a slot, with its share in the words of the machine cards: "SNMP polling (710
// devices)". The share is the slot's, so it is read from the machine that holds the slot now
// (machineShare), and a slot that no machine holds is named without one.
function workText(s: NetworkAgentState, role: WorkRole, slot: number): string {
  const holder = s.fleet.roles[role][slot]
  const share = holder === undefined ? null : machineShare(s, holder)
  return share === null ? WORK_WORDS[role] : `${WORK_WORDS[role]} (${share.text})`
}

// The IP of a slot's address, for a slot of flow or syslog, each of which has an address of its own
// while the kind is on, and null for SNMP polling, ping only (it polls and takes no data in) or a
// slot with no address. `slot` is the place in the role's list, as roleOf and a takeover give it,
// and the address is the one the machine at that place holds (addressOfMachine, routing.ts): the
// setup and each cluster count their slots over their own places, so a place is not its slot once
// a cluster has machines. The rule that makes the address is routing.ts's addressIp. The lead-in of
// a replacement (replacementTakes) gives the address without its port; the banners name a place's
// addresses with placeAddresses, a trap address included.
function slotAddressIp(s: NetworkAgentState, role: WorkRole, slot: number): string | null {
  if (role === 'snmp' || role === 'ping') return null
  const holder = s.fleet.roles[role][slot]
  return holder === undefined ? null : addressOfMachine(s, holder)?.ip ?? null
}

// What a banner calls the kind of an address: "flow", "syslog" or "trap".
const kindWord = (kind: AddressKind): string => (kind === 'traps' ? 'trap' : kind)

// What a banner calls the data sent to an address of the kind, at the start of a sentence.
const SENT_WORDS: Readonly<Record<AddressKind, string>> = { flow: 'Flow', syslog: 'Syslog', traps: 'Traps' }

// What the failover machine can't take over of a cluster in another network, an address the failed
// machine keeps, and what isn't received meanwhile: "can't take over its flow address 10.30.1.31,
// which is in another network. Flow sent to 10.30.1.31 isn't received until nyc-netagent-05 is back or
// replaced." Traps "aren't received".
function cantTakeText({ kind, ip }: AddressInfo, name: string): string {
  const received = kind === 'traps' ? "aren't received" : "isn't received"
  return `can't take over its ${kindWord(kind)} address ${ip}, which is in another network. ` +
    `${SENT_WORDS[kind]} sent to ${ip} ${received} until ${name} is back or replaced.`
}

// The addresses the place holds, as a banner names them: "flow address 10.30.1.31", "trap address
// 10.20.0.23". They are those of the machine at the place now (the failover machine, after a
// takeover): its flow or syslog address (addressOfMachine), the setup's or a cluster's, and the trap
// addresses it holds (trapAddressesHeld). An address goes with its place, so the same ones are named
// before and after a takeover. A place with none, like one of ping only, has an empty list.
function placeAddresses(s: NetworkAgentState, role: WorkRole, slot: number): string[] {
  const holder = s.fleet.roles[role][slot]
  if (holder === undefined) return []
  const own = addressOfMachine(s, holder)
  const held = [...(own === null ? [] : [own]), ...trapAddressesHeld(s, holder)]
  return held.map(({ kind, ip }) => `${kindWord(kind)} address ${ip}`)
}

// " and its flow address 10.20.0.31" for a place that has an address, and nothing for one that has
// none. A place with two, say a trap address of the setup's and one of a cluster's, names both:
// " and its trap address 10.20.0.23 and trap address 10.30.1.23".
function addressText(s: NetworkAgentState, role: WorkRole, slot: number): string {
  const named = placeAddresses(s, role, slot)
  return named.length === 0 ? '' : ` and its ${listOf(named)}`
}

// ", restored from your saved setup (version 26, saved 2 days ago)": the version the takeover kept,
// so a version saved later changes nothing here. A takeover without one, as a damaged save loads,
// cites the latest saved version, and with no version at all there is none to cite.
function restoredFrom(s: NetworkAgentState, takeover: RecoveryState['takeovers'][number]): string {
  const { version, when } = takeover
  const saved = version !== null && when !== null ? { version, when } : latestSaved(s)
  if (saved === null) return ''
  return `, restored from your saved setup (version ${saved.version}, saved ${saved.when})`
}

// The place a failed machine's work is at: the role and slot, and the takeover when a failover machine
// took it over, or null for a machine with no work to move, which is the failover machine itself, a
// machine whose slot the plan dropped, or a cluster's machine whose place another of its cluster's
// machines took (handBack, roles.ts). A takeover names the slot the work was at, and a machine whose
// work waits still holds its slot.
interface FailedPlace {
  role: WorkRole
  slot: number
  takeover: RecoveryState['takeovers'][number] | null
}

function failedPlace(s: NetworkAgentState, name: string): FailedPlace | null {
  const takeover = s.recovery.takeovers.find(({ failed }) => failed === name)
  if (takeover !== undefined && isWorkRole(takeover.role)) {
    return { role: takeover.role, slot: takeover.slot, takeover }
  }
  const held = roleOf(s, name)
  if (held === null || !isWorkRole(held.role)) return null
  return { role: held.role, slot: held.slot, takeover: null }
}

// The clusters in force with these ids, in the order of the ids, an id that is no cluster in force
// left out.
function clustersOf(s: NetworkAgentState, ids: readonly string[]): Cluster[] {
  const inForce = clustersInForce(s)
  return ids.flatMap((id) => inForce.filter((c) => c.id === id))
}

// The clusters in force that a machine is named for, in the order of its command
// (`-e NR_CLUSTERS=`), or none for a machine of no cluster.
const namedClusters = (s: NetworkAgentState, name: string): Cluster[] =>
  clustersOf(s, s.machines.find((machine) => machine.name === name)?.clusters ?? [])

// The clusters in force that the work at a place is for, in the order of the command of the machine
// that does it (`-e NR_CLUSTERS=`), or none for work of no cluster. They are the clusters the place
// works for (placeClusters, places.ts), which follow the place after a takeover.
function placeOwners(s: NetworkAgentState, place: FailedPlace): Cluster[] {
  return clustersOf(s, placeClusters(s, place.role, place.slot))
}

// The clusters in force that a failed machine's work was for, or none for a machine of no cluster and
// for one with no work to move. A cluster's machine has the cluster's name in its banner, and its
// command under it (RecoveryPanel). One that holds no place keeps the name (noPlaceBanner) but has no
// command, as nothing of it waits.
export function failureClusters(s: NetworkAgentState, name: string): Cluster[] {
  const place = failedPlace(s, name)
  return place === null ? [] : placeOwners(s, place)
}

// What a banner adds of the devices the failed machine polled, when it polled any (devicesPolledBy):
// they had no online or offline status while nobody polled them (deviceStatus). With a failover
// machine that took over (`by`) it was unknown until then; with none, until a replacement joins.
function statusText(s: NetworkAgentState, place: FailedPlace): string {
  const holder = s.fleet.roles[place.role][place.slot]
  if (holder === undefined || devicesPolledBy(s, holder).length === 0) return ''
  return place.takeover === null
    ? ' Their online or offline status is unknown until a replacement joins.'
    : ` Their online or offline status was unknown until ${place.takeover.by} took over.`
}

// The banner for a machine whose work waits: "nyc-netagent-01 stopped responding. Its SNMP polling
// (710 devices) waits for a replacement. Their online or offline status is unknown until a replacement
// joins."
function waitingBanner(s: NetworkAgentState, name: string, place: FailedPlace): string {
  const work = workText(s, place.role, place.slot)
  const address = addressText(s, place.role, place.slot)
  // The work and its address are two things that wait: "wait" with an address, "waits" without.
  const verb = address === '' ? 'waits' : 'wait'
  return `${name} stopped responding. Its ${work}${address} ${verb} for a replacement.${statusText(s, place)}`
}

// The banner for a cluster's machine, in spec §4's words: "Data center's machine nyc-netagent-05 is
// down. The failover machine is standing in and took over its flow address 10.30.1.31. Bring
// nyc-netagent-05 back, or set up another machine for Data center." Clusters named together read "West
// and North's machine". It says nothing of the devices' status, which has no antecedent in it. With no
// failover machine free it is the waiting banner with the same ending (Bring …), whose own words name
// the work and its address and the devices, if it has any. For a cluster in another network than the
// failover machine's, a flow or syslog machine, whose place is never taken over (outOfReach), says
// "Data center's machine nyc-netagent-05 is down, and the failover machine can't take over its flow
// address 10.30.1.31, which is in another network. Flow sent to 10.30.1.31 isn't received until
// nyc-netagent-05 is back or replaced." and the ending. The holder of its trap address, which keeps the
// address while the failover machine stands in (clusterTrapAddress), says "… is down. The failover
// machine is standing in, but can't take over its trap address 10.30.1.23, which is in another network.
// Traps sent to 10.30.1.23 aren't received until …" and the ending. Once the failover machine that
// stood in has failed too, the banner says so: "Data center's machine nyc-netagent-02 is down. The
// failover machine stood in until it stopped responding too." and the ending, and for the trap holder
// in another network the wording of a machine with no takeover, which keeps its traps line.
function clusterBanner(
  s: NetworkAgentState, name: string, place: FailedPlace, clusters: readonly Cluster[],
): string {
  const owners = listOf(clusters.map((cluster) => cluster.name))
  const bring = `Bring ${name} back, or set up another machine for ${owners}.`
  const down = `${possessive(owners)} machine ${name} is down`
  if (place.takeover === null) {
    const kept = outOfReach(s, place.role, place.slot) ? addressOfMachine(s, name) : null
    if (kept === null) return `${waitingBanner(s, name, place)} ${bring}`
    return `${down}, and the failover machine ${cantTakeText(kept, name)} ${bring}`
  }
  // A machine taken over holds no place, so it holds only an address the failover machine can't take.
  // Once the machine that stood in has failed too (the Demo's "Fail a machine" lists it), it stands in
  // no more, and its own banner names the work that waits: this one says no more of it.
  const standInFailed = isMachineFailed(s, place.takeover.by)
  const [kept] = trapAddressesHeld(s, name)
  if (kept !== undefined) {
    return standInFailed
      ? `${down}, and the failover machine ${cantTakeText(kept, name)} ${bring}`
      : `${down}. The failover machine is standing in, but ${cantTakeText(kept, name)} ${bring}`
  }
  if (standInFailed) {
    return `${down}. The failover machine stood in until it stopped responding too. ${bring}`
  }
  const named = placeAddresses(s, place.role, place.slot)
  const took = named.length === 0 ? '' : ` and took over its ${listOf(named)}`
  return `${down}. The failover machine is standing in${took}. ${bring}`
}

// The banner for a failed machine that holds no place and has no takeover, so nothing of it waits. A
// cluster's machine keeps the names of the clusters it is named for: "Data center's machine
// nyc-netagent-05 is down. Another of Data center's machines took over its work." That is when another
// of its cluster's machines took its place from the failover machine (handBack, roles.ts), another took
// the place that waited for it (fillClusters, roles.ts), or the plan gave the place up and the cluster's
// other machines carry its work. The state keeps no trace of which, so a spare of the cluster's that
// held no role when it failed reads the same. The banner has no command under it (failureClusters),
// and stays while the machine is down. Any other machine, which is the failover machine itself or one
// of the setup's whose slot the plan dropped: "nyc-netagent-23 stopped responding. It had no work to
// move."
function noPlaceBanner(s: NetworkAgentState, name: string): string {
  const named = namedClusters(s, name)
  if (named.length === 0) return `${name} stopped responding. It had no work to move.`
  const owners = possessive(listOf(named.map((cluster) => cluster.name)))
  return `${owners} machine ${name} is down. Another of ${owners} machines took over its work.`
}

// The banner about a machine that has stopped responding. Taken over: "nyc-netagent-02 stopped
// responding. nyc-netagent-23 took over its SNMP polling (710 devices), restored from your saved
// setup (version 26, saved 2 days ago). No re-discovery needed. Their online or offline status was
// unknown until nyc-netagent-23 took over.", with " and its flow address 10.20.0.31" after the share
// for a place that has an address, a trap address included, and the last sentence only for a machine
// that polled devices. Waiting in its slot: "nyc-netagent-01 stopped responding. Its SNMP polling (710
// devices) waits for a replacement. Their online or offline status is unknown until a replacement
// joins." A flow or syslog machine with no failover machine free has an address that waits too, and the
// banner names it with "wait": "nyc-netagent-21 stopped responding. Its syslog processing (1,500
// messages a second) and its syslog address 10.20.0.41 wait for a replacement." A failed machine that
// holds no slot has nothing waiting (noPlaceBanner). A cluster's machine has the banner of
// clusterBanner.
function failureBanner(s: NetworkAgentState, name: string): string {
  const place = failedPlace(s, name)
  if (place === null) return noPlaceBanner(s, name)
  const clusters = placeOwners(s, place)
  if (clusters.length > 0) return clusterBanner(s, name, place, clusters)
  const { takeover } = place
  if (takeover === null) return waitingBanner(s, name, place)
  const work = `${workText(s, place.role, place.slot)}${addressText(s, place.role, place.slot)}`
  return `${name} stopped responding. ${takeover.by} took over its ${work}${restoredFrom(s, takeover)}. ` +
    `No re-discovery needed.${statusText(s, place)}`
}

// What the replacement for a failed machine takes, as the lead-in of the command it runs (step 8):
// "it takes over the flow processing (1,500 records a second) waiting for it, with the flow address
// 10.20.0.31." for a machine whose work waits, which is a slot it still holds, and "it joins as the
// new failover machine." for any other of the setup's, one whose work a failover machine took over or
// that held none. A cluster's machine never takes failover. While the failover machine stands in at
// its place (clusterStandIns, roles.ts) it takes the place back, with the addresses the place holds:
// "it takes its flow processing (1,333 records a second) and its flow address 10.30.1.31 back from
// the failover machine." A trap address the failed machine keeps, as a cluster's in another network
// (clusterTrapAddress, trapAddresses.ts), was never the failover machine's, so the lead-in says its
// traps come back: "it takes its SNMP polling (710 devices) back from the failover machine and
// receives the traps sent to 10.30.1.23 again." With no place to take back, as once another of the
// cluster's machines has taken it, it joins as one of the cluster's: "it joins as a machine for Data
// center."
export function replacementTakes(s: NetworkAgentState, name: string): string {
  const standIn = clusterStandIns(s).find(({ failed }) => failed === name)
  if (standIn !== undefined && isWorkRole(standIn.role)) {
    const work = workText(s, standIn.role, standIn.slot) + addressText(s, standIn.role, standIn.slot)
    const kept = trapAddressesHeld(s, name).map(({ ip }) => ip)
    const traps = kept.length === 0 ? '' : ` and receives the traps sent to ${listOf(kept)} again`
    return `it takes its ${work} back from the failover machine${traps}.`
  }
  const held = roleOf(s, name)
  if (held === null || !isWorkRole(held.role)) {
    const named = namedClusters(s, name)
    return named.length === 0
      ? 'it joins as the new failover machine.'
      : `it joins as a machine for ${listOf(named.map((cluster) => cluster.name))}.`
  }
  const ip = slotAddressIp(s, held.role, held.slot)
  const withAddress = ip === null ? '' : `, with the ${held.role} address ${ip}`
  return `it takes over the ${workText(s, held.role, held.slot)} waiting for it${withAddress}.`
}

// The banners about the machines that have stopped responding, one for each failed machine, oldest
// first. Each is for a machine that Replace machine can replace (startReplacement, recovery.ts).
// Before monitoring has started there is none.
export function failureBanners(s: NetworkAgentState): string[] {
  return s.golive.started ? s.recovery.failed.map((name) => failureBanner(s, name)) : []
}
