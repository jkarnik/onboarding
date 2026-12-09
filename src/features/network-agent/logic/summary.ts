import type { MonitorState, NetworkAgentState, SetupStepKey } from '../types'
import { deviceCounts } from './deviceRows'
import { listenersInForce } from './discovery'
import { isMachineFailed, uncoveredFailures } from './machines'
import { SETUP_STEPS, stepIndex } from './setup'
import { countOf } from './targets'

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

// The account picked in step 1 isn't saved, so the row always uses the sample account's name.
const NAME = 'Network Agent – Acme Retail Production'

// Whether the running fleet has a problem to look at: a machine has stopped responding and some of
// its collectors found no other machine to run on, which is a failure with no failover headroom
// (with headroom the collectors move and data goes on, so it is no problem); or the first machine,
// which runs the flow and syslog listeners, has stopped responding while one of them is on, even if
// its collectors found room (listenersDown); or the replacement for a failed machine has been asked
// for and has not joined yet. Whether the collectors found room is worked out from where they run
// now (uncoveredFailures, machines.ts), so a machine that joins and has room for the ones that
// waited covers the failure. Nothing needs attention while no machine has failed.
export function needsAttention(s: NetworkAgentState): boolean {
  return (
    s.recovery.replacing !== null || uncoveredFailures(s).length > 0 || listenersDown(s).length > 0
  )
}

// The row's status for the saved one, and the only place the saved status is read: the pill, Resume
// and the Delete sentence all follow from what this returns, so they cannot disagree. An empty setup
// has no row, so it maps to null. A setup that is still going is "setup" whatever the fleet says,
// because it has no fleet yet; only a live one can need attention. A status added to AgentStatus
// fails to compile here until it is mapped.
function statusOf(s: NetworkAgentState): AgentIntegrationStatus | null {
  switch (s.status) {
    case 'empty':
      return null
    case 'setup':
      return 'setup'
    case 'live':
      return needsAttention(s) ? 'attention' : 'running'
    default: {
      const unmapped: never = s.status
      throw new Error(`The Network Agent status "${String(unmapped)}" has no row status`)
    }
  }
}

// The devices being monitored: those on SNMP and those on Ping only. A device that a rule excludes
// or the customer ignores is found but not monitored, so it is in neither count, and Delete does not
// claim to stop monitoring it. While discovery runs, only the devices found so far are counted. The
// row's devices and the number Delete says come from here, so the two cannot differ.
export function monitoredDevices(s: NetworkAgentState): number {
  const { snmp, ping } = deviceCounts(s)
  return snmp + ping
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

// The listeners that are on, by name, in the order the screens say them: ["flow", "syslog"],
// ["flow"], ["syslog"], or none when both are off. Every screen that says which listeners are on
// takes the names from here, so a listener added later is added in one place.
export function listenerNames(monitor: Pick<MonitorState, 'flow' | 'syslog'>): string[] {
  const names: string[] = []
  if (monitor.flow) names.push('flow')
  if (monitor.syslog) names.push('syslog')
  return names
}

// The listeners that are down, by name, in the order of listenerNames: the ones in force
// (listenersInForce), while the machine that runs them, the first to join, has stopped responding.
// Devices keep sending flow and syslog to its address and the listeners can't move to another
// machine, so they stay down until the customer gives the new machine that IP or points their DNS
// name at it (listenerNote, recovery.ts). None while that machine responds, and none while neither
// listener is on.
export function listenersDown(s: NetworkAgentState): string[] {
  const firstIsDown = s.machines.length > 0 && isMachineFailed(s, s.machines[0].name)
  return firstIsDown ? listenerNames(listenersInForce(s)) : []
}

// The listeners that are on, said as the row says them: "flow + syslog", "flow", "syslog", or null when
// both are off. The Go live plan's header says them the same way (planHeader).
export function listenersPart(monitor: Pick<MonitorState, 'flow' | 'syslog'>): string | null {
  const names = listenerNames(monitor)
  return names.length === 0 ? null : names.join(' + ')
}

// The devices being monitored, the machines connected and the listeners that are on, in that order,
// each left out when there is nothing to say, as in "9,870 devices · 23 machines · flow + syslog". The
// listeners are the answers in force (listenersInForce), so an edit of step 2 that is not saved is not
// in the row. Nothing else is said: the setup's sections, volumes and roles are the summary's. A
// machine that is offline is still one of the setup's machines, so it still counts.
function summaryOf(s: NetworkAgentState, devices: number, machines: number): string {
  const parts = [
    devices > 0 ? countOf(devices, 'device') : null,
    machines > 0 ? countOf(machines, 'machine') : null,
    listenersPart(listenersInForce(s)),
  ]
  return parts.filter((part) => part !== null).join(' · ')
}

// What Delete asks, with the current numbers. A live setup is monitoring devices, and one still in
// setup is not, so it says it stops the setup instead. With no machine connected yet there is
// nothing to disconnect, so that part is left out.
function deleteMessageOf(status: AgentIntegrationStatus, devices: number, machines: number): string {
  const stops =
    status === 'setup' ? 'stops the setup in progress' : `stops monitoring ${countOf(devices, 'device')}`
  const disconnects = machines > 0 ? ` and disconnects ${countOf(machines, 'machine')}` : ''
  return `This ${stops}${disconnects}. The saved setup and its history are deleted.`
}

// The row for the Network Agent, or null while there is no setup to list (the state is empty). The
// numbers are worked out from the saved state each time, so the row follows a discovery that is
// running.
export function agentIntegration(s: NetworkAgentState): AgentIntegration | null {
  const status = statusOf(s)
  if (status === null) return null
  const devices = monitoredDevices(s)
  const machines = s.machines.length
  return {
    name: NAME,
    status,
    statusLabel: statusLabelOf(s, status),
    summary: summaryOf(s, devices, machines),
    resumeStep: status === 'setup' ? s.currentStep : null,
    deleteMessage: deleteMessageOf(status, devices, machines),
  }
}
