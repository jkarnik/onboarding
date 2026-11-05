import type { MonitorState, NetworkAgentState } from '../types'
import { listenersInForce } from './discovery'
import { collectorStatuses } from './golive'
import type { CollectorStatus } from './golive'
import {
  CPU_WHEN_FULL, DISK_BASE, DISK_PER_CONTAINER, KB_PER_DEVICE, KB_PER_FLOW, KB_PER_MESSAGE,
  MEMORY_WHEN_FULL, OUT_PER_IN, megabytesPerSecond, percentOf, pollFigures,
} from './machineRows'
import { COLLECTOR_SIZE, isMachineFailed, listenerSize, placement, sumOf } from './machines'
import type { Size } from './machines'
import { oncePerState } from './memo'
import { collectorPlan } from './plan'
import { buildSenders } from './senders'
import { formatCount } from './targets'
import { UPGRADE_VERSION, machineUpgradeStatus, machineVersion } from './upgrade'

// Step 7, "Fleet view": the rows the Overview shows for the machines, the collectors and the
// listeners. Nothing here is saved. Every number is worked out from the state each time: the plan
// of collectors, where each collector runs (machines.ts), how far it has come (golive.ts), how far
// the upgrade has come (upgrade.ts) and which listeners are in force (listenersInForce). The
// figures are the demo's own, from fixed rules with no randomness and no dates, so the same state
// always gives the same numbers. There is nothing to show before monitoring has started, and until
// then every list here is empty. Every function is pure. The rows of a state are worked out once
// and kept for as long as the state lives.

// What a machine's row says it is doing: running, taking the new version of the Network Agent, or
// not responding.
export type MachineStatus = 'Online' | 'Offline' | `Upgrading to ${typeof UPGRADE_VERSION}`

// One machine of the fleet. `cpu`, `memory` and `disk` are whole percents of what the machine has.
// `networkIn` and `networkOut` are written as "2.3 MB/s". A machine that has stopped responding
// reports nothing, so its `cpu`, `memory`, `disk`, `networkIn` and `networkOut` are null: no
// figure, which a table shows as a dash, since a 0 would read as an idle machine that is up.
// `collectors` is how many collectors are placed on it right now, starting or running, which is
// none while it is being upgraded or after it has stopped responding, and more than the plan gives
// it on a machine that took in the collectors of one that is.
export interface MachineRow {
  readonly name: string
  readonly status: MachineStatus
  readonly version: string
  readonly cpu: number | null
  readonly memory: number | null
  readonly disk: number | null
  readonly networkIn: string | null
  readonly networkOut: string | null
  readonly collectors: number
}

// One collector of the plan. `machine` is the machine it runs on, or null while it waits for one.
// Only a collector that is running has polled, so `successRate` ("99.3%"), `timeouts`,
// `responseMs` and `lastPoll` ("12 s ago") are null for one that is waiting, ready or starting.
export interface CollectorRow {
  readonly id: string
  readonly name: string
  readonly ranges: ReadonlyArray<string>
  readonly devices: number
  readonly machine: string | null
  readonly status: CollectorStatus
  readonly successRate: string | null
  readonly timeouts: number | null
  readonly responseMs: number | null
  readonly lastPoll: string | null
}

// One listener that is on, and how much arrives at it: "4,440 flows/s" for flow and
// "240 messages/s" for syslog, or "paused" while the machine that runs the listeners is being
// upgraded or has stopped responding, when nothing arrives. The extra flow listener has no row of
// its own: the flow it hears is counted in the flow row.
export interface ListenerRow {
  readonly kind: 'flow' | 'syslog'
  readonly label: string
  readonly rate: string
}

// The store where devices don't answer their polls is machineRows.ts's now, with the figures of the
// polls and of a host that these rows are made with. fleetAlerts.ts reads the range from here until
// these rows go.
export { PROBLEM_RANGE } from './machineRows'

// How much each sender sends every second: a flow sender 120 flows, a syslog sender 2 messages.
const FLOWS_PER_SENDER = 120
const MESSAGES_PER_SENDER = 2

// How many senders of a kind there are: 37 send flow and 120 send syslog.
function sendersOf(kind: 'flow' | 'syslog'): number {
  return buildSenders().filter((sender) => sender.kind === kind).length
}

