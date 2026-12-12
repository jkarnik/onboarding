import type { Cluster, NetworkAgentState } from '../types'
import { failoverNames, machineAddress } from './allowList'
import { carriedClusters, clusterPlans, clusterWaiting, keepsKind } from './clusterPlan'
import { clustersInForce, heldKindsOf, possessive } from './clusters'
import { credentialAlerts } from './credentialAlerts'
import { deviceProblemLists } from './deviceStatus'
import { listenersInForce } from './discovery'
import { loadsInCluster, loadsOutsideClusters } from './load'
import { PROBLEM_RANGE, fleetMachineRows } from './machineRows'
import { oncePerState } from './memo'
import { clusterMachines } from './places'
import { pingedMeanwhile } from './plan'
import { listOf } from './planText'
import { WORK_WORDS, clusterRoleFill, clusterStandIns, roleOf } from './roles'
import { secretAlerts } from './secretAccess'
import type { DataKind } from './sizing'
import { countOf } from './targets'
import { clusterTrapAddress, trapAddress } from './trapAddresses'

// Step 7, "Fleet view": what the Overview warns about. The problems the fleet has, each labeled as
// a device or network issue or as an agent or machine issue. Nothing here is saved. Every line is
// worked out from the state each time, so the same state always gives the same lines, from the rows
// of the machines (machineRows.ts). The machines that are nearly full are warned about by role
// (roleCapacity.ts). There is nothing to warn about before monitoring has started, and until then
// the list here is empty. Every function is pure. The lines of a state are worked out once and kept
// for as long as the state lives.

// A problem the fleet has. A device or network issue is something on the customer's side, in
// their devices or their network. An agent or machine issue is something with the Network Agent or
// the machines it runs on. `text` is the sentence the Overview shows beside the label. A problem about
// devices lists their `devices`, by hostname, for the Overview to show under it, and a problem about
// clusters lists their ids as `clusters`, so the Overview shows the command that sets up a machine for
// them. An empty list shows the setup's own command, the one for a machine of no cluster, and no
// `clusters` shows none. The line above a command is the problem's own `lead` when it has one, and else
// for a new machine when clusters are listed and for running it again on each machine when none is (the
// leads below); the Overview shows a command once for each list of clusters and lead, on the first problem
// that has it. A problem about devices whose access lists leave the failover machine out is marked
// `accessList`, which is how the Overview finds the one its note is pinned to.
export interface Problem {
  readonly kind: 'device' | 'agent'
  readonly label: 'Device or network issue' | 'Agent or machine issue'
  readonly text: string
  readonly devices?: readonly string[]
  readonly clusters?: readonly string[]
  readonly lead?: string
  readonly accessList?: true
}

// A problem of each kind, with the label that goes with its kind.
const deviceProblem = (text: string, devices?: readonly string[]): Problem => ({
  kind: 'device', label: 'Device or network issue', text, ...(devices && { devices }),
})
const agentProblem = (text: string): Problem => ({
  kind: 'agent', label: 'Agent or machine issue', text,
})

// The devices that don't answer their polls, as the row of the machine that polls their store shows
// it: "6 devices in 10.64.21.0/26 aren't answering polls." Only a machine whose container is
// running has polled, so there is no line while that machine is starting, paused for its upgrade
// or offline, and none when no machine polls the store. While the failover machine stands in for
// the machine that polls it, the polls are on the failover machine's row and the line stays.
function storeProblems(s: NetworkAgentState): Problem[] {
  const timeouts = fleetMachineRows(s).map((row) => row.timeouts ?? 0).find((n) => n > 0)
  if (timeouts === undefined) return []
  const devices = `${countOf(timeouts, 'device')} in ${PROBLEM_RANGE}`
  return [deviceProblem(`${devices} ${timeouts === 1 ? "isn't" : "aren't"} answering polls.`)]
}

// The devices that are offline, as the setup's count of missed pings makes them: "32 devices are
// offline: they missed 3 pings in a row." With a count of 1 they missed "a ping", with no "in a row".
function offlineProblem(s: NetworkAgentState, hostnames: readonly string[]): Problem[] {
  if (hostnames.length === 0) return []
  const n = hostnames.length, count = s.polling.offlineAfter
  const missed = count === 1 ? 'a ping' : `${count} pings in a row`
  const text = `${countOf(n, 'device')} ${n === 1 ? 'is' : 'are'} offline: ` +
    `${n === 1 ? 'it' : 'they'} missed ${missed}.`
  return [deviceProblem(text, hostnames)]
}

