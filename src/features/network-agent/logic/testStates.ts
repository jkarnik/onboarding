import { initialState } from '../data/networkAgentStore'
import {
  FIRST_MACHINE, LAB_TARGETS_TEXT, SAMPLE_EXCLUSION_RULES, SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT,
} from '../data/sampleData'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type {
  Cluster, CustomizedProfile, FleetState, Machine, MonitorState, NetworkAgentAccount, NetworkAgentState,
  SetupMode, SnmpSeconds,
} from '../types'
import { newClusterDraft, saveCluster } from './clusterEdits'
import { clusterPlans } from './clusterPlan'
import { startRoles } from './containers'
import { pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { addExclusionRule, moveToPingOnly, removeExclusionRule } from './exclusions'
import { recordVersions } from './history'
import { seqPastIds } from './ids'
import { connectAgentNow, setInstallRegion } from './install'
import { addEveryMachine, joinMachine } from './joining'
import { monitoredLoads } from './load'
import { addCredential, fillSampleMonitor, replaceCredential, setNeverScanText, setTargetsText } from './monitor'
import { setDefault } from './polling'
import { saveCustomizedProfile } from './profileEditor'
import { clusterAddresses } from './routing'
import { addScheduled, triggerScheduledDiscovery } from './scheduled'
import { setSetupMode, startSetup } from './setup'
import { setupIdNumber } from './setupNames'
import { advance } from './simulation'
import { roleNeeds } from './sizing'
import { offerUpgrade, upgradeAll } from './upgrade'

// States and small helpers that several tests of the logic build the same way, kept here once. Only
// tests import this module, and nothing in the app does. It is not a test itself, so the test runner
// does not pick it up.

// The ids of a list of devices, in the order of the list.
export const idsOf = (devices: ReadonlyArray<{ id: string }>): string[] => devices.map(({ id }) => id)

// Ticks the whole demo until a tick changes nothing. The cap is for a demo that never settles, which
// fails the test and does not hang it.
export function settle(s: NetworkAgentState): NetworkAgentState {
  let now = s
  for (let i = 0; i < 500; i++) {
    const next = advance(now)
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}

// A change to the state, as a reducer of the logic makes one.
export type Change = (s: NetworkAgentState) => NetworkAgentState

// The state after each change in turn, as the store keeps it: every result goes through
// recordVersions(before, after), which saves the versions of the setup history from go live on. A
// state built without it has no log, so its history is the one worked out from the state. A change may
// be `settle`, but then only where it ends is recorded: use settleRecorded to record every tick.
export function recorded(s: NetworkAgentState, ...changes: Change[]): NetworkAgentState {
  let now = s
  for (const change of changes) now = recordVersions(now, change(now))
  return now
}

// Like settle, but every tick goes through recordVersions, so each version the ticks make is saved
// when it happens and not only where the demo ends.
export function settleRecorded(s: NetworkAgentState): NetworkAgentState {
  let now = s
  for (let i = 0; i < 500; i++) {
    const next = recordVersions(now, advance(now))
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}

// The ids of the 14 devices the scheduled discovery finds, by the group they come in: 9 switches in
// data center 2, 3 access points at the HQ and 2 Linkwave routers in a range of their own.
export const DC_IDS = SCHEDULED_DEVICE_IDS.slice(0, 9)
export const HQ_IDS = SCHEDULED_DEVICE_IDS.slice(9, 12)
export const LINKWAVE_IDS = SCHEDULED_DEVICE_IDS.slice(12)

// The state with the customer's decisions about some of the 14 laid in, by device id.
export function decided(
  s: NetworkAgentState,
  decisions: Record<string, 'added' | 'ignored'>,
): NetworkAgentState {
  return { ...s, scheduled: { ...s.scheduled, decisions } }
}

// What a demo whose monitoring has started has over one that has not: the status is live, and the
// go-live part says Start monitoring was pressed. No machine has joined, so no container is running.
// A scan of other ranges may leave no work for the machines that are in, and pressing Start needs some,
// so the tests that scan other ranges set the start by hand, with this. A start made by hand keeps no
// baseline, as in a save made before there was one.
export const MONITORING_STARTED = {
  status: 'live' as const,
  golive: { started: true, baseline: null },
}

// The presenter's whole sample as a save from before 2026-11-30 holds it: the fill of step 2
// (fillSampleMonitor) with the setup's own clusters and cluster counter put back and traps off, which
// is all the fill of that day set, then the review slice set to the two rules of the sample
// (SAMPLE_EXCLUSION_RULES), rule-1 and rule-2, with the rule counter past them. The fill now also gives
// an advanced setup Acme's four clusters and turns traps on, and the Demo's button adds step 4's two
// rules, but those saves hold neither the clusters nor traps on. Tests that need the whole sample build
// it with this and not with the fill, so what they expect (280 devices excluded of the 10,150 found,
// 9,870 monitored, no clusters, rule-3 as the next id) holds whatever the fill sets, and a test that
// wants a cluster or traps adds them itself. Outside setup, and for a second setup, whose Lab sample has neither the
// clusters nor the three rules, it is exactly what the fill gives. The tests of the fill itself call
// fillSampleMonitor.
export function filledSample(s: NetworkAgentState): NetworkAgentState {
  const filled = fillSampleMonitor(s)
  if (filled.status !== 'setup') return filled
  // The fill gives Production's sample to the first setup (and to an id that is no `setup-N`), and
  // the Lab's to any other, as monitor.ts has it.
  const seq = setupIdNumber(filled.id)
  if (seq !== null && seq !== 1) return filled
  // The setup's own clusters and counter, and traps off, as that fill left them.
  const { clusters, nextClusterSeq } = s.monitor
  const monitor = { ...filled.monitor, clusters, nextClusterSeq, traps: false }
  // Copies, so no state shares an object with the sample data. The counter never moves back.
  const rules = SAMPLE_EXCLUSION_RULES.map((rule) => ({ ...rule }))
  const past = seqPastIds(rules.map(({ id }) => id), 'rule')
  const nextRuleSeq = Math.max(filled.review.nextRuleSeq, past)
  const review = { ...filled.review, rules, nextRuleSeq }
  const whole = { ...filled, monitor, review }
  // A state that is the sample already comes back as it is.
  return JSON.stringify(whole) === JSON.stringify(s) ? s : whole
}

// A demo whose monitoring has started and whose first discovery has run to its end over the given
// ranges, less the never-scan list: the sample's three /16 ranges, with the sample's Never scan (the lab's
// /24), unless others are given, and other ranges with no never-scan list unless one is given. Its
// baseline is the snapshot of that discovery, as the real start keeps it.
export function liveOver(
  targetsText = SAMPLE_TARGETS_TEXT,
  neverScanText = targetsText === SAMPLE_TARGETS_TEXT ? SAMPLE_NEVER_SCAN : '',
): NetworkAgentState {
  const ready = filledSample(startSetup(initialState()))
  const configured = setNeverScanText(setTargetsText(ready, targetsText), neverScanText)
  const discovered = skipDiscovery(startDiscovery(configured))
  const golive = { ...MONITORING_STARTED.golive, baseline: discovered.discovery.snapshot }
  return { ...discovered, ...MONITORING_STARTED, golive }
}

// The state after the trigger: the scheduled discovery has found its 14 devices, and nobody has
// decided about any of them yet.
export const eventFound = (): NetworkAgentState => triggerScheduledDiscovery(liveOver())

// The Demo's "Connect the agent now" for a setup that may have no region yet: the region is picked first
// (US, when none is), since no machine joins before one is. Tests that only need the agent connected use
// this; the ones about the region itself use connectAgentNow.
export function connectInRegion(s: NetworkAgentState): NetworkAgentState {
  return connectAgentNow(s.install.region === null ? setInstallRegion(s, 'US') : s)
}

// A cluster with the id, name and ranges it is given and every other field at its default: no number
// (0, which withCluster gives it), no Never scan lines, the setup's credentials and none
// of its own, and no flow or syslog of its own. `more` lays other fields over it.
export function testCluster(
  id: string, name: string, targetsText: string, more: Partial<Cluster> = {},
): Cluster {
  return {
    id, name, seq: 0, targetsText, neverScanText: '', credentials: 'setup',
    ownCredentials: [], nextCredentialSeq: 1, flow: false, flowRate: '', syslog: false,
    syslogRate: '', ...more,
  }
}

// The state with the cluster added at the end of step 2's clusters. A cluster with no number takes the
// counter's next, as the screen gives one, and the counter moves past the number the cluster has
// either way, so the clusters of a test are numbered in the order they are added.
export function withCluster(s: NetworkAgentState, c: Cluster): NetworkAgentState {
  const seq = c.seq === 0 ? s.monitor.nextClusterSeq : c.seq
  const clusters = [...s.monitor.clusters, { ...c, seq }]
  const nextClusterSeq = Math.max(s.monitor.nextClusterSeq, seq + 1)
  return { ...s, monitor: { ...s.monitor, clusters, nextClusterSeq } }
}

// The state with step 2's cluster `id` changed: `change` is laid over what it has. A state with no
// cluster of that id is not one a test means to build, so it fails the test.
export function changeCluster(
  s: NetworkAgentState, id: string, change: Partial<Cluster>,
): NetworkAgentState {
  if (!s.monitor.clusters.some((c) => c.id === id)) throw new Error(`the demo has no cluster ${id}`)
  const clusters = s.monitor.clusters.map((c) => (c.id === id ? { ...c, ...change } : c))
  return { ...s, monitor: { ...s.monitor, clusters } }
}

// The same demo with `more` machines joined beside the ones it has, as the Demo's "Add a machine" joins
// them (joinMachine): each is 1 vCPU / 1 GB and is given its role as it joins.
export function withMachines(state: NetworkAgentState, more: number): NetworkAgentState {
  let grown = state
  for (let i = 0; i < more; i++) grown = joinMachine(grown)
  return grown
}

// A live demo (monitoring started, discovery done) with exactly `machines` machines joined, the
// first being the agent's own. No tick has run yet, so no container has started.
export function joined(live: NetworkAgentState, machines: number): NetworkAgentState {
  // A region is picked before any machine joins, so the demo has one: a save with machines and none
  // loads as US, and a state that is saved and loaded back would come back with it.
  const inRegion = setInstallRegion(live, 'US')
  return withMachines({ ...inRegion, machines: [{ ...FIRST_MACHINE, clusters: [] }] }, machines - 1)
}

// The demo with what step 2 said changed by `monitor`, and saved: the snapshot in force and, once
// monitoring has started, the baseline it started with hold the same listener answers and the same
// expected volumes, as if step 2 had said so before monitoring started. Outside step 2 the listeners
// run as the snapshot has them (listenersInForce) and the plan is sized by the volumes it has
// (expectedVolumes), so a draft of step 2 alone would change nothing there. The demo's first discovery
// is done, and monitoring may or may not have started: the baseline is only kept once it has. It also
// saves what step 2's button would refuse, a Yes with no volume that can be read, which only a save
// from before volumes were asked for leaves in force.
export function savedAs(
  demo: NetworkAgentState,
  monitor: Partial<MonitorState>,
): NetworkAgentState {
  const step2 = { ...demo.monitor, ...monitor }
  const { snapshot } = demo.discovery
  if (snapshot === null) throw new Error('a demo with a discovery done has a snapshot')
  const { flow, syslog, flowRate, syslogRate } = step2
  const kept = { ...snapshot, flow, syslog, flowRate, syslogRate }
  return {
    ...demo,
    monitor: step2,
    discovery: { ...demo.discovery, snapshot: kept },
    golive: demo.golive.started ? { ...demo.golive, baseline: kept } : demo.golive,
  }
}

// The presenter's sample, live, on `machines` machines and ticked until every machine's container is
// running. The roles are given out in order, so the first 12 machines poll SNMP, and three machines
// each take a block of the plan's devices. `monitor` changes what step 2 said, and it is saved.
export function running(machines = 3, monitor: Partial<MonitorState> = {}): NetworkAgentState {
  return settle(joined(savedAs(liveOver(), monitor), machines))
}

// The company's registry of the sample: the address the upgrade banner names and its images go to.
export const COMPANY_REGISTRY = {
  source: 'company' as const, address: 'artifactory.acme.com/netops-mirror',
}

// The live sample (running) on the company's registry, whose registry check has passed, as it has for
// a setup that ran its install step with that registry. Only an advanced setup has a company registry,
// so it is one. Tests of an upgrade that waits for the new version's image (releaseMissingVersion)
// start from it.
export function liveCompany(machines = 3): NetworkAgentState {
  const live = running(machines)
  const preflight = { ...live.install.preflight, registry: 'pass' as const }
  return {
    ...live, mode: 'advanced', install: { ...live.install, preflight, registry: { ...COMPANY_REGISTRY } },
  }
}

// The journey of the presenter's sample, built a change at a time as the screens build it. Until the
// press of Start monitoring the setup is a draft, so nothing is recorded and the history is worked out
// from the state.

// A demo in setup with the agent installed and the presenter's sample in step 2. The region is picked
// first, as a machine cannot join before it is.
export const sampleReady = (): NetworkAgentState => sampleReadyIn('simple')

// The same in the given mode, which is set before the fill, as the fill reads it (an advanced setup's
// keeps Acme's SNMPv3 user in the secret manager).
const sampleReadyIn = (mode: SetupMode): NetworkAgentState =>
  filledSample(connectAgentNow(setInstallRegion(setSetupMode(startSetup(initialState()), mode), 'US')))

// The sample with discovery run to the end and the drafts built, so a pull request can merge. The
// ticks that got it there gave the first machine its role, SNMP polling slot 0 (settleRoles).
export const discovered = (): NetworkAgentState =>
  settle(skipDiscovery(startDiscovery(sampleReady())))

// The state with the cluster saved as step 2's Save cluster saves it: named, with its ranges and the
// setup's credentials unless `more` says otherwise, and the number the counter gives it. A save that is
// refused fails the test, as a fixture that quietly has no cluster would pass for the wrong reason.
export function savedCluster(
  s: NetworkAgentState, name: string, targetsText: string, more: Partial<Cluster> = {},
): NetworkAgentState {
  const saved = saveCluster(s, { ...newClusterDraft(), name, targetsText, ...more })
  if (saved === s) throw new Error(`the demo could not save the cluster ${name}`)
  return saved
}

// The sample with two clusters, "West" (10.64.0.0/22) and "North" (10.64.4.0/22), both on the setup's
// credentials, discovered as `discovered` is: the clusters are saved first, then `before` is laid over
// the state, so what it sets is in force once discovery is done. West holds 868 monitored devices and
// North 852 once step 4's rules are in.
export function withClusters(before: Change = (s) => s): NetworkAgentState {
  const west = savedCluster(sampleReady(), 'West', '10.64.0.0/22')
  const clusters = savedCluster(west, 'North', '10.64.4.0/22')
  return settle(skipDiscovery(startDiscovery(before(clusters))))
}

// The sample with traps on, `monitor` laid over step 2, and one cluster, "Data center" (10.10.0.0/20 and
// 10.10.16.0/21, number 1, the setup's credentials), that keeps 4,000 flow records and 800 syslog
// messages a second on machines of its own: 2,280 devices, discovered. `cluster` is laid over the
// cluster as it is saved, for a test that gives Data center lists or credentials of its own.
export function withDataCenter(
  monitor: Partial<MonitorState> = {}, cluster: Partial<Cluster> = {},
): NetworkAgentState {
  const ready = sampleReady()
  const step2 = { ...ready, monitor: { ...ready.monitor, traps: true, ...monitor } }
  const saved = savedCluster(step2, 'Data center', '10.10.0.0/20\n10.10.16.0/21', {
    flow: true, flowRate: '4000', syslog: true, syslogRate: '800', ...cluster,
  })
  return settle(skipDiscovery(startDiscovery(saved)))
}

// The sample with West and North (withClusters), live: monitoring started with the first machine,
// which polls for the setup, and ticked until its container runs. No machine is named for West or
// North yet. A start that is refused fails the test, as a fixture that is quietly not live would pass
// for the wrong reason.
export function withClustersLive(before: Change = (s) => s): NetworkAgentState {
  const started = startRoles(withClusters(before))
  if (!started.golive.started) throw new Error('the demo with clusters could not start monitoring')
  return settle(started)
}

// The sample with Data center (withDataCenter), live: monitoring started with the first machine, which
// polls for the setup, and ticked until its container runs. Data center kept its flow and syslog from
// the start, so none of its devices' flow is carried (carriedClusters), and none of its own machines is
// in. A start that is refused fails the test, as withClustersLive's does.
export function withDataCenterLive(): NetworkAgentState {
  const started = startRoles(withDataCenter())
  if (!started.golive.started) throw new Error('the demo with Data center could not start monitoring')
  return settle(started)
}

// withDataCenter with Data center's machines joined after the first, as many as its plan needs, each
// named for it (`-e NR_CLUSTERS=data-center`): its k SNMP polling machines, then 3 for its flow and 1
// for its syslog, in that order. The first machine polls for the setup, and monitoring has not started.
export function dcJoined(
  monitor: Partial<MonitorState> = {}, cluster: Partial<Cluster> = {},
): NetworkAgentState {
  let s = withDataCenter(monitor, cluster)
  const [dc] = clusterPlans(s)
  for (let i = 0; i < dc.machines + dc.flowMachines + dc.syslogMachines; i++) {
    s = joinMachine(s, { clusters: [dc.cluster.id] })
  }
  return s
}

// The same state with no role given, as it is before the control plane settles the roles: for the
// tests of the logic that gives them, which need a machine that has none. The ticks give the first
// machine its role as soon as discovery is done, so a test that needs it bare takes the roles away.
export const withoutRoles = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, fleet: { ...s.fleet, roles: initialState().fleet.roles },
})

// The same state with its last machine as the failover machine, in place of the role it was given. A
// demo of a few machines has every one of them polling SNMP, because the plan needs more machines than
// that, so a test of a failure that a failover machine covers (failover.ts) makes one by hand. The
// roles stay as they are set: the first failover machine is never taken to fill a gap (settleRoles).
export function withFailoverMachine(s: NetworkAgentState): NetworkAgentState {
  const last = s.machines[s.machines.length - 1].name
  const without = (names: string[]): string[] => names.filter((name) => name !== last)
  const { snmp, ping, flow, syslog } = s.fleet.roles
  const roles = {
    snmp: without(snmp), ping: without(ping), flow: without(flow), syslog: without(syslog),
    failover: [last],
  }
  return { ...s, fleet: { ...s.fleet, roles } }
}

// The whole Acme fleet, started: the sample with every machine its plan needs joined, 23 of them,
// each given its role as it joined, then monitoring started and ticked until every container runs.
// -01 to -12 poll SNMP, -13 to -20 take flow, -21 and -22 syslog, and -23 is the failover machine.
export const startedFleet = (): NetworkAgentState =>
  settle(startRoles(settle(addEveryMachine(discovered()))))

// The whole fleet as the Overview of a live setup sees it: the 542 devices that answer only ping are
// all chosen to be monitored with ping only (spec §12 Ping), so the setup monitors 10,412 devices
// (startedFleet's 9,870 and the 542), and the plan asks for 24 machines, one of them Ping only: -01
// to -12 poll SNMP, -13 pings, -14 to -21 take flow, -22 and -23 syslog and -24 is the failover
// machine, the names one past startedFleet's. `traps` sets step 2's traps answer before discovery, so
// it stays in force once the saved answer is what says (trapsInForce). `failover: false` joins the 23
// machines that do work and no spare, as startedWithoutFailover does, so nobody takes over a machine
// that fails. `advanced` makes the setup advanced before the fill, so the fill keeps cred-2 in the
// secret manager (secretLive). `dcPoller` adds a third credential, cred-3, the SNMPv3 user dc-poller
// kept in New Relic, before discovery, so the data centers' devices find it accept it too. Built on
// each call, as a test goes on to change the state it gets.
export function live(
  options: { failover?: boolean; traps?: boolean; advanced?: boolean; dcPoller?: boolean } = {},
): NetworkAgentState {
  const { failover = true, traps = false, advanced = false, dcPoller = false } = options
  const filled = sampleReadyIn(advanced ? 'advanced' : 'simple')
  const ready = dcPoller ? withDcPoller(filled) : filled
  const step2 = traps ? { ...ready, monitor: { ...ready.monitor, traps: true } } : ready
  const found = settle(skipDiscovery(startDiscovery(step2)))
  const chosen = moveToPingOnly(found, pingRespondersFound(found).map(({ id }) => id))
  if (failover) return settle(startRoles(settle(addEveryMachine(chosen))))
  const { snmp, ping, flow, syslog } = roleNeeds(chosen)
  let joined = chosen
  for (let i = 1; i < snmp + ping + flow + syslog; i++) joined = joinMachine(joined)
  return settle(startRoles(settle(joined)))
}

// The state with the SNMPv3 user dc-poller added to step 2's list, as a customer adds one: the next
// credential's id, cred-3 after the sample's two, and the user typed in, kept in New Relic. The data
// centers' devices accept it as they accept nr-poller.
function withDcPoller(s: NetworkAgentState): NetworkAgentState {
  const id = `cred-${s.monitor.nextCredentialSeq}`
  return replaceCredential(addCredential(s, 'v3'), {
    id, version: 'v3', user: 'dc-poller', authProtocol: 'SHA-256', authPassphrase: 'Dc-auth-2026',
    privProtocol: 'AES-256', privPassphrase: 'Dc-priv-2026',
  })
}

// live() in an advanced setup, whose fill keeps cred-2 in AWS Secrets Manager under snmp/acme-retail-v3.
// The secret holds the sample's user, so each device answers to the credential it answers to in live().
// No machine is on either machine list (fleet.commandRerun, fleet.secretUnreadable). `dcPoller` adds the
// SNMPv3 user dc-poller as cred-3 before discovery, which the data centers' devices accept as well.
export const secretLive = (options: { dcPoller?: boolean } = {}): NetworkAgentState =>
  live({ advanced: true, ...options })

// Data center's setup, live: dcJoined (Data center keeping flow 4,000 and syslog 800, its machines
// in) with every machine the setup's plan then needs joined, the failover machine included (the Demo's
// "Add every machine the plan needs"), monitoring started and ticked until every container runs. The
// cluster's own machines are the first after the setup's first: its SNMP polling machines, then 3 for
// flow and 1 for syslog (dcFlow). Built on each call, as a test goes on to change the state it gets.
export function dcLive(): NetworkAgentState {
  return settle(startRoles(settle(addEveryMachine(dcJoined()))))
}

// The names of Data center's flow machines in slot order, the holders of `clusterAddresses(s,
// 'data-center').flow`: the machines that stand at its flow addresses now.
export function dcFlow(s: NetworkAgentState): string[] {
  return clusterAddresses(s, 'data-center').flow.flatMap(({ holder }) => holder === null ? [] : [holder])
}

// Data center's setup as dcLive has it, but with only part of its own machines joined: its k SNMP
// polling machines and 2 of its 3 flow machines, none for its syslog (06's P5 joining order gives the
// cluster's machines their roles in that order, SNMP polling then flow then syslog). The setup's own
// machines then join up to what its plan needs, the failover machine included, and monitoring starts
// and settles. Data center's flow is at 100% of what its 2 machines take and its syslog has none.
export function dcPartlyLive(): NetworkAgentState {
  let s = withDataCenter()
  const [dc] = clusterPlans(s)
  for (let i = 0; i < dc.machines + 2; i++) s = joinMachine(s, { clusters: [dc.cluster.id] })
  const setupNeeds = Object.values(roleNeeds(s)).reduce((sum, n) => sum + n, 0)
  const setupJoined = s.machines.filter(({ clusters }) => clusters.length === 0).length
  for (let i = setupJoined; i < setupNeeds; i++) s = joinMachine(s)
  return settle(startRoles(settle(s)))
}

// The sample with two small clusters, "Stores north" (10.64.60.0/25) and "Stores south"
// (10.64.60.128/25), 232 devices together, which one machine takes with room to spare, discovery run
// to the end. Monitoring has not started.
export function smallClusters(): NetworkAgentState {
  const north = savedCluster(sampleReady(), 'Stores north', '10.64.60.0/25')
  return settle(skipDiscovery(startDiscovery(savedCluster(north, 'Stores south', '10.64.60.128/25'))))
}

// The same state with `count` of its monitored devices moved to ping only, so the plan asks for Ping
// only machines after the SNMP ones. The 58 PDUs go first and the other devices after them.
export function withPingOnly(s: NetworkAgentState, count: number): NetworkAgentState {
  const loads = monitoredLoads(s)
  const pdus = loads.filter(({ device }) => device.category === 'pdu')
  const rest = loads.filter(({ device }) => device.category !== 'pdu')
  const pingOnly = [...pdus, ...rest].slice(0, count).map(({ device }) => device.id)
  return { ...s, review: { ...s.review, pingOnly } }
}

// The whole fleet with 58 devices ping only, started: 24 machines, -01 to -12 poll SNMP, -13 pings,
// -14 to -21 take flow, -22 and -23 syslog and -24 is the failover machine. Built on first use and
// shared, as no test changes a state in place.
let pinging: NetworkAgentState | undefined
export function startedPingingFleet(): NetworkAgentState {
  if (pinging === undefined) {
    pinging = settle(startRoles(settle(addEveryMachine(withPingOnly(discovered(), 58)))))
  }
  return pinging
}

// The plan's 22 machines and no failover machine, joined one by one and started: every machine the plan
// needs and no spare, so nobody takes over a machine that fails and nobody stands in for one that
// upgrades. Built on first use and shared, as no test changes a state in place.
let bare: NetworkAgentState | undefined
export function startedWithoutFailover(): NetworkAgentState {
  if (bare === undefined) bare = settle(startRoles(fleetOf(22)))
  return bare
}

// A profile as the editor's save gives it. The counts are worked out when it is saved.
export const customizedOf = (metrics: number, customMetrics: number): CustomizedProfile => ({
  selection: {
    version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics,
  customMetrics,
})

// The sample journey up to the press of Start monitoring: installed, step 2, discovery, the two
// rules that filledSample builds, a Polycom rule, the Ruckus ICX switches customized and the Ruckus
// 8200's pull request merged.
export function readyToStart(): NetworkAgentState {
  const ruled = addExclusionRule(discovered(), 'mac-vendor', 'Polycom')
  const customized = saveCustomizedProfile(ruled, 'ruckus-icx', customizedOf(113, 3))
  return mergeDraftPr(customized, 'ruckus-icx-8200-48pf')
}

// The state with the two rules that filledSample builds taken away, as a customer would take them
// away. The rule counter stays past them, so a rule added next is rule-3. It is for the tests that
// need a customer who has made no rule, and every device found monitored, such as the ones that word
// "1 exclusion rule".
export function withoutRules(s: NetworkAgentState): NetworkAgentState {
  return SAMPLE_EXCLUSION_RULES.reduce((now, { id }) => removeExclusionRule(now, id), s)
}

// The sample's second setup, the Lab: live over its two ranges (LAB_TARGETS_TEXT) with no rule, so it
// monitors the 64 lab devices Production never scans and, like Production, HQ01's 4 core switches: 68
// devices. It is the second setup of an account, added after Production.
export const labLive = (): NetworkAgentState => ({
  ...withoutRules(liveOver(LAB_TARGETS_TEXT)), id: 'setup-2', name: 'Acme Retail – Lab',
})

// An account of these setups, in this order, with nothing else in it. The first is the picked one.
export const accountOf = (...setups: NetworkAgentState[]): NetworkAgentAccount => ({
  setups, pickedId: setups[0].id, nextSetupSeq: setups.length + 1, localProfiles: {},
})

// The state with every profile polling every `seconds`: the SNMP default moved to it. A device polls at
// the interval of its profile, which is the default unless the profile has an override of its own, so
// in a state with no overrides this is every device polling every `seconds`. That is what the tests of
// the plan and the screens that follow it need to make the load of the devices twice as big or half as
// big.
export function pollEvery(s: NetworkAgentState, seconds: SnmpSeconds): NetworkAgentState {
  return setDefault(s, 'snmp', { on: true, seconds })
}

// The profiles that no device outside a range uses: in the data center's 10.10.0.0/20 the Juniper
// SRX, Arista 7050X and 7280R, Juniper QFX and Server Technology PRO2 ones (1,310 of its 1,420
// devices), and in the HQ's 10.10.24.0/22 the Cisco ISR 4000, Eaton 9PX and Cisco IP Phone 8800 ones
// (466 of the 640 it monitors).
export const DATA_CENTER_ONLY = [
  'juniper-srx', 'arista-7050', 'arista-7280', 'juniper-qfx', 'servertech-pro2',
]
export const HQ_ONLY = ['cisco-isr-4000', 'eaton-9px', 'cisco-ip-phone-8800']

// What the history says of the two exclusion rules that filledSample builds once the discovery has
// run, in the order of the list: a version each, named for the devices it removes (the printers and
// the cameras).
export const SAMPLE_RULE_VERSIONS = [
  'Excluded printers with hostnames containing printer',
  'Excluded cameras by MAC vendor Axis Communications',
]

// The 14 devices of the scheduled discovery.
export const ALL_DEVICES = [...DC_IDS, ...HQ_IDS, ...LINKWAVE_IDS]

// The sample journey with every kind of version in it, as the store records it from go live: the
// install, step 2, the discovery, the two rules that filledSample builds, a Polycom rule, a
// customized profile, the pull requests of the three models the discovery finds, the start, two more
// machines (each press of Add a machine is recorded, so each is a version), the 14 devices of a
// scheduled discovery added and the upgrade done. That is 15 versions, all dated: the newest is
// "Upgraded to 2.4.1", saved 2 days ago, and the oldest 16 days ago.
export function fullJourney(): NetworkAgentState {
  const merged = mergeDraftPr(mergeDraftPr(readyToStart(), 'northlink-lte-200'), 'voltrix-pdu-24')
  return recorded(
    merged, startRoles, joinMachine, joinMachine, triggerScheduledDiscovery,
    (s) => addScheduled(s, ALL_DEVICES), (s) => settle(upgradeAll(offerUpgrade(s))),
  )
}

// The same demo with the new version on offer and `name` upgrading, from no ticks: the one machine
// that hands its work to the failover machine or pauses it for a while. The rest of the upgrade part
// stays as it was. It is set by hand, and not by the Demo's offer and "Upgrade all" (upgrade.ts), which
// need monitoring to have started, so this works on a demo that has not started too, and for a name
// that no machine has.
export function upgrading(s: NetworkAgentState, name: string): NetworkAgentState {
  return { ...s, upgrade: { ...s.upgrade, offered: true, current: name, ticks: 0 } }
}

// Step 6's orchestration, on the presenter's sample with discovery done: its plan asks for 23
// machines (12 SNMP polling, 8 flow, 2 syslog and 1 failover), named after the first one in the
// order they join. The tests of the roles, the containers, the joining, the diagrams, the sizing and
// the ticker build their states with these.

// The name of the nth machine to join the first setup, counting from 1: `nyc-netagent-05`.
export const nameOf = (n: number): string => `nyc-netagent-${String(n).padStart(2, '0')}`

// The machine that joined last. (The project builds against ES2020, which has no `Array.at`.)
export const lastMachine = (s: NetworkAgentState): Machine => s.machines[s.machines.length - 1]

// The names of machines `from` to `to`, as a role lists them.
export const named = (from: number, to: number = from): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => nameOf(from + i))

// The roles of the 23 machines the plan asks for: -01 to -12 SNMP polling, -13 to -20 flow, -21 and
// -22 syslog and -23 failover.
export const ACME_ROLES: FleetState['roles'] = {
  snmp: named(1, 12), ping: [], flow: named(13, 20), syslog: named(21, 22), failover: named(23),
}

// The state with machine `n` set to a status, for one that goes offline and comes back.
export const withStatus = (
  s: NetworkAgentState, n: number, status: Machine['status'],
): NetworkAgentState => ({
  ...s, machines: s.machines.map((m) => (m.name === nameOf(n) ? { ...m, status } : m)),
})

// The Demo's "Raise flow volume" on, set by hand: 15,000 records a second, more than the eight flow
// machines of the plan take.
export const raised = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, fleet: { ...s.fleet, flowRaised: true },
})

// The sample with its first `count` machines joined, each given its role as it joined (joinMachine),
// so machine `n` has the role ACME_ROLES lists it in. The first is the agent's own, which the ticks
// of the discovery gave its role. Monitoring has not started: `joined` above grows a demo that is live
// already.
export function fleetOf(count: number): NetworkAgentState {
  let s = discovered()
  for (let i = 1; i < count; i++) s = joinMachine(s)
  return s
}
