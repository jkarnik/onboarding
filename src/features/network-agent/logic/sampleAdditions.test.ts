import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import {
  DATA_CENTER_NEVER_SCAN, POLLED_OUTSIDE_IDS, SAMPLE_CLUSTERS, SAMPLE_NEVER_SCAN,
} from '../data/sampleData'
import type { NetworkAgentAccount, NetworkAgentState, SetupMode } from '../types'
import { clusterGroups, clusterPlans } from './clusterPlan'
import { startRoles } from './containers'
import { answeredTo } from './deviceCredentials'
import { answersPing } from './deviceStatus'
import { foundDevices, pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { excludeLineCounts, excludeRows } from './excludeRows'
import { addSampleExclusionRules, excludeCounts, moveToPingOnly, rulePreviews } from './exclusions'
import { buildInventory } from './inventory'
import { addEveryMachine, joinMachine } from './joining'
import { COLLECTOR_LIMIT } from './load'
import { fillSampleMonitor } from './monitor'
import { addresses, clusterAddresses } from './routing'
import { completeStep, setSetupMode, startSetup } from './setup'
import { pickedSetup, setupView, startNewSetup } from './setups'
import { alsoMonitoredBy, OUTSIDE_AGENT, sharedDeviceRows } from './sharedDevices'
import {
  FLOW_PER_MACHINE, SYSLOG_PER_MACHINE, provisionRows, roleNeeds, totalNeeded,
} from './sizing'
import { agentIntegrations, monitoredDevices } from './summary'
import { inTargets, ipToNumber, parseTargets } from './targets'
import {
  accountOf, connectInRegion, idsOf, settle, testCluster, withCluster, withPingOnly,
} from './testStates'
import { clusterTrapAddress, trapAddress } from './trapAddresses'

// The sample's numbers with the additions of phases 1 to 16, read from the real fill: the Demo's
// "Fill in Acme Retail's ranges and credentials" and its "Add Acme Retail's exclusion rules", in a
// simple and in an advanced setup, and the Lab beside a simple Production. The fixtures that hold the
// older sample (filledSample, startedFleet) are not used here, since they keep the sample as it was.
// The states build in seconds, so each is built once and shared (no test changes one in place) and
// every test has room to build the first one that needs it.
const SLOW = 60_000

type Mode = SetupMode

// A builder for each mode that runs once for the mode and keeps what it built.
function byMode(build: (mode: Mode) => NetworkAgentState): (mode: Mode) => NetworkAgentState {
  const kept = new Map<Mode, NetworkAgentState>()
  return (mode) => {
    let state = kept.get(mode)
    if (state === undefined) {
      state = build(mode)
      kept.set(mode, state)
    }
    return state
  }
}

// What the presenter does from Reset: step 1's mode, the agent connected in the US, Fill in, and
// Skip discovery, which runs the discovery to its end. The fill alone: step 4's rules are not in. The
// setup is still at step 1, since nothing has finished a step.
const discovered = byMode((mode) =>
  settle(skipDiscovery(startDiscovery(fillSampleMonitor(
    connectInRegion(setSetupMode(startSetup(initialState()), mode)),
  )))),
)

// Steps 1 to 3 finished, so step 4 can be opened (the Demo's rules do nothing before, Ruling P7).
const atStep4 = byMode((mode) =>
  (['install', 'monitor', 'discover'] as const).reduce(completeStep, discovered(mode)),
)

// Then the Demo's "Add Acme Retail's exclusion rules".
const ruled = byMode((mode) => addSampleExclusionRules(atStep4(mode)))

// Then every machine the plan needs, joined, and monitoring started.
const fleet = byMode((mode) => settle(startRoles(settle(addEveryMachine(ruled(mode))))))

// ---- Simple ----

test('simple: the fill alone never scans the lab (64), so it finds 10,156 devices and monitors the 10,150 it can identify', () => {
  const s = discovered('simple')

  expect(s.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  expect(s.review.rules).toEqual([])
  expect(excludeCounts(s)).toEqual({ found: 10156, monitored: 10150, excluded: 6 })
  expect(foundDevices(s)).toHaveLength(10156)
  expect(monitoredDevices(s)).toBe(10150)
  // The 64 are in the inventory, in 10.10.30.0/24, and none of them is found.
  const lab = buildInventory().filter(({ ip }) => ip.startsWith('10.10.30.'))
  expect(lab).toHaveLength(64)
  const found = new Set(idsOf(foundDevices(s)))
  expect(lab.filter(({ id }) => found.has(id))).toEqual([])
}, SLOW)

test("simple: Add Acme Retail's exclusion rules waits for step 4, then takes the printers (38) and Axis (242)", () => {
  // Step 3 is the last the customer can open before step 4: the control does nothing there.
  const atStep3 = completeStep(completeStep(discovered('simple'), 'install'), 'monitor')
  expect(atStep3.currentStep).toBe('discover')
  expect(addSampleExclusionRules(atStep3)).toBe(atStep3)

  const s = ruled('simple')
  expect(s.currentStep).toBe('exclude')
  expect(rulePreviews(s).map(({ rule, removes }) => [rule.value, removes])).toEqual([
    ['printer', 38], ['Axis Communications', 242],
  ])
  expect(excludeCounts(s)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
  expect(monitoredDevices(s)).toBe(9870)
}, SLOW)

// The machines' names, from the first to the nth: nyc-netagent-01, -02, and so on.
const machineNames = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `nyc-netagent-${String(from + i).padStart(2, '0')}`)

// The addresses of a list, as the customer copies them, with the machine that holds each.
const held = (list: ReadonlyArray<{ address: string; holder: string | null }>) =>
  list.map(({ address, holder }) => [address, holder])

test('simple: 23 machines, 12 poll SNMP, 8 take flow, 2 syslog and 1 is the failover machine', () => {
  const s = fleet('simple')

  expect(roleNeeds(s)).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 2, failover: 1 })
  expect(totalNeeded(s)).toBe(23)
  expect(s.machines.map(({ name }) => name)).toEqual(machineNames(1, 23))
  expect(s.fleet.roles).toEqual({
    snmp: machineNames(1, 12), ping: [], flow: machineNames(13, 20),
    syslog: machineNames(21, 22), failover: machineNames(23, 23),
  })
  // Each flow and syslog machine receives on an address of its own: flow -13 to -20 at .31 to .38
  // and syslog -21 and -22 at .41 and .42, and the traps at .23, on the first SNMP polling machine.
  const { flow, syslog } = addresses(s)
  expect(held(flow)).toEqual(machineNames(13, 20).map((name, i) => [`10.20.0.${31 + i} UDP 9995`, name]))
  expect(held(syslog)).toEqual([['10.20.0.41 UDP 514', 'nyc-netagent-21'], ['10.20.0.42 UDP 514', 'nyc-netagent-22']])
  expect(trapAddress(s)).toMatchObject({ address: '10.20.0.23 UDP 162', holder: 'nyc-netagent-01', live: true })
  expect(provisionRows(s).map(({ label, load, machines }) => [label, load, machines])).toEqual([
    ['SNMP polling', '9,870 devices', '12'],
    ['Flow', '12,000 records a second', '8'],
    ['Syslog', '3,000 messages a second', '2'],
    ['Failover', 'stands in for any machine', '1'],
  ])
}, SLOW)

