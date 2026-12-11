import type { Cluster, NetworkAgentState } from '../types'
import { keepsKind } from './clusterPlan'
import { clustersInForce } from './clusters'
import { isConnected } from './containers'
import { placesOf } from './places'
import { clusterStandIns } from './roles'
import { ADDRESS_PORTS, addressIp } from './routing'
import type { AddressInfo } from './routing'
import { roleNeeds } from './sizing'
import { trapsInForce } from './traps'

// The trap addresses of step 6: where devices send their SNMP traps. The SNMP polling machines receive
// traps (they have no machines or containers of their own), at one address for the setup and one for
// each cluster that keeps its flow or syslog on machines of its own, so a region's traps stay in the
// region. Each address is the one rule's (addressIp, routing.ts) in the owner's range, and is held by
// the SNMP polling machine at one of the owner's places. An address belongs to its place, not to the
// machine standing there, so a failover machine that takes a holder's place takes its trap address with
// the rest of its work (places.ts, failover.ts), except a cluster's in another network than the failover
// machine's (inOtherNetwork), which stays with the machine that failed. Nothing here is saved: it all
// comes from the roles, the machines and what step 2 says each time, and every function is pure.

const PROTOCOL = 'UDP'

// Whether a cluster keeps flow or syslog on machines of its own (keepsKind), which gives it addresses of
// its own: its flow and syslog addresses (clusterAddresses, routing.ts) and a trap address.
const keepsOwnData = (s: NetworkAgentState, cluster: Cluster): boolean =>
  keepsKind(s, cluster, 'flow') || keepsKind(s, cluster, 'syslog')

// Whether the cluster is in another network than the failover machine's, which can't take over its
// addresses then: the Demo has put it there (putInOtherNetwork, failover.ts), and it is a cluster in
// force that keeps flow or syslog on machines of its own, as only such a cluster has addresses of its
// own. Nothing takes an id out of the list when its cluster is removed or keeps neither any more, so
// such an id counts for nothing.
export function inOtherNetwork(s: NetworkAgentState, clusterId: string): boolean {
  if (!s.fleet.otherNetwork.includes(clusterId)) return false
  const cluster = clustersInForce(s).find(({ id }) => id === clusterId)
  return cluster !== undefined && keepsOwnData(s, cluster)
}

// The machine at a place of the SNMP polling list, or null for no place or one past the end.
const snmpHolder = (s: NetworkAgentState, place: number | undefined): string | null =>
  place === undefined ? null : s.fleet.roles.snmp[place] ?? null

// The address of an owner's, held by `holder`, if a machine holds it: it is live while that machine is
// connected, which is when the address can be used.
function trapInfo(
  s: NetworkAgentState, holder: string | null, cluster: Cluster | null,
): AddressInfo {
  const ip = addressIp(s, 'traps', 0, cluster)
  const port = ADDRESS_PORTS.traps
  return {
    kind: 'traps', slot: 0, address: `${ip} ${PROTOCOL} ${port}`, ip, port, holder,
    live: holder !== null && isConnected(s, holder),
  }
}

// The setup's trap address, or null while traps are not in force (trapsInForce): the answer is Yes
// and some device is polled over SNMP. It is held by the machine at the setup's first SNMP polling
// place within what the plan needs of it, a machine in no cluster, so a device's cluster never
// decides where the setup's traps go. With no such place, say every range is in a cluster, it is held
// by the machine at the first place of the SNMP polling list, which is a cluster's. Until a machine
// holds it `holder` is null.
export function trapAddress(s: NetworkAgentState): AddressInfo | null {
  if (!trapsInForce(s)) return null
  const own = placesOf(s, 'snmp', null).slice(0, roleNeeds(s).snmp)
  return trapInfo(s, snmpHolder(s, own.length > 0 ? own[0] : 0), null)
}

// Who holds a cluster's trap address, at `place`, the first of its SNMP polling places: the machine
// there. While the failover machine stands in at that place (clusterStandIns, roles.ts) for a cluster in
// another network (inOtherNetwork), it polls for the cluster but can't take the address over, so the
// machine that failed there keeps it, not live, until the place is handed back to a machine of the
// cluster's: the failed one's replacement (recovery.ts) or another (settleRoles, roles.ts).
function clusterHolder(s: NetworkAgentState, place: number | undefined, clusterId: string): string | null {
  if (place !== undefined && inOtherNetwork(s, clusterId)) {
    const standIn = clusterStandIns(s).find(({ role, slot }) => role === 'snmp' && slot === place)
    if (standIn !== undefined) return standIn.failed
  }
  return snmpHolder(s, place)
}

// A cluster's own trap address: with traps in force and the cluster keeping flow or syslog on machines
// of its own (keepsOwnData), it is in the cluster's range, held by the machine at the first of its SNMP
// polling places (clusterHolder), and its devices are pointed at it. Any other cluster, and an id that is
// no cluster in force, has none: its devices go to the setup's address, which takes every device not
// pointed at a cluster's, those of a cluster that has only its own credentials among them.
export function clusterTrapAddress(
  s: NetworkAgentState, clusterId: string,
): AddressInfo | null {
  if (!trapsInForce(s)) return null
  const cluster = clustersInForce(s).find(({ id }) => id === clusterId)
  if (cluster === undefined || !keepsOwnData(s, cluster)) return null
  return trapInfo(s, clusterHolder(s, placesOf(s, 'snmp', clusterId)[0], clusterId), cluster)
}

// The trap addresses a machine holds, the setup's first and then the clusters' in step 2's order: none
// for a machine that holds no SNMP polling place that carries one, and for a name that is no machine.
// A machine named for several clusters, or a cluster's machine when the setup has no place of its own,
// can hold more than one.
export function trapAddressesHeld(s: NetworkAgentState, name: string): AddressInfo[] {
  const all = [trapAddress(s), ...clustersInForce(s).map(({ id }) => clusterTrapAddress(s, id))]
  return all.flatMap((info) => (info !== null && info.holder === name ? [info] : []))
}