// The devices that answer ping and have stopped answering SNMP, so their metrics stopped: they are
// online, and this is the only way the customer is told.
function snmpStoppedProblem(hostnames: readonly string[]): Problem[] {
  if (hostnames.length === 0) return []
  const n = hostnames.length
  const text = `${countOf(n, 'device')} ${n === 1 ? 'is' : 'are'} online but stopped answering SNMP, ` +
    `so ${n === 1 ? 'its' : 'their'} metrics stopped.`
  return [deviceProblem(text, hostnames)]
}

// The devices that don't answer ping, named: their status comes from their SNMP data until the
// customer lets ping through from the machines. They are online, as an answer over SNMP shows.
function noPingProblem(hostnames: readonly string[]): Problem[] {
  if (hostnames.length === 0) return []
  const one = hostnames.length === 1
  const text = `${listOf(hostnames)} ${one ? "doesn't" : "don't"} answer ping, so ` +
    `${one ? 'its status comes from its' : 'their status comes from their'} SNMP data until you ` +
    'allow ping from your machines.'
  return [deviceProblem(text, hostnames)]
}

// The devices that no longer answer to any of their credentials, one problem for each alert, with the
// words of the alert: SNMP polling of the device has stopped, though ping still says whether it is online.
// An alert for several devices, with their count, lists them. A device that switched to another credential
// is polled all the same, and has its alert alone.
function credentialProblems(s: NetworkAgentState): Problem[] {
  return credentialAlerts(s).filter(({ switched }) => !switched)
    .map(({ text, devices }) => deviceProblem(text, devices))
}

// The device problems, once monitoring has started: the devices that went offline, those that stopped
// answering SNMP, the store that doesn't answer its polls, the devices that don't answer ping, those
// that answer to none of their credentials and those that refuse the failover machine.
// Nothing is said of a device whose status is unknown, which the failure banner tells of.
function deviceProblems(s: NetworkAgentState): Problem[] {
  if (!s.golive.started) return []
  const { offline, snmpStopped, noPing } = deviceProblemLists(s)
  return [
    ...offlineProblem(s, offline), ...snmpStoppedProblem(snmpStopped), ...storeProblems(s),
    ...noPingProblem(noPing), ...credentialProblems(s), ...refuseFailoverProblems(s),
  ]
}

// The problems of the Network Agent and its machines, once monitoring has started: one for each
// machine whose work pauses for its own upgrade, in the order the machines joined ("nyc-netagent-04
// is upgrading; its SNMP polling pauses until it's back."). A machine's work pauses when it holds
// some, is being upgraded and no failover machine stands in for it (`paused` on its row, in
// machineRows.ts). So with a failover machine standing in, an upgrade is no problem, and neither is
// the failover machine's own turn, as it holds no work. A machine that has stopped responding has
// no line: the banner about it (failureBanners, failover.ts) says where its work went or that it
// waits for a replacement, and one that fails while it is being upgraded is offline, not paused.
function upgradeProblems(s: NetworkAgentState): Problem[] {
  return fleetMachineRows(s).flatMap(({ name, paused }) => {
    const held = paused ? roleOf(s, name) : null
    // A paused machine holds work, so its role is one of the four that do some.
    if (held === null || held.role === 'failover') return []
    const text = `${name} is upgrading; its ${WORK_WORDS[held.role]} pauses until it's back.`
    return [agentProblem(text)]
  })
}

