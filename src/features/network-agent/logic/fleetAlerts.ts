import type { NetworkAgentState } from '../types'
import { PROBLEM_RANGE, fleetMachineRows } from './machineRows'
import { isMachineFailed, placement, plannedLoadsWith } from './machines'
import { oncePerState } from './memo'
import { collectorPlan } from './plan'
import type { WorkRole } from './roleCapacity'
import { roleOf } from './roles'
import { countOf } from './targets'

// Step 7, "Fleet view": what the Overview warns about. The problems the fleet has, each labeled as
// a device or network issue or as an agent or machine issue; the machines that are nearly full,
// with what polling less often would do about it; and the reminder of what the customer left for
// later. Nothing here is saved. Every line is worked out from the state each time, so the same
// state always gives the same lines: the problems from the rows of the machines (machineRows.ts),
// the machines that are nearly full from the placement of the collectors (machines.ts) and the plan
// (plan.ts). There is nothing to warn about before monitoring has started, and until then every
// list here is empty. Every function is pure. The lines of a state are worked out once and kept for
// as long as the state lives.

// A problem the fleet has. A device or network issue is something on the customer's side, in
// their devices or their network. An agent or machine issue is something with the Network Agent or
// the machines it runs on. `text` is the sentence the Overview shows beside the label.
export interface Problem {
  readonly kind: 'device' | 'agent'
  readonly label: 'Device or network issue' | 'Agent or machine issue'
  readonly text: string
}

// A problem of each kind, with the label that goes with its kind.
const deviceProblem = (text: string): Problem => ({
  kind: 'device', label: 'Device or network issue', text,
})
const agentProblem = (text: string): Problem => ({
  kind: 'agent', label: 'Agent or machine issue', text,
})

// The devices that don't answer their polls, as the row of the machine that polls their store shows
// it: "6 devices in 10.64.21.0/26 aren't answering polls." Only a machine whose container is
// running has polled, so there is no line while that machine is starting, paused for its upgrade
// or offline, and none when no machine polls the store. While the failover machine stands in for
// the machine that polls it, the polls are on the failover machine's row and the line stays.
function deviceProblems(s: NetworkAgentState): Problem[] {
  const timeouts = fleetMachineRows(s).map((row) => row.timeouts ?? 0).find((n) => n > 0)
  if (timeouts === undefined) return []
  const devices = `${countOf(timeouts, 'device')} in ${PROBLEM_RANGE}`
  return [deviceProblem(`${devices} ${timeouts === 1 ? "isn't" : "aren't"} answering polls.`)]
}

// What the work of each role is called in a sentence about a machine, in the words the banners
// about a machine that has stopped responding use (failover.ts).
const WORK_WORDS: Record<WorkRole, string> = {
  snmp: 'SNMP polling', flow: 'flow processing', syslog: 'syslog processing',
}

// The problems of the Network Agent and its machines, once monitoring has started: one for each
// machine whose work pauses for its own upgrade, in the order the machines joined ("nyc-netagent-04
// is upgrading; its SNMP polling pauses until it's back."). A machine's work pauses when it holds
// some, is being upgraded and no failover machine stands in for it (`paused` on its row, in
// machineRows.ts). So with a failover machine standing in, an upgrade is no problem, and neither is
// the failover machine's own turn, as it holds no work. A machine that has stopped responding has
// no line: the banner about it (failureBanners, failover.ts) says where its work went or that it
// waits for a replacement, and one that fails while it is being upgraded is offline, not paused.
function agentProblems(s: NetworkAgentState): Problem[] {
  return fleetMachineRows(s).flatMap(({ name, paused }) => {
    const held = paused ? roleOf(s, name) : null
    // A paused machine holds work, so its role is one of the three that do some.
    if (held === null || held.role === 'failover') return []
    const text = `${name} is upgrading; its ${WORK_WORDS[held.role]} pauses until it's back.`
    return [agentProblem(text)]
  })
}

// Everything that is wrong with the fleet right now, device and network issues first, then agent
// and machine issues. Nothing is wrong, and so the list is empty, before monitoring has started.
function buildProblems(s: NetworkAgentState): ReadonlyArray<Readonly<Problem>> {
  return [...deviceProblems(s), ...agentProblems(s)]
}

// The problems of a state. They are worked out once for each state. The lines are shared by
// everyone who asks about the state, so they are read-only.
export const problems = oncePerState(buildProblems)

