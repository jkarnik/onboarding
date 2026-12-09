import { afterEach, expect, test, vi } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { Cluster, DiscoverySnapshot, MonitorState, NetworkAgentState } from '../types'
import {
  clusterIdFor, clusterOfAddress, clusterOverlaps, clustersInForce, credentialsInForce, deviceCluster,
  keptVolume, keptVolumeProblem, overlapMessage, possessive,
} from './clusters'
import { newCredential } from './credentials'
import { savedMonitor, skipDiscovery, startDiscovery } from './discovery'
import { buildInventory } from './inventory'
import { fillSampleMonitor } from './monitor'
import { startSetup } from './setup'
import { VOLUME_NOUN } from './sizing'
import * as targets from './targets'
import { inTargets, ipToNumber, parseTargets } from './targets'
import { changeCluster, testCluster, withCluster } from './testStates'

afterEach(() => vi.restoreAllMocks())

const c = testCluster
test.each([
  ['West stores', [], 'west-stores'], ['West stores', ['west-stores'], 'west-stores-2'],
  ['West stores', ['west-stores', 'west-stores-2'], 'west-stores-3'],
  ['  Data Center #1 ', [], 'data-center-1'], ['###', [], 'cluster'], ['###', ['cluster'], 'cluster-2'],
])('the id for %j with %j taken is %s', (name, taken, id) => expect(clusterIdFor(name, taken)).toBe(id))
test('a later cluster overlapping an earlier one is reported once, naming the earlier entry as typed', () => {
  const west = c('west', 'West stores', '10.99.0.0/16\n10.20.0.0/16')
  const later = c('north', 'North', '10.20.4.0/22')
  expect(clusterOverlaps([west, later])).toEqual([{ clusterId: 'north', otherName: 'West stores', otherEntry: '10.20.0.0/16' }])
})
test('single IPs and dash ranges overlap as their addresses do', () => {
  const a = c('a', 'A', '10.30.0.1-10.30.0.10')
  expect(clusterOverlaps([a, c('b', 'B', '10.30.0.10-10.30.0.20')])).toHaveLength(1)
  expect(clusterOverlaps([a, c('b', 'B', '10.30.0.11-10.30.0.20')])).toEqual([])
  expect(clusterOverlaps([c('w', 'W', '10.20.0.0/16'), c('x', 'X', '10.20.0.5')])).toHaveLength(1)
})
test('a dash range overlaps a CIDR range when its addresses fall inside it', () => {
  const wide = c('w', 'W', '10.20.0.0/16')
  expect(clusterOverlaps([wide, c('x', 'X', '10.20.5.1-10.20.5.9')])).toHaveLength(1)
  expect(clusterOverlaps([c('x', 'X', '10.20.5.1-10.20.5.9'), wide])).toHaveLength(1)
  expect(clusterOverlaps([wide, c('x', 'X', '10.21.0.1-10.21.0.9')])).toEqual([])
})
test('lines that aren\'t targets are left to step 2', () => {
  expect(clusterOverlaps([c('a', 'A', 'not a range'), c('b', 'B', 'not a range')])).toEqual([])
})
test('the overlap message', () => {
  expect(overlapMessage({ clusterId: 'n', otherName: 'West stores', otherEntry: '10.20.0.0/16' }))
    .toBe('Overlaps West stores (10.20.0.0/16). Clusters can\'t overlap.')
})
test('the cluster of an address', () => {
  const north = c('n', 'Stores north', '10.64.60.0/25'), south = c('s', 'Stores south', '10.64.60.128/25')
  expect(clusterOfAddress(ipToNumber('10.64.60.200')!, [north, south])).toBe(south)
  expect(clusterOfAddress(ipToNumber('10.64.61.1')!, [north, south])).toBeNull()
})
test('a device is in the cluster whose ranges hold its address', () => {
  const [device] = buildInventory()
  const mine = c('mine', 'Mine', device.ip)
  expect(deviceCluster(device, withCluster(initialState(), mine))?.id).toBe('mine')
  expect(deviceCluster(device, withCluster(initialState(), c('far', 'Far', '192.0.2.0/24')))).toBeNull()
  expect(deviceCluster(device, initialState())).toBeNull()
})
const dc = c('dc', 'Data center', '10.10.0.0/20', { flow: true, flowRate: '8,000', syslog: true, syslogRate: '800' })
const stores = c('stores', 'Stores', '10.64.0.0/19', { flow: true, flowRate: '4,000' })
const setup = (clusters: Cluster[], monitor: Partial<MonitorState> = {}): NetworkAgentState => {
  const s = initialState()
  return { ...s, monitor: { ...s.monitor, flow: true, flowRate: '12,000', syslog: true, syslogRate: '3,000', clusters, ...monitor } }
}
test('a cluster keeps a volume only with Yes and a whole number above 0', () => {
  expect([keptVolume(dc, 'flow'), keptVolume(dc, 'syslog'), keptVolume(stores, 'syslog')]).toEqual([8000, 800, 0])
  expect(keptVolume({ ...dc, flowRate: '4.5' }, 'flow')).toBe(0)
  expect(keptVolume({ ...dc, flow: false }, 'flow')).toBe(0)
})
test('clusters may keep all of the setup\'s volume, and no more, flow first', () => {
  expect(keptVolumeProblem(setup([dc, stores]))).toBeNull()
  expect(keptVolumeProblem(setup([dc, { ...stores, flowRate: '4,001' }, { ...dc, id: 'b', syslogRate: '2,500' }])))
    .toBe('Clusters keep 20,001 flow records a second, more than the 12,000 expected in all.')
  expect(keptVolumeProblem(setup([{ ...dc, syslogRate: '3,200' }])))
    .toBe('Clusters keep 3,200 syslog messages a second, more than the 3,000 expected in all.')
})
test('the message counts in the words sizing.ts counts a volume in', () => {
  expect(keptVolumeProblem(setup([{ ...dc, flowRate: '99,000' }])))
    .toContain(`keep 99,000 flow ${VOLUME_NOUN.flow}s a second`)
  expect(keptVolumeProblem(setup([{ ...dc, syslogRate: '99,000' }])))
    .toContain(`keep 99,000 syslog ${VOLUME_NOUN.syslog}s a second`)
})
test('a kind the setup doesn\'t collect, or has no volume for yet, isn\'t checked', () => {
  const big = { ...dc, flowRate: '20,000' }
  expect(keptVolumeProblem(setup([big], { flow: false }))).toBeNull()
  expect(keptVolumeProblem(setup([big], { flowRate: '' }))).toBeNull()
})
test('a cluster\'s name owns its ranges', () => {
  expect([possessive('Data center'), possessive('West stores')]).toEqual(["Data center's", "West stores'"])
})

