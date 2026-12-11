import { ACME_SITES, STORE_BLOCKS } from '../../../sample/acmeRetail'
import type { SiteKind } from '../../../sample/acmeRetail'
import type { NetworkAgentState } from '../types'
import { addressNumber, ipFromNumber } from './inventory'
import type { Device } from './inventory'
import {
  COLLECTOR_CAPACITY, COLLECTOR_LIMIT, capacityAtLoads, capacityAtSettings, snmpLoadsOutsideClusters,
  totalLoad,
} from './load'
import type { LoadedDevice } from './load'
import { oncePerState } from './memo'

// Step 6, "Go live": the ranges of addresses the collector plan is built from. A collector takes
// whole subnets where it can, so the plan packs ranges and not single devices. Each range is a unit:
// the SNMP devices that sit in it, and what they load together. The devices are grouped by the
// range they sit in (a block of stores, the HQ's subnet, a data center's, or a /24), but the range
// a unit shows can be narrower than that group: see shownBlock. Nothing here is saved. The units
// are worked out from snmpLoadsOutsideClusters, so changing a polling interval or the metrics of a
// profile in step 4 changes them too, and a device that is only pinged or sits in a cluster is in none
// of them (a cluster's devices are packed by clusterPlan.ts, with this file's buildUnits and
// packUnits). Every function here is pure. The units of a state are worked out in one pass and kept
// for as long as the state lives.

// One range of addresses to pack into a collector, and what sits in it.
export interface PlanUnit {
  // The range, like "10.64.0.0/22". For a block of stores it is the smallest range that covers the
  // /26 of each store that has a monitored device in it, so a scan of one store shows that store's
  // /26 and not the whole block. The HQ, a data center and the rest show their whole subnet.
  cidr: string
  // What sits there: "HQ", "data center", "15 stores" ("1 store" for one), or "other" for devices
  // outside every range the plan knows. A part of a halved range is labelled by what is in the part.
  // That is the same as the whole for the HQ, a data center and the rest, but a block of stores is
  // counted again for each part, so the /23 cut from a block of 15 stores says "8 stores".
  label: string
  // How many SNMP devices are in the range, and what they load together.
  devices: number
  load: number
  // Null for a range kept whole. For a part of a range that was too big for one collector and was
  // halved: the range it was cut from, shown as `cidr` is, and what sits in the whole of it ("15
  // stores"), and which part this is of how many, counting from 1 in address order ("part 1 of 2:
  // too big for one collector"). Read-only, because `Readonly<PlanUnit>` is shallow and would leave
  // it open to change.
  split: Readonly<{ from: string; part: number; of: number; label: string }> | null
}

// A range of addresses as numbers: its first address, and the bits its network takes (the 22 in
// "10.64.0.0/22"), so it holds 2 ** (32 - bits) addresses.
interface Block {
  start: number
  bits: number
}

// How many addresses a range holds.
const sizeOf = ({ bits }: Block): number => 2 ** (32 - bits)

// Whether an address is in a range.
const holds = (block: Block, address: number): boolean =>
  address >= block.start && address < block.start + sizeOf(block)

// "10.64.0.0/22" as numbers. It is only given the ranges of the sample, which are well formed.
function blockOf(cidr: string): Block {
  const [address, bits] = cidr.split('/')
  return { start: addressNumber(address), bits: Number(bits) }
}

// A range as the text of a CIDR: the way back from blockOf.
const cidrOf = (block: Block): string => `${ipFromNumber(block.start)}/${block.bits}`

// A range the plan keeps together, and the kind of place it is, which decides its label.
interface Home {
  cidr: string
  block: Block
  kind: SiteKind | 'other'
}

// The ranges the sample keeps together, in the order they are looked up: the blocks of stores, then
// the subnet of the HQ and of each data center. The /26 of a single store is not one of them: the
// stores of a block share a collector.
const HOMES: ReadonlyArray<Readonly<Home>> = [
  ...STORE_BLOCKS.map(({ cidr }): Home => ({ cidr, block: blockOf(cidr), kind: 'store' })),
  ...ACME_SITES.filter(({ kind }) => kind !== 'store').map(
    ({ subnet, kind }): Home => ({ cidr: subnet, block: blockOf(subnet), kind }),
  ),
]