// A cluster whose devices wait for its machine, once monitoring has started: it has devices and no
// machine of its own holds its SNMP polling, so none of them is polled yet ("West is waiting for its
// machine"). It lists the cluster's id as `clusters`, so the Overview shows the command that sets one
// up for it. A cluster takes the first machine named for it for its SNMP polling, so one machine ends
// the wait, a machine named for several clusters ends each one's, and a machine that has stopped
// responding still holds the slot, which the banner about it says (failureBanners, failover.ts) and
// which is no wait for a machine. A cluster whose flow or syslog is carried by the setup's machines
// (carriedProblems) has that line instead while the setup's machines poll all its devices, which they
// do for those monitored before it took them (carriedDevices), so it has no line here. A device
// monitored for the first time in it is polled by nobody until its machine connects (clusterWaiting),
// so the wait shows beside the carried line while one waits. In the order of step 2's list.
function waitingProblems(s: NetworkAgentState): Problem[] {
  if (!s.golive.started) return []
  const carried = new Set(carriedClusters(s).map(({ cluster }) => cluster.id))
  return clusterPlans(s).flatMap(({ cluster, devices }) => {
    const polledMeanwhile = carried.has(cluster.id) && clusterWaiting(s, cluster.id).length === 0
    if (devices === 0 || polledMeanwhile || clusterRoleFill(s, cluster.id).snmp.held > 0) return []
    return [{ ...agentProblem(`${cluster.name} is waiting for its machine`), clusters: [cluster.id] }]
  })
}

// The sentence about a carried cluster's traps, or '' when there is none to say. Its devices' traps keep
// going to the setup's trap address until they are pointed at the cluster's own, which is so when the
// cluster's own is live (a machine of its own holds it) and it had none when monitoring started, as it
// kept neither flow nor syslog then or didn't exist (`golive.baseline`). A cluster that kept one of
// them then had its devices pointed at its own trap address already, and a save made before the
// clusters were kept has none to say.
function carriedTrapsText(s: NetworkAgentState, clusterId: string): string {
  const before = s.golive.baseline?.clusters?.find(({ id }) => id === clusterId)
  if (before !== undefined && (before.flow || before.syslog)) return ''
  const own = clusterTrapAddress(s, clusterId)
  const setup = trapAddress(s)
  if (own === null || !own.live || setup === null) return ''
  return ` Its devices' SNMP traps keep going to ${setup.ip} until you point them at ${own.ip}.`
}

// A cluster whose flow or syslog moved onto machines of its own after go live and whose machines aren't
// all in (carriedClusters), once monitoring has started: one agent or machine issue for each, in the
// order of step 2's list, that says where its devices send meanwhile ("Data center's flow is waiting
// for its machines (0 of 3 in). Until they're in, its devices keep sending flow to your setup's
// machines: point them at Data center's machines' addresses as each connects."), ending with a sentence
// about its traps when they go there too (carriedTrapsText). It lists the cluster's id as `clusters`,
// so the Overview shows the command that sets up its machines, and it goes once every place is held.
function carriedProblems(s: NetworkAgentState): Problem[] {
  if (!s.golive.started) return []
  return carriedClusters(s).map(({ cluster, kinds, held, need }) => {
    const [name, what] = [possessive(cluster.name), kinds.join(' and ')]
    const text = `${name} ${what} ${kinds.length === 1 ? 'is' : 'are'} waiting for its machines ` +
      `(${held} of ${need} in). Until they're in, its devices keep sending ${what} to your setup's ` +
      `machines: point them at ${name} machines' addresses as each connects.` +
      carriedTrapsText(s, cluster.id)
    return { ...agentProblem(text), clusters: [cluster.id] }
  })
}

// What the Overview says above a problem's command, each written here once: for a machine that is new (a
// problem about clusters has it by default), for the setup's own command run again on each machine (the
// default of a problem that lists no cluster), and for the same when it may be another cluster's command
// instead, which the problems of machines left without work ask for.
export const NEW_MACHINE_LEAD = 'Run this command on a new machine.'
export const AGAIN_LEAD = 'Run this command again on each machine, without a cluster.'
export const AGAIN_OR_OTHER_LEAD =
  "Run this command again on each machine, without a cluster, or run another cluster's command."

// The devices moved to ping only after go live that the setup's SNMP machines still ping, once monitoring
// has started (pingedMeanwhile, plan.ts): one agent or machine issue that says so while no Ping only
// machine is connected ("58 devices moved to ping only are pinged by their SNMP machines until a Ping only
// machine connects.", and for one device "... is pinged by its SNMP machine ..."). It lists no cluster
// (`clusters: []`), so the Overview shows the setup's own command, the one a machine takes the Ping only
// role with, led in as one for a new machine. It goes once a machine holds that role, and a device that
// SNMP polls again leaves its count.
function pingedMeanwhileProblems(s: NetworkAgentState): Problem[] {
  const n = s.golive.started ? pingedMeanwhile(s).length : 0
  if (n === 0) return []
  const text = `${countOf(n, 'device')} moved to ping only ${n === 1 ? 'is' : 'are'} pinged by ` +
    `${n === 1 ? 'its SNMP machine' : 'their SNMP machines'} until a Ping only machine connects.`
  return [{ ...agentProblem(text), clusters: [], lead: NEW_MACHINE_LEAD }]
}

