import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { Cluster, MonitorState, NetworkAgentState } from '../types'
import {
  clusterIdFor, clusterOfAddress, clusterOverlaps, deviceCluster, keptVolume, keptVolumeProblem,
  overlapMessage, possessive,
} from './clusters'
import { buildInventory } from './inventory'
import { VOLUME_NOUN } from './sizing'
import { ipToNumber } from './targets'
import { testCluster, withCluster } from './testStates'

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
