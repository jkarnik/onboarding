import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { devicesInRange } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { addExclusionRule, excludeDevices } from './exclusions'
import { connectAgentNow } from './install'
import { COLLECTOR_LIMIT, monitoredLoads, totalLoad } from './load'
import type { LoadedDevice } from './load'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { buildUnits, collectorPlan, packUnits, planUnits, unitCidrOf } from './plan'
import type { PlanUnit } from './plan'
import { setDefault, setOverride } from './polling'
import { profileIdOf } from './profiles'
import { startSetup } from './setup'
import { ipToNumber } from './targets'
import { pollEvery } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found, 9,870 of them monitored.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The sample's DC01 range, which holds 1,420 devices in two halves of 710.
const DC01 = '10.10.0.0/20'

// A monitored device and what it loads.
type Loaded = Readonly<LoadedDevice>

// A monitored device like `device`, with an id and an address of its own, loading `load` on SNMP.
const loadedAt = (device: Loaded['device'], id: string, ip: string, load = 1): Loaded => ({
  device: { ...device, id, ip },
  mode: 'snmp',
  load,
})

// The same loads with every one of them doubled, as if every device polled twice as often.
const doubled = (loads: ReadonlyArray<Loaded>): LoadedDevice[] =>
  loads.map((entry) => ({ ...entry, load: entry.load * 2 }))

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

// What a half of DC01 says of the split it came from: the data center, cut in two.
const dcHalf = (part: 1 | 2): NonNullable<PlanUnit['split']> => ({
  from: DC01, part, of: 2, label: 'data center',
})

test("the sample's units", () => {
  expect(planUnits(discovered())).toEqual([
    // DC01 has 1,420 devices, too many for one collector, so its range is halved. DC02's 860 fit.
    sampleUnit('10.10.0.0/21', 710, 'data center', dcHalf(1)),
    sampleUnit('10.10.8.0/21', 710, 'data center', dcHalf(2)),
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
  expect(planUnits(excludeDevices(s, ['dev-1']))).not.toBe(planUnits(s))
})

// The first and the last address of a unit's range, as numbers.
const startOf = ({ cidr }: { cidr: string }): number =>
  ipToNumber(cidr.split('/')[0]) ?? Number.NaN
const endOf = (unit: { cidr: string }): number =>
  startOf(unit) + 2 ** (32 - Number(unit.cidr.split('/')[1])) - 1

// The ranges stand in address order, and no range reaches into the next.
const standInOrder = (units: ReadonlyArray<{ cidr: string }>): boolean =>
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
      split: { from: DC01, part: i + 1, of: 6, label: 'data center' },
    })),
  )

  // A block of 15 stores is cut in three. Each part is labelled by the stores in it (four in each
  // /24, the other seven in the /23) and carries the label of the whole block.
  const stores = [
    ['10.64.0.0/24', 232, '4 stores'], ['10.64.1.0/24', 232, '4 stores'],
    ['10.64.2.0/23', 404, '7 stores'],
  ] as const
  expect(partsOf(units, '10.64.0.0/22')).toEqual(
    stores.map(([cidr, devices, label], i) => ({
      cidr, label, devices, load: devices * 2,
      split: { from: '10.64.0.0/22', part: i + 1, of: 3, label: '15 stores' },
    })),
  )

  // No part is over the limit, no device is lost or counted twice, and the ranges stay in order.
  expect(units.every(({ load }) => load <= COLLECTOR_LIMIT)).toBe(true)
  expect(units.reduce((sum, { devices }) => sum + devices, 0)).toBe(9870)
  expect(totalLoad(units)).toBe(19740)
  expect(standInOrder(units)).toBe(true)
})

test("left-out devices don't count", () => {
  const base = discovered()
  const dc02 = devicesInRange(base, '10.10.16.0/21') ?? []
  expect(dc02).toHaveLength(860)

  // Every device of DC02 excluded: its range has no unit, and the other twelve are as they were.
  const excluded = planUnits(excludeDevices(base, dc02))
  expect(excluded.map(({ cidr }) => cidr)).not.toContain('10.10.16.0/21')
  expect(excluded).toEqual(planUnits(base).filter(({ cidr }) => cidr !== '10.10.16.0/21'))
  // A rule that removes the range leaves the same units.
  expect(planUnits(addExclusionRule(base, 'range', '10.10.16.0/21'))).toEqual(excluded)

  // Some of its devices excluded: the unit stays and counts what is left.
  const some = planUnits(excludeDevices(base, dc02.slice(0, 100)))
  expect(some.filter(({ cidr }) => cidr === '10.10.16.0/21')).toEqual([
    sampleUnit('10.10.16.0/21', 760, 'data center'),
  ])
})

