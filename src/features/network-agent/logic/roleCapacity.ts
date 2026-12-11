import type { NetworkAgentState } from '../types'
import {
  canShare, carriedClusters, carriedLoadIn, clusterGroups, clusterPlans,
} from './clusterPlan'
import type { CarriedCluster, ClusterPlan } from './clusterPlan'
import { clustersInForce, keptVolume, possessive } from './clusters'
import { addressHolders, machineShare } from './containers'
import {
  ALERT_AT, COLLECTOR_CAPACITY, PING_LOAD, capacityAtSettings, groupUse, usePercent,
} from './load'
import { placesOf } from './places'
import { collectorPlan } from './plan'
import { listOf } from './planText'
import { MACHINE_ROLES, isWorkRole, roleFill } from './roles'
import type { WorkRole } from './roles'
import { PER_CORE, roleLoads, roleNeeds } from './sizing'
import type { DataKind } from './sizing'
import { countOf } from './targets'

// Step 7, "Fleet view": what the Overview warns about when a role is nearly full, and the Demo's
// "Raise flow volume", which fills flow, and "Grow the small store clusters". A role's use is the
// load it carries over what the machines that hold it take at one core each, which is all they have
// and not the 85% the plan fills them to. Every machine that holds the role counts, whatever its
// status: a machine that has stopped responding keeps its slot until a failover machine or a
// replacement takes its work, and a failure is the recovery banner's to say, so it raises no alert
// here. A role of the setup alerts at 90% or more, and also whenever the plan needs more machines
// for it than hold it, even under 90%. The setup's alerts count the setup's own places of the role
// and its own load (placesOf, places.ts), never the clusters' machines. A cluster has alerts of its
// own (clusterCapacityAlerts): its SNMP polling, as a group when clusters share a machine, at 90% or
// more only, and the flow and syslog it keeps, by the setup's rule over its own places. Nothing
// here is saved: the alerts are worked out from the state each time, and there are none before
// monitoring has started. The alerts of flow and syslog also name the machines that are near what
// one takes, because the customer decides which devices send to which machine (§7): the way out is
// to point some of those devices at the machine they add, and only they can say which. SNMP polling
// names none, since the plan gives its devices out itself. Every function here is pure.

// The roles that carry a load (WorkRole, roles.ts). The failover machine carries none until it stands
// in for another, so it has no use to be full.
const WORK_ROLES = MACHINE_ROLES.filter(isWorkRole)

// What each role is called at the start of a sentence.
const ROLE_NAMES: Record<WorkRole, string> = {
  snmp: 'SNMP polling',
  ping: 'Ping only',
  flow: 'Flow',
  syslog: 'Syslog',
}

// An alert about a role that is nearly full. `text` says how full it is ("Flow is at 94% of what
// its 8 machines take") and `percent` is the same use as a number. `actions` are the ways out the
// Overview offers: add a machine, which takes the role's gap when it joins (settleRoles), and, for
// SNMP polling only, poll less often, with `pollLessText` saying what that would do. For flow and
// syslog, `nearText` names the connected machines that are at ALERT_AT or more of what one takes
// and tells the customer to point some of their devices at the machine they add (a role of one
// machine says it is the only one, as the figure is the alert's own); it is not there when no
// machine is that near, as when the role is short of a machine at under 90%. A cluster's alert
// (clusterCapacityAlerts) has its `clusters`, the ids of the cluster, or of the clusters that share
// the machine, which "Add a machine" gives the command of; the setup's own alerts have none.
export interface RoleCapacityAlert {
  role: WorkRole
  text: string
  percent: number
  actions: Array<'add-machine' | 'poll-less'>
  pollLessText?: string
  nearText?: string
  clusters?: readonly string[]
}

// A ping-only device loads a tenth of what an SNMP one does (PING_LOAD) and a core takes the
// collector's whole capacity, so a core pings 10,300 devices. The plan fills a machine to 85% of its
// capacity, which is the 8,750 it asks of a Ping only machine (PING_PER_MACHINE, sizing.ts). It does
// not follow the polling settings, as the load is flat.
const PING_PER_CORE = Math.round(COLLECTOR_CAPACITY / PING_LOAD)

// What one machine of the role takes at one core, all it has and not what the plan fills it to:
// devices for SNMP polling, which follow the polling settings (1,030 at the defaults), records or
// messages a second for flow and syslog (2,000), and devices for ping only (10,300). A role alerts
// at the same use of this figure whichever it is. The rows of the machines divide a machine's share
// by it too (machineRows.ts), so a row's load and the alert of its role are the same figure.
export function takesOne(s: NetworkAgentState, role: WorkRole): number {
  if (role === 'snmp') return capacityAtSettings(s)
  return role === 'ping' ? PING_PER_CORE : PER_CORE[role]
}

