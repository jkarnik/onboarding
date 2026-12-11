import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import {
  addCluster, removeCluster, setClusterFlow, setClusterFlowRate, setClusterSyslog, setClusterSyslogRate,
  setClusterTargets,
} from './clusterEdits'
import {
  canShare, carriedClusters, carriedDevices, carriedLoadIn, carriedOver, carriedVolume, clusterGroups,
  clusterPlans, clusterShareAt, clusterShares, clusterSplits, clusterWaiting, clusterWhatIf, keepsKind,
} from './clusterPlan'
import { deviceCluster } from './clusters'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { includeDevice, moveToPingOnly } from './exclusions'
import { failMachine } from './failover'
import { buildInventory } from './inventory'
import { joinMachine } from './joining'
import { COLLECTOR_LIMIT, PING_LOAD, capacityAtSettings, monitoredLoads } from './load'
import { clusterMachines } from './places'
import { collectorPlan } from './plan'
import { PING_RESPONDERS } from './pingResponders'
import { clusterRoleFill, roleOf, settleRoles } from './roles'
import {
  FLOW_PER_MACHINE, pingOnlyCount, provisionRows, roleLoads, roleNeeds, totalNeeded,
} from './sizing'
import { inTargets, ipToNumber, parseTargets } from './targets'
import type { Change } from './testStates'
import {
  changeCluster, lastMachine, live, nameOf, sampleReady, savedCluster, settle, smallClusters,
  startedFleet, withClusters, withClustersLive, withDataCenter, withDataCenterLive,
  withFailoverMachine, withStatus,
} from './testStates'

// The plan of each cluster, on the sample with discovery done: West (10.64.0.0/22, 868 devices) and
// North (10.64.4.0/22, 852), or Data center (10.10.0.0/20 and 10.10.16.0/21, 2,280) keeping 4,000
// flow records and 800 syslog messages a second on machines of its own.

beforeEach(() => localStorage.clear())

test('each cluster is planned on its own, and the rest as revision 2 did', () => {
  const s = withClusters()
  const [west, north] = clusterPlans(s)
  expect([west.cluster.id, west.devices, north.devices]).toEqual(['west', 868, 852])
  expect(west.machines).toBeGreaterThanOrEqual(Math.ceil(west.load / COLLECTOR_LIMIT))
  expect(collectorPlan(s).devices).toBe(9870 - 868 - 852)
})

test('a cluster too big for one machine gets as many as it needs', () => {
  const s = withClusters((t) => setClusterTargets(removeCluster(t, 'north'), 'west', '10.64.0.0/20'))
  expect(clusterPlans(s)[0].machines).toBe(Math.ceil(clusterPlans(s)[0].load / COLLECTOR_LIMIT))
})

test('the plans come in the order of the clusters, and none with no cluster', () => {
  expect(clusterPlans(withClusters()).map((p) => p.cluster.name)).toEqual(['West', 'North'])
  expect(clusterPlans(withClusters((t) => removeCluster(t, 'west'))).map((p) => p.cluster.id)).toEqual(['north'])
  expect(clusterPlans(withClusters((t) => removeCluster(removeCluster(t, 'west'), 'north')))).toEqual([])
})

test("a cluster's own plan carries its load, and its devices are in no other plan", () => {
  const s = withClusters()
  const [west, north] = clusterPlans(s)
  expect(west.load).toBe(868)
  expect(north.load).toBe(852)
  const rest = collectorPlan(s)
  expect(rest.devices + west.devices + north.devices).toBe(monitoredLoads(s).length)
  expect(rest.load).toBe(8150)
})

test("a cluster that keeps flow and syslog gets machines of its own for them", () => {
  const [dc] = clusterPlans(withDataCenter())
  expect([dc.devices, dc.machines, dc.flowMachines, dc.syslogMachines]).toEqual([2280, 3, 3, 1])
  expect(dc.flowMachines).toBe(Math.ceil(4000 / FLOW_PER_MACHINE))
})

