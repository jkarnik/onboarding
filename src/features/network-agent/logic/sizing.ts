import type { MachineRole, NetworkAgentState } from '../types'
import {
  carriedClusters, carriedDevices, carriedPingOnlyCount, carriedVolume, clusterGroups, clusterPlans,
  clusterSplits, clusterWhatIf, keepsKind,
} from './clusterPlan'
import type { ClusterPlan } from './clusterPlan'
import { clustersInForce, deviceCluster, keptVolume } from './clusters'
import { expectedVolumes, listenersInForce } from './discovery'
import { monitoredPingResponders } from './exclusions'
import {
  COLLECTOR_LIMIT, FILL, FLOW_PER_MACHINE, PER_CORE, PING_LOAD, SYSLOG_PER_MACHINE, capacityAtSettings,
  filledDevices, loadsOutsideClusters,
} from './load'
import { collectorPlan, pingedMeanwhile } from './plan'
import { listOf } from './planText'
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

// New Relic's figures per CPU core and what one machine takes of flow and of syslog live in load.ts,
// beside the fill they are counted at, because a cluster's plan (clusterPlan.ts) sizes by them and may
// not import this file. They are exported from here as well, so no importer changes.
export { FLOW_PER_MACHINE, PER_CORE, SYSLOG_PER_MACHINE }

// What one machine takes of devices that are only pinged: what a machine is filled to (875, in load
// units) over what a ping-only device loads (a tenth of an SNMP one), which is 8,750. It does not
// follow the settings, because that load is flat (PING_LOAD).
export const PING_PER_MACHINE = Math.floor(COLLECTOR_LIMIT / PING_LOAD)

