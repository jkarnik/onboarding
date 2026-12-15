import { ACME_SITES } from '../../../sample/acmeRetail'
import type { NetworkAgentState } from '../types'
import { carriedOver, clusterShareAt } from './clusterPlan'
import { deviceCluster } from './clusters'
import { machineShare } from './containers'
import { answeredTo } from './deviceCredentials'
import { monitoredPingResponders } from './exclusions'
import type { Device } from './inventory'
import { monitoredLoads } from './load'
import { oncePerState } from './memo'
import { pingedMeanwhile } from './plan'
import { roleOf, waitingWork } from './roles'
import { inTargets, ipToNumber, parseTargets } from './targets'

// Whether a device answers ping, which step 4's rows say ("Doesn't answer ping" under the address) and
// which a device's online or offline state follows. The sample's two data center firewalls never
// answer ping, whatever else happens to them: they take SNMP, and their firewalls drop ping. Every
// other device does, until the Demo makes it stop (`offline`: it is down and answers nothing;
// `pingBlocked`: it still answers SNMP and no longer answers ping). A device that answers only ping is
// told apart the same way, by its id. Further down, a device's status for the Overview: online,
// offline, or unknown while the machine that polls it has failed (deviceStatus), which devices
// each machine polls (devicesPolledBy) and which devices each device problem of the Overview is about
// (deviceProblemLists). That part reads the roles, the plan and the devices monitored, so this file now
// imports the logic of the feature and not only types: it may import nothing that imports it back. It
// is imported by excludeRows.ts (the setup screens), failover.ts and fleetAlerts.ts (the banners and
// alerts), the Overview's devices line and the Demo's controls. Last come the Demo's two device events
// (takeDevicesOffline, stopSnmpOnDevices), which write the lists above. Every function here is pure.

// The two firewalls of the first data center that never answer ping, by hostname.
export const NO_PING_HOSTNAMES: readonly string[] = ['TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2']

export function answersPing(
  device: Readonly<{ id: string; hostname: string }>,
  s: NetworkAgentState,
): boolean {
  if (NO_PING_HOSTNAMES.includes(device.hostname)) return false
  return !s.devices.offline.includes(device.id) && !s.devices.pingBlocked.includes(device.id)
}

// A device the setup monitors, as the status reads it: the id the Demo's events go by, the hostname
// that tells the two firewalls apart (answersPing), the address that says which range and cluster it
// sits in, whether it is only pinged, so no SNMP answer can keep it online, and the device found when it
// is one (answersSnmp asks which credential it answers to), none for one that answers only ping.
interface MonitoredDevice {
  readonly id: string
  readonly hostname: string
  readonly ip: string
  readonly pingOnly: boolean
  readonly found: Readonly<Device> | null
}

// The devices the setup monitors, ping-only ones included: those found and not excluded (monitoredLoads)
// and then the devices that answer only ping that the customer chose (monitoredPingResponders), whose
// address is their hostname. Worked out once for each state and shared, so it is read-only.
const monitoredDevices = oncePerState((s): ReadonlyArray<MonitoredDevice> => [
  ...monitoredLoads(s).map(({ device, mode }) => ({
    id: device.id, hostname: device.hostname, ip: device.ip, pingOnly: mode === 'ping', found: device,
  })),
  ...monitoredPingResponders(s).map(({ id, ip }) => ({ id, hostname: ip, ip, pingOnly: true, found: null })),
])

// The monitored devices by id, so a status asks without passing over the 10,412.
const monitoredById = oncePerState((s): ReadonlyMap<string, MonitoredDevice> =>
  new Map(monitoredDevices(s).map((device) => [device.id, device])))

// The ids of the devices carried over to a cluster added or widened after go live (carriedOver): they
// sit in a cluster in force and are still polled by the setup's machines, until the cluster's machine
// for their block connects. Shared, so read-only.
const carriedIds = oncePerState((s): ReadonlySet<string> => new Set(carriedOver(s)))

// The monitored devices that are on a cluster's own machines: those that sit in a cluster in force,
// both ways of monitoring, but a carried one, which the setup's machines still poll. Shared, so
// read-only.
const inClusters = oncePerState((s): ReadonlyArray<MonitoredDevice> => {
  const carried = carriedIds(s)
  return monitoredDevices(s).filter((device) => deviceCluster(device, s) !== null && !carried.has(device.id))
})

// The ids of the devices moved to ping only after go live that the setup's SNMP machines still ping until
// a Ping only machine connects (pingedMeanwhile, plan.ts). None once a machine holds the ping role.
// Shared, so read-only.
const pingedMeanwhileIds = oncePerState((s): ReadonlySet<string> =>
  new Set(pingedMeanwhile(s).map(({ device }) => device.id)))