// The clusters in force: step 2's own until the first discovery is done, then the ones last saved.
const firstIn = (cidr: string) => buildInventory().find((d) => inTargets(parseTargets(cidr).entries, ipToNumber(d.ip)!))!
const filled = () => fillSampleMonitor(startSetup(initialState()))
const discoveredWith = (...clusters: Cluster[]) =>
  skipDiscovery(startDiscovery(clusters.reduce((s, cluster) => withCluster(s, cluster), filled())))
const dataCenter = c('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21',
  { flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })
// A snapshot as one saved before clusters had it: none.
const beforeClusters = (s: NetworkAgentState): NetworkAgentState => {
  const { clusters: _kept, ...snapshot } = s.discovery.snapshot as DiscoverySnapshot
  return { ...s, discovery: { ...s.discovery, snapshot } }
}
test('until the first discovery is done, step 2\'s clusters are in force', () => {
  const s = withCluster(filled(), dataCenter)
  expect(clustersInForce(s)).toBe(s.monitor.clusters)
})
test('a snapshot saved before clusters leaves step 2\'s in force', () => {
  const s = beforeClusters(discoveredWith(dataCenter))
  expect(clustersInForce(s)).toBe(s.monitor.clusters)
})
test('after it, the clusters as last saved: an edit and an added cluster wait for step 2\'s save', () => {
  const s = discoveredWith(dataCenter)
  const edited = withCluster(
    changeCluster(s, 'data-center', { name: 'DC', flowRate: '6,000' }), c('lab', 'Lab', '10.10.30.0/24'),
  )
  expect(clustersInForce(edited).map((x) => [x.id, x.name, x.flowRate])).toEqual([['data-center', 'DC', '4,000']])
  expect(savedMonitor(edited)?.clusters).toEqual(clustersInForce(edited))
})
test('a saved cluster keeps its number and answers from the snapshot and its name and counter from step 2', () => {
  const s = discoveredWith(dataCenter)
  const edited = changeCluster(s, 'data-center', {
    name: 'DC', seq: 5, targetsText: '10.99.0.0/24', neverScanText: '10.99.0.9', excludeText: '10.99.0.8',
    flow: false, flowRate: '1', syslog: false, syslogRate: '2', nextCredentialSeq: 7,
  })
  const [kept] = clustersInForce(edited)
  expect(kept).toEqual({
    ...dataCenter, name: 'DC', seq: 1, nextCredentialSeq: 7,
    targetsText: '10.10.0.0/20\n10.10.16.0/21', flow: true, flowRate: '4,000', syslog: true, syslogRate: '800',
  })
})
test('a cluster removed and added again under the same name before Save keeps the number it was saved with', () => {
  const s = discoveredWith(dataCenter, c('lab', 'Lab', '10.10.30.0/24'))
  const removed = { ...s, monitor: { ...s.monitor, clusters: s.monitor.clusters.slice(1) } }
  const again = withCluster(removed, c('data-center', 'Data center', '10.10.0.0/20'))
  expect(again.monitor.clusters.map((x) => [x.id, x.seq])).toEqual([['lab', 2], ['data-center', 3]])
  expect(clustersInForce(again).map((x) => [x.id, x.seq])).toEqual([['data-center', 1], ['lab', 2]])
})
test('the snapshot\'s order is kept, a cluster removed since isn\'t brought back, and the list is a new one for savedMonitor', () => {
  const s = discoveredWith(dataCenter, c('lab', 'Lab', '10.10.30.0/24'), c('hq', 'HQ', '10.50.0.0/24'))
  const changed = { ...s, monitor: { ...s.monitor, clusters: [s.monitor.clusters[2], s.monitor.clusters[0]] } }
  expect(clustersInForce(changed).map((x) => x.id)).toEqual(['data-center', 'hq'])
  const monitor = savedMonitor(changed)!
  expect(monitor.clusters).toEqual(clustersInForce(changed))
  expect(monitor.clusters).not.toBe(clustersInForce(changed))
})
test('a cluster on the setup\'s credentials, and one on its own: only the own ones the snapshot names, in its order', () => {
  const [a, b, d] = ['a', 'b', 'd'].map((community, i) => ({ id: `west-cred-${i + 1}`, version: 'v2c' as const, community }))
  const west = c('west', 'West', '10.60.0.0/24', { credentials: 'own', ownCredentials: [b, a], nextCredentialSeq: 3 })
  const s = discoveredWith(west, c('east', 'East', '10.61.0.0/24'))
  const added = changeCluster(s, 'west', { ownCredentials: [a, d, b] })
  const [kept, east] = clustersInForce(added)
  expect(kept.credentials).toBe('own')
  expect(kept.ownCredentials).toEqual([b, a])
  expect([east.credentials, east.ownCredentials]).toEqual(['setup', []])
  const removed = changeCluster(s, 'west', { ownCredentials: [a] })
  expect(clustersInForce(removed)[0].ownCredentials).toEqual([a])
})
test('the clusters in force are worked out once for a state', () => {
  const s = discoveredWith(dataCenter)
  expect(clustersInForce(s)).toBe(clustersInForce(s))
  expect(clustersInForce({ ...s })).not.toBe(clustersInForce(s))
})
test('a device\'s cluster is the one in force', () => {
  const device = firstIn('10.10.0.0/20')
  expect(deviceCluster(device, withCluster(discoveredWith(), dataCenter))).toBeNull()
  expect(deviceCluster(device, discoveredWith(dataCenter))?.id).toBe('data-center')
  expect(deviceCluster(device, withCluster(filled(), dataCenter))?.id).toBe('data-center')
})
test('a device\'s cluster takes the ranges of the cluster as last saved', () => {
  const device = firstIn('10.10.0.0/20')
  const moved = changeCluster(discoveredWith(dataCenter), 'data-center', { targetsText: '192.0.2.0/24' })
  expect(deviceCluster(device, moved)?.id).toBe('data-center')
})
test('each cluster\'s ranges are read once for a state, however many devices are asked about', () => {
  const s = discoveredWith(dataCenter, c('lab', 'Lab', '10.10.30.0/24'))
  const read = vi.spyOn(targets, 'parseTargets')
  buildInventory().slice(0, 50).forEach((device) => deviceCluster(device, s))
  expect(read).toHaveBeenCalledTimes(2)
})
test('the setup\'s credentials in force are step 2\'s own until the first discovery is done', () => {
  const s = filled()
  expect(credentialsInForce(s)).toBe(s.monitor.credentials)
})
test('after it, the credentials last saved: one added waits, one removed isn\'t brought back, in the saved order', () => {
  const s = discoveredWith()
  const [first, second] = s.monitor.credentials
  const added = newCredential('cred-new', 'v2c')
  const edited = { ...s, monitor: { ...s.monitor, credentials: [added, second] } }
  expect(credentialsInForce(edited)).toEqual([second])
  expect(savedMonitor(edited)?.credentials).toEqual([second])
  const reordered = { ...s, monitor: { ...s.monitor, credentials: [second, added, first] } }
  expect(credentialsInForce(reordered)).toEqual([first, second])
  expect(credentialsInForce(s)).toEqual(s.monitor.credentials)
})