test('a cluster that keeps neither has machines for SNMP polling alone', () => {
  for (const plan of clusterPlans(withClusters())) {
    expect([plan.flowMachines, plan.syslogMachines]).toEqual([0, 0])
  }
})

test("a kind the setup doesn't collect is never kept by a cluster", () => {
  const s = withDataCenter({ syslog: false })
  const [dc] = clusterPlans(s)
  expect(keepsKind(s, dc.cluster, 'flow')).toBe(true)
  expect(keepsKind(s, dc.cluster, 'syslog')).toBe(false)
  expect(dc.syslogMachines).toBe(0)
  expect(dc.flowMachines).toBe(3)
})

test('a cluster keeps a kind only when it said Yes to it', () => {
  const s = withDataCenter()
  expect(keepsKind(s, s.monitor.clusters[0], 'flow')).toBe(true)
  const no = { ...s.monitor.clusters[0], flow: false, syslog: false }
  expect([keepsKind(s, no, 'flow'), keepsKind(s, no, 'syslog')]).toEqual([false, false])
})

test('a Yes whose volume was never read still takes one machine, as the setup does', () => {
  const s = withDataCenter()
  const unread = { ...s, discovery: { ...s.discovery, snapshot: {
    ...s.discovery.snapshot!,
    clusters: s.discovery.snapshot!.clusters!.map((c) => ({ ...c, flowRate: '' })),
  } } }
  const [dc] = clusterPlans(unread)
  expect([dc.flowMachines, dc.syslogMachines]).toEqual([1, 1])
})

test("a cluster's volume edited in step 2 and not saved moves nothing", () => {
  const s = withDataCenter()
  const edited = changeCluster(s, 'data-center', { flowRate: '9000', syslog: false })
  expect(clusterPlans(edited)).toEqual(clusterPlans(s))
})

test("a cluster's devices moved to ping only load its machines at PING_LOAD", () => {
  const s = withClusters()
  const inWest = monitoredLoads(s).find(({ device }) => deviceCluster(device, s)?.id === 'west')!
  const moved = moveToPingOnly(s, [inWest.device.id])
  const [west] = clusterPlans(moved)
  expect(west.devices).toBe(868)
  expect(west.load).toBeCloseTo(868 - 1 + PING_LOAD)
  expect(pingOnlyCount(moved)).toBe(0)
})

test("a ping responder in a cluster loads that cluster's machines, and not the setup's Ping only row", () => {
  const s = withClusters()
  const inWest = PING_RESPONDERS.find((r) => deviceCluster(r, s)?.id === 'west')!
  const inNorth = PING_RESPONDERS.find((r) => deviceCluster(r, s)?.id === 'north')!
  const outside = PING_RESPONDERS.find((r) => deviceCluster(r, s) === null)!
  expect([inWest, inNorth, outside].every((r) => r !== undefined)).toBe(true)
  const chosen = moveToPingOnly(s, [inWest.id, outside.id])
  const [west, north] = clusterPlans(chosen)
  expect([west.devices, north.devices]).toEqual([869, 852])
  expect(west.load).toBeCloseTo(868 + PING_LOAD)
  expect(pingOnlyCount(chosen)).toBe(1)
  expect(collectorPlan(chosen).devices).toBe(8150)
})

test('a responder that no cluster holds, or a cluster no responder is chosen in, changes no cluster plan', () => {
  const s = withClusters()
  const outside = PING_RESPONDERS.find((r) => deviceCluster(r, s) === null)!
  expect(clusterPlans(moveToPingOnly(s, [outside.id]))).toEqual(clusterPlans(s))
})

test("the splits of a cluster's ranges are the cluster's, and its half-polling saving is counted", () => {
  const s = withDataCenter()
  expect(clusterSplits(s).map((x) => [x.cidr, x.parts.length])).toEqual([['10.10.0.0/20', 2]])
  expect(clusterWhatIf(s)).toBeLessThanOrEqual(clusterPlans(s)[0].machines)
  expect(clusterSplits(withClusters())).toEqual([])
})