// What polling every device half as often would do about SNMP polling: the SNMP machines the plan
// would then need, as its what-if works them out (6 for the 12 of the sample). When that is as many
// as it needs now it says "still", as round 1's capacity alerts did. Only SNMP polling is counted,
// on both sides: the Ping only machines carry devices that are not polled with SNMP, so polling less
// often changes none of them, and the Ping only role never offers it.
function pollLessText(s: NetworkAgentState): string {
  const needed = collectorPlan(s).whatIf.collectors
  const machines = countOf(needed, 'machine')
  if (needed === roleNeeds(s).snmp) return `Polling every 2 min would still need ${machines}`
  return `would need ${machines}`
}

// The sentence that names the machines of flow or of syslog that are near what one takes, or
// undefined when none is. They are the connected ones among the holders of the role's addresses
// (addressHolders: the first machines the plan needs of the role, a machine that is down keeps its
// slot but is not taking the load), in slot order, each at the use of its share (machineShare) over
// what one machine takes: the live share of the kind, so they all say the same percent, which the
// sentence gives once, and they are kept at ALERT_AT or more. A role held by one machine says only
// that it is the one: its use is the alert's own figure, so the percent would repeat the line above
// it ("Flow is at 600% of what its 1 machine takes"). With a cluster's id they are the cluster's, among
// its own places of the role.
function nearTextOf(
  s: NetworkAgentState, role: DataKind, clusterId: string | null = null,
): string | undefined {
  const holders = (addressHolders(s, role, clusterId) ?? []).filter(({ connected }) => connected)
  const near = holders.flatMap(({ name }) => {
    const perSecond = machineShare(s, name)?.perSecond
    const percent = perSecond === undefined ? 0 : usePercent(perSecond, takesOne(s, role))
    return percent >= ALERT_AT ? [{ name, percent }] : []
  })
  if (near.length === 0) return undefined
  const one = near.length === 1
  const point = `Point some of ${one ? 'its' : 'their'} devices at the machine you add, once it connects.`
  if (placesOf(s, role, clusterId).length === 1) {
    return `${near[0].name} is the only ${role} machine. ${point}`
  }
  return `${listOf(near.map(({ name }) => name))} ${one ? 'is' : 'are each'} at `
    + `${near[0].percent}% of what one machine takes. ${point}`
}

// The alert of a role with its ways out: every role can have a machine added, and only SNMP polling
// can poll less often. Flow and syslog say which machines are near full, when any is.
function alertWith(
  s: NetworkAgentState, role: WorkRole, percent: number, text: string,
): RoleCapacityAlert {
  if (role === 'snmp') {
    return {
      role, text, percent, actions: ['add-machine', 'poll-less'], pollLessText: pollLessText(s),
    }
  }
  // Ping only has no address of its own and nothing to poll less, so it offers a machine only.
  if (role === 'ping') return { role, text, percent, actions: ['add-machine'] }
  const nearText = nearTextOf(s, role)
  return nearText === undefined
    ? { role, text, percent, actions: ['add-machine'] }
    : { role, text, percent, actions: ['add-machine'], nearText }
}

// How full it is, in the words of every alert: "Flow is at 94% of what its 8 machines take", with the
// verb of one machine "takes". `subject` is what is full, a role or a cluster's kind of data.
function fullText(subject: string, percent: number, machines: number): string {
  const verb = machines === 1 ? 'takes' : 'take'
  return `${subject} is at ${percent}% of what its ${countOf(machines, 'machine')} ${verb}`
}

// The alert of one role of the setup, or null when it has none. Every machine of the setup's own that
// holds the role counts (placesOf with no cluster), whatever its status, and a cluster's machine
// does not: the load is the setup's own (roleLoads). With none holding it there is no use to work
// out, so a role that needs machines says it has none yet, at 100%. Otherwise the role alerts at
// ALERT_AT, or when the plan needs more machines for it than hold it, a gap that a machine joining
// fills. A load of null, a Yes whose volume can't be read, counts as none.
function alertOf(s: NetworkAgentState, role: WorkRole): RoleCapacityAlert | null {
  const need = roleNeeds(s)[role]
  const machines = placesOf(s, role, null).length
  if (machines === 0) {
    const none = `${ROLE_NAMES[role]} has no machines yet`
    return need === 0 ? null : alertWith(s, role, 100, none)
  }
  const load = roleLoads(s)[role] ?? 0
  const percent = usePercent(load, machines * takesOne(s, role))
  const short = need > machines
  if (percent < ALERT_AT && !short) return null
  return alertWith(s, role, percent, fullText(ROLE_NAMES[role], percent, machines))
}