// The monitored devices that are on the setup's machines: those in no cluster and the carried ones,
// split into the ones the SNMP polling machines share out (clusterPlan.ts and plan.ts), which are the
// ones polled with SNMP and those moved to ping only that they still ping meanwhile, and the ones only
// pinged, which the Ping only machines share (pingOnlyCount, sizing.ts) in address order. Shared, so
// read-only.
const onSetup = oncePerState((s): ReadonlyArray<MonitoredDevice> => {
  const carried = carriedIds(s)
  return monitoredDevices(s).filter((device) => deviceCluster(device, s) === null || carried.has(device.id))
})
const setupSnmp = oncePerState((s): ReadonlyArray<MonitoredDevice> => {
  const meanwhile = pingedMeanwhileIds(s)
  return onSetup(s).filter((device) => !device.pingOnly || meanwhile.has(device.id))
})
const setupPingOnly = oncePerState((s): ReadonlyArray<MonitoredDevice> =>
  onSetup(s)
    .filter((device) => device.pingOnly)
    .sort((a, b) => (ipToNumber(a.ip) ?? 0) - (ipToNumber(b.ip) ?? 0)))

// The ids of the devices an SNMP polling machine polls: the monitored devices whose address is in a
// range of its share (machineShare). A machine of the setup's takes the devices in no cluster that
// are polled with SNMP, the ones carried over from a cluster whose machine for their block is not
// in yet and the ones moved to ping only after go live that it pings until a Ping only machine
// connects (setupSnmp), and one that works for clusters takes the devices in clusters, since a device in
// a cluster is on the cluster's machines whatever way it is monitored (clusterPlan.ts), except one
// carried over, which a cluster's machine never takes.
function snmpPolled(s: NetworkAgentState, name: string, place: number): string[] {
  const ranges = machineShare(s, name)?.ranges ?? []
  const entries = ranges.flatMap((range) => parseTargets(range).entries)
  const candidates = clusterShareAt(s, place) === null ? setupSnmp(s) : inClusters(s)
  return candidates
    .filter(({ ip }) => inTargets(entries, ipToNumber(ip) ?? -1))
    .map(({ id }) => id)
}

// The ids of the devices a Ping only machine pings: the devices that are only pinged and sit in no
// cluster or are carried over (setupPingOnly), in address order, cut into the machines' shares as
// machineShare deals them over the role's slots, so the first slot takes the first of them and the
// next the ones after.
function pingPolled(s: NetworkAgentState, name: string, slot: number): string[] {
  const shareOf = (machine: string): number => machineShare(s, machine)?.devices ?? 0
  const before = s.fleet.roles.ping.slice(0, slot).reduce((sum, machine) => sum + shareOf(machine), 0)
  return setupPingOnly(s)
    .slice(before, before + shareOf(name))
    .map(({ id }) => id)
}

// The ids of the devices a machine polls now, which is the work of the slot it holds: an SNMP polling
// machine's devices in its share's ranges, a Ping only machine's cut of the devices that are only
// pinged, and none for a flow, syslog or failover machine, or a name that holds no slot. A machine that
// has failed and whose work waits still holds its slot, so it still has its devices; once a failover
// machine takes the work over, the slot and the devices are the failover machine's. The devices a
// cluster added or widened after go live has taken (carriedOver) are the setup's machines' until the
// cluster's machine for their block connects, and then that machine's alone, as the devices moved to ping
// only after go live (pingedMeanwhile) are the setup's SNMP machines' until a Ping only machine connects:
// so a failure of a machine that carries either leaves them unknown, and not online.
export function devicesPolledBy(s: NetworkAgentState, name: string): string[] {
  const held = roleOf(s, name)
  if (held === null) return []
  if (held.role === 'snmp') return snmpPolled(s, name, held.slot)
  if (held.role === 'ping') return pingPolled(s, name, held.slot)
  return []
}

// A device's status on the Overview: `online`, `offline`, or `unknown`, which is for a device whose
// machine has failed and whose work nobody has taken over, so nothing says whether it answers.
export type DeviceStatus = 'online' | 'offline' | 'unknown'

// The devices whose polling machine has failed with its work waiting (waitingWork): the failed machine
// still holds its slot, as no failover machine has taken it and no replacement has joined. Once either
// has, the slot is held by a machine that is up and its devices are not here. Shared, so read-only.
const unwatched = oncePerState((s): ReadonlySet<string> =>
  new Set(waitingWork(s).flatMap((name) => devicesPolledBy(s, name))))

// Whether a device answers SNMP: a device polled with SNMP that the Demo has not taken offline or
// stopped answering SNMP, and that answers to one of its credentials, since polling stops for one that
// answers none. One that is only pinged is never asked, so it has no SNMP answer to keep it online.
const answersSnmp = (device: MonitoredDevice, s: NetworkAgentState): boolean =>
  !device.pingOnly && !s.devices.offline.includes(device.id) && !s.devices.snmpStopped.includes(device.id) &&
  (device.found === null || answeredTo(device.found, s) !== null)

// The status of a monitored device. Online or offline comes from ping alone, and a device that still
// answers SNMP is never offline, as the two firewalls that drop ping are not.
function statusOf(device: MonitoredDevice, s: NetworkAgentState): DeviceStatus {
  if (unwatched(s).has(device.id)) return 'unknown'
  if (answersPing(device, s) || answersSnmp(device, s)) return 'online'
  return 'offline'
}