test('each cluster is planned once for a state, and the list is a new one each time', () => {
  const s = withClusters()
  expect(clusterPlans(s)).not.toBe(clusterPlans(s))
  expect(clusterPlans(s)[0]).toBe(clusterPlans(s)[0])
  expect(clusterSplits(s)).toBe(clusterSplits(s))
})

// Sharing and splitting: clusters a machine is named for together share it for SNMP polling, as one
// group with one row of the plan, and a cluster too big for one machine is split over its
// machines, each taking a block of the cluster's plan. West's 868 devices and North's 852 fit one
// machine each.

test('two clusters named together share one machine and one row', () => {
  const s = settleRoles(joinMachine(withClustersLive(), { clusters: ['west', 'north'] }))
  expect(clusterGroups(s).map((g) => [g.label, g.machines.length])).toEqual([['West + North', 1]])
  expect(provisionRows(s).find((r) => r.label === 'SNMP polling · West + North')?.machines).toBe('1, shared')
})

test('a shared group still counts a machine for each of its clusters', () => {
  // The plan counts one machine for each cluster, shared or not, so the header's 23 is one more
  // than the rows add up to. The row's Load is both clusters' devices, and the machine takes both.
  const live = withClustersLive()
  const s = joinMachine(live, { clusters: ['west', 'north'] })
  const shared = lastMachine(s).name
  expect(clusterGroups(s)).toEqual([{
    clusterIds: ['west', 'north'], label: 'West + North', devices: 1720, load: 1720,
    machines: [shared], needs: 2,
  }])
  expect([totalNeeded(live), totalNeeded(s)]).toEqual([23, 23])
  const snmp = provisionRows(s).filter(({ role }) => role === 'snmp')
  expect(snmp.map((r) => [r.label, r.load, r.machines, r.clusters])).toEqual([
    ['SNMP polling · West + North', '1,720 devices', '1, shared', ['west', 'north']],
    ['SNMP polling · Devices in no cluster', '8,150 devices', '10', []],
  ])
  expect(clusterShares(s)).toEqual({ [shared]: 1720 })
})

test('each cluster is a group of its own until a machine names it with another', () => {
  const live = withClustersLive()
  expect(clusterGroups(live).map((g) => [g.label, g.clusterIds, g.machines, g.needs])).toEqual([
    ['West', ['west'], [], 1], ['North', ['north'], [], 1],
  ])
  const west = joinMachine(live, { clusters: ['west'] })
  expect(clusterGroups(west).map((g) => g.machines)).toEqual([[lastMachine(west).name], []])
  expect(clusterShares(west)).toEqual({ [lastMachine(west).name]: 868 })
  // Named in the other order, the group goes by the clusters' order all the same.
  const both = joinMachine(live, { clusters: ['north', 'west'] })
  expect(clusterGroups(both).map((g) => g.label)).toEqual(['West + North'])
})

test('a shared machine that goes down keeps its group, as its place still polls both', () => {
  // -02 is named for West and North. Down, it keeps its place, which still works for both, so the
  // plan does not split the group in two while it is away.
  const shared = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  const s = withStatus(shared, 2, 'offline')
  const groups = clusterGroups(s).map((g) => [g.label, g.machines])
  expect(groups).toEqual([['West + North', [nameOf(2)]]])
  expect(provisionRows(s).map(({ label }) => label)).toContain('SNMP polling · West + North')
})

test('the failover machine standing in for a shared machine polls both, in their group', () => {
  // -02 waits as the failover machine and -03 is named for West and North. Once -03 stops
  // responding, -02 stands in at its place, which still works for both: the group stays, with -02
  // as its machine, and -02 takes the share.
  const ready = withFailoverMachine(joinMachine(withClustersLive()))
  const failed = failMachine(joinMachine(ready, { clusters: ['west', 'north'] }), nameOf(3))
  expect(roleOf(failed, nameOf(2))?.role).toBe('snmp')
  const groups = clusterGroups(failed).map((g) => [g.label, g.machines])
  expect(groups).toEqual([['West + North', [nameOf(2)]]])
  expect(clusterShares(failed)).toEqual({ [nameOf(2)]: 1720 })
})

