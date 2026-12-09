import type { NetworkAgentState } from '../types'
import { PROBLEM_RANGE, fleetMachineRows } from './machineRows'
import { oncePerState } from './memo'
import type { WorkRole } from './roleCapacity'
import { roleOf } from './roles'
import { countOf } from './targets'

// Step 7, "Fleet view": what the Overview warns about. The problems the fleet has, each labeled as
// a device or network issue or as an agent or machine issue. Nothing here is saved. Every line is
// worked out from the state each time, so the same state always gives the same lines, from the rows
// of the machines (machineRows.ts). The machines that are nearly full are warned about by role
// (roleCapacity.ts). There is nothing to warn about before monitoring has started, and until then
// the list here is empty. Every function is pure. The lines of a state are worked out once and kept
// for as long as the state lives.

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