// The capacity alerts of the Overview: one for each role that is nearly full, in the order the
// roles are given out (SNMP polling, ping only, flow, syslog). There are none before monitoring has
// started, because until then the machines the plan needs are still to join.
export function roleCapacityAlerts(s: NetworkAgentState): RoleCapacityAlert[] {
  if (!s.golive.started) return []
  return WORK_ROLES.flatMap((role) => alertOf(s, role) ?? [])
}

// "Add a machine" does not pick a role: the machine that joins fills the first role that is short of a
// machine, in the order the roles are given out (settleRoles, roles.ts), which is SNMP polling, then
// ping only, then flow, then syslog. So whether the next machine takes a role's work is true of the
// first role short and of no other, even when the role alerts. With one role alerting that is the
// role, and the alert can say so. With more, each alert would claim the next machine, so one line
// says the order instead (fillOrderLine) and only the first role short says the machine takes its
// work. The line names Ping only only when the plan has the role.
const FILL_ORDER = 'Machines that join fill SNMP polling first, then flow, then syslog.'
const FILL_ORDER_WITH_PING =
  'Machines that join fill SNMP polling first, then ping only, then flow, then syslog.'

// Whether the machine that joins next takes the work of `role`: the role is the first in the order
// that has a slot no machine holds.
export function takesNextMachine(s: NetworkAgentState, role: WorkRole): boolean {
  const fill = roleFill(s)
  return WORK_ROLES.find((work) => fill[work].missing > 0) === role
}

// The line under the capacity alerts that says the order the roles fill in, when more than one role
// alerts, and null when one does or none does.
export function fillOrderLine(s: NetworkAgentState): string | null {
  if (roleCapacityAlerts(s).length < 2) return null
  return roleNeeds(s).ping > 0 ? FILL_ORDER_WITH_PING : FILL_ORDER
}

// A cluster's alert: its text, how full it is, and the ids of the clusters whose command "Add a
// machine" gives. A cluster's machines take its work as they connect, so there is nothing to poll less
// of and no role order to tell, and only the machines of flow and syslog are named (`nearText`).
function clusterAlert(
  role: WorkRole, clusters: readonly string[], percent: number, text: string, nearText?: string,
): RoleCapacityAlert {
  const alert: RoleCapacityAlert = { role, text, percent, actions: ['add-machine'], clusters }
  return nearText === undefined ? alert : { ...alert, nearText }
}

// The alert of each group of clusters for SNMP polling (clusterGroups): the group's load over what
// the machines that hold its slots take at one core each, COLLECTOR_CAPACITY load units, at ALERT_AT
// or more and no sooner, since the plan counts a machine for each cluster of a shared group and a
// pair that is small shares one without being full. It is counted in load and not in devices
// (takesOne), as a grown cluster's devices load more than the average that takesOne is worked out
// from, and the load already follows the polling settings, which takesOne does as well (groupUse,
// load.ts, the figure settling reads too). A group with no machine yet is waiting for it, which the
// problems say (fleetAlerts.ts). A cluster alone says how full its machines are, as a role does;
// clusters that share a machine say they need more than it takes, and which way out there is: a
// machine for one of them, whose command is the cluster's own. While the setup's machines carry
// devices of the group (carriedOver, clusterPlan.ts), as when a cluster added after go live has some
// of its machines in, the load is what the machines in hold, less the carried devices' load, so being
// short of machines, which the carry is and the Overview says (fleetAlerts.ts), is no alert here. A
// cluster in force at go live carries nothing, and reads its whole load over the machines it has.
function groupAlerts(s: NetworkAgentState): RoleCapacityAlert[] {
  const inForce = clustersInForce(s)
  return clusterGroups(s).flatMap(({ clusterIds, machines: held, load }) => {
    const machines = held.length
    if (machines === 0) return []
    const percent = groupUse(load - carriedLoadIn(s, clusterIds), machines)
    if (percent < ALERT_AT) return []
    const names = inForce.filter(({ id }) => clusterIds.includes(id)).map(({ name }) => name)
    if (names.length === 1) {
      return [clusterAlert('snmp', clusterIds, percent, fullText(names[0], percent, machines))]
    }
    const takes = machines === 1 ? 'this machine takes' : `their ${machines} machines take`
    const text = `${listOf(names)} need more than ${takes}. Set up another machine for one of them.`
    return [clusterAlert('snmp', clusterIds, percent, text)]
  })
}