test('a split cluster\'s devices are shared among its machines, none over capacity', () => {
  let s = withClustersLive((t) => setClusterTargets(removeCluster(t, 'north'), 'west', '10.64.0.0/20'))
  for (let i = 0; i < clusterPlans(s)[0].machines; i++) s = joinMachine(s, { clusters: ['west'] })
  s = settleRoles(s)
  const shares = clusterMachines(s, 'west').map((m) => clusterShares(s)[m])
  expect(shares.every((n) => n > 0)).toBe(true)
  expect(shares.reduce((a, b) => a + b, 0)).toBe(clusterPlans(s)[0].devices)
  // Each device here loads 1, so a machine's devices are its load, which the plan keeps to the
  // limit: the /20's four /22s, one to a machine.
  expect(shares.every((n) => n <= COLLECTOR_LIMIT)).toBe(true)
  expect(shares).toEqual([868, 852, 846, 840])
})

test('clusters named together share SNMP polling only; their flow waits for a machine of its own', () => {
  // West and North take a /25 each, 232 devices together, so the machine they share takes them both
  // (at 23% of what it takes) and a machine named for West alone is for its flow (Q25).
  const keepFlow: Change = (t) => setClusterFlowRate(setClusterFlow(t, 'west', true), 'west', '500')
  const fitting: Change = (t) => setClusterTargets(
    setClusterTargets(keepFlow(t), 'west', '10.64.60.0/25'), 'north', '10.64.60.128/25',
  )
  const shared = joinMachine(withClustersLive(fitting), { clusters: ['west', 'north'] })
  expect(roleOf(shared, lastMachine(shared).name)?.role).toBe('snmp')
  expect(clusterRoleFill(shared, 'west').flow).toMatchObject({ need: 1, connected: 0 })
  const own = joinMachine(shared, { clusters: ['west'] })
  expect(own.fleet.roles.flow).toEqual([lastMachine(own).name])
})

// A cluster added or widened after go live: its devices that were monitored before keep being polled by
// the machines that polled them until the cluster's machine for their block connects (carriedOver), and
// the ones monitored for the first time wait for it (clusterWaiting). The whole fleet, started, is built
// once and shared: no test changes a state in place. 868 of its devices sit in West's /22.
let started: NetworkAgentState | undefined
function fleet(): NetworkAgentState {
  if (started === undefined) started = startedFleet()
  return started
}

// The state with West (10.64.0.0/22) added to step 2 and saved, which is what the live save does, and
// the same with a machine joined for it.
const westAdded = (s: NetworkAgentState): NetworkAgentState =>
  applyLiveMonitor(setClusterTargets(addCluster(s, 'West'), 'west', '10.64.0.0/22'))
const withWestMachine = (s: NetworkAgentState): NetworkAgentState =>
  settleRoles(joinMachine(s, { clusters: ['west'] }))

// The address of each device of the inventory, by id, read once.
let addresses: ReadonlyMap<string, string> | undefined
function addressOf(): ReadonlyMap<string, string> {
  if (addresses === undefined) addresses = new Map(buildInventory().map(({ id, ip }) => [id, ip]))
  return addresses
}

test('devices a new cluster takes stay where they are until its machine connects', () => {
  const s = fleet()
  const added = westAdded(s)
  expect(carriedOver(added)).toHaveLength(868)
  expect(collectorPlan(added).devices).toBe(collectorPlan(s).devices)
  const joined = withWestMachine(added)
  expect(carriedOver(joined)).toEqual([])
  expect(clusterShares(joined)[lastMachine(joined).name]).toBe(868)
})