test('the units follow the polling interval of the profiles', () => {
  const base = discovered()
  const polledEvery = (seconds: 30 | 120) => planUnits(pollEvery(base, seconds))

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

test("a unit holds the devices polled with SNMP, so devices that are only pinged are in none", () => {
  // Ping-only devices are on the Ping only machines, not the SNMP ones, so the units leave them out.
  // They used to sit in a unit at 0.1 each, which counted them on an SNMP collector.
  const base = discovered()
  // The profiles of DC01's devices with SNMP off: all 1,420 of its devices are only pinged, so DC01 is
  // not a unit at all. A few of those profiles have devices elsewhere too, and those are only pinged as well.
  const inDc01 = new Set(devicesInRange(base, DC01) ?? [])
  const profiles = new Set(foundDevices(base).filter(({ id }) => inDc01.has(id)).map(profileIdOf))
  const pinged = [...profiles].reduce((s, profile) => setOverride(s, profile, 'snmp', 'off'), base)
  expect(planUnits(pinged).filter(({ cidr }) => cidr === DC01)).toHaveLength(0)
  const snmpDevices = monitoredLoads(pinged).filter(({ mode }) => mode === 'snmp').length
  expect(planUnits(pinged).reduce((n, { devices }) => n + devices, 0)).toBe(snmpDevices)

  // A unit with devices of both kinds holds only the ones on SNMP. Of the 868 devices of the first
  // block of stores, 628 are Poly phones, which are only pinged with SNMP off for them, and the other
  // 240 load 1 each.
  const phones = setOverride(base, 'poly-vvx', 'snmp', 'off')
  const block = planUnits(phones).find(({ cidr }) => cidr === '10.64.0.0/22')
  const loads = monitoredLoads(phones).filter(({ device }) => unitCidrOf(device.ip) === '10.64.0.0/22')
  expect(loads.filter(({ mode }) => mode === 'ping')).toHaveLength(628)
  expect(block).toMatchObject({ devices: 240, load: 240, split: null })
  expect(block?.load).toBeCloseTo(totalLoad(loads.filter(({ mode }) => mode === 'snmp')), 6)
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

  // The first stores share the first block, and one store is "1 store". The range shown is that of
  // the stores held: the first store's /26, and the /25 the first two stores' /26s make together.
  expect(labels(loadsOfStores(1))).toEqual([['10.64.0.0/26', '1 store']])
  expect(labels(loadsOfStores(2))).toEqual([['10.64.0.0/25', '2 stores']])
  // A store with every device excluded is not counted.
  const first = devicesInRange(base, stores[0].subnet) ?? []
  expect(first).toHaveLength(stores[0].naDevices + 2) // its devices and its 2 cameras, which are found but not monitored
  const left = planUnits(excludeDevices(base, first))
  expect(left.find(({ cidr }) => cidr === '10.64.0.0/22')).toEqual(
    sampleUnit('10.64.0.0/22', 868 - stores[0].naDevices, '14 stores'),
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
  const moved = { ...storeLoad, device: { ...storeLoad.device, ip: '10.10.25.3' } }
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
  // Every device is in the range of exactly one part, and every part carries the whole block's label.
  const holders = block.map(({ device }) => {
    const address = ipToNumber(device.ip) ?? Number.NaN
    return parts.filter((part) => startOf(part) <= address && address <= endOf(part)).length
  })
  expect(holders.every((count) => count === 1)).toBe(true)
  expect(new Set(parts.map(({ split }) => split?.label))).toEqual(new Set(['15 stores']))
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
    {
      cidr: '10.10.24.0/23', label: 'HQ', devices: 1, load: 900,
      split: { from: hq, part: 1, of: 2, label: 'HQ' },
    },
    {
      cidr: '10.10.26.0/23', label: 'HQ', devices: 1, load: 10,
      split: { from: hq, part: 2, of: 2, label: 'HQ' },
    },
  ])
})

// A unit to pack that sits at `cidr` and loads `load`. What sits there and how many devices it has
// do not matter to the packing.
const loading = (cidr: string, load: number): PlanUnit => ({
  cidr, label: 'other', devices: 1, load, split: null,
})

// The loads in each collector's group, to see how the units were put together.
const loadsIn = (groups: ReadonlyArray<ReadonlyArray<PlanUnit>>): number[][] =>
  groups.map((group) => group.map(({ load }) => load))

test('best fit: a unit goes where it leaves the least room', () => {
  // Loads 500, 400, 300 and 200 at 875 to a collector. 500 and 400 cannot share one. 300 fits
  // beside either and leaves the least room beside the 500, and then 200 fits only beside the 400.
  const units = [500, 400, 300, 200].map((load, i) => loading(`10.64.${i}.0/24`, load))
  expect(loadsIn(packUnits(units, 875))).toEqual([[500, 300], [400, 200]])

  // Best fit and not first fit: 20 fits beside the 600 and beside the 550 and 300, and goes where
  // there is least room, which is with the 550 and 300.
  const more = [600, 550, 300, 20].map((load, i) => loading(`10.64.${i}.0/24`, load))
  expect(loadsIn(packUnits(more, 875))).toEqual([[600], [550, 300, 20]])
})

test('equal loads go in address order', () => {
  // Three units of 400, given out of order: the two lowest share a collector, whichever way round.
  const [low, middle, high] = ['10.64.0.0/22', '10.64.4.0/22', '10.64.8.0/22'].map((cidr) =>
    loading(cidr, 400),
  )
  expect(packUnits([high, low, middle], 875)).toEqual([[low, middle], [high]])
  expect(packUnits([middle, high, low], 875)).toEqual([[low, middle], [high]])

  // A unit that fits two collectors equally well goes to the one that was opened first, which holds
  // the lower of the two equal units.
  const first = loading('10.64.0.0/22', 500)
  const second = loading('10.64.8.0/22', 500)
  const small = loading('10.64.20.0/22', 375)
  expect(packUnits([second, small, first], 875)).toEqual([[first, small], [second]])
})

test('collectors and their ranges stand in address order, whatever order the units come in', () => {
  const units = planUnits(discovered())
  const groups = packUnits(units, COLLECTOR_LIMIT)
  expect(groups).toHaveLength(12)
  // The HQ's range comes before the store block that shares its collector.
  expect(groups[3].map(({ cidr }) => cidr)).toEqual(['10.10.24.0/22', '10.64.60.0/24'])
  expect(groups.every((group) => standInOrder(group))).toBe(true)
  expect(standInOrder(groups.map(([first]) => first))).toBe(true)
  // Every unit is in one collector and in no other.
  expect(groups.flat()).toHaveLength(units.length)
  expect(new Set(groups.flat())).toEqual(new Set(units))

  // Handed over backwards, or in any other order, the units are packed the same way.
  expect(packUnits([...units].reverse(), COLLECTOR_LIMIT)).toEqual(groups)
  const shuffled = units.map((_, i) => units[(i * 5) % units.length])
  expect(new Set(shuffled).size).toBe(units.length)
  expect(packUnits(shuffled, COLLECTOR_LIMIT)).toEqual(groups)
})

test('a unit over the limit on its own gets a collector of its own', () => {
  // One device can load more than a collector takes. Nothing is put beside it, however little that
  // weighs, and it is not lost.
  const big = loading('10.64.0.0/24', 900)
  const small = loading('10.64.1.0/24', 10)
  const other = loading('10.64.2.0/24', 20)
  expect(packUnits([big], 875)).toEqual([[big]])
  expect(packUnits([big, small, other], 875)).toEqual([[big], [small, other]])
  expect(packUnits([small, other, big], 875)).toEqual([[big], [small, other]])
  // Two of them do not share a collector either.
  const huge = loading('10.64.3.0/24', 950)
  expect(packUnits([huge, small, big, other], 875)).toEqual([[big], [small, other], [huge]])
})

test('no units need no collectors', () => {
  expect(packUnits([], COLLECTOR_LIMIT)).toEqual([])
})

test('loads that are not whole numbers are compared with a little room for rounding', () => {
  // 0.3 less 0.2 is 0.09999999999999998, which is under 0.1, but 0.1 and 0.2 still fit in 0.3.
  const units = [loading('10.64.0.0/24', 0.1), loading('10.64.1.0/24', 0.2)]
  expect(loadsIn(packUnits(units, 0.3))).toEqual([[0.1, 0.2]])
  // A real excess is still one.
  expect(loadsIn(packUnits(units, 0.29))).toEqual([[0.1], [0.2]])

  // 0.1 + 0.2 is 0.30000000000000004. Next to 0.3 it is an equal load, so the two go in address
  // order, and the lower one is the one that fits beside the 0.4 in a limit of 0.7.
  const exact = loading('10.64.0.0/24', 0.3)
  const rounded = loading('10.64.1.0/24', 0.1 + 0.2)
  const heavy = loading('10.64.2.0/24', 0.4)
  expect(packUnits([rounded, heavy, exact], 0.7)).toEqual([[exact, heavy], [rounded]])
})

// The ranges and devices of the sample's twelve collectors, in order. Every sample device loads 1,
// so a collector's load is its devices.
const SAMPLE_COLLECTORS = [
  [['10.10.0.0/21'], 710],
  [['10.10.8.0/21'], 710],
  [['10.10.16.0/21'], 860],
  [['10.10.24.0/22', '10.64.60.0/24'], 872],
  [['10.64.0.0/22'], 868],
  [['10.64.4.0/22'], 852],
  [['10.64.8.0/22'], 846],
  [['10.64.12.0/22'], 840],
  [['10.64.16.0/22'], 832],
  [['10.64.20.0/22'], 830],
  [['10.64.24.0/22'], 826],
  [['10.64.28.0/22'], 824],
] as const

// What each collector of a plan is called and holds: its id and name, the ranges it takes, its
// devices and its load.
const holdings = (plan: ReturnType<typeof collectorPlan>) =>
  plan.collectors.map(({ id, name, ranges, devices, load }) => [
    id, name, ranges.map(({ cidr }) => cidr), devices, load,
  ])

test("the sample's plan", () => {
  const plan = collectorPlan(discovered())
  expect(holdings(plan)).toEqual(
    SAMPLE_COLLECTORS.map(([ranges, devices], i) => [
      `collector-${i + 1}`, `Collector ${i + 1}`, ranges, devices, devices,
    ]),
  )
  expect(plan).toMatchObject({ devices: 9870, load: 9870, capacity: 1030 })

  // The one range that is too big for a collector is DC01's, in the two halves of 710.
  expect(plan.splits).toEqual([
    {
      cidr: DC01,
      label: 'data center',
      devices: 1420,
      parts: [
        sampleUnit('10.10.0.0/21', 710, 'data center', dcHalf(1)),
        sampleUnit('10.10.8.0/21', 710, 'data center', dcHalf(2)),
      ],
    },
  ])
  // At twice the interval a collector takes twice the devices, and six do the work of twelve.
  expect(plan.whatIf).toEqual({ capacity: 2060, collectors: 6 })
})

test('at the defaults the plan needs 12 SNMP machines', () => {
  // The spec's 12 SNMP machines are the plan's 12 collectors. The defaults are Ping on beside SNMP,
  // each every 60 s, and no profile with a setting of its own.
  const s = discovered()
  expect(s.polling).toEqual({
    defaults: { ping: { on: true, seconds: 60 }, snmp: { on: true, seconds: 60 } },
    overrides: {},
    offlineAfter: 3,
  })
  // Ping adds nothing to an SNMP device's load, so the 9,870 devices load 1 each, which takes 12
  // collectors of 875 and no fewer.
  const plan = collectorPlan(s)
  expect(plan).toMatchObject({ devices: 9870, load: 9870, capacity: 1030 })
  expect(plan.collectors).toHaveLength(12)
  expect(Math.ceil(9870 / COLLECTOR_LIMIT)).toBe(12)

  // So the plan is the same with Ping every 10 s, and so it is when Ping is asked to be off: that is
  // passed over, since Ping is always on.
  expect(collectorPlan(setDefault(s, 'ping', { on: false, seconds: 60 }))).toEqual(plan)
  expect(collectorPlan(setDefault(s, 'ping', { on: true, seconds: 10 }))).toEqual(plan)
})

test("a collector's ranges are the units of the state, each in one collector", () => {
  const s = discovered()
  const plan = collectorPlan(s)
  const ranges = plan.collectors.flatMap((collector) => collector.ranges)
  expect(new Set(ranges)).toEqual(new Set(planUnits(s)))
  expect(ranges).toHaveLength(planUnits(s).length)
  // The parts of a split range are the same units too, one in each of the first two collectors.
  expect(plan.splits[0].parts[0]).toBe(plan.collectors[0].ranges[0])
  expect(plan.splits[0].parts[1]).toBe(plan.collectors[1].ranges[0])
})

test('a narrower scan', () => {
  // Discovery of one block of stores only: one collector, and nothing is split.
  const scanned = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/22')))
  const plan = collectorPlan(scanned)
  expect(holdings(plan)).toEqual([['collector-1', 'Collector 1', ['10.64.0.0/22'], 868, 868]])
  expect(plan).toMatchObject({ devices: 868, load: 868, capacity: 1030, splits: [] })
  expect(plan.whatIf).toEqual({ capacity: 2060, collectors: 1 })
})

test('nothing monitored', () => {
  // Polling half as often would let a collector poll twice as many, here as in every other state.
  const none = {
    devices: 0, load: 0, capacity: 1030, collectors: [], splits: [],
    whatIf: { capacity: 2060, collectors: 0 },
  }
  const base = discovered()
  // Every device excluded.
  const excluded = excludeDevices(base, foundDevices(base).map(({ id }) => id))
  expect(collectorPlan(excluded)).toEqual(none)
  // No device found yet.
  expect(collectorPlan(sampleReady())).toEqual(none)
})

// The sum of a number taken from each item.
const sumOf = <T>(items: ReadonlyArray<T>, pick: (item: T) => number): number =>
  items.reduce((total, item) => total + pick(item), 0)

test('the polling intervals of the profiles re-size the plan', () => {
  const base = discovered()

  // Every profile polling every 120 s: half the load, so DC01 is no longer split and six collectors
  // do the work of twelve.
  const slow = collectorPlan(pollEvery(base, 120))
  expect(slow).toMatchObject({ devices: 9870, load: 4935, capacity: 2060 })
  expect(slow.collectors).toHaveLength(6)
  expect(slow.splits).toEqual([])
  expect(sumOf(slow.collectors, ({ devices }) => devices)).toBe(9870)

  // The biggest profile, 5,030 Poly VVX phones, polled every 30 s: they load 2 each, 14,900 in all,
  // which takes at least 18 collectors of 875 and so more than the twelve of the sample.
  const fast = collectorPlan(setOverride(base, 'poly-vvx', 'snmp', 30))
  expect(fast).toMatchObject({ devices: 9870, load: 14900, capacity: 680 })
  expect(fast.collectors.length).toBeGreaterThan(12)
  expect(fast.collectors.length).toBeGreaterThanOrEqual(Math.ceil(14900 / COLLECTOR_LIMIT))
  expect(fast.collectors.map(({ id }) => id)).toEqual(
    fast.collectors.map((_, i) => `collector-${i + 1}`),
  )
  // Every device is on a collector, and none is over the limit.
  expect(sumOf(fast.collectors, ({ devices }) => devices)).toBe(9870)
  expect(totalLoad(fast.collectors)).toBe(14900)
  expect(fast.collectors.every(({ load }) => load <= COLLECTOR_LIMIT)).toBe(true)
})

test('SNMP every 120 s halves the load', () => {
  // The SNMP default at 120 s: every device polls half as often, so it loads 0.5, a collector takes
  // twice the devices, and 6 SNMP machines do the work of 12.
  const slow = setDefault(discovered(), 'snmp', { on: true, seconds: 120 })
  const plan = collectorPlan(slow)
  expect(plan).toMatchObject({ devices: 9870, load: 4935, capacity: 2060, splits: [] })
  expect(plan.collectors).toHaveLength(6)

  // A profile with an interval of its own does not follow the default: the Poly phones, at their own
  // 60 s, keep their load of 1 each, so the load is 5,030 + 4,840 × 0.5 and the plan lies between.
  const own = collectorPlan(setOverride(slow, 'poly-vvx', 'snmp', 60))
  expect(own).toMatchObject({ devices: 9870, load: 7450, capacity: 1360 })
  expect(own.collectors).toHaveLength(11)
  expect(own.collectors.length).toBeGreaterThanOrEqual(Math.ceil(7450 / COLLECTOR_LIMIT))
})

test('every range that is split is listed with its parts, in address order', () => {
  const { splits, collectors } = collectorPlan(setOverride(discovered(), 'poly-vvx', 'snmp', 30))
  expect(splits.length).toBeGreaterThan(1)
  expect(splits.map(({ cidr }) => cidr)).toContain(DC01)
  expect(splits.map(({ cidr }) => cidr)).toContain('10.64.0.0/22')
  for (const { cidr, label, devices, parts } of splits) {
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every(({ split }) => split?.from === cidr && split.of === parts.length)).toBe(true)
    expect(parts.map(({ split }) => split?.part)).toEqual(parts.map((_, i) => i + 1))
    expect(parts.every(({ split }) => split?.label === label)).toBe(true)
    expect(devices).toBe(sumOf(parts, (part) => part.devices))
  }
  // The ranges come in address order, and each part is in one of the collectors.
  expect(standInOrder(splits)).toBe(true)
  const placed = new Set(collectors.flatMap((collector) => collector.ranges))
  expect(splits.every(({ parts }) => parts.every((part) => placed.has(part)))).toBe(true)
})