// The kinds of data a cluster may keep on machines of its own, in the order its machines take them.
const KEPT_KINDS: readonly DataKind[] = ['flow', 'syslog']

// The alert of a cluster's flow or syslog, or null when it keeps none of the kind or has no alert. As
// the setup's (alertOf), over the machines at the cluster's own places of the role: its kept
// volume (keptVolume) over what they take at one core each, at ALERT_AT or more, or when its plan
// needs more machines of the kind than it has, and at 100% with none yet. While the setup's machines
// carry part of the kind (`carries`, from carriedClusters), the alert reads only what the cluster's
// own machines hold, its kept volume less the part carried, over the places it holds: it has none
// with no machine yet and none for being short of machines, which the carry is and the Overview says
// (fleetAlerts.ts). The machines named are the cluster's own (nearTextOf).
function kindAlert(
  s: NetworkAgentState, plan: ClusterPlan, kind: DataKind, carries: readonly CarriedCluster[],
): RoleCapacityAlert | null {
  const need = kind === 'flow' ? plan.flowMachines : plan.syslogMachines
  if (need === 0) return null
  const { id, name } = plan.cluster
  const subject = `${possessive(name)} ${kind}`
  const carry = carries.find(({ cluster }) => cluster.id === id)
  const carried = carry?.kinds.includes(kind) ? carry.volume[kind] : null
  const machines = placesOf(s, kind, id).length
  if (machines === 0) {
    return carried === null ? clusterAlert(kind, [id], 100, `${subject} has no machines yet`) : null
  }
  const held = keptVolume(plan.cluster, kind) - (carried ?? 0)
  const percent = usePercent(held, machines * takesOne(s, kind))
  if (percent < ALERT_AT && (carried !== null || need <= machines)) return null
  return clusterAlert(kind, [id], percent, fullText(subject, percent, machines), nearTextOf(s, kind, id))
}

// The capacity alerts of the clusters in force, for the Overview to show beside the setup's
// (roleCapacityAlerts): first those of SNMP polling, one for each group of clusters (groupAlerts),
// then each cluster's flow and syslog, cluster by cluster in the order of step 2's list. Each has
// its `clusters`, so "Add a machine" gives the cluster's command. They don't count in the line about
// the order the setup's roles fill in (fillOrderLine), as a cluster's machines take their cluster's
// roles. There are none before monitoring has started.
export function clusterCapacityAlerts(s: NetworkAgentState): RoleCapacityAlert[] {
  if (!s.golive.started) return []
  const carries = carriedClusters(s)
  const kept = clusterPlans(s).flatMap(
    (plan) => KEPT_KINDS.flatMap((kind) => kindAlert(s, plan, kind, carries) ?? []),
  )
  return [...groupAlerts(s), ...kept]
}

// The Demo's "Grow the small store clusters": the devices of every cluster that is small enough to
// share a machine (canShare, clusterPlan.ts) send four times as much, so each loads four times as
// much (`fleet.grownClusters`, read by clusterPlans), and the machine that two of them share is full.
// A cluster grown before stays in the list, though four times its load may no longer be small. The
// same state comes back when no cluster is small, or all that are are grown already.
export function growSmallClusters(s: NetworkAgentState): NetworkAgentState {
  const { grownClusters } = s.fleet
  const small = clusterPlans(s)
    .filter((plan) => canShare(s, plan))
    .map(({ cluster }) => cluster.id)
    .filter((id) => !grownClusters.includes(id))
  if (small.length === 0) return s
  return { ...s, fleet: { ...s.fleet, grownClusters: [...grownClusters, ...small] } }
}

// The Demo's "Raise flow volume": measured flow grows to RAISED_FLOW (sizing.ts), 15,000 records a
// second, which is more than the 13,600 that eight flow machines take. It sets the flag and nothing
// else, because the plan reads it (roleLoads): flow then needs a ninth machine, and the alert above
// asks for it. The same state comes back when flow is already raised.
export function raiseFlowVolume(s: NetworkAgentState): NetworkAgentState {
  if (s.fleet.flowRaised) return s
  return { ...s, fleet: { ...s.fleet, flowRaised: true } }
}