test('simple: monitoring the 542 devices that answer only ping and moving 58 PDUs to ping only gives 10,412 and 24 machines', () => {
  const s = ruled('simple')
  const answerOnlyPing = pingRespondersFound(s).map(({ id }) => id)
  expect(answerOnlyPing).toHaveLength(542)
  const pinged = moveToPingOnly(withPingOnly(s, 58), answerOnlyPing)

  // Step 4 still counts the 9,870 that answer SNMP, and the Ping only row has 600: the 542 and the
  // 58, which come off SNMP polling (9,870 less 58). Monitored is the 9,870 and the 542 together.
  expect(excludeCounts(pinged)).toEqual({ found: 10156, monitored: 9870, excluded: 286 })
  expect(monitoredDevices(pinged)).toBe(10412)
  expect(excludeLineCounts(pinged)).toMatchObject({ monitored: 10412, excluded: 286, pingOnly: 600 })
  const rows = provisionRows(pinged).map(({ role, load, machines }) => [role, load, machines])
  expect(rows).toEqual([
    ['snmp', '9,812 devices', '12'],
    ['ping', '600 devices', '1'],
    ['flow', '12,000 records a second', '8'],
    ['syslog', '3,000 messages a second', '2'],
    ['failover', 'stands in for any machine', '1'],
  ])
  expect(roleNeeds(pinged)).toEqual({ snmp: 12, ping: 1, flow: 8, syslog: 2, failover: 1 })
  expect(totalNeeded(pinged)).toBe(24)
}, SLOW)

