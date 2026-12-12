import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { NetworkAgentState } from '../types'
import { deviceCluster } from './clusters'
import { effectiveMonitoring } from './deviceRows'
import { foundDevices } from './discovery'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { profileIdOf, profileRows } from './profiles'

// Step 6, "Go live": how much work each device gives a collector, and so how many devices one
// collector can take. Nothing here is saved. A load is worked out from how the device is monitored
// (effectiveMonitoring, which follows the polling defaults and the overrides of its profile) and from
// the profile it uses (profileRows), so changing the SNMP interval, turning SNMP off for a profile or
// changing the metrics in step 5 changes the loads, and the plan of machines by role with them. Every
// function here is pure. The loads of a state are worked out in one pass and kept for as long as the
// state lives.

// How much one collector can take, counted in load units. A device that polls once a minute and
// collects the metrics its standard profile ships with loads 1 unit, so at the sample's settings a
// collector handles "about 1,000 devices": 1,030 of them.
export const COLLECTOR_CAPACITY = 1030

// How full a collector is filled: "Collectors are filled to about 85% of capacity."
export const FILL = 0.85

// The use, as a whole percent, from which a role or a group of clusters alerts (roleCapacity.ts). The
// alert goes by the figure it says, so a use that reads 90% alerts and one that reads 89% does not.
export const ALERT_AT = 90

// A load as a whole percent of what is taken.
export const usePercent = (load: number, takes: number): number => Math.round((100 * load) / takes)

// The use of the SNMP polling machines of a group of clusters, as a whole percent: their load over
// what `machines` of them take at one core each, which is all they have and not the 85% the plan
// fills them to. The group's capacity alert (roleCapacity.ts) and the rule that gives a cluster's own
// machine its slot ahead of a machine it shares (tooSmallToShare, clusterPlan.ts) both read it here,
// so the two cannot disagree.
export const groupUse = (load: number, machines: number): number =>
  usePercent(load, machines * COLLECTOR_CAPACITY)

// The most load the plan gives one collector: 85% of its capacity, to a whole unit. That is 875.
export const COLLECTOR_LIMIT = Math.floor(COLLECTOR_CAPACITY * FILL)

// New Relic's figures for one CPU core: about 1,000 SNMP devices, 2,000 flow records a second or
// 2,000 syslog messages a second. The SNMP figure is for the default settings; snmpPerMachine
// (sizing.ts) is the same figure at the settings now.
export const PER_CORE: Readonly<Record<'snmp' | 'flow' | 'syslog', number>> = {
  snmp: 1000,
  flow: 2000,
  syslog: 2000,
}

// What one machine takes of flow and of syslog: a core's figure filled to about 85%, which is 1,700
// a second of each. The SNMP figure follows the settings, so it is a function (snmpPerMachine) and
// not a constant. They are here, beside FILL, because the plan of a cluster (clusterPlan.ts) sizes
// its own flow and syslog machines by them and may not import sizing.ts.
export const FLOW_PER_MACHINE = Math.floor(PER_CORE.flow * FILL)
export const SYSLOG_PER_MACHINE = Math.floor(PER_CORE.syslog * FILL)

// What a device monitored with Ping only loads, which is one whose profile has SNMP off or one the
// customer moved to ping only. A ping is far lighter than an SNMP poll. The load is flat: it does not
// follow the seconds between its pings, and it does not follow the metrics of its profile. Ping beside
// SNMP is no load of its own: it adds nothing to an SNMP device. The load is for the Ping only
// machines: a device that is only pinged is on none of the SNMP ones (snmpLoads).
export const PING_LOAD = 0.1

// A monitored device, how it is monitored, and what it loads. The mode is carried because the two
// loads behave differently: an SNMP load follows the SNMP interval of the device's profile and its
// metrics, and a Ping only load is flat (PING_LOAD). Anything that asks what a longer interval would
// do has to tell them apart.
export interface LoadedDevice {
  device: Readonly<Device>
  mode: 'snmp' | 'ping'
  load: number
}