// How many stores a label counts: 15 for "15 stores", 1 for "1 store".
const storesIn = (label: string): number => Number.parseInt(label, 10)

// Whether a label counts stores, as against naming the HQ, a data center or the rest.
const countsStores = (label: string): boolean => /^\d+ stores?$/.test(label)

// The most stores a range can hold, a store being a /26: a /23 holds eight, and a range smaller than
// a /26 can hold a part of one store.
const mostStores = (cidr: string): number => Math.max(1, 2 ** (26 - Number(cidr.split('/')[1])))

test("a split block's parts count their own stores", () => {
  // The Ruckus ICX switches polled every 30 s load twice as much, so three blocks of stores are
  // each cut into two /23s. The first block has 15 stores: eight in its first /23, seven in its second.
  const ruckus = setOverride(discovered(), 'ruckus-icx', 'snmp', 30)
  const block = '10.64.0.0/22'
  const parts = partsOf(planUnits(ruckus), block)
  expect(parts.map(({ cidr, label }) => [cidr, label])).toEqual([
    ['10.64.0.0/23', '8 stores'], ['10.64.2.0/23', '7 stores'],
  ])
  // Each part and the split still name the whole block, with all its 15 stores.
  expect(parts.every(({ split }) => split?.label === '15 stores')).toBe(true)
  expect(collectorPlan(ruckus).splits.find(({ cidr }) => cidr === block)).toMatchObject({
    label: '15 stores', devices: 868,
  })

  // Every device polled every 30 s cuts all eight blocks of stores. Whatever the parts are, they add
  // up to the stores of their block, and none holds more stores than its range has room for.
  const base = discovered()
  const { splits } = collectorPlan(pollEvery(base, 30))
  const blocks = splits.filter(({ label }) => countsStores(label))
  expect(blocks).toHaveLength(8)
  for (const { label, parts: cut } of blocks) {
    expect(sumOf(cut, (part) => storesIn(part.label))).toBe(storesIn(label))
    for (const part of cut) expect(storesIn(part.label)).toBeLessThanOrEqual(mostStores(part.cidr))
  }

  // The HQ and the data centers have no stores to count: their parts are what the whole is.
  const others = splits.filter(({ label }) => !countsStores(label))
  expect(new Set(others.map(({ label }) => label))).toEqual(new Set(['data center', 'HQ']))
  for (const { label, parts: cut } of others) {
    expect(cut.every((part) => part.label === label)).toBe(true)
  }
})