// The kinds of data the cluster's devices may still send to the machines it had for them: those its own
// machines have held since monitoring started (`fleet.heldKinds`) that it doesn't keep now while the
// setup still collects them, in the order flow, syslog. The cluster's machines say it, whether it kept the
// kind when monitoring started or moved it on after (`golive.baseline` can't tell), so a cluster that never
// had a machine for a kind has none to say, though it answered Yes to it, and neither has a save made
// before the fleet kept the record.
function movedBackKinds(s: NetworkAgentState, cluster: Cluster): DataKind[] {
  const held = heldKindsOf(s, cluster.id)
  const collected = listenersInForce(s)
  return (['flow', 'syslog'] as const).filter(
    (kind) => held.includes(kind) && collected[kind] && !keepsKind(s, cluster, kind),
  )
}

// A cluster's machines that have no work, once monitoring has started: one agent or machine issue for
// each cluster in force, in the order of step 2's list, naming the connected machines that are named for
// it alone and hold no role, in the order they joined. That is so for the machines it had for a kind
// that moved back to the setup's machines (movedBackKinds), which the setup's machines take at once, and
// for any machine the cluster doesn't need. The line says where the devices that still send to those
// machines go ("nyc-netagent-05, nyc-netagent-06 and nyc-netagent-07 were set up for Data center and have
// no work now. If Data center's devices still send flow to them, point them at your setup's flow
// machines."), and, when the cluster has no flow or syslog of its own left and traps are in force, where
// its traps go. It lists no cluster (`clusters: []`), so the Overview shows the command of a machine set up
// for none, and its `lead` asks to run it again on each machine, without a cluster or with another
// cluster's (AGAIN_OR_OTHER_LEAD). A machine named for several clusters is left out, as its other clusters
// may still need it.
function idleProblems(s: NetworkAgentState): Problem[] {
  if (!s.golive.started) return []
  return clustersInForce(s).flatMap((cluster) => {
    const idle = clusterMachines(s, cluster.id).filter((name) => {
      const machine = s.machines.find((m) => m.name === name)
      return machine?.status === 'connected' && machine.clusters.length === 1 && roleOf(s, name) === null
    })
    if (idle.length === 0) return []
    const [one, name, kinds] = [idle.length === 1, possessive(cluster.name), movedBackKinds(s, cluster)]
    const what = kinds.join(' and ')
    const setup = trapAddress(s)
    const traps = kinds.length > 0 && setup !== null && clusterTrapAddress(s, cluster.id) === null
    const text = `${listOf(idle)} ${one ? 'was' : 'were'} set up for ${cluster.name} and ` +
      `${one ? 'has' : 'have'} no work now.` +
      (kinds.length === 0 ? '' :
        ` If ${name} devices still send ${what} to ${one ? 'it' : 'them'}, point them at your setup's ` +
        `${what} machines.`) +
      (traps ? ` Point ${name} SNMP traps at your setup's trap address, ${setup.address}.` : '')
    return [{ ...agentProblem(text), clusters: [], lead: AGAIN_OR_OTHER_LEAD }]
  })
}

