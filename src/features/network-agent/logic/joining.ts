import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, NetworkAgentState } from '../types'
import { clusterPlans } from './clusterPlan'
import { clustersInForce } from './clusters'
import { takeWaitingWork } from './failover'
import { isAgentConnected } from './install'
import { upgradeOnJoin } from './machines'
import { clusterMachines } from './places'
import { settleRoles } from './roles'
import { machineName } from './setupNames'
import { MACHINE_SIZE, roleNeeds } from './sizing'
import { joinsOnNewVersion } from './upgrade'

// Step 6, "Go live": machines joining. Every machine after the first runs the same command, the one
// from step 1, and joins as the plain host the plan asks for (MACHINE_SIZE). A cluster's command adds
// its id (`-e NR_CLUSTERS=<id>`), so its machines join named for the cluster and do only its work. A
// machine is named by its place in the order the machines joined its setup, and the control plane
// gives it its role in the same update (settleRoles), so a role is never saved without its machine.
// The Demo's "Add every machine the plan needs" queues the rest (`fleet.joining`), and the ticker
// joins one machine a tick, the setup's first and then each cluster's. The queue is a target and not
// a count: a machine joins only while the plan still needs one, so a machine joined by hand, or a
// plan that shrinks, while the queue runs ends it early.
// The Demo's "Add a machine" is joinMachine. The machines here have no cap. Every function here is
// pure.

// The name of the machine that joins next: the one after the last in the join order, and never a
// name that a machine has. Machines don't leave, so that name is free unless a save that was edited
// by hand named a machine ahead of its place, and then the next free one is taken. A role and a
// container go by the machine's name, so two machines must never share one.
function nextName(s: NetworkAgentState): string {
  const taken = new Set(s.machines.map(({ name }) => name))
  let n = s.machines.length + 1
  while (taken.has(machineName(s, n))) n++
  return machineName(s, n)
}

// The next machine joins: 1 vCPU / 1 GB, with the first machine's Docker, connected, and given its
// role in the same update (settleRoles). Once a new version of the Network Agent is on offer it
// joins on that version, unless the company's registry pins the old one (upgradeOnJoin). Roles are not
// given before discovery is done, so a machine that joins earlier waits for its role. One that is given
// failover while a failed machine's work waits is a free failover machine, so it takes the work in the
// same update (takeWaitingWork, failover.ts), restored from the newest version saved before it joined.
// The queue (`joining`) is not touched here: advanceJoining counts it down. Nothing happens before the
// first machine has connected, and the same state comes back.
// `options.clusters` are the ids of its command's `-e NR_CLUSTERS=`: it joins named for the ones that
// are clusters in force, each once and in the order given, and does only their work (settleRoles). An
// id that is no cluster in force is dropped. Named for none, it is a machine of no cluster, which
// does the setup's own work and never counts toward a cluster.
export function joinMachine(
  s: NetworkAgentState, options: { clusters?: readonly string[] } = {},
): NetworkAgentState {
  if (!isAgentConnected(s)) return s
  const inForce = new Set(clustersInForce(s).map(({ id }) => id))
  const machine: Machine = {
    name: nextName(s),
    ...MACHINE_SIZE,
    dockerVersion: FIRST_MACHINE.dockerVersion,
    status: 'connected',
    clusters: [...new Set(options.clusters ?? [])].filter((id) => inForce.has(id)),
  }
  const upgrade = upgradeOnJoin(s.upgrade, machine.name, joinsOnNewVersion(s))
  return takeWaitingWork(settleRoles({ ...s, machines: [...s.machines, machine], upgrade }), s)
}

// Whether what the plan needs is known: the first machine has connected and discovery is done,
// because before that the devices are not all found (roleNeeds).
const planKnown = (s: NetworkAgentState): boolean =>
  isAgentConnected(s) && s.discovery.status === 'done'

// Who still needs machines, in the order they join: the setup's own first (`clusters` []), then each
// cluster in force in its order (`[id]`), each with how many more machines its plan needs than have
// joined for it, and none when it has enough. The setup's are its roles' (roleNeeds, failover
// included) against the machines of no cluster; a cluster's are its plan's SNMP polling, flow and
// syslog machines (clusterPlans) against the machines named for it, a machine named for several
// counting for each. A machine of no cluster never counts for a cluster, nor a cluster's for the
// setup. A machine that is offline has joined: it keeps its place and its replacement keeps its name
// (recovery.ts), so the plan does not need another for it.
function stillToJoin(s: NetworkAgentState): Array<{ clusters: string[]; count: number }> {
  const setupNeeds = Object.values(roleNeeds(s)).reduce((sum, n) => sum + n, 0)
  const setupJoined = s.machines.filter(({ clusters }) => clusters.length === 0).length
  const clusters = clusterPlans(s).map(({ cluster, machines, flowMachines, syslogMachines }) => {
    const short = machines + flowMachines + syslogMachines - clusterMachines(s, cluster.id).length
    return { clusters: [cluster.id], count: Math.max(0, short) }
  })
  return [{ clusters: [], count: Math.max(0, setupNeeds - setupJoined) }, ...clusters]
}

// How many more machines the plan needs than have joined, the setup's and the clusters' together.
const stillNeeded = (s: NetworkAgentState): number =>
  stillToJoin(s).reduce((sum, { count }) => sum + count, 0)

// The Demo's "Add every machine the plan needs": queues the machines still to join, which are the
// ones the plan needs (the failover machine and the clusters' included) less the ones that have
// joined for them (stillToJoin), and none when there are enough. It sets the count and does not add
// to it, so pressing it again, or after machines joined by hand, counts what is left. It does nothing
// until the first machine has connected and discovery is done, because before that what the plan
// needs is not known. When the count would not change, the same state comes back.
export function addEveryMachine(s: NetworkAgentState): NetworkAgentState {
  if (!planKnown(s)) return s
  const joining = stillNeeded(s)
  return joining === s.fleet.joining ? s : { ...s, fleet: { ...s.fleet, joining } }
}

// One tick of the queue: the next machine joins (joinMachine) and one fewer is still to join, as
// long as the plan still needs one. The setup's missing machines join first, as machines of no
// cluster, then each cluster's in turn, named for it (stillToJoin), so each takes its owner's place.
// When none is needed, because machines were joined by hand or the plan shrank, the queue is over:
// it goes to 0 and no machine joins, so the fleet ends with what the plan needs and no more. With
// nothing queued, and while the plan is not known (the first machine has not connected, or discovery
// is not done), the queue waits and the same state comes back, so the store skips the write.
export function advanceJoining(s: NetworkAgentState): NetworkAgentState {
  const { joining } = s.fleet
  if (joining <= 0 || !planKnown(s)) return s
  const next = stillToJoin(s).find(({ count }) => count > 0)
  if (next === undefined) return { ...s, fleet: { ...s.fleet, joining: 0 } }
  const joined = joinMachine(s, { clusters: next.clusters })
  return { ...joined, fleet: { ...joined.fleet, joining: joining - 1 } }
}
