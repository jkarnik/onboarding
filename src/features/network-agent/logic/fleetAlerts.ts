import type { NetworkAgentState } from '../types'
import { PROBLEM_RANGE, collectorRows, machineRows } from './fleet'
import { isMachineFailed, movedFrom, placement, plannedLoadsWith } from './machines'
import { collectorPlan } from './plan'
import { countOf } from './targets'
import { machineUpgradeStatus } from './upgrade'

// Step 7, "Fleet view": what the Overview warns about. The problems the fleet has, each labeled as
// a device or network issue or as an agent or machine issue; the machines that are nearly full,
// with what polling less often would do about it; and the reminder of what the customer left for
// later. Nothing here is saved. Every line is worked out from the state each time, from the rows of
// fleet.ts, the placement of the collectors (machines.ts) and the plan (plan.ts), so the same state
// always gives the same lines. There is nothing to warn about before monitoring has started, and
// until then every list here is empty. Every function is pure.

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

// The problems of the Network Agent and its machines, once monitoring has started: how many
// collectors have no machine to run on right now, and then a line for each machine that is being
// upgraded, or that has stopped responding and left collectors with no room, in the order the
// machines joined. A collector waits when its machine has not joined yet, or when its machine is
// upgrading or offline and no other has room for it. The ones that wait because their machine is
// offline are told on that machine's line ("nyc-netagent-02 is offline; 4 collectors are waiting."),
// and are not counted in the first line too. There is no line for an offline machine whose
// collectors all found room: the banner says where they went. A machine that fails while it is
// being upgraded is offline, and has no line for the upgrade.
function agentProblems(s: NetworkAgentState): Problem[] {
  const names = machineRows(s).map(({ name }) => name)
  const offline = names.filter((name) => isMachineFailed(s, name))
  const stranded = offline.reduce((sum, name) => sum + waitingFrom(s, name), 0)
  const waiting = collectorRows(s).filter(({ status }) => status === 'waiting').length - stranded
  const waitingLines =
    waiting === 0 ? [] : [agentProblem(`${collectorsAre(waiting)} waiting for a machine.`)]
  const machineLines = names.flatMap((name) => {
    if (offline.includes(name)) {
      const own = waitingFrom(s, name)
      return own === 0 ? [] : [agentProblem(`${name} is offline; ${collectorsAre(own)} waiting.`)]
    }
    return machineUpgradeStatus(s, name) === 'upgrading'
      ? [agentProblem(`${name} is upgrading; its collectors run on other machines.`)]
      : []
  })
  return [...waitingLines, ...machineLines]
}

// Everything that is wrong with the fleet right now, device and network issues first, then agent
// and machine issues. Nothing is wrong, and so the list is empty, before monitoring has started.
export function problems(s: NetworkAgentState): Problem[] {
  return [...deviceProblems(s), ...agentProblems(s)]
}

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

// The machines that have joined and are at or above CAPACITY_ALERT_AT, in the order they joined,
// once monitoring has started. A machine's load is the planned load of its card in the plan of
// collectors (placement), which does not change while a machine upgrades. The effect is worked out
// the way the plan itself works: polling every device half as often needs the collectors of
// `whatIf` (plan.ts), and the machines that have joined share those the way they share the plan's
// (plannedLoadsWith), so it says how many collectors there would be and how full this machine would
// then be.
export function capacityAlerts(s: NetworkAgentState): CapacityAlert[] {
  if (!s.golive.started) return []
  const { whatIf } = collectorPlan(s)
  const after = plannedLoadsWith(s, whatIf.collectors)
  return placement(s).machines.flatMap((machine, i) =>
    machine.joined && machine.loadPercent >= CAPACITY_ALERT_AT
      ? [{
          machine: machine.name,
          text: `${machine.name} is at ${machine.loadPercent}% planned load`,
          effect:
            `Polling half as often would need ${countOf(whatIf.collectors, 'collector')} ` +
            `and bring ${machine.name} to about ${after[i]}%.`,
        }]
      : [],
  )
}

// What the customer is reminded of when they left step 4, "Review and customize", for later.
const DEFERRED_REMINDER =
  'You left Review and customize for later. ' +
  'Your devices are monitored with the defaults until you review them.'

// The reminder that the customer chose "Do this later" in step 4, so their devices are monitored
// with the defaults. It is for as long as the choice stands once monitoring has started, and there
// is none otherwise.
export function deferredReminder(s: NetworkAgentState): string | null {
  return s.review.deferred && s.golive.started ? DEFERRED_REMINDER : null
}