// What arrives at the listeners every second: the flows that reach the flow listener (4,440, from
// 37 senders) and the messages that reach the syslog listener (240, from 120 senders). A listener
// that step 2 left off gets nothing.
function listenerRates(
  monitor: Pick<MonitorState, 'flow' | 'syslog'>,
): { flows: number; messages: number } {
  return {
    flows: monitor.flow ? sendersOf('flow') * FLOWS_PER_SENDER : 0,
    messages: monitor.syslog ? sendersOf('syslog') * MESSAGES_PER_SENDER : 0,
  }
}

// What a listener's row says while the listeners are paused, in place of how much arrives.
const PAUSED = 'paused'

// Whether the machine `name` pauses the listeners: it is the machine that runs them, which is the
// first, and it is being upgraded or has stopped responding. It keeps them while it upgrades
// (machines.ts does not move them), and the devices send flow and syslog to its address, so nothing
// arrives until it is back, or until the machine that replaces it has that address. A machine that
// has failed stays down when its upgrade is over, so it goes on pausing them whether or not it was
// upgrading when it failed. A machine that only waits for its turn to upgrade still runs them, and
// any other machine upgrading or offline leaves them alone. This is the one place that says when
// the listeners pause: the rows here and the problems of fleetAlerts.ts both ask it.
export function pausesListeners(s: NetworkAgentState, name: string): boolean {
  const runsThem = placement(s).machines.some(
    (machine) => machine.joined && machine.name === name && machine.listeners,
  )
  return runsThem && (machineUpgradeStatus(s, name) === 'upgrading' || isMachineFailed(s, name))
}

// Whether the listeners are paused: the upgrade of a machine that has joined pauses them, and so
// does its stopping responding.
const listenersPaused = (s: NetworkAgentState): boolean =>
  s.machines.some(({ name }) => pausesListeners(s, name))

// The rows of the listeners: flow, then syslog, each only if it is in force. While the listeners are
// paused each says so, and not how much arrives.
function buildListenerRows(s: NetworkAgentState): ReadonlyArray<Readonly<ListenerRow>> {
  if (!s.golive.started) return []
  const inForce = listenersInForce(s)
  const { flows, messages } = listenerRates(inForce)
  const paused = listenersPaused(s)
  const rateOf = (arriving: string): string => (paused ? PAUSED : arriving)
  const rows: ListenerRow[] = []
  if (inForce.flow) {
    rows.push({ kind: 'flow', label: 'Flow', rate: rateOf(`${formatCount(flows)} flows/s`) })
  }
  if (inForce.syslog) {
    const rate = rateOf(`${formatCount(messages)} messages/s`)
    rows.push({ kind: 'syslog', label: 'Syslog', rate })
  }
  return rows
}

// The listeners of a state, and what arrives at each, or that they are paused, once monitoring has
// started. They are worked out once for each state. The rows are shared by everyone who asks about
// the state, so they are read-only.
export const listenerRows = oncePerState(buildListenerRows)

// How the demo makes up a machine's numbers: the rules and their constants are machineRows.ts's.
// Here its CPU and memory are the share of what it has that its collectors and listeners take (the
// sizes of machines.ts), its disk grows with each collector, and its network in is for the devices
// its collectors poll, and on the machine with the listeners the flows and messages it hears too,
// except while the listeners are paused.

// What a machine takes of itself when it runs no listeners.
const NOTHING: Size = { vcpu: 0, memoryGb: 0 }

// What the row of a machine that is being upgraded says.
const UPGRADING: MachineStatus = `Upgrading to ${UPGRADE_VERSION}`

// The row of a machine that has stopped responding. It reports nothing, so it has no figures: its
// CPU, memory, disk and network are null, not 0. It runs no collector, because its collectors went
// to the other machines or wait, and no listener, so the first machine takes no listener load when
// it is the one that is down.
function offlineRow(s: NetworkAgentState, name: string): MachineRow {
  return {
    name,
    status: 'Offline',
    version: machineVersion(s, name),
    cpu: null,
    memory: null,
    disk: null,
    networkIn: null,
    networkOut: null,
    collectors: 0,
  }
}

