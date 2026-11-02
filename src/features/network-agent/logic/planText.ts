import type { MonitorState, NetworkAgentState } from '../types'
import type { CollectorStatus } from './golive'
import { COLLECTOR_CAPACITY, COLLECTOR_LIMIT, FILL } from './load'
import { placement } from './machines'
import type { MachinePlan } from './machines'
import { collectorPlan } from './plan'
import type { CollectorPlan, PlanSplit, PlanUnit } from './plan'
import { formatCount } from './targets'

// Step 6, "Go live": the collector plan in the words the screen uses for it. Every number in these
// words comes from the plan (collectorPlan), from where its collectors run (placement) or from what
// step 2 turned on, and nothing here is saved, so changing a polling interval or the metrics of a
// profile in step 4 changes the words with the plan. Every function here is pure.

// A count with its noun, the way the plan says it: "1 machine", "3 machines". Counts have thousands
// separators. The nouns here all make their plural with an s.
function counted(count: number, noun: string): string {
  return `${formatCount(count)} ${count === 1 ? noun : `${noun}s`}`
}

// Names in a sentence: "A", "A and B", "A, B and C".
function listOf(names: ReadonlyArray<string>): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// What runs beside the SNMP collectors, as step 2 has it: " + flow + syslog", " + flow", " + syslog",
// or nothing when both are off.
function listenersText(monitor: Pick<MonitorState, 'flow' | 'syslog'>): string {
  return `${monitor.flow ? ' + flow' : ''}${monitor.syslog ? ' + syslog' : ''}`
}

// The line over the plan: how many devices it covers, the collectors and listeners they need, and
// the machines to run them on, as in "9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12
// vCPU on 3 machines". The machines are the ones the plan needs, so the extra one for failover is
// not counted.
export function planHeader(s: NetworkAgentState): string {
  const { devices, collectors } = collectorPlan(s)
  const { needed, neededVcpu } = placement(s)
  return [
    counted(devices, 'device'),
    `${counted(collectors.length, 'SNMP collector')}${listenersText(s.monitor)}`,
    `needs ~${formatCount(neededVcpu)} vCPU on ${counted(needed, 'machine')}`,
  ].join(' · ')
}

// How full a collector is filled, as a whole percent: 85.
const FILL_PERCENT = Math.round(FILL * 100)

// How many devices a collector is filled to at the settings now. The limit is counted in load units
// and the capacity is the same amount counted in devices, so the limit is scaled the way the
// capacity is. At the sample's settings the capacity is COLLECTOR_CAPACITY and this is the limit
// itself, 875. Polling twice as often halves it, along with the capacity.
const filledDevices = (capacity: number): number =>
  Math.round((COLLECTOR_LIMIT * capacity) / COLLECTOR_CAPACITY)

// A range in a sentence, with what sits in it: "10.10.24.0/22 (HQ)".
const rangeName = ({ cidr, label }: Readonly<PlanUnit>): string => `${cidr} (${label})`

// The sentence about subnets: they stay together on one collector. When a collector takes several
// ranges, the first of them is the example of subnets that share one. Without one the sentence ends
// after "one collector".
function subnetsText(plan: Readonly<CollectorPlan>): string {
  const together = 'Devices on the same subnet stay together on one collector'
  const shared = plan.collectors.find(({ ranges }) => ranges.length > 1)
  if (shared === undefined) return `${together}.`
  return `${together}, and several subnets can share one: ${shared.name} polls ${listOf(shared.ranges.map(rangeName))}.`
}

// The sentence about one range that is too big for a collector and is split. Parts of the same size
// say it once ("710 each"). Parts of different sizes each say their own, "10.10.0.0/24 (255)".
function splitText({ cidr, label, devices, parts }: Readonly<PlanSplit>): string {
  const sameSize = parts.every((part) => part.devices === parts[0].devices)
  const into = sameSize
    ? `${listOf(parts.map((part) => part.cidr))}, ${formatCount(parts[0].devices)} each`
    : listOf(parts.map((part) => `${part.cidr} (${formatCount(part.devices)})`))
  return `${cidr} (${label}, ${counted(devices, 'device')}) is too big for one collector, so it's split into ${into}.`
}

