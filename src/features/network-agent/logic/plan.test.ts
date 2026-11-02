import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { devicesInRange, setMonitorMode, setPolling } from './devices'
import { skipDiscovery, startDiscovery } from './discovery'
import { addExclusionRule } from './exclusions'
import { connectAgentNow } from './install'
import { COLLECTOR_LIMIT, monitoredLoads } from './load'
import type { LoadedDevice } from './load'
import { fillSampleMonitor } from './monitor'
import { buildUnits, planUnits, unitCidrOf } from './plan'
import type { PlanUnit } from './plan'
import { startSetup } from './setup'
import { ipToNumber } from './targets'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 9,870 devices are found.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The sample's DC01 range, which holds 1,420 devices in two halves of 710.
const DC01 = '10.10.0.0/20'

// A monitored device and what it loads.
type Loaded = Readonly<LoadedDevice>

// A monitored device like `device`, with an id and an address of its own, loading `load`.
const loadedAt = (device: Loaded['device'], id: string, ip: string, load = 1): Loaded => ({
  device: { ...device, id, ip },
  load,
})

// The same loads with every one of them doubled, as if every device polled twice as often.
const doubled = (loads: ReadonlyArray<Loaded>): LoadedDevice[] =>
  loads.map(({ device, load }) => ({ device, load: load * 2 }))

// The units that were cut from one bigger range, in the order they were returned.
const partsOf = (units: ReadonlyArray<PlanUnit>, from: string): PlanUnit[] =>
  units.filter((unit) => unit.split?.from === from)

test("a device's unit is its store block, else its HQ or data-center subnet, else its /24", () => {
  expect(unitCidrOf('10.64.21.14')).toBe('10.64.20.0/22')
  expect(unitCidrOf('10.10.25.3')).toBe('10.10.24.0/22')
  expect(unitCidrOf('10.10.3.9')).toBe(DC01)
  expect(unitCidrOf('10.64.60.5')).toBe('10.64.60.0/24')
  expect(unitCidrOf('10.200.1.7')).toBe('10.200.1.0/24')
})

test('the first and last address of a unit are in it, and the next one is not', () => {
  expect(unitCidrOf('10.64.20.0')).toBe('10.64.20.0/22')
  expect(unitCidrOf('10.64.23.255')).toBe('10.64.20.0/22')
  expect(unitCidrOf('10.64.24.0')).toBe('10.64.24.0/22')
  expect(unitCidrOf('10.64.32.1')).toBe('10.64.32.0/24')
  // The block of 4 stores is one /24, 10.64.60.0 to 10.64.60.255. The next /24 is not in it.
  expect(unitCidrOf('10.64.60.255')).toBe('10.64.60.0/24')
  expect(unitCidrOf('10.64.61.5')).toBe('10.64.61.0/24')
  expect(unitCidrOf('10.10.15.255')).toBe(DC01)
  expect(unitCidrOf('10.10.16.0')).toBe('10.10.16.0/21')
  expect(unitCidrOf('10.10.23.255')).toBe('10.10.16.0/21')
  expect(unitCidrOf('10.10.24.0')).toBe('10.10.24.0/22')
  expect(unitCidrOf('10.10.27.255')).toBe('10.10.24.0/22')
  expect(unitCidrOf('10.10.28.0')).toBe('10.10.28.0/24')
})

test('an address that is not an address has no unit', () => {
  expect(() => unitCidrOf('10.64.21')).toThrow('Not an IP address: 10.64.21')
  expect(() => unitCidrOf('')).toThrow('Not an IP address')
})

// A unit of the sample at its settings as they ship, where every device loads 1.
const sampleUnit = (
  cidr: string, devices: number, label: string, split: PlanUnit['split'] = null,
): PlanUnit => ({ cidr, label, devices, load: devices, split })