test('the plan of a state is worked out once, and a new state has its own', () => {
  const s = discovered()
  expect(collectorPlan(s)).toBe(collectorPlan(s))
  const next = setOverride(s, 'poly-vvx', 'snmp', 30)
  expect(collectorPlan(next)).not.toBe(collectorPlan(s))
  expect(collectorPlan(s).collectors).toHaveLength(12)
  expect(collectorPlan(next).collectors.length).toBeGreaterThan(12)
})

test('the what-if makes the units again, so a range that needs no split stays whole', () => {
  // Four blocks of stores, with their 90 Ruckus R-series access points each polled every 30 s. Each
  // block loads about 960, a little more than a collector takes, so each is split in two, and seven
  // collectors are needed.
  const blocks = ['10.64.0.0/22', '10.64.4.0/22', '10.64.8.0/22', '10.64.12.0/22']
  const scanned = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/20')))
  const s = setOverride(scanned, 'ruckus-r-series', 'snmp', 30)
  const plan = collectorPlan(s)
  expect(plan.splits.map(({ cidr }) => cidr)).toEqual(blocks)
  expect(plan.collectors).toHaveLength(7)
  expect(plan).toMatchObject({ devices: 3406, load: 3406 + 4 * 90, capacity: 930 })

  // At twice the interval each block loads about 480 and is kept whole, and no two of those fit one
  // collector: four are needed, one for each block. Had the halves of each block only been halved
  // again, they would fit three to a collector and three would do.
  expect(plan.whatIf).toEqual({ capacity: 1860, collectors: 4 })
})