// The sentences about the ranges that are split, one for each, in address order and run together
// as one line. When there are none, the one sentence that says so.
function splitsText(plan: Readonly<CollectorPlan>): string {
  if (plan.splits.length === 0) return 'No range is too big for one collector, so none is split.'
  return plan.splits.map(splitText).join(' ')
}

// The sentence about polling half as often: what a collector could poll then, and how many
// collectors these devices would need instead of the ones the plan has.
function pollingText({ collectors, whatIf }: Readonly<CollectorPlan>): string {
  return `Doubling the polling interval would let one collector poll about ${formatCount(whatIf.capacity)} devices, so these devices would need ${counted(whatIf.collectors, 'collector')} instead of ${formatCount(collectors.length)}.`
}

// The notes under the plan that say how it was sized: five lines, always in this order. What one
// collector can poll; how full it is filled; subnets that stay together and share; the ranges that
// are split, or that none is; and what polling half as often would save. The fourth line has a
// sentence for each range that is split.
export function sizingNotes(s: NetworkAgentState): string[] {
  const plan = collectorPlan(s)
  return [
    `At your current settings, one collector can poll about ${formatCount(plan.capacity)} devices.`,
    `Each collector is filled to about ${FILL_PERCENT}% (up to about ${formatCount(filledDevices(plan.capacity))} devices), leaving room for devices that later discoveries find.`,
    subnetsText(plan),
    splitsText(plan),
    pollingText(plan),
  ]
}

// A range of a collector as the screen lists it: the CIDR, and for a part of a range that was too
// big for one collector, which part it is: "10.10.0.0/21 · part 1 of 2: too big for one collector".
export function rangeText({ cidr, split }: Readonly<PlanUnit>): string {
  if (split === null) return cidr
  return `${cidr} · part ${split.part} of ${split.of}: too big for one collector`
}

// What the screen says of a collector at each point it can be at. A running collector is also
// shown with FIRST_DATA.
export const STATUS_TEXT: Record<CollectorStatus, string> = {
  waiting: 'Waiting for machine',
  ready: 'Ready',
  starting: 'Starting',
  running: 'Running',
}

// What a running collector has done: it has sent its first data.
export const FIRST_DATA = 'First data received'

// How big a machine is: "4 vCPU / 8 GB".
export function machineSizeText({ vcpu, memoryGb }: Pick<MachinePlan, 'vcpu' | 'memoryGb'>): string {
  return `${formatCount(vcpu)} vCPU / ${formatCount(memoryGb)} GB`
}

// The title of a machine's card: the name of a machine that has joined, else what the machine the
// customer still has to add needs: "Machine 2 · needs 4 vCPU / 8 GB".
export function machineTitle(m: Readonly<MachinePlan>): string {
  return m.joined ? m.name : `${m.name} · needs ${machineSizeText(m)}`
}

// What a machine runs: its collectors, and the listeners too on the machine that runs them, as in
// "3 collectors + flow and syslog listeners" or "5 collectors". A machine with no collector says
// "No collectors yet".
export function machineLoadText(m: Readonly<MachinePlan>): string {
  if (m.collectorIds.length === 0) return 'No collectors yet'
  const collectors = counted(m.collectorIds.length, 'collector')
  return m.listeners ? `${collectors} + flow and syslog listeners` : collectors
}

// The extra machine the plan recommends beyond the ones it needs, and why.
export const FAILOVER_TITLE = 'Extra machine for failover (recommended)'
export const FAILOVER_TEXT =
  'All machines share the work and take over for each other: if one fails, the others pick up its collectors.'

// The words on the button that starts monitoring, with the devices it starts. While some collector
// has no machine yet it starts only what fits now: "Start monitoring what fits now (2,280
// devices)". Once every collector has a machine it starts the whole plan: "Start monitoring (9,870
// devices)".
export function startLabel(s: NetworkAgentState): string {
  const { machineOf, startNow } = placement(s)
  const everyCollectorHasAMachine = Object.values(machineOf).every((machine) => machine !== null)
  const devices = counted(startNow, 'device')
  return everyCollectorHasAMachine
    ? `Start monitoring (${devices})`
    : `Start monitoring what fits now (${devices})`
}