// The machines whose clusters have all been removed, once monitoring has started: the connected machines
// named only for clusters removed after go live (`fleet.removedClusters`), which hold no role and poll
// nothing (settleRoles). One agent or machine issue for each set of clusters the machines are named for,
// in the order the first of its machines joined. It names the machines and the clusters ("nyc-netagent-02,
// ... and nyc-netagent-08 were set up for Data center, which no longer exists. Point the devices it had at
// your setup's flow and syslog machines, and their SNMP traps at your setup's trap address, 10.20.0.23 UDP
// 162."). The sentence about where the devices point is there when a cluster kept flow or syslog on
// machines of its own when it was removed, and names those kinds, flow then syslog, and the traps while
// they are in force (trapAddress). It lists no cluster (`clusters: []`), so the Overview shows the command
// of a machine set up for none, and its `lead` asks to run it again on each machine, without a cluster or
// with another cluster's (AGAIN_OR_OTHER_LEAD). A machine still named for a cluster in force has work or
// waits for it, and one that has stopped responding is the failure banner's (failureBanners, failover.ts).
function removedProblems(s: NetworkAgentState): Problem[] {
  const { removedClusters } = s.fleet
  const gone = (id: string): boolean => Object.prototype.hasOwnProperty.call(removedClusters, id)
  if (!s.golive.started) return []
  const groups = new Map<string, { ids: readonly string[]; machines: string[] }>()
  for (const { name, status, clusters } of s.machines) {
    if (status !== 'connected' || clusters.length === 0 || !clusters.every(gone)) continue
    const key = clusters.join(',')
    const group = groups.get(key) ?? { ids: clusters, machines: [] }
    group.machines.push(name)
    groups.set(key, group)
  }
  const setup = trapAddress(s)
  return [...groups.values()].map(({ ids, machines }) => {
    const [one, once] = [machines.length === 1, ids.length === 1]
    const kept = (kind: DataKind): boolean => ids.some((id) => removedClusters[id].kept.includes(kind))
    const kinds = (['flow', 'syslog'] as const).filter(kept)
    const traps = setup === null ? '' : `, and their SNMP traps at your setup's trap address, ${setup.address}`
    const text = `${listOf(machines)} ${one ? 'was' : 'were'} set up for ` +
      `${listOf(ids.map((id) => removedClusters[id].name))}, which no longer ${once ? 'exists' : 'exist'}.` +
      (kinds.length === 0 ? '' :
        ` Point the devices ${once ? 'it' : 'they'} had at your setup's ${kinds.join(' and ')} ` +
        `machines${traps}.`)
    return { ...agentProblem(text), clusters: [], lead: AGAIN_OR_OTHER_LEAD }
  })
}

// The failover machine the access lists are read for: the first failover machine that has connected, in
// the order the machines joined, which is the one step 6 lists first for the devices to allow
// (allowList.ts), or null when none has, and then nobody stands in for a machine that fails. A machine
// standing in for a failed one has left the failover list for that machine's place, which a takeover
// names, so both the waiting and the standing-in machines are read (failoverNames, allowList.ts): it
// polls, and the devices that refuse it are a live problem. A failed machine that waits in the list is
// offline, so it is never the one read.
function failoverMachine(s: NetworkAgentState): string | null {
  const failover = failoverNames(s)
  const machine = s.machines.find(({ name, status }) => status === 'connected' && failover.includes(name))
  return machine === undefined ? null : machine.name
}

// Whether the machine took over a failed setup machine's place, which a takeover names (`by`) while it
// holds the place, and which is not a cluster's: there it stands in only until the cluster has a
// machine again (clusterStandIns, roles.ts). A machine that waits, or stands in at a cluster's place,
// has not taken over, and the problem says it stands in.
function tookOverSetupPlace(s: NetworkAgentState, name: string): boolean {
  const standIns = clusterStandIns(s)
  return s.recovery.takeovers.some((takeover) =>
    takeover.by === name && s.fleet.roles[takeover.role][takeover.slot] === name &&
    !standIns.includes(takeover))
}

