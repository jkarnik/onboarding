import type { Cluster, NetworkAgentState } from '../types'
import { clustersInForce, deviceCluster, keptVolume } from './clusters'
import { listenersInForce } from './discovery'
import { monitoredPingResponders } from './exclusions'
import {
  COLLECTOR_LIMIT, FLOW_PER_MACHINE, PING_LOAD, SYSLOG_PER_MACHINE, loadsInCluster, totalLoad,
} from './load'
import { oncePerState } from './memo'
import { buildUnits, packUnits, splitsOf } from './plan'
import type { PlacedLoad, PlanSplit } from './plan'
import type { DataKind } from './sizing'

// Step 6, "Go live", for clusters: what each cluster in force needs on machines of its own. A cluster's
// SNMP polling is planned as the setup's is (plan.ts packs its ranges into collectors that take
// COLLECTOR_LIMIT each), over the devices that sit in it, and the flow and syslog it keeps get
// machines by the same figures per machine as the setup's. Every function here is pure. This file
// imports nothing from sizing.ts but its type, because sizing.ts imports this one for the totals and
// the rows of the table.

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

// How many machines a cluster's flow or syslog takes: none for a kind it doesn't keep, its volume over
// what one machine takes, rounded up, and one for a Yes whose volume can't be read yet (keptVolume
// says 0), because the address it will have needs a machine to live on, as with the setup's own.
function kindMachines(s: NetworkAgentState, c: Cluster, kind: DataKind): number {
  if (!keepsKind(s, c, kind)) return 0
  const volume = keptVolume(c, kind)
  return volume > 0 ? Math.ceil(volume / PER_MACHINE[kind]) : 1
}

// A device a cluster's machines carry, and how it is monitored, which decides whether polling half as
// often would lighten it.
type ClusterLoad = PlacedLoad & { readonly mode: 'snmp' | 'ping' }

// What a cluster's SNMP polling machines carry: the monitored devices in it, which are polled with
// SNMP or only pinged, and the devices that answer only ping that the customer chose in it, which
// load PING_LOAD each. A device in a cluster is on the cluster's machines whatever way it is
// monitored, so none of these is in the setup's Ping only count (pingOnlyCount, sizing.ts).
function loadsOf(s: NetworkAgentState, c: Cluster): ClusterLoad[] {
  const responders = monitoredPingResponders(s)
    .filter((responder) => deviceCluster(responder, s)?.id === c.id)
    .map((device): ClusterLoad => ({ device, mode: 'ping', load: PING_LOAD }))
  return [...loadsInCluster(s, c.id), ...responders]
}

// How many machines the loads take when they are packed as the setup's are, and how many they would
// take if every SNMP device were polled half as often (a device that is only pinged loads the same).
const machinesFor = (loads: readonly ClusterLoad[]): number =>
  packUnits(buildUnits(loads, COLLECTOR_LIMIT), COLLECTOR_LIMIT).length
const machinesAtHalf = (loads: readonly ClusterLoad[]): number =>
  machinesFor(loads.map((entry) => (entry.mode === 'snmp' ? { ...entry, load: entry.load / 2 } : entry)))

interface Detail {
  readonly plan: ClusterPlan
  readonly splits: ReadonlyArray<Readonly<PlanSplit>>
  readonly atHalf: number
}

// Each cluster in force, planned, in the order of clustersInForce. Worked out once for each state and
// shared, so every part of it is read-only.
const detailsOf = oncePerState((s): ReadonlyArray<Readonly<Detail>> =>
  clustersInForce(s).map((cluster) => {
    const loads = loadsOf(s, cluster)
    const units = buildUnits(loads, COLLECTOR_LIMIT)
    const plan: ClusterPlan = {
      cluster,
      devices: loads.length,
      load: totalLoad(loads),
      machines: packUnits(units, COLLECTOR_LIMIT).length,
      flowMachines: kindMachines(s, cluster, 'flow'),
      syslogMachines: kindMachines(s, cluster, 'syslog'),
    }
    return { plan, splits: splitsOf(units), atHalf: machinesAtHalf(loads) }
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
