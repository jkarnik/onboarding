import type { NetworkAgentState } from '../types'
import { addressHolders, machineShare } from './containers'
import { COLLECTOR_CAPACITY, PING_LOAD, capacityAtSettings } from './load'
import { collectorPlan } from './plan'
import { listOf } from './planText'
import { MACHINE_ROLES, isWorkRole, roleFill } from './roles'
import type { WorkRole } from './roles'
import { PER_CORE, roleLoads, roleNeeds } from './sizing'
import type { DataKind } from './sizing'
import { countOf } from './targets'

// Step 7, "Fleet view": what the Overview warns about when a role is nearly full, and the Demo's
// "Raise flow volume", which fills flow. A role's use is the load it carries over what the machines
// that hold it take at one core each, which is all they have and not the 85% the plan fills them
// to. Every machine that holds the role counts, whatever its status: a machine that has stopped
// responding keeps its slot until a failover machine or a replacement takes its work, and a failure
// is the recovery banner's to say, so it raises no alert here. A role alerts at 90% or more, and
// also whenever the plan needs more machines for it than hold it, even under 90%. Nothing here is
// saved: the alerts are worked out from the state each time, and there are none before monitoring
// has started. The alerts of flow and syslog also name the machines that are near what one takes,
// because the customer decides which devices send to which machine (§7): the way out is to point
// some of those devices at the machine they add, and only they can say which. SNMP polling names
// none, since the plan gives its devices out itself. Every function here is pure.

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

// The use, as a whole percent, from which a role alerts. The alert goes by the figure it says, so a
// use that reads 90% alerts and one that reads 89% does not.
const ALERT_AT = 90

// A load as a whole percent of what is taken.
const usePercent = (load: number, takes: number): number => Math.round((100 * load) / takes)

// An alert about a role that is nearly full. `text` says how full it is ("Flow is at 94% of what
// its 8 machines take") and `percent` is the same use as a number. `actions` are the ways out the
// Overview offers: add a machine, which takes the role's gap when it joins (settleRoles), and, for
// SNMP polling only, poll less often, with `pollLessText` saying what that would do. For flow and
// syslog, `nearText` names the connected machines that are at ALERT_AT or more of what one takes
// and tells the customer to point some of their devices at the machine they add (a role of one
// machine says it is the only one, as the figure is the alert's own); it is not there when no
// machine is that near, as when the role is short of a machine at under 90%.
export interface RoleCapacityAlert {
  role: WorkRole
  text: string
  percent: number
  actions: Array<'add-machine' | 'poll-less'>
  pollLessText?: string
  nearText?: string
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
// it ("Flow is at 600% of what its 1 machine takes").
function nearTextOf(s: NetworkAgentState, role: DataKind): string | undefined {
  const holders = (addressHolders(s, role) ?? []).filter(({ connected }) => connected)
  const near = holders.flatMap(({ name }) => {
    const perSecond = machineShare(s, name)?.perSecond
    const percent = perSecond === undefined ? 0 : usePercent(perSecond, takesOne(s, role))
    return percent >= ALERT_AT ? [{ name, percent }] : []
  })
  if (near.length === 0) return undefined
  const one = near.length === 1
  const point = `Point some of ${one ? 'its' : 'their'} devices at the machine you add, once it connects.`
  if (s.fleet.roles[role].length === 1) return `${near[0].name} is the only ${role} machine. ${point}`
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

// The alert of one role, or null when it has none. Every machine that holds the role counts,
// whatever its status. With none holding it there is no use to work out, so a role that needs
// machines says it has none yet, at 100%. Otherwise the role alerts at ALERT_AT, or when the plan
// needs more machines for it than hold it, a gap that a machine joining fills. A load of null, a
// Yes whose volume can't be read, counts as none.
function alertOf(s: NetworkAgentState, role: WorkRole): RoleCapacityAlert | null {
  const need = roleNeeds(s)[role]
  const machines = s.fleet.roles[role].length
  if (machines === 0) {
    const none = `${ROLE_NAMES[role]} has no machines yet`
    return need === 0 ? null : alertWith(s, role, 100, none)
  }
  const load = roleLoads(s)[role] ?? 0
  const percent = usePercent(load, machines * takesOne(s, role))
  const short = need > machines
  if (percent < ALERT_AT && !short) return null
  const verb = machines === 1 ? 'takes' : 'take'
  const text = `${ROLE_NAMES[role]} is at ${percent}% of what its ${countOf(machines, 'machine')}`
  return alertWith(s, role, percent, `${text} ${verb}`)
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

// The Demo's "Raise flow volume": measured flow grows to RAISED_FLOW (sizing.ts), 15,000 records a
// second, which is more than the 13,600 that eight flow machines take. It sets the flag and nothing
// else, because the plan reads it (roleLoads): flow then needs a ninth machine, and the alert above
// asks for it. The same state comes back when flow is already raised.
export function raiseFlowVolume(s: NetworkAgentState): NetworkAgentState {
  if (s.fleet.flowRaised) return s
  return { ...s, fleet: { ...s.fleet, flowRaised: true } }
}