// The devices that don't accept SNMP from the failover machine (`devices.refuseFailover`), once monitoring
// has started and a failover machine has connected: their access lists leave its address out, so they go
// unpolled while it stands in for their machine. A device or network issue for each cluster in force that
// has some, in the order of step 2's list, and last for those in no cluster: "12 devices in West don't
// accept SNMP from the failover machine (10.21.0.21). Add it to their access lists, or they go unpolled
// while it stands in." The place is "in no cluster" when clusters are in force and left out when none
// is, since then every device is in the setup. Said of a machine that took over a failed setup machine's
// place (tookOverSetupPlace), it reads "...(10.21.0.21), which took over a failed machine's place. Add it
// to their access lists, or it can't poll them." and "Add the machine to its access list, or the machine
// can't poll it." for one device, since "stands in" is for a machine that waits or stands in at a
// cluster's place. Only the devices polled with SNMP count, as ping needs no access list, and the problem
// lists them by hostname.
function refuseFailoverProblems(s: NetworkAgentState): Problem[] {
  const machine = failoverMachine(s)
  if (!s.golive.started || machine === null || s.devices.refuseFailover.length === 0) return []
  const address = machineAddress(s, machine)
  const tookOver = tookOverSetupPlace(s, machine)
  const refusing = new Set(s.devices.refuseFailover)
  const clusters = clustersInForce(s)
  const places = [
    ...clusters.map(({ id, name }) => ({ where: ` in ${name}`, loads: loadsInCluster(s, id) })),
    { where: clusters.length === 0 ? '' : ' in no cluster', loads: loadsOutsideClusters(s) },
  ]
  return places.flatMap(({ where, loads }) => {
    const hostnames = loads
      .filter(({ device, mode }) => mode === 'snmp' && refusing.has(device.id))
      .map(({ device }) => device.hostname)
    if (hostnames.length === 0) return []
    const one = hostnames.length === 1
    const which = tookOver ? ", which took over a failed machine's place. " : '. '
    const ask = tookOver
      ? (one
        ? "Add the machine to its access list, or the machine can't poll it."
        : "Add it to their access lists, or it can't poll them.")
      : (one
        ? 'Add the machine to its access list, or it goes unpolled while the machine stands in.'
        : 'Add it to their access lists, or they go unpolled while it stands in.')
    const text = `${countOf(hostnames.length, 'device')}${where} ${one ? "doesn't" : "don't"} accept ` +
      `SNMP from the failover machine (${address})${which}${ask}`
    return [{ ...deviceProblem(text, hostnames), accessList: true }]
  })
}

// How many devices the Demo's "Make some devices refuse the failover machine" picks.
const REFUSING_DEVICES = 12

// The Demo's "Make some devices refuse the failover machine" (step 7): the first 12 monitored devices
// polled with SNMP of the first cluster in force, or of the setup when none is, stop accepting the failover
// machine's address. Their problem shows once a failover machine has connected. A press that adds
// none, before monitoring has started, with no device to pick or once all are picked, hands back the
// state it was given, which is what turns the button off.
export function refuseFailoverSample(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started) return s
  const [first] = clustersInForce(s)
  const loads = first === undefined ? loadsOutsideClusters(s) : loadsInCluster(s, first.id)
  const added = loads
    .filter(({ mode }) => mode === 'snmp')
    .slice(0, REFUSING_DEVICES)
    .map(({ device }) => device.id)
    .filter((id) => !s.devices.refuseFailover.includes(id))
  if (added.length === 0) return s
  return { ...s, devices: { ...s.devices, refuseFailover: [...s.devices.refuseFailover, ...added] } }
}

// The machines that can't read a secret, once monitoring has started: one problem for each secret, its
// alert's headline ("nyc-netagent-01 can't read snmp/acme-retail-v3 from AWS Secrets Manager."), and the
// alert's other lines are for the Overview's alert to say (secretAlerts, secretAccess.ts). The devices
// the cut moved raise no problem of their own (credentialProblems read answeredTo), so one cause is
// one problem.
function secretProblems(s: NetworkAgentState): Problem[] {
  return secretAlerts(s).map(({ lines }) => agentProblem(lines[0]))
}

// The agent and machine issues: the machines upgrading, then the clusters waiting for their machines,
// then those whose flow or syslog the setup's machines carry until their own are in, then the devices
// moved to ping only that their SNMP machines ping until a Ping only machine connects, then the clusters'
// machines that have no work, then the machines whose clusters were removed, and last the machines that
// can't read a secret.
function agentProblems(s: NetworkAgentState): Problem[] {
  return [
    ...upgradeProblems(s), ...waitingProblems(s), ...carriedProblems(s), ...pingedMeanwhileProblems(s),
    ...idleProblems(s), ...removedProblems(s), ...secretProblems(s),
  ]
}

// Everything that is wrong with the fleet right now, device and network issues first, then agent
// and machine issues. Nothing is wrong, and so the list is empty, before monitoring has started.
function buildProblems(s: NetworkAgentState): ReadonlyArray<Readonly<Problem>> {
  return [...deviceProblems(s), ...agentProblems(s)]
}

// The problems of a state. They are worked out once for each state. The lines are shared by
// everyone who asks about the state, so they are read-only.
export const problems = oncePerState(buildProblems)
