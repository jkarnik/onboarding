import type { NetworkAgentState, SetupStepKey } from '../types'
import { foundDevices } from './discovery'
import { SETUP_STEPS, stepIndex } from './setup'
import { formatCount } from './targets'

// How the Integrations page tells the Network Agent's state apart: a setup in progress (grey), a
// setup that is live (green), and a live one that needs attention (red).
export type AgentIntegrationStatus = 'setup' | 'running' | 'attention'

// The Network Agent as one row of the Integrations page. `statusLabel` is the text of the status
// pill. `summary` is the line under the name, like "9,870 devices · 3 machines · flow + syslog". It
// leaves out each part there is nothing to say about yet, so it is '' before the first machine
// connects and nothing is switched on. `resumeStep` is the step Resume opens, the one setup has got
// to, and null once setup is done. `deleteMessage` is what the confirmation dialog says.
export interface AgentIntegration {
  name: string
  status: AgentIntegrationStatus
  statusLabel: string
  summary: string
  resumeStep: SetupStepKey | null
  deleteMessage: string
}

// There is one setup per account, and the demo has one account.
const NAME = 'Network Agent – Acme Retail Production'

// "3 machines", "1 machine", "9,870 devices". Every noun here takes a plain "s".
function countOf(n: number, noun: string): string {
  return `${formatCount(n)} ${noun}${n === 1 ? '' : 's'}`
}

// Whether the running fleet has a problem to look at, such as a machine that is offline with no
// failover headroom. Phase 09 fills this in; until then nothing needs attention.
export function needsAttention(_s: NetworkAgentState): boolean {
  return false
}

// A setup that is still going is "setup" whatever the fleet says, because it has no fleet yet. Only
// a live one can need attention.
function statusOf(s: NetworkAgentState): AgentIntegrationStatus {
  if (s.status === 'setup') return 'setup'
  return needsAttention(s) ? 'attention' : 'running'
}

function statusLabelOf(s: NetworkAgentState, status: AgentIntegrationStatus): string {
  switch (status) {
    case 'setup':
      return `Setting up · step ${stepIndex(s.currentStep) + 1} of ${SETUP_STEPS.length}`
    case 'running':
      return 'Running'
    case 'attention':
      return 'Needs attention'
  }
}

// Step 2's yes answers: "flow + syslog", "flow", "syslog", or null when both are off.
function listenersPart({ monitor }: NetworkAgentState): string | null {
  if (monitor.flow && monitor.syslog) return 'flow + syslog'
  if (monitor.flow) return 'flow'
  if (monitor.syslog) return 'syslog'
  return null
}

// The devices found so far, the machines connected and the listeners that are on, in that order,
// each left out when there is nothing to say. A machine that is offline is still one of the
// setup's machines, so it still counts.
function summaryOf(s: NetworkAgentState, devices: number, machines: number): string {
  const parts = [
    devices > 0 ? countOf(devices, 'device') : null,
    machines > 0 ? countOf(machines, 'machine') : null,
    listenersPart(s),
  ]
  return parts.filter((part) => part !== null).join(' · ')
}

// What Delete asks, with the current numbers. A live setup is monitoring devices, and one still in
// setup is not, so it says it stops the setup instead. With no machine connected yet there is
// nothing to disconnect, so that part is left out.
function deleteMessageOf(s: NetworkAgentState, devices: number, machines: number): string {
  const stops =
    s.status === 'live' ? `stops monitoring ${countOf(devices, 'device')}` : 'stops the setup in progress'
  const disconnects = machines > 0 ? ` and disconnects ${countOf(machines, 'machine')}` : ''
  return `This ${stops}${disconnects}. The saved setup and its history are deleted.`
}

// The row for the Network Agent, or null while there is no setup to list (the state is empty). The
// numbers are worked out from the saved state each time, so the row follows a discovery that is
// running.
export function agentIntegration(s: NetworkAgentState): AgentIntegration | null {
  if (s.status === 'empty') return null
  const devices = foundDevices(s).length
  const machines = s.machines.length
  const status = statusOf(s)
  return {
    name: NAME,
    status,
    statusLabel: statusLabelOf(s, status),
    summary: summaryOf(s, devices, machines),
    resumeStep: s.status === 'setup' ? s.currentStep : null,
    deleteMessage: deleteMessageOf(s, devices, machines),
  }
}
