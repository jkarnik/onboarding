import { beforeEach, expect, test } from 'vitest'
import {
  advanceExtraScan, applyLiveMonitor, EXTRA_SCAN_TICKS, extraScanView, skipDiscovery, startDiscovery,
} from './discovery'
import { setTargetsText } from './monitor'
import {
  ADDRESSES_PER_CONTAINER, DISCOVERY_CONTAINERS_PER_MACHINE, discoveryContainers, discoverySplitLine,
} from './discoverySplit'
import { changeCluster, sampleReady, testCluster, withCluster, withMachines } from './testStates'

beforeEach(() => localStorage.clear())

const started = () => startDiscovery(sampleReady())
const scanning = (targets: string) => startDiscovery(setTargetsText(sampleReady(), targets))

test('the split is 4 containers a machine, at most one for each 1,024 addresses', () => {
  expect([DISCOVERY_CONTAINERS_PER_MACHINE, ADDRESSES_PER_CONTAINER]).toEqual([4, 1024])
})

test("Acme's discovery: 4 containers on step 1's machine, 4 more a machine, none for a failed one", () => {
  expect([discoveryContainers(started()), discoverySplitLine(started())]).toEqual([4, 'Discovering 3 ranges · split across 4 containers to finish faster'])
  const two = withMachines(started(), 1)
  expect([discoveryContainers(two), discoveryContainers({ ...two, recovery: { ...two.recovery, failed: [two.machines[1].name] } })]).toEqual([8, 4])
})

test('a small scan, a finished one whatever joins later, and none started', () => {
  expect(discoverySplitLine(scanning('10.10.0.0/21'))).toBe('Discovering 1 range · split across 2 containers to finish faster')
  expect(discoverySplitLine(scanning('10.10.24.0/24\n10.10.30.7'))).toBe('Discovering 1 range and 1 IP')
  expect(discoverySplitLine(withMachines(skipDiscovery(started()), 5))).toBe('Discovered 3 ranges')
  expect([discoveryContainers(sampleReady()), discoverySplitLine(sampleReady())]).toEqual([0, null])
})

test('a machine that is offline is not counted, and a start-end range is a range', () => {
  const offline = started()
  const down = { ...offline, machines: offline.machines.map((m) => ({ ...m, status: 'offline' as const })) }
  expect([discoveryContainers(down), discoverySplitLine(down)]).toEqual([0, 'Discovering 3 ranges'])
  expect(discoverySplitLine(scanning('10.10.0.1-10.10.0.200\n10.10.30.7\n10.10.30.9'))).toBe('Discovering 1 range and 2 IPs')
})

test('1,024 addresses are one container and the next address makes two', () => {
  const full = scanning('10.10.0.0/22')
  const over = scanning('10.10.0.0/22\n10.10.8.1')
  expect([discoveryContainers(full), discoverySplitLine(full)]).toEqual([1, 'Discovering 1 range'])
  expect([discoveryContainers(over), discoverySplitLine(over)]).toEqual([2, 'Discovering 1 range and 1 IP · split across 2 containers to finish faster'])
})

// The first discovery done, then a range added in step 2 and saved: a scan of only that range runs.
const adding = (range: string) => {
  const done = skipDiscovery(started())
  return applyLiveMonitor(setTargetsText(done, `${done.monitor.targetsText}\n${range}`))
}

test('while a scan of added ranges runs, the line is about that scan and not the finished discovery', () => {
  const added = adding('10.20.0.0/16')
  expect(extraScanView(added)?.running).toBe(true)
  expect([discoveryContainers(added), discoverySplitLine(added)])
    .toEqual([4, 'Discovering 1 range · split across 4 containers to finish faster'])
  // Its containers are worked out from its own addresses: a /24 is not split, and a machine adds 4 more.
  expect(discoverySplitLine(adding('172.16.5.0/24'))).toBe('Discovering 1 range')
  expect(discoverySplitLine(withMachines(added, 1))).toBe('Discovering 1 range · split across 8 containers to finish faster')
})

test('once the scan of added ranges ends, the line is of everything discovered', () => {
  let scanned = adding('10.20.0.0/16')
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) scanned = advanceExtraScan(scanned)
  expect(extraScanView(scanned)?.running).toBe(false)
  expect(discoverySplitLine(scanned)).toBe('Discovered 4 ranges')
})

test('a cluster\'s ranges count as ranges, except inside the main list\'s', () => {
  const dataCenter = testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21')
  expect(discoverySplitLine(startDiscovery(withCluster(sampleReady(), dataCenter)))).toMatch(/^Discovering 3 ranges/)
  const outside = withCluster(sampleReady(), testCluster('dr', 'DR site', '10.220.0.0/22'))
  expect(discoverySplitLine(startDiscovery(outside))).toMatch(/^Discovering 4 ranges/)
})
test('a finished discovery counts a cluster outside the main list too', () => {
  const outside = withCluster(sampleReady(), testCluster('dr', 'DR site', '10.220.0.0/22\n10.220.8.7'))
  expect(discoverySplitLine(skipDiscovery(startDiscovery(outside)))).toBe('Discovered 4 ranges and 1 IP')
})
test('the containers of a running scan of added ranges leave out what a cluster\'s Never scan takes off', () => {
  // DR site's /20 (4,096 addresses) with its first /21 never scanned, then that /21 scanned by itself,
  // then half of it skipped again.
  const dr = testCluster('dr', 'DR site', '10.220.0.0/20', { neverScanText: '10.220.0.0/21' })
  const done = skipDiscovery(startDiscovery(withCluster(sampleReady(), dr)))
  const scanning = applyLiveMonitor(changeCluster(done, 'dr', { neverScanText: '' }))
  expect([discoveryContainers(scanning), extraScanView(scanning)?.ranges]).toEqual([2, ['10.220.0.0/21']])
  const less = applyLiveMonitor(changeCluster(scanning, 'dr', { neverScanText: '10.220.0.0/22' }))
  expect([extraScanView(less)?.running, extraScanView(less)?.ranges]).toEqual([true, ['10.220.0.0/21']])
  expect(discoveryContainers(less)).toBe(1)
})