// The status of the device with this id. It is unknown while the machine that polls it has failed and
// no machine has taken its work over, never offline for that; else offline when it stopped answering
// ping and doesn't answer SNMP; else online. A device the setup doesn't monitor has no status here:
// unknown too.
export function deviceStatus(deviceId: string, s: NetworkAgentState): DeviceStatus {
  const device = monitoredById(s).get(deviceId)
  return device === undefined ? 'unknown' : statusOf(device, s)
}

// How many of the setup's monitored devices, ping-only ones included, are in each status: the three
// add up to `monitored`.
export interface DeviceStatusCounts {
  monitored: number
  online: number
  offline: number
  unknown: number
}

// The counts for a state, worked out once and shared, so the Overview asks on every render for a
// lookup and not a pass over the 10,412 devices. Read-only.
export const deviceStatusCounts = oncePerState((s): Readonly<DeviceStatusCounts> => {
  const counts: DeviceStatusCounts = { monitored: 0, online: 0, offline: 0, unknown: 0 }
  for (const device of monitoredDevices(s)) {
    counts.monitored += 1
    counts[statusOf(device, s)] += 1
  }
  return counts
})

// The hostnames of the devices each of the Overview's three device problems is about, in the order the
// setup lists its devices (a ping-only device is named by its address, as it has no hostname):
// `offline` answer neither ping nor SNMP; `snmpStopped` are online by ping and the Demo has stopped
// their SNMP answers, so their metrics stopped; `noPing` are online by SNMP and don't answer ping,
// the two firewalls and any the Demo has stopped from answering it. A device that is only pinged has no
// SNMP answer to stop, and a device whose status is unknown (statusOf) is in none of them: its
// machine's failure is the banner's to tell. Worked out once for each state, so read-only.
export interface DeviceProblemLists {
  offline: string[]
  snmpStopped: string[]
  noPing: string[]
}

export const deviceProblemLists = oncePerState((s): Readonly<DeviceProblemLists> => {
  const lists: DeviceProblemLists = { offline: [], snmpStopped: [], noPing: [] }
  const stopped = new Set(s.devices.snmpStopped)
  for (const device of monitoredDevices(s)) {
    const status = statusOf(device, s)
    if (status === 'offline') lists.offline.push(device.hostname)
    else if (status === 'online' && !answersPing(device, s)) lists.noPing.push(device.hostname)
    else if (status === 'online' && !device.pingOnly && stopped.has(device.id)) {
      lists.snmpStopped.push(device.hostname)
    }
  }
  return lists
})

// The Demo's two device events. Each takes the first devices of a site in address order, from the devices
// the setup monitors, and hands back the state it was given once there is nothing left to do, which is
// what turns its button off. Both wait for monitoring to start, as pings and polls begin there.
const OFFLINE_DEVICES = 32
const STOPPED_DEVICES = 1

// The ids of the first `count` monitored devices of the first site of a kind, in address order, those
// polled with SNMP only when `snmpOnly`. Worked out once for each state and kind, so read-only.
const firstOfSite = (kind: 'store' | 'hq', count: number, snmpOnly: boolean) =>
  oncePerState((s): ReadonlyArray<string> => {
    const site = ACME_SITES.find((candidate) => candidate.kind === kind)
    return monitoredLoads(s)
      .filter(({ device, mode }) => device.siteId === site?.id && (!snmpOnly || mode === 'snmp'))
      .map(({ device }) => device)
      .sort((a, b) => (ipToNumber(a.ip) ?? 0) - (ipToNumber(b.ip) ?? 0))
      .slice(0, count)
      .map(({ id }) => id)
  })
const storeDevices = firstOfSite('store', OFFLINE_DEVICES, false)
const headOfficeSnmpDevices = firstOfSite('hq', STOPPED_DEVICES, true)

// The Demo's "Take some devices offline": the first 32 monitored devices of the first store site stop
// answering ping and SNMP, so after the setup's number of missed pings the Overview counts them
// offline. They join `devices.offline` once, so a second press changes nothing.
export function takeDevicesOffline(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started) return s
  const fresh = storeDevices(s).filter((id) => !s.devices.offline.includes(id))
  if (fresh.length === 0) return s
  return { ...s, devices: { ...s.devices, offline: [...s.devices.offline, ...fresh] } }
}

// The Demo's "Stop SNMP on a device that still answers ping": the first monitored SNMP device of the
// head office stops answering SNMP and keeps answering ping, so it stays online and the Overview says
// its metrics stopped. It joins `devices.snmpStopped` once, so a second press changes nothing.
export function stopSnmpOnDevices(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started) return s
  const fresh = headOfficeSnmpDevices(s).filter((id) => !s.devices.snmpStopped.includes(id))
  if (fresh.length === 0) return s
  return { ...s, devices: { ...s.devices, snmpStopped: [...s.devices.snmpStopped, ...fresh] } }
}
