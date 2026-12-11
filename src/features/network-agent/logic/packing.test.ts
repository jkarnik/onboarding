import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { skipDiscovery, startDiscovery } from './discovery'
import { COLLECTOR_LIMIT, monitoredLoads, totalLoad } from './load'
import type { LoadedDevice } from './load'
import { buildUnits, packUnits } from './packing'
import type { PlanUnit } from './packing'
import { unitCidrOf } from './plan'
import { startSetup } from './setup'
import { ipToNumber } from './targets'
import { connectInRegion, filledSample } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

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

// A unit of the sample at its settings as they ship, where every device loads 1.
const sampleUnit = (
  cidr: string, devices: number, label: string, split: PlanUnit['split'] = null,
): PlanUnit => ({ cidr, label, devices, load: devices, split })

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
