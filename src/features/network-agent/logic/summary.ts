import type { MonitorState, NetworkAgentAccount, NetworkAgentState, SetupStepKey } from '../types'
import { deviceCounts } from './deviceRows'
import { listenersInForce } from './discovery'
import { isMachineFailed, uncoveredFailures } from './machines'
import { SETUP_STEPS, stepIndex } from './setup'
import { setupView } from './setups'
import { countOf } from './targets'

// How the Integrations page tells the Network Agent's state apart: a setup in progress (grey), a
// setup that is live (green), and a live one that needs attention (red).
export type AgentIntegrationStatus = 'setup' | 'running' | 'attention'

// The Network Agent as one row of the Integrations page. `statusLabel` is the text of the status
// pill. `summary` is the line under the name, like "9,870 devices · 3 machines · flow + syslog". It
// leaves out each part there is nothing to say about yet, so it is '' before the first machine
// connects and nothing is switched on. `resumeStep` is the step Resume opens, the one setup has got
// to, and null once setup is done. `deleteMessage` is what the confirmation dialog says. `name` is
// the setup's own name, which is what the row is called.
export interface AgentIntegration {
  name: string
  status: AgentIntegrationStatus
  statusLabel: string
  summary: string
  resumeStep: SetupStepKey | null
  deleteMessage: string
}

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
// setup summary says the same number (setupSummary.ts), so the two cannot differ.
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

// The yes answers about the listeners: "flow + syslog", "flow", "syslog", or null when both are off.
export function listenersPart(monitor: Pick<MonitorState, 'flow' | 'syslog'>): string | null {
  const names = listenerNames(monitor)
  return names.length === 0 ? null : names.join(' + ')
}

// The devices being monitored, the machines connected and the listeners that are on, in that order,
// each left out when there is nothing to say. A machine that is offline is still one of the
// setup's machines, so it still counts.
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

// The row for one setup, or null while there is none to list (the state is empty). The numbers are
// worked out from the saved state each time, so the row follows a discovery that is running.
export function agentIntegration(s: NetworkAgentState): AgentIntegration | null {
  const status = statusOf(s)
  if (status === null) return null
  const devices = monitoredDevices(s)
  const machines = s.machines.length
  return {
    name: s.name,
    status,
    statusLabel: statusLabelOf(s, status),
    summary: summaryOf(s, devices, machines),
    resumeStep: status === 'setup' ? s.currentStep : null,
    deleteMessage: deleteMessageOf(status, devices, machines),
  }
}

// The Integrations page's rows: one per setup that has started, in the order the setups were added
// and not the picked one first, each with the id of the setup it is for so that Edit and Delete act
// on that setup. A setup that has not started has no row, as agentIntegration says. Each setup is
// seen as the rest of the app sees it (setupView), so a row's numbers are the ones the setup's own
// pages show.
export function agentIntegrations(a: NetworkAgentAccount): Array<AgentIntegration & { setupId: string }> {
  return a.setups.flatMap((setup) => {
    const row = agentIntegration(setupView(a, setup))
    return row === null ? [] : [{ ...row, setupId: setup.id }]
  })
}