// The range an address is kept in: the block of stores that holds it, else the subnet of the HQ or
// data center that holds it, else the /24 it sits in. It goes by the address and never by the name
// of the site a device is said to be at. This is what groups devices into a unit, and it stays the
// same whichever stores of a block are monitored. The range a unit shows can be narrower
// (shownBlock).
function homeOf(address: number): Home {
  const known = HOMES.find(({ block }) => holds(block, address))
  if (known !== undefined) return known
  const block: Block = { start: Math.floor(address / 256) * 256, bits: 24 }
  return { cidr: cidrOf(block), block, kind: 'other' }
}

// The range a device with this address is kept in, as a CIDR: 10.64.21.14 is in the block of
// stores "10.64.20.0/22", 10.10.25.3 in the HQ's "10.10.24.0/22", 10.10.3.9 in the data center's
// "10.10.0.0/20", and 10.200.1.7, which nothing holds, in its own "10.200.1.0/24". This is the
// range that groups the device, not always the range its unit shows: when only some stores of a
// block are monitored, the unit shows the smaller range that covers them. An address that is not
// an address stops with an error.
export function unitCidrOf(ip: string): string {
  return homeOf(addressNumber(ip)).cidr
}

// What a unit needs to know of a device that loads a collector: where it is (its address and its site)
// and what it loads. A monitored device (LoadedDevice) is one, and so is a device that answers only
// ping, which has no more than an id, an address and a site.
export interface PlacedLoad {
  device: Readonly<Pick<Device, 'id' | 'ip' | 'siteId'>>
  load: number
}

// A monitored device with its address as a number, so it can be put in the right half of a range
// without reading the address again.
interface Member {
  address: number
  entry: Readonly<PlacedLoad>
}

// A range, and the members that sit in it.
interface Part {
  block: Block
  members: Member[]
}

// How far apart two loads can be and still count as the same load. A load is a sum of decimals (a
// Ping only device loads 0.1, a device polled every 300 s 0.2), and a computer adds those with a
// little noise: 0.1 and 0.2 make 0.30000000000000004. The noise is far under this, and loads that
// really differ are far over it.
const LOAD_TOLERANCE = 1e-9

// Whether a load fits in the room there is for it, allowing for the noise of adding decimals.
// Halving a range and packing the units both ask this, so they agree on what fits: a range whose
// devices load the limit plus rounding noise is kept whole, and packing takes it whole too.
const fits = (load: number, room: number): boolean => load <= room + LOAD_TOLERANCE

// What the members load together.
const loadOf = (members: ReadonlyArray<Member>): number =>
  totalLoad(members.map(({ entry }) => entry))

// What sits in a range, in the words the plan uses: a whole range, or one part cut from it, given the
// members that sit in it. A block of stores is counted by the stores that have a monitored device in
// it, so a store whose devices are all left out is not counted. A kind added to SiteKind fails to
// compile here until it is given a label.
function labelOf(kind: Home['kind'], members: ReadonlyArray<Member>): string {
  switch (kind) {
    case 'hq':
      return 'HQ'
    case 'datacenter':
      return 'data center'
    case 'other':
      return 'other'
    case 'store': {
      const stores = new Set(members.map(({ entry }) => entry.device.siteId)).size
      return stores === 1 ? '1 store' : `${stores} stores`
    }
    default: {
      const unmapped: never = kind
      throw new Error(`The kind of range "${String(unmapped)}" has no label`)
    }
  }
}

// How many bits the network of a store's range takes: each store has a /26 to itself.
const STORE_BITS = 26