// What the what-if of a state says, beside the plan of the same state with every profile polling
// every 120 s, twice the 60 s it has now.
function whatIfAndTwiceTheInterval(s: NetworkAgentState) {
  const twice = collectorPlan(pollEvery(s, 120))
  return {
    whatIf: collectorPlan(s).whatIf,
    twice: { capacity: twice.capacity, collectors: twice.collectors.length },
  }
}

test('the what-if halves what SNMP devices load, and devices that are only pinged are not in it', () => {
  const base = discovered()
  // Every device on SNMP: the what-if is the plan with every interval doubled.
  expect(whatIfAndTwiceTheInterval(base)).toEqual({
    whatIf: { capacity: 2060, collectors: 6 }, twice: { capacity: 2060, collectors: 6 },
  })

  // The Poly phones with SNMP off are on no collector, so the what-if is about the other 4,840 devices
  // alone, and it is still the plan with every interval doubled: 2,060 to a collector, and 3 of them.
  // (Before the Ping only machines, the phones sat on the collectors at 0.1 each: 3,480 and 4.)
  const phones = setOverride(base, 'poly-vvx', 'snmp', 'off')
  expect(whatIfAndTwiceTheInterval(phones)).toEqual({
    whatIf: { capacity: 2060, collectors: 3 }, twice: { capacity: 2060, collectors: 3 },
  })

  // Everything with SNMP off, by the default: no collector is needed, so a longer interval saves
  // nothing and the what-if has no collector either. The capacity is the plain 1,030, and twice that
  // with nothing to average, as in every state without a load.
  const pinged = collectorPlan(setDefault(base, 'snmp', { on: false, seconds: 60 }))
  expect(pinged.capacity).toBe(1030)
  expect(pinged.collectors).toHaveLength(0)
  expect(pinged.whatIf).toEqual({ capacity: 2060, collectors: 0 })
})