test("the sample's units", () => {
  expect(planUnits(discovered())).toEqual([
    // DC01 has 1,420 devices, too many for one collector, so its range is halved. DC02's 860 fit.
    sampleUnit('10.10.0.0/21', 710, 'data center', { from: DC01, part: 1, of: 2 }),
    sampleUnit('10.10.8.0/21', 710, 'data center', { from: DC01, part: 2, of: 2 }),
    sampleUnit('10.10.16.0/21', 860, 'data center'),
    sampleUnit('10.10.24.0/22', 640, 'HQ'),
    // The stores are kept in the blocks they sit in, 14 or 15 stores to a block.
    sampleUnit('10.64.0.0/22', 868, '15 stores'),
    sampleUnit('10.64.4.0/22', 852, '15 stores'),
    sampleUnit('10.64.8.0/22', 846, '15 stores'),
    sampleUnit('10.64.12.0/22', 840, '15 stores'),
    sampleUnit('10.64.16.0/22', 832, '14 stores'),
    sampleUnit('10.64.20.0/22', 830, '14 stores'),
    sampleUnit('10.64.24.0/22', 826, '14 stores'),
    sampleUnit('10.64.28.0/22', 824, '14 stores'),
    sampleUnit('10.64.60.0/24', 232, '4 stores'),
  ])
})

test('there are no units before a device is found', () => {
  expect(planUnits(sampleReady())).toEqual([])
  expect(buildUnits([], COLLECTOR_LIMIT)).toEqual([])
})

test('the units of a state are worked out once, and a new state has its own', () => {
  const s = discovered()
  expect(planUnits(s)).toBe(planUnits(s))
  expect(planUnits(setMonitorMode(s, ['dev-1'], 'ignored'))).not.toBe(planUnits(s))
})

// The first and the last address of a unit's range, as numbers.
const startOf = ({ cidr }: PlanUnit): number => ipToNumber(cidr.split('/')[0]) ?? Number.NaN
const endOf = (unit: PlanUnit): number =>
  startOf(unit) + 2 ** (32 - Number(unit.cidr.split('/')[1])) - 1

// The units stand in address order, and no range reaches into the next.
const standInOrder = (units: ReadonlyArray<PlanUnit>): boolean =>
  units.every((unit, i) => i === 0 || startOf(unit) > endOf(units[i - 1]))

// The parts DC01 is halved into when every device loads 2, with the devices in each. Its devices sit
// in 10.10.0.0/22 and 10.10.8.0/22 only, so the parts come out uneven.
const DC01_PARTS = [
  ['10.10.0.0/24', 255], ['10.10.1.0/24', 256], ['10.10.2.0/23', 199],
  ['10.10.8.0/24', 255], ['10.10.9.0/24', 256], ['10.10.10.0/23', 199],
] as const

test('a range halves until each part fits', () => {
  const units = buildUnits(doubled(monitoredLoads(discovered())), COLLECTOR_LIMIT)

  // DC01 now loads 2,840, and each of its halves is still over 875, so they are halved again and
  // again. The parts that hold no device (10.10.4.0/22 and 10.10.12.0/22) are dropped.
  expect(partsOf(units, DC01)).toEqual(
    DC01_PARTS.map(([cidr, devices], i) => ({
      cidr, label: 'data center', devices, load: devices * 2,
      split: { from: DC01, part: i + 1, of: 6 },
    })),
  )

  // A block of 15 stores is cut in three, and each part keeps the label of the whole range.
  const stores = [['10.64.0.0/24', 232], ['10.64.1.0/24', 232], ['10.64.2.0/23', 404]] as const
  expect(partsOf(units, '10.64.0.0/22')).toEqual(
    stores.map(([cidr, devices], i) => ({
      cidr, label: '15 stores', devices, load: devices * 2,
      split: { from: '10.64.0.0/22', part: i + 1, of: 3 },
    })),
  )

  // No part is over the limit, no device is lost or counted twice, and the ranges stay in order.
  expect(units.every(({ load }) => load <= COLLECTOR_LIMIT)).toBe(true)
  expect(units.reduce((sum, { devices }) => sum + devices, 0)).toBe(9870)
  expect(units.reduce((sum, { load }) => sum + load, 0)).toBe(19740)
  expect(standInOrder(units)).toBe(true)
})