// How many monitored devices are only pinged and sit in no cluster: the devices found that the customer
// moved to ping only or whose profile has SNMP off, and the devices that answer only ping that the
// customer chose to monitor (monitoredPingResponders), each counted by its address. They are on the
// Ping only machines and not on the SNMP ones, which take the rest (collectorPlan). A device a rule or
// the customer excluded is not counted. One in a cluster is not either: it counts on the cluster's own
// machines, at PING_LOAD (clusterPlans), unless a cluster added or widened after go live has taken it
// and its machine for the device's block is not in yet: the device stays on the Ping only machines
// that pinged it, and counts here, until the machine connects (carriedPingOnlyCount). A device the
// customer moved to ping only after go live counts here from the move, though until a Ping only
// machine connects the SNMP machines that polled it keep pinging it (pingedMeanwhile).
export function pingOnlyCount(s: NetworkAgentState): number {
  const devices = loadsOutsideClusters(s).filter(({ mode }) => mode === 'ping').length
  const responders = monitoredPingResponders(s).filter((r) => deviceCluster(r, s) === null).length
  return devices + responders + carriedPingOnlyCount(s)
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
// that are only pinged. Ping only carries those (pingOnlyCount), and the devices moved to ping only
// that the SNMP machines still ping until a Ping only machine connects are counted there and not as
// SNMP devices, though the plan holds them (pingedMeanwhile). The setup's own flow and syslog
// machines carry what no cluster keeps (volumeLeft): the volume expected each second as it was entered
// in step 2 (expectedVolumes), and not what the Flow page drops (dropping flow cuts ingest, not
// machines), less what the clusters in force keep, plus what their devices still send to the setup's
// machines until the clusters' own take it (carriedVolume: a cluster whose flow or syslog moved onto
// machines of its own after go live). Each cluster's own are sized in step 6 by its own (06), and
// clusters that keep all of a kind leave the setup a load of 0 and no machine for it, once their
// machines are in. A volume is null for a kind answered No, and also for a Yes whose number can't be
// read, which still takes one machine (dataMachines). The Demo's "Raise flow volume" takes flow up to
// RAISED_FLOW when that is more than the load or the volume can't be read, but it does not turn flow on.
export function roleLoads(
  s: NetworkAgentState,
): { snmp: number; ping: number; flow: number | null; syslog: number | null } {
  const expected = expectedVolumes(s)
  const flow = expected.flow === null ? null : volumeLeft(s, 'flow') + carriedVolume(s, 'flow')
  const raised = s.fleet.flowRaised && isOn(s, 'flow')
  return {
    snmp: collectorPlan(s).devices - pingedMeanwhile(s).length,
    ping: pingOnlyCount(s),
    flow: raised ? Math.max(flow ?? 0, RAISED_FLOW) : flow,
    syslog: expected.syslog === null ? null : volumeLeft(s, 'syslog') + carriedVolume(s, 'syslog'),
  }
}

// How many machines a kind of data takes: its load over what one machine takes, rounded up. A kind
// that is off takes none. A Yes whose volume can't be read yet still takes one, because the
// address it will have needs a machine to live on.
function dataMachines(on: boolean, load: number | null, perMachine: number): number {
  if (!on) return 0
  return load === null ? 1 : Math.ceil(load / perMachine)
}

// How many machines the clusters in force need together: for each, its SNMP polling machines and the
// ones for the flow and the syslog it keeps (clusterPlans). They are machines of the clusters and not
// of the roles below, which are the setup's own.
function clusterMachines(s: NetworkAgentState): number {
  return clusterPlans(s).reduce((sum, p) => sum + p.machines + p.flowMachines + p.syslogMachines, 0)
}

// How many machines each role of the setup's own needs, for the devices in no cluster and the flow and
// syslog no cluster keeps. SNMP polling needs one for each collector of the plan, which packs the
// devices by capacity and keeps subnets together. Ping only needs its devices over 8,750, and none
// with no device only pinged. Flow and syslog need their load over 1,700. Failover is one more
// machine, wanted whenever any other role needs one, a cluster's included. The numbers mean something
// only once discovery is done: before that the devices are not all found, so a caller asks first
// (settleRoles, provisionRows and addEveryMachine do).
export function roleNeeds(s: NetworkAgentState): Record<MachineRole, number> {
  const loads = roleLoads(s)
  const snmp = collectorPlan(s).collectors.length
  const ping = Math.ceil(loads.ping / PING_PER_MACHINE)
  const flow = dataMachines(isOn(s, 'flow'), loads.flow, FLOW_PER_MACHINE)
  const syslog = dataMachines(isOn(s, 'syslog'), loads.syslog, SYSLOG_PER_MACHINE)
  const wanted = snmp + ping + flow + syslog + clusterMachines(s) > 0
  return { snmp, ping, flow, syslog, failover: wanted ? 1 : 0 }
}

// How many machines the plan needs together, failover included: 12 + 8 + 2 + 1 for the sample. Each
// cluster's own machines are added to the setup's, a machine for each cluster's SNMP polling
// whether it shares the machine with other clusters or not (spec §4, "the plan counts one machine
// for each cluster"), so West and North named together on one machine still count 2.
export function totalNeeded(s: NetworkAgentState): number {
  const { snmp, ping, flow, syslog, failover } = roleNeeds(s)
  return snmp + ping + flow + syslog + failover + clusterMachines(s)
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
// has, what one machine takes of it, and how many machines it needs. `clusters` holds the ids of the
// clusters the row is for, which is one for a row of a cluster's own, each of them for the SNMP
// polling row of clusters that share machines, and none for the setup's own rows.
export interface ProvisionRow {
  role: MachineRole
  label: string
  load: string
  takes: string
  machines: string
  clusters: readonly string[]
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
function dataRow(
  role: DataKind, label: string, load: string, perMachine: number, machines: number,
  clusters: readonly string[] = [],
): ProvisionRow {
  return {
    role,
    label,
    load,
    takes: `~${formatCount(perMachine)}`,
    machines: formatCount(machines),
    clusters,
  }
}

// The part of a row's figure that the setup's machines carry for a cluster until the cluster's own
// machines are in (clusterPlan.ts: carriedDevices, carriedClusters): how many, in the row's own unit,
// and how many machines the cluster's plan needs of the row's kind.
interface CarriedPart {
  name: string
  count: number
  machines: number
}

const carriedIn = (parts: ReadonlyArray<CarriedPart>): number =>
  parts.reduce((sum, { count }) => sum + count, 0)

// A row's figure with the carried part named, in the clusters' order and as listOf joins names:
// "8,000 records a second, and 4,000 of Data center's and 1,200 of West's until their machines are in".
// A single cluster that needs one machine of the row's kind says "its machine is in", and one that
// needs more "its machines are in". Nothing is named for a cluster with none carried, and nothing
// carried leaves the figure as it was. The figure is the setup's own, without the carried part.
function withCarried(figure: string, parts: ReadonlyArray<CarriedPart>): string {
  const named = parts.filter(({ count }) => count > 0)
  if (named.length === 0) return figure
  const of = listOf(named.map(({ name, count }) => `${formatCount(count)} of ${name}'s`))
  if (named.length > 1) return `${figure}, and ${of} until their machines are in`
  const until = named[0].machines === 1 ? 'its machine is in' : 'its machines are in'
  return `${figure}, and ${of} until ${until}`
}

// The plan of a cluster in force, by its id.
const planOf = (s: NetworkAgentState, id: string): ClusterPlan | undefined =>
  clusterPlans(s).find(({ cluster }) => cluster.id === id)

// The devices of a row that the setup's machines still poll for clusters whose machines aren't in,
// those polled with SNMP or those only pinged, by cluster. The machines the plan gives the cluster
// for them are its SNMP polling machines.
function carriedDeviceParts(s: NetworkAgentState, by: 'snmp' | 'ping'): CarriedPart[] {
  return carriedDevices(s).map(({ cluster, snmp, ping }) => ({
    name: cluster.name, count: by === 'snmp' ? snmp : ping, machines: planOf(s, cluster.id)?.machines ?? 0,
  }))
}

// The flow or syslog that clusters' devices still send to the setup's machines, by cluster, and the
// machines each cluster's plan has for the kind.
function carriedVolumeParts(s: NetworkAgentState, kind: DataKind): CarriedPart[] {
  return carriedClusters(s).map(({ cluster, volume }) => {
    const plan = planOf(s, cluster.id)
    const machines = (kind === 'flow' ? plan?.flowMachines : plan?.syslogMachines) ?? 0
    return { name: cluster.name, count: volume[kind], machines }
  })
}

// The SNMP polling rows: one for the setup's own, or, once clusters are in force, one for each
// group of them (clusterGroups) and then one for the devices in no cluster, which is the setup's
// own. A cluster alone is its own row ("SNMP polling · West", the machines its plan needs), and
// clusters that share machines are one row ("SNMP polling · West + North", "1, shared": how many
// machines they share), while the total counts a machine for each of them (totalNeeded). A group's
// row is its clusters' devices, whatever way they are monitored (clusterPlans), sized by the same
// figure per machine.
function snmpRows(s: NetworkAgentState, loads: ReturnType<typeof roleLoads>, snmp: number): ProvisionRow[] {
  const takes = `~${formatCount(snmpPerMachine(s))}`
  // The setup's machines still poll the devices of clusters whose machines aren't in: the row says its
  // own and names those, and the machines it asks for still count them.
  const carried = carriedDeviceParts(s, 'snmp')
  const rest: ProvisionRow = {
    role: 'snmp',
    label: ROLE_LABELS.snmp,
    load: withCarried(countOf(loads.snmp - carriedIn(carried), 'device'), carried),
    takes,
    machines: formatCount(snmp),
    clusters: [],
  }
  const groups = clusterGroups(s)
  if (groups.length === 0) return [rest]
  const own = groups.map(({ clusterIds, label, devices, machines, needs }): ProvisionRow => ({
    role: 'snmp',
    label: `${ROLE_LABELS.snmp} · ${label}`,
    load: countOf(devices, 'device'),
    takes,
    machines:
      clusterIds.length > 1 ? `${formatCount(machines.length)}, shared` : formatCount(needs),
    clusters: clusterIds,
  }))
  return [...own, { ...rest, label: `${ROLE_LABELS.snmp} · Devices in no cluster` }]
}

// The rows of a kind of data the setup collects: a row for the setup's own, or, when a cluster keeps
// the kind on machines of its own, a row for each such cluster ("Flow · Data center", with the volume
// it keeps, or NO_VOLUME for a Yes whose volume can't be read) and then "Flow · Other devices" for
// what is left. None for a kind the setup doesn't collect.
function dataRows(
  s: NetworkAgentState, kind: DataKind, load: number | null, machines: number,
): ProvisionRow[] {
  if (!isOn(s, kind)) return []
  const perMachine = kind === 'flow' ? FLOW_PER_MACHINE : SYSLOG_PER_MACHINE
  const base = ROLE_LABELS[kind]
  const keeping = clusterPlans(s).filter(({ cluster }) => keepsKind(s, cluster, kind))
  const text = (volume: number | null): string => volumeText(volume, VOLUME_NOUN[kind])
  // The setup's own row says its own volume and names what the clusters' devices still send to its
  // machines. A volume that can't be read has no figure to name it by.
  const carried = carriedVolumeParts(s, kind)
  const setupText = load === null
    ? text(null)
    : withCarried(text(Math.max(0, load - carriedIn(carried))), carried)
  if (keeping.length === 0) return [dataRow(kind, base, setupText, perMachine, machines)]
  const own = keeping.map((plan): ProvisionRow => {
    const { cluster } = plan
    const volume = keptVolume(cluster, kind) || null
    const needed = kind === 'flow' ? plan.flowMachines : plan.syslogMachines
    return dataRow(kind, `${base} · ${cluster.name}`, text(volume), perMachine, needed, [cluster.id])
  })
  return [...own, dataRow(kind, `${base} · Other devices`, setupText, perMachine, machines)]
}

// The table by role, in the order roles are given out: SNMP polling, then ping only when a device is
// only pinged, then flow, then syslog when they are on, then failover. With clusters, SNMP polling
// has a row for each group of clusters, one row for clusters that share machines, and flow and
// syslog a row for each cluster that keeps the kind, ahead of the setup's own. While the setup's
// machines carry a cluster's devices, flow or syslog until its own machines are in, the setup's rows
// give their own figure and name the part carried (withCarried), and the machines they ask for still
// count it. There is no table until discovery is done, because the devices are not all found before
// that and so the machines the plan needs are not known.
export function provisionRows(s: NetworkAgentState): ProvisionRow[] {
  if (s.discovery.status !== 'done') return []
  const loads = roleLoads(s)
  const needs = roleNeeds(s)
  const rows = snmpRows(s, loads, needs.snmp)
  if (loads.ping > 0) {
    const carried = carriedDeviceParts(s, 'ping')
    rows.push({
      role: 'ping',
      label: ROLE_LABELS.ping,
      load: withCarried(countOf(loads.ping - carriedIn(carried), 'device'), carried),
      takes: `~${formatCount(PING_PER_MACHINE)}`,
      machines: formatCount(needs.ping),
      clusters: [],
    })
  }
  rows.push(...dataRows(s, 'flow', loads.flow, needs.flow))
  rows.push(...dataRows(s, 'syslog', loads.syslog, needs.syslog))
  rows.push({
    role: 'failover',
    label: ROLE_LABELS.failover,
    load: 'stands in for any machine',
    takes: 'nothing until needed',
    machines: formatCount(needs.failover),
    clusters: [],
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
// does with nothing monitored. The ranges of the clusters in force that are split come after the
// setup's own, and the saving counts the clusters' SNMP polling machines too.
export function sizingText(s: NetworkAgentState): string[] {
  const plan = collectorPlan(s)
  const { collectors, whatIf } = plan
  const splits = [...plan.splits, ...clusterSplits(s)]
  const machinesNow = collectors.length + clusterPlans(s).reduce((sum, p) => sum + p.machines, 0)
  const machinesAtHalf = whatIf.collectors + clusterWhatIf(s)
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
    // A range cut for the setup and for a cluster the same way is said once.
    ...new Set(splits.map(
      ({ cidr, parts }) =>
        `${cidr} is split in ${formatCount(parts.length)} because it's too big for one machine.`,
    )),
  ]
  if (machinesAtHalf < machinesNow) {
    const needed = countOf(machinesAtHalf, 'SNMP machine')
    lines.push(`Polling half as often would need ${needed} instead of ${formatCount(machinesNow)}.`)
  }
  return lines
}