// The range to show for some members that sit in a range (`block`, a whole range or one part cut
// from it). A block of stores is shown as the smallest range that covers the /26 of each store the
// members sit in: one store shows its /26, two stores side by side their /25, and stores further
// apart the smallest range that holds them all. The sample's blocks, with all their stores, come
// out as the whole block. The range shown is never wider than `block`, so a part cut finer than a
// store's /26 is shown as it was cut. The HQ, a data center and the rest are shown whole: they are
// one subnet each and not made of stores. Only what is shown narrows. What groups the devices into
// a unit, `block`, does not. The members are never none.
function shownBlock(kind: Home['kind'], block: Block, members: ReadonlyArray<Member>): Block {
  if (kind !== 'store' || block.bits >= STORE_BITS) return block
  let first = Number.POSITIVE_INFINITY
  let last = 0
  for (const { address } of members) {
    first = Math.min(first, address)
    last = Math.max(last, address)
  }
  for (let bits = STORE_BITS; bits > block.bits; bits--) {
    const size = 2 ** (32 - bits)
    if (Math.floor(first / size) === Math.floor(last / size)) {
      return { start: Math.floor(first / size) * size, bits }
    }
  }
  return block
}

// Halves a range along its CIDR for as long as its devices load more than `limit` (by `fits`, so a
// hair over it from rounding is not more): a /20 into two /21s, each of those into two /22s, and so
// on, with the devices going to the half their address is in. A half with no device in it is
// dropped. The parts come back in address order. Halving stops early when it cannot help: at one
// device, which no cut makes smaller, and at a single address.
function halve(part: Part, limit: number): Part[] {
  const { block, members } = part
  if (members.length < 2 || block.bits >= 32 || fits(loadOf(members), limit)) return [part]
  const bits = block.bits + 1
  const middle = block.start + sizeOf({ start: block.start, bits })
  const halves: Part[] = [
    { block: { start: block.start, bits }, members: members.filter((m) => m.address < middle) },
    { block: { start: middle, bits }, members: members.filter((m) => m.address >= middle) },
  ]
  return halves.filter((half) => half.members.length > 0).flatMap((half) => halve(half, limit))
}

// A whole range, with the monitored devices that sit in it, before it is halved.
interface Whole {
  home: Home
  members: Member[]
}

// The units one whole range gives: the range itself when its devices fit in one collector, else
// the parts it is halved into, numbered in address order. Each unit shows the range of its own
// devices (shownBlock), and each part is labelled by its own devices, since a part of a block of
// stores holds fewer stores than the block. A part carries the label of the whole range in its
// split, and the range of the whole as it is shown.
function unitsOf({ home, members }: Whole, limit: number): PlanUnit[] {
  const halved = halve({ block: home.block, members }, limit)
  // Halving that ends in a single part has cut nothing, so the range stays whole.
  const parts = halved.length > 1 ? halved : [{ block: home.block, members }]
  const whole = labelOf(home.kind, members)
  const from = cidrOf(shownBlock(home.kind, home.block, members))
  return parts.map((part, i) => ({
    cidr: cidrOf(shownBlock(home.kind, part.block, part.members)),
    label: labelOf(home.kind, part.members),
    devices: part.members.length,
    load: loadOf(part.members),
    split: parts.length > 1 ? { from, part: i + 1, of: parts.length, label: whole } : null,
  }))
}

// The units for some monitored devices, when a collector takes at most `limit` load. The devices
// are grouped by the range unitCidrOf gives their address, and each group is a unit, which shows
// the range of the devices in it (a block of stores shows only the stores it holds). A unit that
// loads more than the limit is halved until every part fits, so a subnet is split across
// collectors only when it alone is bigger than one collector can handle. The units come back in
// address order.
export function buildUnits(
  loads: ReadonlyArray<Readonly<PlacedLoad>>,
  limit: number,
): PlanUnit[] {
  const wholes = new Map<string, Whole>()
  for (const entry of loads) {
    const address = addressNumber(entry.device.ip)
    const home = homeOf(address)
    let whole = wholes.get(home.cidr)
    if (whole === undefined) {
      whole = { home, members: [] }
      wholes.set(home.cidr, whole)
    }
    whole.members.push({ address, entry })
  }
  return [...wholes.values()]
    .sort((a, b) => a.home.block.start - b.home.block.start)
    .flatMap((whole) => unitsOf(whole, limit))
}

