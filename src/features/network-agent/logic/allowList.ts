import type { NetworkAgentState } from '../types'
import { clustersInForce } from './clusters'
import { clusterMachines } from './places'
import { setupIdNumber } from './setupNames'

// Step 6's "Addresses your devices must allow": a device answers SNMP only from the addresses on its
// access list, and more than one machine may poll it (the machines of its cluster, the failover
// machine standing in, and other roles' machines as the plan changes). So the setup says which
// addresses the devices of each cluster, and the devices in no cluster, must allow. Every function
// here is pure.

// What the devices of one cluster, or the devices in no cluster, must allow: the entry's name and
// the machines' addresses, in the order the machines joined.
export interface AllowEntry {
  label: string
  addresses: string[]
}

// The address a machine polls from. A machine has no address of its own in the mock, so each takes
// one in a range of its own, 10.21.<r>.<n>: r the setup's number less 1, as the receiving addresses
// take it (addressIp, routing.ts), and n the machine's place among the setup's machines, from 1. The
// range is the 21 that no receiving address is in (10.20, 10.22, 10.23 and a cluster's 10.<30 + r>),
// so a machine's address is never one that devices send to. A name that is no machine has none: ''.
export function machineAddress(s: NetworkAgentState, name: string): string {
  const place = s.machines.findIndex((machine) => machine.name === name)
  if (place < 0) return ''
  return `10.21.${(setupIdNumber(s.id) ?? 1) - 1}.${place + 1}`
}

// The addresses of the connected machines among the names, in the order the machines joined. A machine
// that has not connected is not listed, and the list grows as machines do.
function connectedAddresses(s: NetworkAgentState, names: readonly string[]): string[] {
  const wanted = new Set(names)
  return s.machines
    .filter(({ name, status }) => status === 'connected' && wanted.has(name))
    .map(({ name }) => machineAddress(s, name))
}

// What the devices must allow: one entry for each cluster in force ("Devices in West", in step 2's
// order) with every connected machine named for it, whatever its role, and the connected failover
// machines, and last "Devices in no cluster", with the connected machines named for no cluster,
// whatever their role, and the failover machines. With no cluster in force that one entry is "All
// devices", since a setup with no clusters has no devices outside one to name. A cluster that no
// machine has connected for has an entry with no address.
export function allowList(s: NetworkAgentState): AllowEntry[] {
  const { failover } = s.fleet.roles
  const noCluster = s.machines.filter(({ clusters }) => clusters.length === 0).map(({ name }) => name)
  const clusters = clustersInForce(s)
  return [
    ...clusters.map(({ id, name }) => ({
      label: `Devices in ${name}`,
      addresses: connectedAddresses(s, [...clusterMachines(s, id), ...failover]),
    })),
    {
      label: clusters.length === 0 ? 'All devices' : 'Devices in no cluster',
      addresses: connectedAddresses(s, [...noCluster, ...failover]),
    },
  ]
}