// A cluster added after go live and then grown (the Demo's "Grow the small store clusters"): its devices
// send four times what they did, and while they are carried over the setup's machines poll them, so the
// setup's plan keeps every one of them and loads each four times (Ruling, merge concern 3).
const grownWest = (s: NetworkAgentState): NetworkAgentState =>
  ({ ...s, fleet: { ...s.fleet, grownClusters: ['west'] } })

test("a grown cluster's carried devices stay in the setup's plan at four times the load", () => {
  const added = westAdded(fleet())
  const before = collectorPlan(added)
  expect([before.devices, before.load, before.collectors.length]).toEqual([9870, 9870, 12])
  const grown = grownWest(added)
  expect(carriedOver(grown)).toHaveLength(868)
  const plan = collectorPlan(grown)
  expect([plan.devices, plan.load]).toEqual([9870, 9870 + 3 * 868])
  expect(plan.load).toBe(12474)
  // The carried devices are whole units of load, which pack worse than at one times: 18 collectors
  // for the setup, not 12, and the machines the plan asks for are those collectors.
  expect(plan.collectors).toHaveLength(18)
  expect(roleNeeds(grown).snmp).toBe(18)
  // Only the carried devices load more: West's own plan holds the same devices at four times.
  expect(clusterPlans(grown)[0]).toMatchObject({ devices: 868, load: 4 * 868 })
})

test("a grown cluster's carried devices count at four times once its first machine is in", () => {
  const joined = withWestMachine(westAdded(fleet()))
  const grown = grownWest(joined)
  const carried = carriedOver(grown).length
  expect(carriedOver(joined)).toEqual([])
  // Grown, West's plan needs more than one machine, so the blocks past its first have none yet.
  expect(carried).toBeGreaterThan(0)
  const plan = collectorPlan(grown)
  const own = clusterShares(grown)[lastMachine(grown).name]
  expect(plan.devices).toBe(9870 - own)
  expect(plan.load).toBe(9870 - 868 + 4 * carried)
  expect(roleNeeds(grown).snmp).toBe(plan.collectors.length)
})

test("the load of a cluster's carried devices is theirs as the cluster loads them, and none for another id", () => {
  const added = westAdded(fleet())
  expect(carriedLoadIn(added, ['west'])).toBe(868)
  expect(carriedLoadIn(added, ['north'])).toBe(0)
  expect(carriedLoadIn(grownWest(added), ['west'])).toBe(4 * 868)
  const joined = grownWest(withWestMachine(added))
  expect(carriedLoadIn(joined, ['west'])).toBe(4 * carriedOver(joined).length)
  expect(carriedLoadIn(withWestMachine(added), ['west'])).toBe(0)
})

test('a device monitored for the first time in a cluster waits for its machine', () => {
  const camera = buildInventory().find((d) => d.ip.startsWith('10.64.1.') && d.category === 'camera')!
  const added = includeDevice(westAdded(fleet()), camera.id)
  expect(carriedOver(added)).not.toContain(camera.id)
  expect(clusterWaiting(added, 'west')).toContain(camera.id)
})

// Data center (10.10.0.0/20 and 10.10.16.0/21: 2,280 devices, three blocks of SNMP polling) added and
// saved.
const dataCenterAdded = (s: NetworkAgentState): NetworkAgentState => {
  const added = setClusterTargets(addCluster(s, 'Data center'), 'data-center', '10.10.0.0/20\n10.10.16.0/21')
  return applyLiveMonitor(added)
}

const withDataCenterMachine = (s: NetworkAgentState): NetworkAgentState =>
  settleRoles(joinMachine(s, { clusters: ['data-center'] }))