test('a range that loads the limit plus rounding noise is kept whole, as packing keeps it', () => {
  // The HQ's range is 10.10.24.0/22. 0.1 and 0.2 add up to 0.30000000000000004, a hair over 0.3.
  const [{ device }] = monitoredLoads(discovered())
  const pair = [loadedAt(device, 'a', '10.10.24.5', 0.1), loadedAt(device, 'b', '10.10.26.9', 0.2)]
  const kept = buildUnits(pair, 0.3)
  expect(kept).toEqual([
    { cidr: '10.10.24.0/22', label: 'HQ', devices: 2, load: 0.1 + 0.2, split: null },
  ])
  // Packing takes that unit whole into a collector of 0.3, so the two checks agree.
  expect(packUnits(kept, 0.3)).toEqual([kept])
  // A real excess is still halved.
  expect(buildUnits(pair, 0.29).map(({ cidr }) => cidr)).toEqual(['10.10.24.0/23', '10.10.26.0/23'])
})

// The plan after discovery of only these targets, one to a line.
const scannedPlan = (targets: string) =>
  collectorPlan(skipDiscovery(startDiscovery(setTargetsText(sampleReady(), targets))))

test("a narrower scan shows the range of the stores it found, not the block's", () => {
  // One store's /26: its collector polls that /26, and not the /22 block the store sits in.
  const one = scannedPlan('10.64.0.0/26')
  expect(holdings(one)).toEqual([['collector-1', 'Collector 1', ['10.64.0.0/26'], 58, 58]])
  expect(one.collectors[0].ranges[0].label).toBe('1 store')

  // Two stores side by side make a /25. Two stores apart (10.64.0.0/26 and 10.64.1.64/26) are shown
  // as the smallest range that covers both, the /23.
  expect(holdings(scannedPlan('10.64.0.0/25'))[0][2]).toEqual(['10.64.0.0/25'])
  const apart = scannedPlan('10.64.0.0/26\n10.64.1.64/26')
  expect(holdings(apart)).toEqual([['collector-1', 'Collector 1', ['10.64.0.0/23'], 116, 116]])
  expect(apart.collectors[0].ranges[0].label).toBe('2 stores')

  // The whole block scanned is the whole block, as the sample has it.
  expect(holdings(scannedPlan('10.64.0.0/22'))[0][2]).toEqual(['10.64.0.0/22'])

  // A store the customer excludes is not held: with the last seven stores of the first block
  // excluded, the eight that are left make the block's first /23.
  const base = discovered()
  const lastSeven = new Set(
    ACME_SITES.filter(({ kind }) => kind === 'store').slice(8, 15).map(({ id }) => id),
  )
  const excluded = foundDevices(base).filter(({ siteId }) => lastSeven.has(siteId))
  const left = planUnits(excludeDevices(base, excluded.map(({ id }) => id)))
  expect(left.find(({ cidr }) => cidr.startsWith('10.64.0.0/'))).toEqual(
    sampleUnit('10.64.0.0/23', 464, '8 stores'),
  )

  // Only a block of stores is made of /26s. The HQ's subnet is one range, and is shown whole.
  expect(holdings(scannedPlan('10.10.24.0/24'))[0][2]).toEqual(['10.10.24.0/22'])
})