// ---- Advanced ----

const DATA_CENTER = SAMPLE_CLUSTERS[0]
// The devices of the whole inventory (10,214 SNMP devices) that sit in a list of ranges, as a scan of
// those ranges reaches them, and so the devices the sample's lists name.
const inventoryIn = (text: string) => {
  const { entries } = parseTargets(text)
  return buildInventory().filter(({ ip }) => {
    const address = ipToNumber(ip)
    return address !== null && inTargets(entries, address)
  })
}
// Data center's 82 devices that no monitoring reaches, all on its Never scan list: the 50 UPS units
// (10.10.8.61 to 10.10.8.110) and the 32 PDUs of 10.10.19.0/27.
const [DC_UPS_LINE, DC_PDU_LINE] = DATA_CENTER_NEVER_SCAN.split('\n')
const NEVER_SCANNED = (): ReturnType<typeof inventoryIn> => inventoryIn(DATA_CENTER_NEVER_SCAN)

test("advanced: Data center's Never scan keeps its 50 UPS units and 32 PDUs from discovery, which finds 10,074 devices", () => {
  const s = discovered('advanced')
  const neverScanned = NEVER_SCANNED()

  expect(inventoryIn(DC_UPS_LINE).map(({ hostname }) => hostname)).toEqual(
    Array.from({ length: 50 }, (_, i) => `TX-DAL-DC01-UPS${i + 1}`),
  )
  expect(inventoryIn(DC_PDU_LINE).map(({ hostname }) => hostname)).toEqual(
    Array.from({ length: 32 }, (_, i) => `NJ-SEC-DC02-PDU${278 + i}`),
  )
  expect(neverScanned).toHaveLength(82)
  expect(inventoryIn(DATA_CENTER.targetsText)).toHaveLength(2280)
  // The lab's 64 are never scanned either (the setup's Never scan), so 10,214 less 64 and 82, and the 6
  // devices discovery cannot identify, which sit outside every Never scan list.
  expect(foundDevices(s)).toHaveLength(10074)
  const found = new Set(idsOf(foundDevices(s)))
  expect(neverScanned.filter(({ id }) => found.has(id))).toEqual([])
  expect(inventoryIn(SAMPLE_NEVER_SCAN).filter(({ id }) => found.has(id))).toEqual([])
  // Nothing found is excluded before step 4's rules, but the 6 that cannot be identified.
  expect(excludeCounts(s)).toEqual({ found: 10074, monitored: 10068, excluded: 6 })
}, SLOW)

test('advanced: 280 excluded by the two rules, and 9,788 monitored', () => {
  const s = ruled('advanced')

  expect(excludeCounts(s)).toEqual({ found: 10074, monitored: 9788, excluded: 286 })
  expect(monitoredDevices(s)).toBe(9788)
  expect(rulePreviews(s).map(({ rule, removes }) => [rule.value, removes])).toEqual([
    ['printer', 38], ['Axis Communications', 242],
  ])
  // The 82 devices Data center never scans are not found, so step 4 has no row for them.
  const neverScanned = new Set(NEVER_SCANNED().map(({ ip }) => ip))
  expect(excludeRows(s, '', 'all').filter(({ ip }) => neverScanned.has(ip))).toEqual([])
}, SLOW)

test('advanced: Data center 2,198 of its 2,280, Stores 6,718, Stores north 116, Stores south 116 and 640 in no cluster', () => {
  const s = ruled('advanced')

  // 2,280 in Data center's ranges, less the 82 never scanned (the 50 UPS units and the 32 PDUs); the two
  // small stores are 232 between them, split evenly.
  expect(clusterPlans(s).map(({ cluster, devices, load }) => [cluster.id, devices, load])).toEqual([
    ['data-center', 2198, 2198], ['stores', 6718, 6718], ['stores-north', 116, 116], ['stores-south', 116, 116],
  ])
  const own = clusterPlans(s).reduce((sum, { devices }) => sum + devices, 0)
  expect(own).toBe(9148)
  expect(monitoredDevices(s) - own).toBe(640)
}, SLOW)