test("a cluster of several blocks frees each block's devices as the machine for it connects", () => {
  const s = fleet()
  const added = dataCenterAdded(s)
  expect(clusterPlans(added)[0]).toMatchObject({ devices: 2280, machines: 3 })
  expect(carriedOver(added)).toHaveLength(2280)
  // One of its machines is in: its block is let go, and the other two stay with the setup's machines.
  const first = withDataCenterMachine(added)
  const machine = lastMachine(first).name
  const share = clusterShares(first)[machine]
  const ranges = clusterShareAt(first, roleOf(first, machine)!.slot)!.ranges
  const polled = parseTargets(ranges.join('\n')).entries
  const carried = carriedOver(first)
  expect(share).toBeGreaterThan(0)
  expect(carried).toHaveLength(2280 - share)
  expect(carried.some((id) => inTargets(polled, ipToNumber(addressOf().get(id)!)!))).toBe(false)
  expect(collectorPlan(first).devices).toBe(collectorPlan(s).devices - share)
  expect(clusterWaiting(first, 'data-center')).toEqual([])
  // The next machines let go of the rest, block by block.
  const second = withDataCenterMachine(first)
  expect(carriedOver(second).length).toBeGreaterThan(0)
  expect(carriedOver(second).length).toBeLessThan(carried.length)
  expect(carriedOver(withDataCenterMachine(second))).toEqual([])
})

test('a cluster widened after go live carries the devices it takes, and none it had', () => {
  const west = withWestMachine(westAdded(fleet()))
  const wide = applyLiveMonitor(setClusterTargets(west, 'west', '10.64.0.0/21'))
  expect(clusterPlans(wide)[0]).toMatchObject({ devices: 1720, machines: 2 })
  // North's /22 is the block that has no machine yet; West's own /22 is polled by its machine.
  const north = parseTargets('10.64.4.0/22').entries
  const carried = carriedOver(wide)
  expect(carried).toHaveLength(852)
  expect(carried.every((id) => inTargets(north, ipToNumber(addressOf().get(id)!)!))).toBe(true)
  expect(carriedOver(west)).toEqual([])
})

test('nothing is carried before monitoring starts, and the devices a cluster takes wait', () => {
  const s = withClusters()
  expect(carriedOver(s)).toEqual([])
  expect(clusterWaiting(s, 'west')).toHaveLength(868)
  expect(clusterWaiting(s, 'no-such-cluster')).toEqual([])
})

test("the setup's plan keeps the carried devices until the cluster's machine is in", () => {
  const s = fleet()
  const added = westAdded(s)
  const blocksOf = (t: NetworkAgentState): string[][] =>
    collectorPlan(t).collectors.map(({ ranges }) => ranges.map(({ cidr }) => cidr))
  expect(blocksOf(added)).toEqual(blocksOf(s))
  expect(collectorPlan(added).load).toBe(collectorPlan(s).load)
  expect(roleNeeds(added)).toEqual(roleNeeds(s))
  expect(collectorPlan(withWestMachine(added)).devices).toBe(collectorPlan(s).devices - 868)
})

// The whole fleet with the 542 devices that answer only ping monitored too (`live`), built once.
let pinging: NetworkAgentState | undefined
function pingingFleet(): NetworkAgentState {
  if (pinging === undefined) pinging = live()
  return pinging
}

test("carried devices that are only pinged stay on the setup's Ping only machines", () => {
  const s = pingingFleet()
  const added = westAdded(s)
  const west = parseTargets('10.64.0.0/22').entries
  const responders = PING_RESPONDERS.filter(({ ip }) => inTargets(west, ipToNumber(ip)!))
  expect(responders).toHaveLength(32)
  expect(carriedOver(added)).toHaveLength(868 + 32)
  expect(pingOnlyCount(added)).toBe(pingOnlyCount(s))
  expect(roleNeeds(added).ping).toBe(roleNeeds(s).ping)
  expect(collectorPlan(added).devices).toBe(collectorPlan(s).devices)
  expect(pingOnlyCount(withWestMachine(added))).toBe(pingOnlyCount(s) - 32)
})

test('devices moved to ping only that a new cluster takes are carried as ping only', () => {
  const west = parseTargets('10.64.0.0/22').entries
  const moving = monitoredLoads(fleet())
    .filter(({ device }) => inTargets(west, ipToNumber(device.ip)!))
    .slice(0, 5)
    .map(({ device }) => device.id)
  const s = moveToPingOnly(fleet(), moving)
  const added = westAdded(s)
  expect(pingOnlyCount(s)).toBe(5)
  expect(pingOnlyCount(added)).toBe(5)
  expect(collectorPlan(added).devices).toBe(collectorPlan(s).devices)
  expect(pingOnlyCount(withWestMachine(added))).toBe(0)
})