// The monitored devices of the first stores of the sample, in the order they were found.
const loadsOfFirstStores = (count: number): Loaded[] => {
  const stores = ACME_SITES.filter(({ kind }) => kind === 'store').slice(0, count)
  const ids = new Set(stores.map(({ id }) => id))
  return monitoredLoads(discovered()).filter(({ device }) => ids.has(device.siteId))
}

test('the parts of a split show the range of their own stores', () => {
  // Three stores of 58 devices cut into parts of 100 at most: the first /25 holds two stores and is
  // cut again, and the third store sits alone in the second /25. Its part is its /26.
  const parts = buildUnits(loadsOfFirstStores(3), 100)
  expect(parts.map(({ cidr, label }) => [cidr, label])).toEqual([
    ['10.64.0.0/26', '1 store'], ['10.64.0.64/26', '1 store'], ['10.64.0.128/26', '1 store'],
  ])
  // The split is of the range the three stores make, a /24, and not of the /22 block they sit in.
  expect(parts.map(({ split }) => split?.from)).toEqual(Array(3).fill('10.64.0.0/24'))
  expect(parts.map(({ split }) => split?.label)).toEqual(Array(3).fill('3 stores'))
})

test('a part finer than a store\'s /26 keeps the range the cut made', () => {
  // One store of 58 devices cut into parts of 20 at most: the parts are /28s, inside the store's
  // /26, and they are not widened back to it. Each device is in the range of exactly one part.
  const store = loadsOfFirstStores(1)
  const parts = buildUnits(store, 20)
  expect(parts.length).toBeGreaterThan(2)
  expect(parts.every(({ cidr }) => Number(cidr.split('/')[1]) > 26)).toBe(true)
  expect(standInOrder(parts)).toBe(true)
  const holders = store.map(({ device }) => {
    const address = ipToNumber(device.ip) ?? Number.NaN
    return parts.filter((part) => startOf(part) <= address && address <= endOf(part)).length
  })
  expect(holders.every((count) => count === 1)).toBe(true)
  expect(parts.reduce((sum, { devices }) => sum + devices, 0)).toBe(store.length)
})

