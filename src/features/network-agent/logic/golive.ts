import type { NetworkAgentState } from '../types'
import { containerStatus } from './containers'
import type { ContainerStatus } from './containers'
import { placement } from './machines'
import { oncePerState } from './memo'
import { collectorPlan } from './plan'

// Step 6, "Go live". What starts at go live is the containers of the roles (containers.ts:
// startRoles, advanceContainers), and round 1's collectors, which started under their ranges and
// machines and were saved in `golive.collectors`, are gone: nothing starts or ticks them, and a save
// loads them as nothing (normalizeGoLive.ts).
//
// What is left here is a stand-in for round 1's collector rows (fleet.ts) and their table, which are
// deleted with the old Overview tables. They ask how far a collector of round 1's plan has come, and
// this answers from the container of the machine the plan places it on. Nothing else reads it, and it
// goes with them.

// How far a collector of round 1's plan has come. `waiting`: it has no machine to run on right now.
// `ready`: it has one, and monitoring has not been started. `starting`: monitoring is started and
// the container of its machine is not up yet, which includes a machine the ticks have not given a
// role. `running`: that container runs, or the machine is the failover machine, which has none.
export type CollectorStatus = 'waiting' | 'ready' | 'starting' | 'running'

// The container statuses of a machine whose collectors are running.
const UP: ReadonlySet<ContainerStatus> = new Set<ContainerStatus>(['running', 'standby'])

function buildStatuses(s: NetworkAgentState): Readonly<Record<string, CollectorStatus>> {
  const { machineOf } = placement(s)
  const statuses: Record<string, CollectorStatus> = {}
  for (const { id } of collectorPlan(s).collectors) {
    const machine = machineOf[id]
    if (typeof machine !== 'string') statuses[id] = 'waiting'
    else if (!s.golive.started) statuses[id] = 'ready'
    else statuses[id] = UP.has(containerStatus(s, machine)) ? 'running' : 'starting'
  }
  return statuses
}

// The status of every collector of the plan for a state, by the collector's id, in the order of the
// plan. It is worked out once for each state, and shared, so it is read-only.
export const collectorStatuses = oncePerState(buildStatuses)