// The planned load, as a whole percent, from which the Overview warns about a machine: 90% or more.
export const CAPACITY_ALERT_AT = 90

// A warning about a machine that is nearly full. `machine` is its name; `text` says how full the
// plan makes it ("nyc-netagent-02 is at 94% planned load"); `effect` says what polling half as
// often would do about it, which the customer can set against adding a machine.
export interface CapacityAlert {
  readonly machine: string
  readonly text: string
  readonly effect: string
}

// What polling half as often would do about a machine that is nearly full: `needs` is the
// collectors that would be needed ("6 collectors") and `after` is how full the machine would then
// be. Three things can happen. Polling less often can save nothing, when the plan would still have
// as many collectors (`saves` is false): the sentence says the devices would still need them, as
// the notes under the plan do (planText.ts), and that the machine stays about as full. It can save
// collectors and still not relieve this machine, when `after` is still at or above
// CAPACITY_ALERT_AT (the machine holds as many as before, say because the extra flow listener takes
// its room): the sentence says it would need fewer but leave the machine that full, and does not
// say it is brought down. Or it relieves it, and the sentence says how far.
function halvingEffect(name: string, needs: string, saves: boolean, after: number): string {
  const poll = 'Polling half as often would'
  if (!saves) return `${poll} still need ${needs} and leave ${name} at about ${after}%.`
  const stillFull = after >= CAPACITY_ALERT_AT
  if (stillFull) return `${poll} need ${needs} but leave ${name} at about ${after}%.`
  return `${poll} need ${needs} and bring ${name} to about ${after}%.`
}

// The machines that have joined and are at or above CAPACITY_ALERT_AT, in the order they joined,
// once monitoring has started, less any that has stopped responding: it runs nothing, so it is not
// filling up, and a warning about it would be about a machine that is not there. A machine's load
// is the planned load of its card in the plan of collectors (placement), which does not change
// while a machine upgrades or fails. The effect is worked out the way the plan itself works:
// polling every device half as often needs the collectors of `whatIf` (plan.ts), and the machines
// that have joined share those the way they share the plan's (plannedLoadsWith), so it says how
// many collectors there would be and how full this machine would then be. Devices on Ping only gain
// nothing from polling less often, so with enough of them the collectors that are needed stay the
// same, and the effect says so. It also says so when fewer are needed but this machine would stay
// as full as the alert (halvingEffect).
function buildCapacityAlerts(s: NetworkAgentState): ReadonlyArray<Readonly<CapacityAlert>> {
  if (!s.golive.started) return []
  const { collectors, whatIf } = collectorPlan(s)
  const after = plannedLoadsWith(s, whatIf.collectors)
  const needs = countOf(whatIf.collectors, 'collector')
  const saves = whatIf.collectors !== collectors.length
  return placement(s).machines.flatMap((machine, i) =>
    machine.joined && !isMachineFailed(s, machine.name) && machine.loadPercent >= CAPACITY_ALERT_AT
      ? [{
          machine: machine.name,
          text: `${machine.name} is at ${machine.loadPercent}% planned load`,
          effect: halvingEffect(machine.name, needs, saves, after[i]),
        }]
      : [],
  )
}

// The capacity alerts of a state. They are worked out once for each state. The alerts are shared by
// everyone who asks about the state, so they are read-only.
export const capacityAlerts = oncePerState(buildCapacityAlerts)

// What the customer is reminded of when they left step 4, "Review and customize", for later.
const DEFERRED_REMINDER =
  'You left Review and customize for later. ' +
  'Your devices are monitored with the defaults until you review them.'

// The reminder that the customer chose "Do this later" in step 4, so their devices are monitored
// with the defaults. It is for as long as the choice stands once monitoring has started, and there
// is none otherwise. It says the devices are on the defaults, so it is there only while that is true:
// nothing the customer can save in steps 4 and 5 has been changed, in setup or since monitoring
// started. That is an exclusion rule, a choice for a device, a flow interface dropped, a profile saved
// in the editor and an interval set for a profile (the Profiles table calls both of those profiles
// Customized, and so does the setup summary).
export function deferredReminder(s: NetworkAgentState): string | null {
  if (!s.review.deferred || !s.golive.started) return null
  const { rules, settings, droppedInterfaces } = s.review
  const { customized, polling } = s.profiles
  const changed =
    rules.length > 0 ||
    droppedInterfaces.length > 0 ||
    [settings, customized, polling].some((kept) => Object.keys(kept).length > 0)
  return changed ? null : DEFERRED_REMINDER
}