test('devices that are only pinged leave the units and the collectors', () => {
  const base = discovered()
  const total = (units: ReadonlyArray<{ devices: number }>) => units.reduce((n, { devices }) => n + devices, 0)

  // Fifty-eight devices moved to ping only: the plan packs the 9,812 that are left, which still take
  // 12 collectors at 875, and each says it holds only the SNMP devices in it.
  const ids = monitoredLoads(base).filter((l) => l.device.category === 'pdu').slice(0, 58).map((l) => l.device.id)
  const moved = { ...base, review: { ...base.review, pingOnly: ids } }
  const plan = collectorPlan(moved)
  expect(plan).toMatchObject({ devices: 9812, load: 9812, capacity: 1030 })
  expect(plan.collectors).toHaveLength(12)
  expect(total(planUnits(moved))).toBe(9812)
  expect(total(plan.collectors)).toBe(9812)
  expect(plan.whatIf).toEqual({ capacity: 2060, collectors: 6 })

  // The phones with SNMP off: only the 4,840 other devices are packed, and their capacity is the plain
  // 1,030 because they load 1 each. The phones' 0.1 loads add nothing. Whole ranges go together, so
  // it takes 7 collectors and not the 6 that 4,840 over 875 comes to.
  const phones = collectorPlan(setOverride(base, 'poly-vvx', 'snmp', 'off'))
  expect(phones).toMatchObject({ devices: 4840, load: 4840, capacity: 1030 })
  expect(phones.collectors).toHaveLength(7)
  expect(total(phones.collectors)).toBe(4840)

  // Every device only pinged: nothing is on an SNMP machine, so there is no plan to make, and nothing
  // for polling half as often to save.
  const pinged = collectorPlan(setDefault(base, 'snmp', { on: false, seconds: 60 }))
  expect(pinged).toMatchObject({ devices: 0, load: 0, capacity: 1030, collectors: [], splits: [] })
  expect(pinged.whatIf).toEqual({ capacity: 2060, collectors: 0 })
})