// The SNMP devices of a state that sit in no cluster, in units for collectors that take
// COLLECTOR_LIMIT each. The devices that are only pinged are for the Ping only machines, and the
// ones in a cluster are for its machines (clusterPlan.ts), so neither is in a unit.
function buildPlanUnits(s: NetworkAgentState): ReadonlyArray<Readonly<PlanUnit>> {
  return buildUnits(snmpLoadsOutsideClusters(s), COLLECTOR_LIMIT)
}

// The units of a state, in address order. They are worked out once for each state, so a screen that
// asks on every render does not group the devices again. The array and its entries are shared by
// everyone who asks about the state, so they are read-only. There are none until a device is found.
export const planUnits = oncePerState(buildPlanUnits)

// The collector plan: the units packed into collectors. A collector takes whole units where it can,
// so several small subnets share one collector and a subnet is split across collectors only when it
// is alone bigger than one collector can take (buildUnits has already halved those). The plan is
// worked out from the units, so changing a polling interval or the metrics of a profile in step 4
// re-sizes it. The plan is shared by everyone who asks about the state, so it is read-only.

// One collector of the plan: the ranges it takes and the devices in them.
export interface PlannedCollector {
  // "collector-1", numbered in the order of the plan.
  readonly id: string
  // The name the screens show: "Collector 1".
  readonly name: string
  // The ranges it takes, in address order.
  readonly ranges: ReadonlyArray<Readonly<PlanUnit>>
  // How many SNMP devices are in those ranges, and what they load together.
  readonly devices: number
  readonly load: number
}

// A range that was too big for one collector and is split across several: the range as a unit
// shows it (a block of stores shows only the stores it holds), what sits in all of it ("15
// stores", where each part says its own count), how many SNMP devices it holds, and the parts
// it was cut into, in address order.
export interface PlanSplit {
  readonly cidr: string
  readonly label: string
  readonly devices: number
  readonly parts: ReadonlyArray<Readonly<PlanUnit>>
}

// The plan for the SNMP devices of a state.
export interface CollectorPlan {
  // How many devices the plan covers (the monitored ones among those found that are polled with
  // SNMP, not the ones only pinged), and what they load together.
  readonly devices: number
  readonly load: number
  // How many devices one collector can take at the settings now.
  readonly capacity: number
  // The SNMP collectors, in the order of their first range's address. There are none while nothing
  // is monitored.
  readonly collectors: ReadonlyArray<Readonly<PlannedCollector>>
  // The ranges that are split across collectors, in address order.
  readonly splits: ReadonlyArray<Readonly<PlanSplit>>
  // What the plan would be if every device were polled half as often: one collector could take
  // `capacity` devices, and `collectors` of them would do the work. With no SNMP device the
  // capacity is twice the 1,030 it is now.
  readonly whatIf: { readonly capacity: number; readonly collectors: number }
}

// Whether two loads are the same load, allowing for the noise of adding decimals: units that load the
// same are put in address order, and the rest by load.
const sameLoad = (a: number, b: number): boolean => Math.abs(a - b) <= LOAD_TOLERANCE

// The first address of a unit's range as a number, to put units in address order.
const startOf = ({ cidr }: Readonly<PlanUnit>): number => blockOf(cidr).start

// For sorting units into address order.
const byAddress = (a: Readonly<PlanUnit>, b: Readonly<PlanUnit>): number => startOf(a) - startOf(b)

// A collector being filled: the units it holds so far, and how much more load it can take. The room
// goes below zero for a collector that was opened for a unit over the limit, and then nothing fits.
interface Filling {
  units: PlanUnit[]
  room: number
}

// Packs units into collectors that take at most `limit` load each, by best fit decreasing: the
// units go in largest load first, with units of the same load in address order, and each goes into
// the collector that has the least room left and still fits it, else into a new collector. A unit
// that is over the limit on its own (one device can be) fits nowhere and so gets a collector to
// itself, with nothing beside it. The groups come back with each group's units in address order and
// the groups in the order of their first unit's address, so the same units give the same groups
// whichever order they are handed over in.
export function packUnits(units: readonly PlanUnit[], limit: number): PlanUnit[][] {
  const largestFirst = [...units].sort((a, b) =>
    sameLoad(a.load, b.load) ? byAddress(a, b) : b.load - a.load,
  )
  const collectors: Filling[] = []
  for (const unit of largestFirst) {
    let best: Filling | undefined
    for (const collector of collectors) {
      if (!fits(unit.load, collector.room)) continue
      // A collector with the same room as the best so far does not replace it, so the one opened
      // first is the one that is filled.
      if (best === undefined || collector.room < best.room - LOAD_TOLERANCE) best = collector
    }
    if (best === undefined) {
      best = { units: [], room: limit }
      collectors.push(best)
    }
    best.units.push(unit)
    best.room -= unit.load
  }
  return collectors
    .map((collector) => collector.units.sort(byAddress))
    .sort((a, b) => byAddress(a[0], b[0]))
}

