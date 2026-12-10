import type { MachineRole, NetworkAgentState } from '../types'
import { clustersInForce, keptVolume } from './clusters'
import { expectedVolumes, listenersInForce } from './discovery'
import {
  COLLECTOR_LIMIT, FILL, PING_LOAD, capacityAtSettings, filledDevices, monitoredLoads,
} from './load'
import { collectorPlan } from './plan'
import { countOf, formatCount } from './targets'

// Step 6, "Go live": what the plan asks the customer to provision, by role. Every machine is the
// same small host and runs one worker container, so each kind of work needs machines of its own:
// SNMP polling, ping only, flow and syslog, and one more machine that stands in for any of them. How
// many each needs comes from New Relic's figures per CPU core, filled to about 85% (FILL), and from
// the load the kind of work has to carry. The SNMP role is round 1's collector plan (collectorPlan),
// one block of ranges for each machine. Nothing here is saved: the numbers and the words come from
// the state each time, so changing a polling interval, a volume or what is monitored changes the
// plan. Every function here is pure.

// What every machine is: 1 vCPU / 1 GB, the small host New Relic's docs cite. With every machine
// the same size, the failover machine can stand in for any other.
export const MACHINE_SIZE: Readonly<{ vcpu: number; memoryGb: number }> = { vcpu: 1, memoryGb: 1 }

// New Relic's figures for one CPU core: about 1,000 SNMP devices, 2,000 flow records a second or
// 2,000 syslog messages a second. The SNMP figure is for the default settings; snmpPerMachine is
// the same figure at the settings now.
export const PER_CORE: Readonly<Record<'snmp' | 'flow' | 'syslog', number>> = {
  snmp: 1000,
  flow: 2000,
  syslog: 2000,
}

// What one machine takes of flow and of syslog: a core's figure filled to about 85%, which is 1,700
// a second of each. The SNMP figure follows the settings, so it is a function (snmpPerMachine) and
// not a constant.
export const FLOW_PER_MACHINE = Math.floor(PER_CORE.flow * FILL)
export const SYSLOG_PER_MACHINE = Math.floor(PER_CORE.syslog * FILL)

// What one machine takes of devices that are only pinged: what a machine is filled to (875, in load
// units) over what a ping-only device loads (a tenth of an SNMP one), which is 8,750. It does not
// follow the settings, because that load is flat (PING_LOAD).
export const PING_PER_MACHINE = Math.floor(COLLECTOR_LIMIT / PING_LOAD)

// How many monitored devices are only pinged: the ones the customer moved to ping only, and the ones
// whose profile has SNMP off. They are on the Ping only machines and not on the SNMP ones, which
// take the rest (collectorPlan). A device a rule or the customer excluded is not counted.
export function pingOnlyCount(s: NetworkAgentState): number {
  return monitoredLoads(s).filter(({ mode }) => mode === 'ping').length
}

// The flow records a second that the Demo's "Raise flow volume" takes flow up to: more than the
// ~13,600 that eight flow machines take, so the plan needs a ninth.
export const RAISED_FLOW = 15000

// How many SNMP devices one machine takes at the settings now: what a collector is filled to
// (filledDevices) at the capacity these settings give it (capacityAtSettings). That is 875 at the
// defaults, 1,750 at 120 s and 442 at 30 s. It is the one figure the screen gives, in the provision
// table and in the sizing text, and the one round 1's plan notes give ("up to about 1,750 devices",
// planText.ts), which ask for it the same way, so the three cannot disagree.
export function snmpPerMachine(s: NetworkAgentState): number {
  return filledDevices(capacityAtSettings(s))
}

// The two kinds of data that have an address and machines of their own.
export type DataKind = 'flow' | 'syslog'

// Whether the customer wants this kind of data: the answer in force (listenersInForce). The volume
// can't say, because a Yes whose number can't be read has none either (see roleLoads).
const isOn = (s: NetworkAgentState, kind: DataKind): boolean => listenersInForce(s)[kind]

// What the setup's own machines carry of a kind of data each second: the volume in force
// (expectedVolumes) less what the clusters in force keep on machines of their own (keptVolume), never
// below 0. It is 0 for a kind the setup doesn't collect, and for a Yes whose volume can't be read,
// which has none (expectedVolumes). It lives here and not in clusters.ts, which can't import the
// discovery this reads the volumes from (an import cycle). A cluster's own machines are sized by its
// kept volume.
export function volumeLeft(s: NetworkAgentState, kind: DataKind): number {
  const kept = clustersInForce(s).reduce((sum, c) => sum + keptVolume(c, kind), 0)
  return Math.max(0, (expectedVolumes(s)[kind] ?? 0) - kept)
}

