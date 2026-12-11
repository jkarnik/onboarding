import type { MachineRole, NetworkAgentState } from '../types'
import { placesOf } from './places'
import { clusterStandIns } from './roles'
import { addresses, clusterAddresses } from './routing'
import type { AddressInfo } from './routing'
import { provisionRows } from './sizing'

// The machines by group, which step 6's cards and the setup summary's Machines lines both read, so the
// two can't disagree. A group is a row of the provision table (provisionRows, sizing.ts), in its order:
// the setup's own for a role, or a cluster's, or the clusters that share machines, as the row says in
// its label and its `clusters`. Every function here is pure.

// One group of machines: the row's role, label and clusters (none for the setup's own), the names of
// the machines that hold the group's places in the role's list, in the order of the places, and, for
// flow and syslog, the addresses the group's slots receive at, in slot order (none for any other role).
export interface MachineGroup {
  role: MachineRole
  label: string
  clusters: readonly string[]
  names: string[]
  addresses: AddressInfo[]
}

// The machines at the places of `role` that work for the row's clusters, or for the setup's own with
// no cluster, in the order of the places: a machine named for several of the row's clusters is one
// place and so is named once. Failover's are every machine in its list, whatever it was named for,
// since a failover machine does no cluster's work until it stands in (and then it holds the place of
// the role it stands in at, which is that group's), and after them any that stands in at a cluster's
// place, which is still the setup's failover machine (clusterStandIns and roleFill, roles.ts).
function namesOf(s: NetworkAgentState, role: MachineRole, clusters: readonly string[]): string[] {
  const list = s.fleet.roles[role]
  if (role === 'failover') return [...list, ...clusterStandIns(s).map(({ by }) => by)]
  const owners = clusters.length === 0 ? [null] : clusters
  const places = new Set(owners.flatMap((owner) => placesOf(s, role, owner)))
  return [...places].sort((a, b) => a - b).map((place) => list[place])
}

// The addresses of the group's kind of data: the setup's own with no cluster, or each of the row's
// clusters', in the order of the clusters. None for a role that is not flow or syslog.
function addressesOf(
  s: NetworkAgentState, role: MachineRole, clusters: readonly string[],
): AddressInfo[] {
  if (role !== 'flow' && role !== 'syslog') return []
  if (clusters.length === 0) return addresses(s)[role]
  return clusters.flatMap((id) => clusterAddresses(s, id)[role])
}

// The groups of machines, one for each row of the provision table, in its order. There are none until
// discovery is done, as the table has no rows then. A group with no machine is still one, so a card
// can wait for its machine, and a caller that lists only the groups that have machines filters them.
export function machineGroups(s: NetworkAgentState): MachineGroup[] {
  return provisionRows(s).map(({ role, label, clusters }) => ({
    role,
    label,
    clusters,
    names: namesOf(s, role, clusters),
    addresses: addressesOf(s, role, clusters),
  }))
}
