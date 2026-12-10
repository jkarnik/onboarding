import { beforeEach, expect, test } from 'vitest'
import { removeCluster, setClusterTargets } from './clusterEdits'
import { clusterPlans, clusterSplits, clusterWhatIf, keepsKind } from './clusterPlan'
import { deviceCluster } from './clusters'
import { moveToPingOnly } from './exclusions'
import { COLLECTOR_LIMIT, PING_LOAD, monitoredLoads } from './load'
import { collectorPlan } from './plan'
import { PING_RESPONDERS } from './pingResponders'
import { FLOW_PER_MACHINE, pingOnlyCount } from './sizing'
import { changeCluster, withClusters, withDataCenter } from './testStates'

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
