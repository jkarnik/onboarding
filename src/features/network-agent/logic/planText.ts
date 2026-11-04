import type { MonitorState, NetworkAgentState } from '../types'
import { listenersInForce } from './discovery'
import type { CollectorStatus } from './golive'
import { COLLECTOR_CAPACITY, COLLECTOR_LIMIT, FILL, monitoredLoads } from './load'
import { placement } from './machines'
import type { MachinePlan } from './machines'
import { collectorPlan, sameLoad } from './plan'
import type { CollectorPlan, PlanSplit, PlanUnit } from './plan'
import { listenerNames, listenersPart } from './summary'
import { countOf, formatCount } from './targets'

// Step 6, "Go live": the collector plan in the words the screen uses for it. Every number in these
// words comes from the plan (collectorPlan), from where its collectors run (placement) or from the
// listeners in force (listenersInForce), and nothing here is saved, so changing a polling interval
// or the metrics of a profile in step 4 changes the words with the plan. Every function here is
// pure.

// Names in a sentence: "A", "A and B", "A, B and C". The sentences about a failed machine
// (recovery.ts) say their names the same way.
export function listOf(names: ReadonlyArray<string>): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// The line over the plan: how many devices it covers, the collectors and listeners they need, and
// the machines to run them on, as in "9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12
// vCPU on 3 machines". The listeners are the ones in force, said as the Integrations row says
// them (listenersPart), and none is added when both are off. The machines are the ones the plan
// needs, so the extra one for failover is not counted.
export function planHeader(s: NetworkAgentState): string {
  const { devices, collectors } = collectorPlan(s)
  const { needed, neededVcpu } = placement(s)
  const listeners = listenersPart(listenersInForce(s))
  return [
    countOf(devices, 'device'),
    `${countOf(collectors.length, 'SNMP collector')}${listeners === null ? '' : ` + ${listeners}`}`,
    `needs ~${formatCount(neededVcpu)} vCPU on ${countOf(needed, 'machine')}`,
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

// Whether every monitored device loads a collector the same: all of the sample's devices at their
// defaults load 1, and so do all devices that share one interval and one profile. It is true with
// nothing monitored, as there are no devices to differ.
function loadsAllSame(s: NetworkAgentState): boolean {
  const loads = monitoredLoads(s)
  return loads.every(({ load }) => sameLoad(load, loads[0].load))
}

// The sentence about what one collector can poll. The capacity is the plain capacity over the
// average load of the devices, so when their loads differ it is a count of devices only on average,
// and the sentence says so.
function capacityText({ capacity }: Readonly<CollectorPlan>, allSame: boolean): string {
  return `At your current settings, one collector can poll about ${formatCount(capacity)} devices${allSame ? '' : ' on average'}.`
}

// The sentence about how full a collector is filled. When every device loads the same, the fill is
// a count of devices as well as a percent. When they differ, it is the percent alone: a collector of
// light devices holds more devices than the average gives, and one of heavy devices fewer.
function fillText({ capacity }: Readonly<CollectorPlan>, allSame: boolean): string {
  const upTo = allSame ? ` (up to about ${formatCount(filledDevices(capacity))} devices)` : ''
  return `Each collector is filled to about ${FILL_PERCENT}%${upTo}, leaving room for devices that later discoveries find.`
}

// A range in a sentence, with what sits in it: "10.10.24.0/22 (HQ)".
const rangeName = ({ cidr, label }: Readonly<PlanUnit>): string => `${cidr} (${label})`

// The sentence about subnets: they stay together on one collector. When a collector takes several
// ranges, one of them is the example of subnets that share one: the first whose ranges are all whole
// subnets, since two parts of one split range on a collector sit oddly beside "stay together". When
// every such collector takes a part of a split range, the first of them is the example. Without one
// the sentence ends after "one collector".
function subnetsText(plan: Readonly<CollectorPlan>): string {
  const together = 'Devices on the same subnet stay together on one collector'
  const several = plan.collectors.filter(({ ranges }) => ranges.length > 1)
  const shared =
    several.find(({ ranges }) => ranges.every(({ split }) => split === null)) ?? several[0]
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
  return `${cidr} (${label}, ${countOf(devices, 'device')}) is too big for one collector, so it's split into ${into}.`
}

// The sentences about the ranges that are split, one for each, in address order and run together
// as one line. When there are none, the one sentence that says so.
function splitsText(plan: Readonly<CollectorPlan>): string {
  if (plan.splits.length === 0) return 'No range is too big for one collector, so none is split.'
  return plan.splits.map(splitText).join(' ')
}

// The sentence about polling half as often: what a collector could poll then, and how many
// collectors these devices would need instead of the ones the plan has. When that is as many as the
// plan has, polling less often saves nothing, and the sentence says the devices would still need
// them. It is never asked with no collector: sizingNotes leaves the sentence out then.
function pollingText({ collectors, whatIf }: Readonly<CollectorPlan>): string {
  const poll = `Doubling the polling interval would let one collector poll about ${formatCount(whatIf.capacity)} devices`
  const needed = countOf(whatIf.collectors, 'collector')
  return whatIf.collectors === collectors.length
    ? `${poll}, so these devices would still need ${needed}.`
    : `${poll}, so these devices would need ${needed} instead of ${formatCount(collectors.length)}.`
}

// The notes under the plan that say how it was sized: five lines, always in this order. What one
// collector can poll; how full it is filled; subnets that stay together and share; the ranges that
// are split, or that none is; and what polling half as often would save. The fourth line has a
// sentence for each range that is split. With nothing monitored there is no collector for polling
// half as often to save, so the last line is left out and there are four.
export function sizingNotes(s: NetworkAgentState): string[] {
  const plan = collectorPlan(s)
  const allSame = loadsAllSame(s)
  const notes = [
    capacityText(plan, allSame),
    fillText(plan, allSame),
    subnetsText(plan),
    splitsText(plan),
  ]
  return plan.collectors.length === 0 ? notes : [...notes, pollingText(plan)]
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
export function machineTitle(m: MachinePlan): string {
  return m.joined ? m.name : `${m.name} · needs ${machineSizeText(m)}`
}

// The listeners a card is taken to run when it is not given the answers: both, which is what every
// card said before it could be given them.
const BOTH_LISTENERS: Pick<MonitorState, 'flow' | 'syslog'> = { flow: true, syslog: true }

// The listeners a machine runs, named as the answers have them on: "flow and syslog listeners",
// "flow listener" or "syslog listener". Null for a machine that runs none, or when none is on.
function listenersOn(
  m: MachinePlan,
  monitor: Pick<MonitorState, 'flow' | 'syslog'>,
): string | null {
  const names = m.listeners ? listenerNames(monitor) : []
  if (names.length === 0) return null
  return `${listOf(names)} ${names.length === 1 ? 'listener' : 'listeners'}`
}

// What a machine runs: its collectors, and beside them the listeners on the machine that runs them,
// as the answers in force have them (`monitor`): "3 collectors + flow and syslog listeners", "4
// collectors + flow listener", "4 collectors + syslog listener", or "5 collectors". A machine that
// runs listeners and no collector says only those, "Flow and syslog listeners". A machine that runs
// nothing says "No collectors yet". Left out, `monitor` has both listeners on.
export function machineLoadText(
  m: MachinePlan,
  monitor: Pick<MonitorState, 'flow' | 'syslog'> = BOTH_LISTENERS,
): string {
  const listeners = listenersOn(m, monitor)
  if (m.collectorIds.length === 0) {
    if (listeners === null) return 'No collectors yet'
    return `${listeners.charAt(0).toUpperCase()}${listeners.slice(1)}`
  }
  const collectors = countOf(m.collectorIds.length, 'collector')
  return listeners === null ? collectors : `${collectors} + ${listeners}`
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
  const devices = countOf(startNow, 'device')
  return everyCollectorHasAMachine
    ? `Start monitoring (${devices})`
    : `Start monitoring what fits now (${devices})`
}