test('advanced: the plan is 26 machines, each cluster with at least what its devices and volume need', () => {
  const s = ruled('advanced')

  expect(provisionRows(s).map(({ label, load, machines }) => [label, load, machines])).toEqual([
    ['SNMP polling · Data center', '2,198 devices', '3'],
    ['SNMP polling · Stores', '6,718 devices', '8'],
    ['SNMP polling · Stores north', '116 devices', '1'],
    ['SNMP polling · Stores south', '116 devices', '1'],
    ['SNMP polling · Devices in no cluster', '640 devices', '1'],
    ['Flow · Data center', '4,000 records a second', '3'],
    ['Flow · Other devices', '8,000 records a second', '5'],
    ['Syslog · Data center', '800 messages a second', '1'],
    ['Syslog · Other devices', '2,200 messages a second', '2'],
    ['Failover', 'stands in for any machine', '1'],
  ])
  expect(totalNeeded(s)).toBe(26)
  const polling = provisionRows(s).filter(({ role }) => role === 'snmp')
  expect(polling.reduce((sum, { machines }) => sum + Number(machines), 0)).toBe(14)
  // The setup's own machines: 1 for the 640, 5 for flow, 2 for syslog and the failover machine.
  expect(roleNeeds(s)).toEqual({ snmp: 1, ping: 0, flow: 5, syslog: 2, failover: 1 })
  for (const plan of clusterPlans(s)) {
    expect(plan.machines).toBeGreaterThanOrEqual(Math.ceil(plan.load / COLLECTOR_LIMIT))
  }
  const [dataCenter] = clusterPlans(s)
  expect(dataCenter.flowMachines).toBeGreaterThanOrEqual(Math.ceil(4000 / FLOW_PER_MACHINE))
  expect(dataCenter.syslogMachines).toBeGreaterThanOrEqual(Math.ceil(800 / SYSLOG_PER_MACHINE))
}, SLOW)

// The addresses of a list as the customer copies them, once a machine holds and runs each.
const connected = (list: ReadonlyArray<{ address: string; holder: string | null; live: boolean }>) => {
  expect(list.every(({ holder, live: up }) => holder !== null && up)).toBe(true)
  return list.map(({ address }) => address)
}

test("advanced: the machines connect the setup's addresses and Data center's own", () => {
  const s = fleet('advanced')

  expect(s.machines).toHaveLength(26)
  // 14 poll SNMP, 8 take flow (5 for the setup, 3 for Data center), 3 syslog (2 and 1) and 1 is the failover machine.
  const { snmp, ping, flow, syslog, failover } = s.fleet.roles
  expect([snmp.length, ping.length, flow.length, syslog.length, failover.length]).toEqual([14, 0, 8, 3, 1])
  expect(connected(addresses(s).flow)).toEqual([31, 32, 33, 34, 35].map((h) => `10.20.0.${h} UDP 9995`))
  expect(connected(addresses(s).syslog)).toEqual(['10.20.0.41 UDP 514', '10.20.0.42 UDP 514'])
  expect(trapAddress(s)).toMatchObject({ address: '10.20.0.23 UDP 162', live: true })
  // Data center's flow on 3 machines of its own and its syslog on 1, in its own range (seq 1).
  expect(connected(clusterAddresses(s, 'data-center').flow)).toEqual(
    [31, 32, 33].map((h) => `10.30.1.${h} UDP 9995`),
  )
  expect(connected(clusterAddresses(s, 'data-center').syslog)).toEqual(['10.30.1.41 UDP 514'])
  // No other cluster keeps flow or syslog, so none has an address of that kind.
  for (const id of ['stores', 'stores-north', 'stores-south']) {
    expect(clusterAddresses(s, id)).toEqual({ flow: [], syslog: [] })
  }
  // Each machine named for a cluster does only its work: Data center's 7 (3 SNMP polling, 3 flow, 1
  // syslog), Stores' 8, and 1 each for Stores north and south.
  const named = (id: string) => s.machines.filter(({ clusters }) => clusters.includes(id)).length
  expect(['data-center', 'stores', 'stores-north', 'stores-south'].map(named)).toEqual([7, 8, 1, 1])
}, SLOW)