test('the devices carried to each cluster are counted by how the setup polls them', () => {
  const added = westAdded(pingingFleet())
  // 868 are polled with SNMP, and the 32 of the devices that answer only ping are pinged.
  const [west, ...others] = carriedDevices(added)
  expect([west.cluster.id, west.snmp, west.ping]).toEqual(['west', 868, 32])
  expect(others).toEqual([])
  expect(west.snmp + west.ping).toBe(carriedOver(added).length)
  expect(carriedDevices(withWestMachine(added))).toEqual([])
  expect(carriedDevices(fleet())).toEqual([])
})

// A cluster whose flow or syslog moves onto machines of its own after go live (spec §4, "Editing
// later"): its devices keep sending to the setup's machines until the customer points them at the
// cluster's machines' addresses, as those connect, so the setup's machines keep that share of the
// volume meanwhile (carriedClusters, carriedVolume). Data center (10.10.0.0/20 and 10.10.16.0/21,
// the setup's credentials, number 1) is added to the whole fleet, started, keeping `flowRate` flow
// records a second, and saved as the live Save changes saves it. Its plan: 3 SNMP polling machines,
// then 3 for its 4,000 flow and 1 for its syslog, in the order the machines that join are given work.
const addDcLive = (s: NetworkAgentState, flowRate: string): NetworkAgentState => {
  let added = addCluster(s, 'Data center')
  added = setClusterTargets(added, 'data-center', '10.10.0.0/20\n10.10.16.0/21')
  added = setClusterFlow(added, 'data-center', true)
  added = setClusterFlowRate(added, 'data-center', flowRate)
  return applyLiveMonitor(added)
}

// The state with `count` more machines joined for Data center.
const withDcMachines = (s: NetworkAgentState, count: number): NetworkAgentState => {
  let joined = s
  for (let i = 0; i < count; i++) joined = joinMachine(joined, { clusters: ['data-center'] })
  return joined
}

test("a cluster's flow moved onto its own machines stays on the setup's machines until its own take it", () => {
  const s = addDcLive(fleet(), '4000')
  expect(carriedVolume(s, 'flow')).toBe(4000)
  expect(roleLoads(s).flow).toBe(12000)
  // Its 3 SNMP polling machines and its first flow machine are in: one of 3 places of flow is held.
  const t = withDcMachines(s, clusterPlans(s)[0].machines + 1)
  expect(carriedVolume(t, 'flow')).toBe(2667)
  const all = withDcMachines(t, 2)
  expect([carriedVolume(all, 'flow'), roleLoads(all).flow]).toEqual([0, 8000])
})

test('a cluster that kept its flow when monitoring started carries nothing', () => {
  const s = withDataCenterLive()
  expect(carriedVolume(s, 'flow')).toBe(0)
  expect(carriedVolume(s, 'syslog')).toBe(0)
  expect(carriedClusters(s)).toEqual([])
})

test('carriedClusters says which kinds wait, and how many of the places are held', () => {
  let s = addDcLive(fleet(), '4000')
  s = setClusterSyslogRate(setClusterSyslog(s, 'data-center', true), 'data-center', '800')
  s = applyLiveMonitor(s)
  const [carried, ...others] = carriedClusters(s)
  expect(others).toEqual([])
  expect(carried).toMatchObject({
    kinds: ['flow', 'syslog'], held: 0, need: 4, volume: { flow: 4000, syslog: 800 },
  })
  expect(carried.cluster.id).toBe('data-center')
  // Its SNMP polling machines and flow machines are in, so its flow is let go and the syslog waits.
  const flowIn = withDcMachines(s, clusterPlans(s)[0].machines + 3)
  expect(carriedClusters(flowIn)).toMatchObject([
    { kinds: ['syslog'], held: 0, need: 1, volume: { flow: 0, syslog: 800 } },
  ])
  expect([carriedVolume(flowIn, 'flow'), carriedVolume(flowIn, 'syslog')]).toEqual([0, 800])
  expect(carriedClusters(withDcMachines(flowIn, 1))).toEqual([])
})

