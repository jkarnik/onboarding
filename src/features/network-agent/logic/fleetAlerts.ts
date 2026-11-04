import type { MonitorState, NetworkAgentState } from '../types'
import { listenersInForce } from './discovery'
import { PROBLEM_RANGE, collectorRows, machineRows, pausesListeners } from './fleet'
import {
  isMachineFailed, movedFrom, placement, plannedLoadsWith, uncoveredFailures,
} from './machines'
import { oncePerState } from './memo'
import { collectorPlan } from './plan'
import { countOf } from './targets'
import { machineUpgradeStatus } from './upgrade'

// Step 7, "Fleet view": what the Overview warns about. The problems the fleet has, each labeled as
// a device or network issue or as an agent or machine issue; the machines that are nearly full,
// with what polling less often would do about it; and the reminder of what the customer left for
// later. Nothing here is saved. Every line is worked out from the state each time, from the rows of
// fleet.ts, the placement of the collectors (machines.ts) and the plan (plan.ts), so the same state
// always gives the same lines. There is nothing to warn about before monitoring has started, and
// until then every list here is empty. Every function is pure. The lines of a state are worked out
// once and kept for as long as the state lives.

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

// The devices that don't answer their polls, as the collector that polls their store shows it:
// "6 devices in 10.64.21.0/26 aren't answering polls." Only a collector that is running has
// polled, so there is no line while that collector is waiting, ready or starting, and none when no
// collector polls the store.
function deviceProblems(s: NetworkAgentState): Problem[] {
  const timeouts = collectorRows(s).map((row) => row.timeouts ?? 0).find((n) => n > 0)
  if (timeouts === undefined) return []
  const devices = `${countOf(timeouts, 'device')} in ${PROBLEM_RANGE}`
  return [deviceProblem(`${devices} ${timeouts === 1 ? "isn't" : "aren't"} answering polls.`)]
}

// "1 collector is" or "4 collectors are": the subject of a sentence about collectors that wait.
const collectorsAre = (n: number): string => `${countOf(n, 'collector')} ${n === 1 ? 'is' : 'are'}`

// How many collectors of a machine that can't run collectors right now found no other machine to
// run on, and so wait.
const waitingFrom = (s: NetworkAgentState, name: string): number =>
  movedFrom(s, name).filter((machine) => machine === null).length

// The sentence about a machine that is being upgraded, and where its collectors are meanwhile.
// These are the ones the plan gives it: `total` of them, of which `onOthers` run on other machines
// until it is back, and the rest wait. It says that all of them run elsewhere, that none do, or how
// many do (one is told in the singular). A machine with no collectors is only said to be upgrading,
// and a machine with one is told in the singular throughout: "its collector runs on another machine"
// or "its collector waits".
function upgradingText(name: string, total: number, onOthers: number): string {
  const upgrading = `${name} is upgrading`
  if (total === 0) return `${upgrading}.`
  const only = total === 1
  const collectors = only ? 'its collector' : 'its collectors'
  if (onOthers === total) {
    const elsewhere = only ? 'runs on another machine' : 'run on other machines'
    return `${upgrading}; ${collectors} ${elsewhere} meanwhile.`
  }
  if (onOthers === 0) {
    return `${upgrading}; ${collectors} ${only ? 'waits' : 'wait'} until it's back.`
  }
  const runs = onOthers === 1 ? 'runs on another machine' : 'run on other machines'
  return `${upgrading}; ${onOthers} of its ${total} collectors ${runs}, the rest wait.`
}

// The listeners that are on as the subject of a sentence, with the verb that goes with them: "Flow
// and syslog pause", "Flow pauses" or "Syslog pauses" for ('pause', 'pauses'), and null when neither
// is on. The extra flow listener runs beside the flow one, so it is part of "Flow".
function listenersDo(
  { flow, syslog }: Pick<MonitorState, 'flow' | 'syslog'>, plural: string, singular: string,
): string | null {
  if (flow && syslog) return `Flow and syslog ${plural}`
  if (flow) return `Flow ${singular}`
  if (syslog) return `Syslog ${singular}`
  return null
}

// The line about the listeners while the machine that runs them can't hear them: whichever of flow
// and syslog is in force pauses until the machine is back from its upgrade ("Flow and syslog pause
// while nyc-netagent-01 upgrades."), or stops while it is offline ("Flow and syslog stop while
// nyc-netagent-01 is offline."). A machine that fails while it upgrades is offline, so it has the
// second line only. Whether the machine `name` pauses them is the fleet view's rule
// (pausesListeners, fleet.ts), so a machine that runs no listeners, which is any but the first, has
// no such line, and neither has the first while both are off.
function listenerProblems(s: NetworkAgentState, name: string): Problem[] {
  if (!pausesListeners(s, name)) return []
  const offline = isMachineFailed(s, name)
  const inForce = listenersInForce(s)
  const listeners = offline
    ? listenersDo(inForce, 'stop', 'stops')
    : listenersDo(inForce, 'pause', 'pauses')
  if (listeners === null) return []
  return [agentProblem(`${listeners} while ${name} ${offline ? 'is offline' : 'upgrades'}.`)]
}

// The problems of the Network Agent and its machines, once monitoring has started: how many
// collectors have no machine to run on right now, and then, in the order the machines joined, for
// each machine that is being upgraded, what became of its collectors and whether the listeners it
// runs pause, and for each that has stopped responding, how many of its collectors wait and whether
// the listeners it runs stop. A collector waits when its machine has not joined yet, or when its
// machine is upgrading or offline and no other has room for it. The ones that wait because their
// machine is offline are told on that machine's line ("nyc-netagent-02 is offline; 4 collectors are
// waiting."), and are not counted in the first line too. There is no such line for an offline
// machine whose collectors all found room (one that is not among the uncoveredFailures of
// machines.ts): the banner says where they went. The first machine's listeners stop with it
// whether or not it has a line of its own, so that line follows the machine's own when it has one.
// A machine that fails while it is being upgraded is offline, and has no line for the upgrade.
// Where an upgrading machine's collectors are is counted from the placement's `moved` (movedFrom,
// machines.ts), which lists every collector the plan gives that machine, and the machine each one
// runs on meanwhile, or null if it waits. So the line never says that all of them run elsewhere
// while some wait.
function agentProblems(s: NetworkAgentState): Problem[] {
  if (!s.golive.started) return []
  const names = machineRows(s).map(({ name }) => name)
  const uncovered = uncoveredFailures(s)
  const stranded = uncovered.reduce((sum, name) => sum + waitingFrom(s, name), 0)
  const waiting = collectorRows(s).filter(({ status }) => status === 'waiting').length - stranded
  const waitingLines =
    waiting === 0 ? [] : [agentProblem(`${collectorsAre(waiting)} waiting for a machine.`)]
  const machineLines = names.flatMap((name) => {
    if (isMachineFailed(s, name)) {
      const own = uncovered.includes(name)
        ? [agentProblem(`${name} is offline; ${collectorsAre(waitingFrom(s, name))} waiting.`)]
        : []
      return [...own, ...listenerProblems(s, name)]
    }
    if (machineUpgradeStatus(s, name) !== 'upgrading') return []
    const theirs = movedFrom(s, name)
    const onOthers = theirs.filter((machine) => machine !== null).length
    const text = upgradingText(name, theirs.length, onOthers)
    return [agentProblem(text), ...listenerProblems(s, name)]
  })
  return [...waitingLines, ...machineLines]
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