// What each kind of work has to carry. SNMP polling carries the devices monitored that are polled
// with SNMP: the ones found that no rule and no exclusion of the customer's removes, less the ones
// that are only pinged. Ping only carries those (pingOnlyCount). The setup's own flow and syslog
// machines carry what no cluster keeps (volumeLeft): the volume expected each second as it was entered
// in step 2 (expectedVolumes), and not what the Flow page drops (dropping flow cuts ingest, not
// machines), less what the clusters in force keep. Each cluster's own are sized in step 6 by its own
// (06), and clusters that keep all of a kind leave the setup a load of 0 and no machine for it. A
// volume is null for a kind answered No, and also for a Yes whose number can't be read, which still
// takes one machine (dataMachines). The Demo's "Raise flow volume" takes flow up to RAISED_FLOW when
// that is more than the load or the volume can't be read, but it does not turn flow on.
export function roleLoads(
  s: NetworkAgentState,
): { snmp: number; ping: number; flow: number | null; syslog: number | null } {
  const expected = expectedVolumes(s)
  const flow = expected.flow === null ? null : volumeLeft(s, 'flow')
  const raised = s.fleet.flowRaised && isOn(s, 'flow')
  return {
    snmp: collectorPlan(s).devices,
    ping: pingOnlyCount(s),
    flow: raised ? Math.max(flow ?? 0, RAISED_FLOW) : flow,
    syslog: expected.syslog === null ? null : volumeLeft(s, 'syslog'),
  }
}

// How many machines a kind of data takes: its load over what one machine takes, rounded up. A kind
// that is off takes none. A Yes whose volume can't be read yet still takes one, because the
// address it will have needs a machine to live on.
function dataMachines(on: boolean, load: number | null, perMachine: number): number {
  if (!on) return 0
  return load === null ? 1 : Math.ceil(load / perMachine)
}

// How many machines each role needs. SNMP polling needs one for each collector of the plan, which
// packs the devices by capacity and keeps subnets together. Ping only needs its devices over 8,750,
// and none with no device only pinged. Flow and syslog need their load over 1,700. Failover is one
// more machine, wanted whenever any other role needs one. The numbers mean something only once
// discovery is done: before that the devices are not all found, so a caller asks first (settleRoles,
// provisionRows and addEveryMachine do).
export function roleNeeds(s: NetworkAgentState): Record<MachineRole, number> {
  const loads = roleLoads(s)
  const snmp = collectorPlan(s).collectors.length
  const ping = Math.ceil(loads.ping / PING_PER_MACHINE)
  const flow = dataMachines(isOn(s, 'flow'), loads.flow, FLOW_PER_MACHINE)
  const syslog = dataMachines(isOn(s, 'syslog'), loads.syslog, SYSLOG_PER_MACHINE)
  return { snmp, ping, flow, syslog, failover: snmp + ping + flow + syslog > 0 ? 1 : 0 }
}

// How many machines the plan needs together, failover included: 12 + 8 + 2 + 1 for the sample.
export function totalNeeded(s: NetworkAgentState): number {
  const { snmp, ping, flow, syslog, failover } = roleNeeds(s)
  return snmp + ping + flow + syslog + failover
}

// What each role is called on the screen. The provision table reads it, and it is exported for the
// other screens that name a role, so that none keeps a copy of its own.
export const ROLE_LABELS: Readonly<Record<MachineRole, string>> = {
  snmp: 'SNMP polling',
  ping: 'Ping only',
  flow: 'Flow',
  syslog: 'Syslog',
  failover: 'Failover',
}

// One row of the "What to provision" table, all text but the role: the role's name, the load it
// has, what one machine takes of it, and how many machines it needs.
export interface ProvisionRow {
  role: MachineRole
  label: string
  load: string
  takes: string
  machines: string
}

// What the Load column says of a Yes whose volume can't be read yet, and what the share of a
// machine that is meant to take that volume says (machineShare, containers.ts).
export const NO_VOLUME = 'volume not entered'

// What a volume of each kind of data is counted in: flow in records, syslog in messages. This is
// the one place the words are spelled: the table, the cards and the diagrams all take them from
// here.
export const VOLUME_NOUN: Readonly<Record<DataKind, string>> = {
  flow: 'record',
  syslog: 'message',
}

// A volume of flow or syslog as the screen says it: "12,000 records a second", or NO_VOLUME. A row
// of the table, a machine's card and a diagram all say it this way, so all three use this.
export function volumeText(load: number | null, noun: string): string {
  return load === null ? NO_VOLUME : `${countOf(load, noun)} a second`
}

// The row of a kind of data. Each of its machines has an address of its own, so the Machines cell
// is the count alone, as it is for SNMP polling.
function dataRow(role: DataKind, load: string, perMachine: number, machines: number): ProvisionRow {
  return {
    role,
    label: ROLE_LABELS[role],
    load,
    takes: `~${formatCount(perMachine)}`,
    machines: formatCount(machines),
  }
}