test('a cluster that was in the baseline with the kind No carries it once it turns it on', () => {
  // West and North were in force when monitoring started, saying No to flow and syslog.
  const s = applyLiveMonitor(setClusterFlowRate(setClusterFlow(withClustersLive(), 'west', true), 'west', '4000'))
  expect(carriedClusters(s)).toMatchObject([
    { kinds: ['flow'], held: 0, need: 3, volume: { flow: 4000, syslog: 0 } },
  ])
  expect(carriedClusters(s)[0].cluster.id).toBe('west')
})

test('nothing is carried before monitoring starts, or for a kind the setup did not collect then', () => {
  expect(carriedClusters(withDataCenter())).toEqual([])
  const s = addDcLive(fleet(), '4000')
  expect(carriedVolume(s, 'flow')).toBe(4000)
  const baseline = s.golive.baseline!
  const flowWasOff = { ...s, golive: { ...s.golive, baseline: { ...baseline, flow: false } } }
  expect(carriedVolume(flowWasOff, 'flow')).toBe(0)
})

test('the carry lasts only while the cluster keeps the kind', () => {
  const s = addDcLive(fleet(), '4000')
  expect(carriedClusters(s)).toHaveLength(1)
  const dropped = applyLiveMonitor(setClusterFlow(s, 'data-center', false))
  expect(carriedClusters(dropped)).toEqual([])
  expect(carriedVolume(dropped, 'flow')).toBe(0)
  expect(carriedClusters(withDcMachines(s, 6))).toEqual([])
})

test('a cluster can share a machine when it takes half of one at most and keeps no flow or syslog', () => {
  const small = smallClusters()
  expect(clusterPlans(small).map((plan) => canShare(small, plan))).toEqual([true, true])
  // West and North take most of a machine each, and Data center keeps flow and syslog on machines
  // of its own.
  const big = withClusters()
  expect(clusterPlans(big).map((plan) => canShare(big, plan))).toEqual([false, false])
  const dc = withDataCenter()
  expect(canShare(dc, clusterPlans(dc)[0])).toBe(false)
  // A small cluster that keeps flow, or syslog, on machines of its own cannot share.
  for (const kept of [{ flow: true, flowRate: '100' }, { syslog: true, syslogRate: '100' }]) {
    const saved = savedCluster(sampleReady(), 'Stores', '10.64.60.0/25', kept)
    const keeping = settle(skipDiscovery(startDiscovery(saved)))
    expect(clusterPlans(keeping)[0].load).toBeLessThanOrEqual(COLLECTOR_LIMIT / 2)
    expect(canShare(keeping, clusterPlans(keeping)[0])).toBe(false)
  }
})

test("a grown cluster's devices load four times as much, and no other cluster's do", () => {
  const s = smallClusters()
  const grown = { ...s, fleet: { ...s.fleet, grownClusters: ['stores-north'] } }
  const [before, after] = [clusterPlans(s), clusterPlans(grown)]
  expect(before.map(({ devices }) => devices)).toEqual(after.map(({ devices }) => devices))
  expect(after[0].load).toBe(before[0].load * 4)
  expect(after[1].load).toBe(before[1].load)
  // The group is the plans' loads added up, so it agrees, and the setup's own plan is untouched.
  expect(clusterGroups(grown)[0].load).toBe(after[0].load)
  expect(collectorPlan(grown).load).toBe(collectorPlan(s).load)
  // What a machine takes is worked out from every device's own load, so growing a cluster leaves it.
  expect(capacityAtSettings(grown)).toBe(capacityAtSettings(s))
})
