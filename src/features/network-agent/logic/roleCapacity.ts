import type { MachineRole, NetworkAgentState } from '../types'
import { capacityAtSettings } from './load'
import { collectorPlan } from './plan'
import { MACHINE_ROLES } from './roles'
import { PER_CORE, roleLoads, roleNeeds } from './sizing'
import { countOf } from './targets'

// Step 7, "Fleet view": what the Overview warns about when a role is nearly full, and the Demo's
// "Raise flow volume", which fills flow. A role's use is the load it carries over what the machines
// that hold it take at one core each, which is all they have and not the 85% the plan fills them
// to. Every machine that holds the role counts, whatever its status: a machine that has stopped
// responding keeps its slot until a failover machine or a replacement takes its work, and a failure
// is the recovery banner's to say, so it raises no alert here. A role alerts at 90% or more, and
// also whenever the plan needs more machines for it than hold it, even under 90%. Nothing here is
// saved: the alerts are worked out from the state each time, and there are none before monitoring
// has started. Every function here is pure.

// The roles that carry a load. The failover machine carries none until it stands in for another, so
// it has no use to be full.
export type WorkRole = Exclude<MachineRole, 'failover'>

const WORK_ROLES = MACHINE_ROLES.filter((role): role is WorkRole => role !== 'failover')

// What each role is called at the start of a sentence.
const ROLE_NAMES: Record<WorkRole, string> = {
  snmp: 'SNMP polling',
  flow: 'Flow',
  syslog: 'Syslog',
}

// The use, as a whole percent, from which a role alerts. The alert goes by the figure it says, so a
// use that reads 90% alerts and one that reads 89% does not.
const ALERT_AT = 90

// An alert about a role that is nearly full. `text` says how full it is ("Flow is at 94% of what
// its 8 machines take") and `percent` is the same use as a number. `actions` are the ways out the
// Overview offers: add a machine, which takes the role's gap when it joins (settleRoles), and, for
// SNMP polling only, poll less often, with `pollLessText` saying what that would do.
export interface RoleCapacityAlert {
  role: WorkRole
  text: string
  percent: number
  actions: Array<'add-machine' | 'poll-less'>
  pollLessText?: string
}

// What one machine of the role takes at one core: devices for SNMP polling, which follow the
// polling settings (1,030 at the defaults), and records or messages a second for flow and syslog
// (2,000). The rows of the machines divide a machine's share by it too (machineRows.ts), so a row's
// load and the alert of its role are the same figure.
export function takesOne(s: NetworkAgentState, role: WorkRole): number {
  return role === 'snmp' ? capacityAtSettings(s) : PER_CORE[role]
}

// What polling every device half as often would do about SNMP polling: the machines the plan would
// then need, as its what-if works them out (6 for the 12 of the sample). When that is as many as it
// needs now it says "still", as round 1's capacity alerts did: devices on Ping only gain nothing
// from polling less often.
function pollLessText(s: NetworkAgentState): string {
  const needed = collectorPlan(s).whatIf.collectors
  const machines = countOf(needed, 'machine')
  if (needed === roleNeeds(s).snmp) return `Polling every 2 min would still need ${machines}`
  return `would need ${machines}`
}

// The alert of a role with its ways out: every role can have a machine added, and only SNMP polling
// can poll less often.
function alertWith(
  s: NetworkAgentState, role: WorkRole, percent: number, text: string,
): RoleCapacityAlert {
  if (role !== 'snmp') return { role, text, percent, actions: ['add-machine'] }
  return {
    role, text, percent, actions: ['add-machine', 'poll-less'], pollLessText: pollLessText(s),
  }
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
  const percent = Math.round((100 * load) / (machines * takesOne(s, role)))
  const short = need > machines
  if (percent < ALERT_AT && !short) return null
  const verb = machines === 1 ? 'takes' : 'take'
  const text = `${ROLE_NAMES[role]} is at ${percent}% of what its ${countOf(machines, 'machine')}`
  return alertWith(s, role, percent, `${text} ${verb}`)
}

// The capacity alerts of the Overview: one for each role that is nearly full, in the order the
// roles are given out (SNMP polling, flow, syslog). There are none before monitoring has started,
// because until then the machines the plan needs are still to join.
export function roleCapacityAlerts(s: NetworkAgentState): RoleCapacityAlert[] {
  if (!s.golive.started) return []
  return WORK_ROLES.flatMap((role) => alertOf(s, role) ?? [])
}

// The Demo's "Raise flow volume": measured flow grows to RAISED_FLOW (sizing.ts), 15,000 records a
// second, which is more than the 13,600 that eight flow machines take. It sets the flag and nothing
// else, because the plan reads it (roleLoads): flow then needs a ninth machine, and the alert above
// asks for it. The same state comes back when flow is already raised.
export function raiseFlowVolume(s: NetworkAgentState): NetworkAgentState {
  if (s.fleet.flowRaised) return s
  return { ...s, fleet: { ...s.fleet, flowRaised: true } }
}