// The sum of a number taken from each item.
function sumOf<T>(items: ReadonlyArray<T>, pick: (item: T) => number): number {
  let total = 0
  for (const item of items) total += pick(item)
  return total
}

// A group of units from packUnits as the collector it makes, which is number `place` of the plan,
// counting from 1.
function collectorOf(ranges: PlanUnit[], place: number): PlannedCollector {
  return {
    id: `collector-${place}`,
    name: `Collector ${place}`,
    ranges,
    devices: sumOf(ranges, ({ devices }) => devices),
    load: totalLoad(ranges),
  }
}

// The ranges that were halved to make some of the units, each with the parts that came of it. The
// units are in address order, so the splits are too. A range is labelled as its parts say the whole
// is (their split), since each part's own label says only what is in the part.
export function splitsOf(units: ReadonlyArray<Readonly<PlanUnit>>): PlanSplit[] {
  const ranges = new Map<string, { label: string; parts: Readonly<PlanUnit>[] }>()
  for (const unit of units) {
    const { split } = unit
    if (split === null) continue
    const range = ranges.get(split.from)
    if (range === undefined) ranges.set(split.from, { label: split.label, parts: [unit] })
    else range.parts.push(unit)
  }
  return [...ranges].map(([cidr, { label, parts }]) => ({
    cidr,
    label,
    devices: sumOf(parts, ({ devices }) => devices),
    parts,
  }))
}

// What the plan would be if every device were polled half as often. An SNMP device then loads half
// as much, so a collector could take twice the devices and fewer of them would be needed. It takes
// the loads of the SNMP devices only: a device that is only pinged is on no collector, and its load
// does not follow its interval (PING_LOAD) in any case. The units are made again from the new loads
// before they are packed, so a range that was too big for one collector and no longer is stays
// whole, and nothing is split that no longer needs to be. With no devices, or none that loads
// anything, capacityAtLoads has no load to divide by and gives the plain capacity, so the what-if
// gives twice that, as it does in every other state.
function whatIfOf(loads: ReadonlyArray<Readonly<LoadedDevice>>): CollectorPlan['whatIf'] {
  const slowed = loads.map((entry) => ({ ...entry, load: entry.load / 2 }))
  const anythingLoads = totalLoad(slowed) > 0
  return {
    capacity: anythingLoads ? capacityAtLoads(slowed) : 2 * COLLECTOR_CAPACITY,
    collectors: packUnits(buildUnits(slowed, COLLECTOR_LIMIT), COLLECTOR_LIMIT).length,
  }
}

// The plan for the SNMP devices of a state that sit in no cluster: its units packed into collectors.
function buildCollectorPlan(s: NetworkAgentState): CollectorPlan {
  const loads = snmpLoadsOutsideClusters(s)
  const units = planUnits(s)
  return {
    devices: loads.length,
    load: totalLoad(loads),
    capacity: capacityAtSettings(s),
    collectors: packUnits(units, COLLECTOR_LIMIT).map((ranges, i) => collectorOf(ranges, i + 1)),
    splits: splitsOf(units),
    whatIf: whatIfOf(loads),
  }
}

// The plan of a state. It is worked out once for each state, so a screen that asks on every render
// does not pack the devices again. The plan and everything in it is shared by everyone who asks
// about the state, so it is read-only. With no device polled with SNMP there are no collectors, and
// no splits. It covers the devices in no cluster only: each cluster has its plan (clusterPlans).
export const collectorPlan = oncePerState(buildCollectorPlan)
