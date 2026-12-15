import type { NetworkAgentState } from '../types'
import { problems } from './fleetAlerts'
import type { Problem } from './fleetAlerts'
import { fleetMachineRows } from './machineRows'
import { clusterCapacityAlerts } from './roleCapacity'

// Where the Overview pins its note about clusters (LIVE_NOTES.liveClusters), which has three elements
// it can stand on, and stands on one at a time so it shows once and never goes missing:
//   - 'capacity': the cluster capacity alerts, when a cluster has one (CapacityAlerts);
//   - 'machines': the Machines table, when a row of it names the cluster its machine works for
//     (FleetOverview);
//   - 'problem': the first problem that lists a cluster (`clusters` with at least one), either one
//     waiting for its machine or one whose flow or syslog the setup's machines carry meanwhile
//     (ProblemList).
// It is the first of these that the setup has, in this order, or null when it has none, which is so
// before monitoring has started and in a setup with no cluster. The problem is the one the list of
// problems holds, the same object, so the list can find it.
export type ClustersNotePin =
  | { at: 'capacity' }
  | { at: 'machines' }
  | { at: 'problem'; problem: Problem }

export function clustersNotePin(s: NetworkAgentState): ClustersNotePin | null {
  if (clusterCapacityAlerts(s).length > 0) return { at: 'capacity' }
  if (fleetMachineRows(s).some(({ clusters }) => clusters.length > 0)) return { at: 'machines' }
  const problem = problems(s).find(({ clusters }) => (clusters ?? []).length > 0)
  return problem === undefined ? null : { at: 'problem', problem }
}