// The seconds between polls that a load of 1 is counted at: "about 1,000 devices at 60-second
// polling". It is the base of the count. It is not the SNMP interval the setup polls at, which the
// customer can change (the polling slice), though both are 60 to begin with.
const BASE_POLLING_SECONDS = 60

// The metrics every profile collects as it ships, by profile id: the standard profiles and the
// draft models together, as the Profiles table lists them. A load counts a profile's metrics now
// against these.
const SHIPPED_METRICS: ReadonlyMap<string, number> = new Map<string, number>([
  ...STANDARD_PROFILES.map(({ id, metrics }): [string, number] => [id, metrics]),
  ...DRAFT_MODELS.map(({ id, metrics }): [string, number] => [id, metrics]),
])

// For each profile in use, by profile id, how the metrics it collects now compare with the metrics
// it ships with: 1 for a profile as it ships, 2 for one saved with twice as many. What it collects
// now is its row in the Profiles table, so a Customized profile counts what it was saved with. Each
// profile is looked up once here, so the pass over the 10,214 devices does not search the table for
// every one.
function metricsFactors(s: NetworkAgentState): ReadonlyMap<string, number> {
  const factors = new Map<string, number>()
  for (const { id, metrics } of profileRows(s)) {
    const shipped = SHIPPED_METRICS.get(id)
    factors.set(id, shipped === undefined ? 1 : metrics / shipped)
  }
  return factors
}

// The monitored devices among those found, each with how it is monitored and its load, in the order
// they were found. A device a rule removes or the customer excluded is not monitored, so it is left
// out (that is `effectiveMonitoring`'s `none`). A Ping only device loads PING_LOAD, whatever the
// seconds between its pings. Whether a device is Ping only is for `effectiveMonitoring` to say, which
// takes in the devices the customer moved to ping only as well as the profiles with SNMP off. An SNMP
// device loads the metrics of its profile against what the profile ships with, times how often its
// profile polls it against once a minute, so twice the metrics, or polling twice as often, is twice
// the load, and the sample devices at their defaults load 1 each. Ping beside SNMP adds nothing to
// that. Every device is taken to answer as fast as the sample's 18 ms average, and no device is
// slower.
function buildLoads(s: NetworkAgentState): ReadonlyArray<Readonly<LoadedDevice>> {
  const factors = metricsFactors(s)
  const loads: LoadedDevice[] = []
  for (const device of foundDevices(s)) {
    const { mode, pollingSeconds } = effectiveMonitoring(s, device)
    if (mode === 'none') continue
    if (mode === 'ping') {
      loads.push({ device, mode, load: PING_LOAD })
      continue
    }
    const metricsFactor = factors.get(profileIdOf(device)) ?? 1
    const pollsAMinute = BASE_POLLING_SECONDS / (pollingSeconds ?? BASE_POLLING_SECONDS)
    loads.push({ device, mode, load: metricsFactor * pollsAMinute })
  }
  return loads
}

// The load of each monitored device for a state. They are worked out once for each state, so a
// screen that asks on every render does not pass over the devices found again. The array and its
// entries are shared by everyone who asks about the state, so they are read-only.
export const monitoredLoads = oncePerState(buildLoads)

// The loads of the devices that are polled with SNMP: the monitored ones that are not only pinged.
// These are what the SNMP machines carry, so the plan packs them and the capacity of a collector is
// worked out from them. A device that is only pinged is on a Ping only machine instead, and its
// small load does not lower the average that an SNMP machine's capacity divides by. They are worked
// out once for each state and shared, so they are read-only.
export const snmpLoads = oncePerState(
  (s): ReadonlyArray<Readonly<LoadedDevice>> => monitoredLoads(s).filter(({ mode }) => mode === 'snmp'),
)