// The table by role, in the order roles are given out: SNMP polling, then ping only when a device is
// only pinged, then flow, then syslog when they are on, then failover. There is no table until
// discovery is done, because the devices are not all found before that and so the machines the plan
// needs are not known.
export function provisionRows(s: NetworkAgentState): ProvisionRow[] {
  if (s.discovery.status !== 'done') return []
  const loads = roleLoads(s)
  const needs = roleNeeds(s)
  const rows: ProvisionRow[] = [{
    role: 'snmp',
    label: ROLE_LABELS.snmp,
    load: countOf(loads.snmp, 'device'),
    takes: `~${formatCount(snmpPerMachine(s))}`,
    machines: formatCount(needs.snmp),
  }]
  if (loads.ping > 0) {
    rows.push({
      role: 'ping',
      label: ROLE_LABELS.ping,
      load: countOf(loads.ping, 'device'),
      takes: `~${formatCount(PING_PER_MACHINE)}`,
      machines: formatCount(needs.ping),
    })
  }
  if (isOn(s, 'flow')) {
    const load = volumeText(loads.flow, VOLUME_NOUN.flow)
    rows.push(dataRow('flow', load, FLOW_PER_MACHINE, needs.flow))
  }
  if (isOn(s, 'syslog')) {
    const load = volumeText(loads.syslog, VOLUME_NOUN.syslog)
    rows.push(dataRow('syslog', load, SYSLOG_PER_MACHINE, needs.syslog))
  }
  rows.push({
    role: 'failover',
    label: ROLE_LABELS.failover,
    load: 'stands in for any machine',
    takes: 'nothing until needed',
    machines: formatCount(needs.failover),
  })
  return rows
}

// How big a machine is, as the screen says it: "1 vCPU / 1 GB". The table's header and the sizing
// text use it, and it is exported for the other screens that say a machine's size.
export const MACHINE_SIZE_TEXT =
  `${formatCount(MACHINE_SIZE.vcpu)} vCPU / ${formatCount(MACHINE_SIZE.memoryGb)} GB`

// The line over the table: "Provision 23 machines · 1 vCPU / 1 GB each".
export function provisionHeader(s: NetworkAgentState): string {
  return `Provision ${countOf(totalNeeded(s), 'machine')} · ${MACHINE_SIZE_TEXT} each`
}

// How full a machine is filled, as a whole percent: 85.
const FILL_PERCENT = Math.round(FILL * 100)

// Three figures as one phrase, in the order SNMP, flow, syslog: "about 1,000 SNMP devices, 2,000
// flow records a second or 2,000 syslog messages a second". The per-core figures and the
// per-machine ones are said the same way.
function figuresText(snmp: number, flow: number, syslog: number): string {
  const snmpText = `${formatCount(snmp)} SNMP devices`
  const flowText = `${formatCount(flow)} flow records a second`
  const syslogText = `${formatCount(syslog)} syslog messages a second`
  return `about ${snmpText}, ${flowText} or ${syslogText}`
}

// "How this was sized", in plain words under the table, one sentence to a line: New Relic's
// figures per core; the fill and what one machine takes; what a Ping only machine takes, when any
// device is only pinged; one container to a machine; subnets kept together; a sentence for each
// range that is split, in address order (none when no range is too big for one machine); and what
// polling half as often would save in SNMP machines, which is left out when it saves none, as it
// does with nothing monitored.
export function sizingText(s: NetworkAgentState): string[] {
  const { collectors, splits, whatIf } = collectorPlan(s)
  const perCore = figuresText(PER_CORE.snmp, PER_CORE.flow, PER_CORE.syslog)
  const perMachine = figuresText(snmpPerMachine(s), FLOW_PER_MACHINE, SYSLOG_PER_MACHINE)
  const filled = `Machines are filled to about ${FILL_PERCENT}%`
  const ping = `A ping-only device is about a tenth of an SNMP one, so one machine pings about ${
    formatCount(PING_PER_MACHINE)}.`
  const lines = [
    `New Relic's figures per CPU core: ${perCore}.`,
    `${filled}, so one ${MACHINE_SIZE_TEXT} machine takes ${perMachine}.`,
    ...(pingOnlyCount(s) > 0 ? [ping] : []),
    "Each machine runs one container, which does about one core's work.",
    'Devices on the same subnet stay on one machine.',
    ...splits.map(
      ({ cidr, parts }) =>
        `${cidr} is split in ${formatCount(parts.length)} because it's too big for one machine.`,
    ),
  ]
  if (whatIf.collectors < collectors.length) {
    const needed = countOf(whatIf.collectors, 'SNMP machine')
    const now = formatCount(collectors.length)
    lines.push(`Polling half as often would need ${needed} instead of ${now}.`)
  }
  return lines
}