test("left-out devices don't count", () => {
  const base = discovered()
  const dc02 = devicesInRange(base, '10.10.16.0/21') ?? []
  expect(dc02).toHaveLength(860)

  // Every device of DC02 ignored: its range has no unit, and the other twelve are as they were.
  const ignored = planUnits(setMonitorMode(base, dc02, 'ignored'))
  expect(ignored.map(({ cidr }) => cidr)).not.toContain('10.10.16.0/21')
  expect(ignored).toEqual(planUnits(base).filter(({ cidr }) => cidr !== '10.10.16.0/21'))
  // A rule that removes the range leaves the same units.
  expect(planUnits(addExclusionRule(base, 'range', '10.10.16.0/21'))).toEqual(ignored)

  // Some of its devices ignored: the unit stays and counts what is left.
  const some = planUnits(setMonitorMode(base, dc02.slice(0, 100), 'ignored'))
  expect(some.filter(({ cidr }) => cidr === '10.10.16.0/21')).toEqual([
    sampleUnit('10.10.16.0/21', 760, 'data center'),
  ])
})

test('the units follow the polling interval set in step 4', () => {
  const base = discovered()
  const dc01 = devicesInRange(base, DC01) ?? []
  const polledEvery = (seconds: 30 | 120) => planUnits(setPolling(base, dc01, seconds))

  // Polled every 30 seconds, DC01's devices load 2 each, so its range is cut into the six parts.
  const fast = partsOf(polledEvery(30), DC01)
  expect(fast.map(({ cidr }) => cidr)).toEqual(DC01_PARTS.map(([cidr]) => cidr))
  // Polled every 120 seconds they load 0.5 each: 710 in all, so the range is no longer cut, and
  // the sample's 13 units become 12.
  const slow = polledEvery(120)
  expect(slow).toHaveLength(12)
  expect(slow.find(({ cidr }) => cidr === DC01)).toEqual({
    cidr: DC01, label: 'data center', devices: 1420, load: 710, split: null,
  })
})

test("a unit's load is what its devices load, so Ping only devices weigh little", () => {
  const base = discovered()
  const dc01 = devicesInRange(base, DC01) ?? []
  const whole = planUnits(setMonitorMode(base, dc01, 'ping')).filter(({ cidr }) => cidr === DC01)

  // 1,420 devices at 0.1 each load about 142, so DC01 is not halved.
  expect(whole).toHaveLength(1)
  expect(whole[0]).toMatchObject({ devices: 1420, split: null })
  expect(whole[0].load).toBeCloseTo(142, 6)
})

test('a unit is labelled by the stores that have monitored devices in it', () => {
  const base = discovered()
  const stores = ACME_SITES.filter(({ kind }) => kind === 'store')
  const loadsOfStores = (count: number): Loaded[] => {
    const ids = new Set(stores.slice(0, count).map(({ id }) => id))
    return monitoredLoads(base).filter(({ device }) => ids.has(device.siteId))
  }
  const labels = (loads: ReadonlyArray<Loaded>) =>
    buildUnits(loads, COLLECTOR_LIMIT).map(({ cidr, label }) => [cidr, label])

  // The first stores share the first block, and one store is "1 store".
  expect(labels(loadsOfStores(1))).toEqual([['10.64.0.0/22', '1 store']])
  expect(labels(loadsOfStores(2))).toEqual([['10.64.0.0/22', '2 stores']])
  // A store with every device ignored is not counted.
  const first = devicesInRange(base, stores[0].subnet) ?? []
  expect(first.length).toBeGreaterThan(0)
  const left = planUnits(setMonitorMode(base, first, 'ignored'))
  expect(left.find(({ cidr }) => cidr === '10.64.0.0/22')).toEqual(
    sampleUnit('10.64.0.0/22', 868 - first.length, '14 stores'),
  )
})

test('an address no known range holds gets its own /24, labelled other', () => {
  const [{ device }] = monitoredLoads(discovered())
  const at = (id: string, ip: string) => loadedAt(device, id, ip)
  const units = buildUnits(
    [at('a', '10.200.2.5'), at('b', '10.200.1.7'), at('c', '10.200.1.99')],
    COLLECTOR_LIMIT,
  )
  expect(units).toEqual([sampleUnit('10.200.1.0/24', 2, 'other'), sampleUnit('10.200.2.0/24', 1, 'other')])
})