test("advanced: Data center's trap address is held once its first SNMP polling machine connects", () => {
  const before = ruled('advanced')
  expect(clusterTrapAddress(before, 'data-center')).toMatchObject({
    address: '10.30.1.23 UDP 162', holder: null, live: false,
  })

  const joined = joinMachine(before, { clusters: ['data-center'] })
  const machine = joined.machines[joined.machines.length - 1].name
  expect(clusterTrapAddress(joined, 'data-center')).toMatchObject({
    address: '10.30.1.23 UDP 162', holder: machine, live: true,
  })
  // The setup's own is the first machine's, from the start of monitoring.
  expect(trapAddress(joined)).toMatchObject({ address: '10.20.0.23 UDP 162', holder: 'nyc-netagent-01' })
}, SLOW)

// The advanced sample with one machine joined for Stores north and Stores south together, as the Demo's
// "Connect a cluster's machine" joins it for "Stores north + Stores south", and every other machine of
// the plan joined for its own owner. Monitoring has started.
const withSharedStores = (): NetworkAgentState => {
  let s = ruled('advanced')
  for (const { cluster, machines, flowMachines, syslogMachines } of clusterPlans(s)) {
    if (cluster.id === 'stores-north') continue
    const ids = cluster.id === 'stores-south' ? ['stores-north', 'stores-south'] : [cluster.id]
    const count = cluster.id === 'stores-south' ? 1 : machines + flowMachines + syslogMachines
    for (let i = 0; i < count; i++) s = joinMachine(s, { clusters: ids })
  }
  const needs = Object.values(roleNeeds(s)).reduce((sum, n) => sum + n, 0)
  const joinedForSetup = s.machines.filter(({ clusters }) => clusters.length === 0).length
  for (let i = joinedForSetup; i < needs; i++) s = joinMachine(s)
  return settle(startRoles(settle(s)))
}

test('advanced: one machine for Stores north and Stores south together leaves the plan at 26 machines', () => {
  const s = withSharedStores()

  // 1 machine joined for both, so 25 are connected, and the plan counts one for each cluster.
  expect(s.machines).toHaveLength(25)
  expect(totalNeeded(s)).toBe(26)
  const shared = s.machines.filter(({ clusters }) => clusters.length === 2)
  expect(shared.map(({ clusters }) => clusters)).toEqual([['stores-north', 'stores-south']])
  expect(s.fleet.roles.snmp.filter((name) => name === shared[0].name)).toHaveLength(1)
  const groups = clusterGroups(s).filter(({ clusterIds }) => clusterIds.length > 1)
  expect(groups.map(({ label, devices, needs, machines }) => [label, devices, needs, machines.length])).toEqual([
    ['Stores north + Stores south', 232, 2, 1],
  ])
  const snmpRows = provisionRows(s).filter(({ role }) => role === 'snmp')
  expect(snmpRows.map(({ label, load, machines }) => [label, load, machines])).toEqual([
    ['SNMP polling · Data center', '2,198 devices', '3'],
    ['SNMP polling · Stores', '6,718 devices', '8'],
    ['SNMP polling · Stores north + Stores south', '232 devices', '1, shared'],
    ['SNMP polling · Devices in no cluster', '640 devices', '1'],
  ])
}, SLOW)

test("advanced: every device answers to its cluster's own list where it has one", () => {
  const s = ruled('advanced')
  const devices = new Map(foundDevices(s).map((device) => [device.id, device]))
  const tally: Record<string, number> = {}
  for (const row of excludeRows(s, '', 'monitored')) {
    const device = devices.get(row.id)
    if (device === undefined) continue
    const answered = answeredTo(device, s)
    const to = answered === null ? 'nothing' : answered.cluster?.name ?? "the setup's list"
    const key = `${row.cluster ?? 'no cluster'} answers to ${to}`
    tally[key] = (tally[key] ?? 0) + 1
  }

  // Data center and Stores have lists of their own; the two small stores use the setup's.
  expect(tally).toEqual({
    'Data center answers to Data center': 2198,
    'Stores answers to Stores': 6718,
    "Stores north answers to the setup's list": 116,
    "Stores south answers to the setup's list": 116,
    "no cluster answers to the setup's list": 640,
  })
}, SLOW)