// The monitored devices split by the cluster each one sits in (deviceCluster, by address): the ones in no
// cluster, and for each cluster in force its own, by the cluster's id. Each list is in the order the
// devices were found. A cluster's devices are sized on its own machines (clusterPlan.ts) and the
// rest on the setup's, so everything that sizes either asks here. Worked out once for each state and
// shared, so they are read-only.
const splitByCluster = oncePerState(
  (s): {
    outside: ReadonlyArray<Readonly<LoadedDevice>>
    inside: ReadonlyMap<string, ReadonlyArray<Readonly<LoadedDevice>>>
  } => {
    const outside: LoadedDevice[] = []
    const inside = new Map<string, LoadedDevice[]>()
    for (const entry of monitoredLoads(s)) {
      const cluster = deviceCluster(entry.device, s)
      if (cluster === null) {
        outside.push(entry)
        continue
      }
      const kept = inside.get(cluster.id)
      if (kept === undefined) inside.set(cluster.id, [entry])
      else kept.push(entry)
    }
    return { outside, inside }
  },
)

// The monitored devices that sit in no cluster, of either mode: the setup's own.
export const loadsOutsideClusters = (s: NetworkAgentState): ReadonlyArray<Readonly<LoadedDevice>> =>
  splitByCluster(s).outside

// The monitored devices in the cluster with this id, of either mode, none for an id with no device.
export const loadsInCluster = (
  s: NetworkAgentState, id: string,
): ReadonlyArray<Readonly<LoadedDevice>> => splitByCluster(s).inside.get(id) ?? []

// The loads of the devices in no cluster that are polled with SNMP: what the setup's own SNMP
// machines carry (the collector plan packs them). The capacity of a collector is still worked out
// from every SNMP device (snmpLoads), because the settings are the setup's and the clusters' alike.
export const snmpLoadsOutsideClusters = oncePerState(
  (s): ReadonlyArray<Readonly<LoadedDevice>> =>
    loadsOutsideClusters(s).filter(({ mode }) => mode === 'snmp'),
)

// What these load together: the loads added up one after another, from the first. Anything with a
// load counts, so the plan adds up its devices, its ranges and its collectors with this too. Every
// total of a load is added here, in this order, so the plan's load and the average that the
// capacity divides by come from the same sum.
export function totalLoad(items: ReadonlyArray<{ readonly load: number }>): number {
  let total = 0
  for (const { load } of items) total += load
  return total
}

// How many devices one collector can take when the devices load what these do: its capacity divided
// by their average load, to the nearest 10. At the sample's settings that is 1,030. Twice the load
// on every device halves it, and half the load doubles it. A half rounds up, so 515 is 520. It is
// 1,030 too when there are no devices or none of them loads anything, since there is no load to
// divide by. It takes loads and not a state, so the plan can ask what the capacity would be if
// every SNMP device loaded half as much.
export function capacityAtLoads(loads: ReadonlyArray<Readonly<LoadedDevice>>): number {
  const total = totalLoad(loads)
  if (total <= 0) return COLLECTOR_CAPACITY
  return Math.round((COLLECTOR_CAPACITY * loads.length) / total / 10) * 10
}

// How many devices one collector can take at the settings now: capacityAtLoads of the devices polled
// with SNMP in the state. The devices that are only pinged are not on a collector, so they are not
// averaged in.
function buildCapacity(s: NetworkAgentState): number {
  return capacityAtLoads(snmpLoads(s))
}

// Worked out once for each state, like the loads it comes from.
export const capacityAtSettings = oncePerState(buildCapacity)

// How many devices a collector is filled to when it can take `capacity` devices (capacityAtSettings
// gives the capacity now). The limit is counted in load units and the capacity is the same amount
// counted in devices, so the limit is scaled the way the capacity is. At the sample's settings the
// capacity is COLLECTOR_CAPACITY and this is the limit itself, 875. Polling twice as often halves
// the capacity and this with it, and polling half as often doubles both: 1,750 at 120 s and 442 at
// 30 s. It is not the capacity filled to 85% as it is, because the capacity is counted to the
// nearest 10: at 120 s it is 2,060, and 85% of that is 1,751. Round 1's plan notes ("up to about
// 1,750 devices") and step 6's provision table and sizing text all give this figure and all ask for
// it here, so they cannot disagree.
export function filledDevices(capacity: number): number {
  return Math.round((COLLECTOR_LIMIT * capacity) / COLLECTOR_CAPACITY)
}
