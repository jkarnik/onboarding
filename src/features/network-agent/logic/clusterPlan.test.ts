import { beforeEach, expect, test } from 'vitest'
import {
  removeCluster, setClusterFlow, setClusterFlowRate, setClusterTargets,
} from './clusterEdits'
import {
  canShare, clusterGroups, clusterPlans, clusterShares, clusterSplits, clusterWhatIf, keepsKind,
} from './clusterPlan'
import { deviceCluster } from './clusters'
import { skipDiscovery, startDiscovery } from './discovery'
import { moveToPingOnly } from './exclusions'
import { failMachine } from './failover'
import { joinMachine } from './joining'
import { COLLECTOR_LIMIT, PING_LOAD, capacityAtSettings, monitoredLoads } from './load'
import { clusterMachines } from './places'
import { collectorPlan } from './plan'
import { PING_RESPONDERS } from './pingResponders'
import { clusterRoleFill, roleOf, settleRoles } from './roles'
import { FLOW_PER_MACHINE, pingOnlyCount, provisionRows, totalNeeded } from './sizing'
import type { Change } from './testStates'
import {
  changeCluster, lastMachine, nameOf, sampleReady, savedCluster, settle, smallClusters, withClusters,
  withClustersLive, withDataCenter, withFailoverMachine, withStatus,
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
  const keepFlow: Change = (t) => setClusterFlowRate(setClusterFlow(t, 'west', true), 'west', '500')
  const shared = joinMachine(withClustersLive(keepFlow), { clusters: ['west', 'north'] })
  expect(roleOf(shared, lastMachine(shared).name)?.role).toBe('snmp')
  expect(clusterRoleFill(shared, 'west').flow).toMatchObject({ need: 1, connected: 0 })
  // West's own machine comes first (Q25): the machine named for West alone takes West's SNMP polling
  // from the shared one, which goes on polling North, and West's flow waits for the next of its own.
  const own = joinMachine(shared, { clusters: ['west'] })
  expect(roleOf(own, lastMachine(own).name)?.role).toBe('snmp')
  expect(own.fleet.roles.flow).toEqual([])
  const flow = joinMachine(own, { clusters: ['west'] })
  expect(flow.fleet.roles.flow).toEqual([lastMachine(flow).name])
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