// The Lab's four shared core switches, NY-NYC-HQ01-SW1 to SW4.
const SWITCHES = ['dev-9', 'dev-10', 'dev-11', 'dev-12']

test("advanced: none of Data center's 82 is a shared switch or a device polled from outside", () => {
  const s = ruled('advanced')
  const eightyTwo = NEVER_SCANNED()
  expect(eightyTwo).toHaveLength(82)
  const ids = new Set(idsOf(eightyTwo))
  expect([...SWITCHES, ...POLLED_OUTSIDE_IDS].filter((id) => ids.has(id))).toEqual([])

  // DC02's two routers sit inside Data center's ranges and stay monitored, with their warning.
  const also = alsoMonitoredBy(accountOf(s), s.id)
  const shared = excludeRows(s, '', 'shared', also)
  expect(shared.map(({ id, cluster, status, statusText }) => [id, cluster, status, statusText])).toEqual(
    POLLED_OUTSIDE_IDS.map((id) => [id, 'Data center', 'monitored', `Also monitored by ${OUTSIDE_AGENT}`]),
  )
}, SLOW)

test('advanced: the fill replaces the clusters the setup already had with the four, and the counter stays past them', () => {
  const advanced = setSetupMode(startSetup(initialState()), 'advanced')
  const own = withCluster(withCluster(advanced, testCluster('west', 'West', '10.64.0.0/22')),
    testCluster('east', 'East', '10.64.4.0/22'))
  expect(own.monitor.clusters.map(({ id }) => id)).toEqual(['west', 'east'])
  expect(own.monitor.nextClusterSeq).toBe(3)

  // Neither of the setup's two is left, and the counter is past the sample's four.
  const filled = fillSampleMonitor(own)
  expect(filled.monitor.clusters).toEqual(SAMPLE_CLUSTERS)
  expect(filled.monitor.nextClusterSeq).toBe(5)
  expect(fillSampleMonitor(filled)).toBe(filled)

  // A counter already past them stays where it is: it never moves back.
  const counted = { ...own, monitor: { ...own.monitor, nextClusterSeq: 9 } }
  expect(fillSampleMonitor(counted).monitor.nextClusterSeq).toBe(9)
})

// ---- Both ----

const MODES: Mode[] = ['simple', 'advanced']

test.each(MODES)("%s: TX-DAL-DC01-FW1 and -FW2 don't answer ping and are the only devices monitored that way", (mode) => {
  const s = ruled(mode)
  // The 30 firewalls of data center 1: the other 28 answer ping, as every other device does.
  const firewalls = foundDevices(s).filter(({ hostname }) => hostname.startsWith('TX-DAL-DC01-FW'))

  expect(firewalls).toHaveLength(30)
  expect(firewalls.filter((device) => !answersPing(device, s)).map(({ hostname }) => hostname)).toEqual([
    'TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2',
  ])
  const silent = excludeRows(s, '', 'monitored').filter(({ kind, answersPing: pings }) => kind === 'snmp' && !pings)
  expect(silent.map(({ hostname, status }) => [hostname, status])).toEqual([
    ['TX-DAL-DC01-FW1', 'monitored'], ['TX-DAL-DC01-FW2', 'monitored'],
  ])
}, SLOW)

test.each(MODES)('%s: the setup\'s trap address is 10.20.0.23 UDP 162, and the first machine holds it once it connects', (mode) => {
  // Traps are always received; the address is the setup's from the fill, with no machine to hold it.
  const filled = fillSampleMonitor(setSetupMode(startSetup(initialState()), mode))
  expect(trapAddress(filled)).toMatchObject({ address: '10.20.0.23 UDP 162', holder: null, live: false })

  expect(trapAddress(fleet(mode))).toMatchObject({
    address: '10.20.0.23 UDP 162', holder: 'nyc-netagent-01', live: true,
  })
}, SLOW)