test("a device's unit goes by its address, not by the site it is named for", () => {
  const base = discovered()
  const stores = ACME_SITES.filter(({ kind }) => kind === 'store')
  const storeLoad = monitoredLoads(base).find(({ device }) => device.siteId === stores[0].id)
  if (storeLoad === undefined) throw new Error('The first store has no monitored device')
  const moved = { device: { ...storeLoad.device, ip: '10.10.25.3' }, load: 1 }
  expect(buildUnits([moved], COLLECTOR_LIMIT)).toEqual([sampleUnit('10.10.24.0/22', 1, 'HQ')])
})

// The 868 devices of the first block of stores, each loading 1.
const firstBlock = (): Loaded[] =>
  monitoredLoads(discovered()).filter(({ device }) => unitCidrOf(device.ip) === '10.64.0.0/22')

test('a range that loads exactly the limit is kept whole', () => {
  expect(buildUnits(firstBlock(), 868)).toEqual([sampleUnit('10.64.0.0/22', 868, '15 stores')])
  const over = buildUnits(firstBlock(), 867)
  expect(over.length).toBeGreaterThan(1)
  expect(over.every(({ load }) => load <= 867)).toBe(true)
})

test('however small the limit, every part fits and holds each device once', () => {
  const block = firstBlock()
  expect(block).toHaveLength(868)

  // Each device loads 1, so a limit of 100 cuts the block into parts of at most 100 devices.
  const parts = buildUnits(block, 100)
  expect(parts.length).toBeGreaterThan(8)
  expect(parts.every(({ load, devices }) => load <= 100 && devices > 0)).toBe(true)
  expect(parts.reduce((sum, { devices }) => sum + devices, 0)).toBe(868)
  expect(standInOrder(parts)).toBe(true)
  // Every device is in the range of exactly one part, and a part's label is the whole block's.
  const holders = block.map(({ device }) => {
    const address = ipToNumber(device.ip) ?? Number.NaN
    return parts.filter((part) => startOf(part) <= address && address <= endOf(part)).length
  })
  expect(holders.every((count) => count === 1)).toBe(true)
  expect(new Set(parts.map(({ label }) => label))).toEqual(new Set(['15 stores']))
  expect(new Set(parts.map(({ split }) => split?.of))).toEqual(new Set([parts.length]))
})

test('a range is halved only while halving helps', () => {
  // The first device found is the HQ's, and the HQ's range is 10.10.24.0/22.
  const [{ device }] = monitoredLoads(discovered())
  const hq = unitCidrOf(device.ip)
  expect(hq).toBe('10.10.24.0/22')
  const heavy = (id: string, ip: string, load: number) => loadedAt(device, id, ip, load)

  // One device over the limit by itself cannot be made smaller, so its range stays whole.
  expect(buildUnits([heavy('a', device.ip, 900)], COLLECTOR_LIMIT)).toEqual([
    { cidr: hq, label: 'HQ', devices: 1, load: 900, split: null },
  ])
  // Two devices at one address cannot be told apart, so the range stays whole.
  const twins = [heavy('a', device.ip, 600), heavy('b', device.ip, 600)]
  expect(buildUnits(twins, COLLECTOR_LIMIT)).toEqual([
    { cidr: hq, label: 'HQ', devices: 2, load: 1200, split: null },
  ])
  // A heavy device and a light one are parted by the first cut that parts them. The heavy one,
  // alone in its half and still over the limit, is not cut down to its own address.
  const parted = [heavy('a', '10.10.24.5', 900), heavy('b', '10.10.26.9', 10)]
  expect(buildUnits(parted, COLLECTOR_LIMIT)).toEqual([
    { cidr: '10.10.24.0/23', label: 'HQ', devices: 1, load: 900, split: { from: hq, part: 1, of: 2 } },
    { cidr: '10.10.26.0/23', label: 'HQ', devices: 1, load: 10, split: { from: hq, part: 2, of: 2 } },
  ])
})