// The rows of the machines that have joined, in the order they joined. A machine's numbers are
// those of the collectors it runs right now (`machineOf`), which are not always the ones the plan
// gives it: while a machine is being upgraded it runs none, and another machine may run some of
// its. The first machine also takes the listeners, and keeps their share of CPU and memory while it
// is being upgraded. They hear nothing then (listenersPaused), so their traffic is not in its
// network. A collector counts for its machine as soon as it has one, starting or running. A machine
// that has stopped responding is Offline, whether or not its collectors found room on the others,
// and has no figures (offlineRow).
function buildMachineRows(s: NetworkAgentState): ReadonlyArray<Readonly<MachineRow>> {
  if (!s.golive.started) return []
  const { machines, machineOf } = placement(s)
  const { collectors } = collectorPlan(s)
  const inForce = listenersInForce(s)
  const listeners = listenerSize(inForce)
  const { flows, messages } = listenerRates(inForce)
  const paused = listenersPaused(s)
  return machines.filter(({ joined }) => joined).map((machine): MachineRow => {
    if (isMachineFailed(s, machine.name)) return offlineRow(s, machine.name)
    const mine = collectors.filter(({ id }) => machineOf[id] === machine.name)
    const own = machine.listeners ? listeners : NOTHING
    const hears = machine.listeners && !paused
    const fromListeners = hears ? KB_PER_FLOW * flows + KB_PER_MESSAGE * messages : 0
    const kilobytesIn = KB_PER_DEVICE * sumOf(mine.map(({ devices }) => devices)) + fromListeners
    return {
      name: machine.name,
      status: machineUpgradeStatus(s, machine.name) === 'upgrading' ? UPGRADING : 'Online',
      version: machineVersion(s, machine.name),
      cpu: percentOf(own.vcpu + mine.length * COLLECTOR_SIZE.vcpu, machine.vcpu, CPU_WHEN_FULL),
      memory: percentOf(
        own.memoryGb + mine.length * COLLECTOR_SIZE.memoryGb, machine.memoryGb, MEMORY_WHEN_FULL,
      ),
      disk: DISK_BASE + DISK_PER_CONTAINER * mine.length,
      networkIn: megabytesPerSecond(kilobytesIn),
      networkOut: megabytesPerSecond(OUT_PER_IN * kilobytesIn),
      collectors: mine.length,
    }
  })
}

// The machines of a state, once monitoring has started. They are worked out once for each state.
// The rows are shared by everyone who asks about the state, so they are read-only.
export const machineRows = oncePerState(buildMachineRows)

// How long ago the collector in place `place` of the plan, counting from 1, last polled: 5 seconds
// and (its place × 7) mod 50 more, so that the collectors do not all show the same moment.
const lastPollOf = (place: number): string => `${5 + ((place * 7) % 50)} s ago`

// The rows of the collectors of the plan, in the order of the plan. A collector that is running
// has polled, and how its polls go is the same rule as a machine's (pollFigures, machineRows.ts):
// all answer, except where its ranges hold the store with the problem. Any other collector has no
// numbers yet.
function buildCollectorRows(s: NetworkAgentState): ReadonlyArray<Readonly<CollectorRow>> {
  if (!s.golive.started) return []
  const { machineOf } = placement(s)
  const statuses = collectorStatuses(s)
  return collectorPlan(s).collectors.map((collector, i): CollectorRow => {
    const status = statuses[collector.id]
    const row = {
      id: collector.id,
      name: collector.name,
      ranges: collector.ranges.map(({ cidr }) => cidr),
      devices: collector.devices,
      machine: machineOf[collector.id],
      status,
    }
    if (status !== 'running') {
      return { ...row, successRate: null, timeouts: null, responseMs: null, lastPoll: null }
    }
    const ranges = collector.ranges.map(({ cidr }) => cidr)
    return { ...row, ...pollFigures(collector.devices, ranges), lastPoll: lastPollOf(i + 1) }
  })
}

// The collectors of a state, once monitoring has started. They are worked out once for each state.
// The rows are shared by everyone who asks about the state, so they are read-only.
export const collectorRows = oncePerState(buildCollectorRows)