test.each(MODES)('%s: the 2 devices polled from outside show "Also monitored by an agent outside your setups" in step 4 and on the Overview from the start', (mode) => {
  const outside = POLLED_OUTSIDE_IDS.map((id) => [id, OUTSIDE_AGENT])
  // From the start (the fill, discovery run to its end, no step finished), at step 4 and live.
  for (const s of [discovered(mode), ruled(mode), fleet(mode)]) {
    const also = alsoMonitoredBy(accountOf(s), s.id)
    expect([...also]).toEqual(outside)
    expect(excludeRows(s, '', 'shared', also).map(({ id, statusText }) => [id, statusText])).toEqual(
      POLLED_OUTSIDE_IDS.map((id) => [id, 'Also monitored by an agent outside your setups']),
    )
    expect(sharedDeviceRows(s, also).map(({ id, alsoBy }) => [id, alsoBy])).toEqual(outside)
  }
}, SLOW)

// ---- The Lab ----

const PRODUCTION = 'Acme Retail – Production'
const LAB = 'Acme Retail – Lab'

// The Lab as the presenter adds it beside a simple Production that is live on its 23 machines: Add setup,
// the agent connected in the Lab's own region, Fill in (the Lab's sample, which has no rule and no
// cluster), and Skip discovery. Built once. `atStep4` is the Lab with steps 1 to 3 finished, and `live`
// the Lab with every machine its plan needs, monitoring started, beside Production.
let built: { atStep4: NetworkAgentState; both: NetworkAgentAccount } | undefined
function labBesideProduction() {
  if (built === undefined) {
    const production = fleet('simple')
    const added = startNewSetup(accountOf(production))
    const filled = fillSampleMonitor(connectInRegion(setupView(added, pickedSetup(added))))
    const found = settle(skipDiscovery(startDiscovery(filled)))
    const atStep4 = (['install', 'monitor', 'discover'] as const).reduce(completeStep, found)
    const running = settle(startRoles(settle(addEveryMachine(found))))
    built = { atStep4, both: { ...added, setups: [production, running] } }
  }
  return built
}

test('the Lab beside a simple Production: 68 devices on 2 machines, and Production keeps 9,870 on 23', () => {
  const { atStep4, both } = labBesideProduction()
  const [production, lab] = both.setups

  expect(atStep4).toMatchObject({ id: 'setup-2', name: LAB })
  expect(agentIntegrations(both).map(({ name, summary }) => [name, summary])).toEqual([
    [PRODUCTION, '9,870 devices · 23 machines · flow + syslog'],
    [LAB, '68 devices · 2 machines'],
  ])
  // Each setup counts and sizes for a device it shares: the 4 switches are in the Lab's 68 and in
  // Production's 9,870.
  expect(monitoredDevices(lab)).toBe(68)
  expect(monitoredDevices(production)).toBe(9870)
  expect(totalNeeded(production)).toBe(23)
  expect(roleNeeds(production)).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 2, failover: 1 })
}, SLOW)

test('the 4 shared switches show the other setup in step 4, and Production lists the 4 and the 2', () => {
  const { atStep4, both } = labBesideProduction()
  const [production] = both.setups
  const sharedRows = (s: NetworkAgentState, also: ReturnType<typeof alsoMonitoredBy>) =>
    excludeRows(s, '', 'shared', also).map(({ id, statusText }) => [id, statusText])

  // The Lab's step 4 names Production for each of the 4.
  const labAlso = alsoMonitoredBy({ ...both, setups: [production, atStep4] }, 'setup-2')
  expect(sharedRows(atStep4, labAlso)).toEqual(SWITCHES.map((id) => [id, `Also monitored by ${PRODUCTION}`]))
  // Production's names the Lab for them, and the agent outside for the 2 routers; its Overview lists all 6.
  const also = alsoMonitoredBy(both, 'setup-1')
  expect(sharedRows(production, also)).toEqual([
    ...SWITCHES.map((id) => [id, `Also monitored by ${LAB}`]),
    ...POLLED_OUTSIDE_IDS.map((id) => [id, `Also monitored by ${OUTSIDE_AGENT}`]),
  ])
  expect(sharedDeviceRows(production, also).map(({ id }) => id)).toEqual([...SWITCHES, ...POLLED_OUTSIDE_IDS])
}, SLOW)
