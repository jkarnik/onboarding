import type { Cluster, NetworkAgentState } from '../types'
import { keepsKind } from './clusterPlan'
import { clustersInForce } from './clusters'
import { isConnected } from './containers'
import { placesOf } from './places'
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
// the rest of its work (places.ts, failover.ts). Nothing here is saved: it all comes from the roles, the
// machines and what step 2 says each time, and every function is pure.

const PROTOCOL = 'UDP'

// The address of an owner's, held by the machine at `place` of the SNMP polling list, if there is one:
// it is live while that machine is connected, which is when the address can be used.
function trapInfo(
  s: NetworkAgentState, place: number | undefined, cluster: Cluster | null,
): AddressInfo {
  const ip = addressIp(s, 'traps', 0, cluster)
  const port = ADDRESS_PORTS.traps
  const holder = place === undefined ? null : s.fleet.roles.snmp[place] ?? null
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
  return trapInfo(s, own.length > 0 ? own[0] : 0, null)
}

// A cluster's own trap address: with traps in force and the cluster keeping flow or syslog on machines
// of its own (keepsKind), it is in the cluster's range, held by the machine at the first of its SNMP
// polling places, and its devices are pointed at it. Any other cluster, and an id that is no cluster in
// force, has none: its devices go to the setup's address, which takes every device not pointed at a
// cluster's, those of a cluster that has only its own credentials among them.
export function clusterTrapAddress(
  s: NetworkAgentState, clusterId: string,
): AddressInfo | null {
  if (!trapsInForce(s)) return null
  const cluster = clustersInForce(s).find(({ id }) => id === clusterId)
  if (cluster === undefined) return null
  if (!keepsKind(s, cluster, 'flow') && !keepsKind(s, cluster, 'syslog')) return null
  return trapInfo(s, placesOf(s, 'snmp', clusterId)[0], cluster)
}

// The trap addresses a machine holds, the setup's first and then the clusters' in step 2's order: none
// for a machine that holds no SNMP polling place that carries one, and for a name that is no machine.
// A machine named for several clusters, or a cluster's machine when the setup has no place of its own,
// can hold more than one.
export function trapAddressesHeld(s: NetworkAgentState, name: string): AddressInfo[] {
  const all = [trapAddress(s), ...clustersInForce(s).map(({ id }) => clusterTrapAddress(s, id))]
  return all.flatMap((info) => (info !== null && info.holder === name ? [info] : []))
}
