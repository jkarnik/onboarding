import { ACME_SITES, STORE_BLOCKS } from '../../../sample/acmeRetail'
import type { SiteKind } from '../../../sample/acmeRetail'
import type { NetworkAgentState } from '../types'
import { addressNumber, ipFromNumber } from './inventory'
import { COLLECTOR_LIMIT, monitoredLoads } from './load'
import type { LoadedDevice } from './load'
import { oncePerState } from './memo'

// Step 6, "Go live": the ranges of addresses the collector plan is built from. A collector takes
// whole subnets where it can, so the plan packs ranges and not single devices. Each range is a unit:
// the monitored devices that sit in it, and what they load together. Nothing here is saved. The
// units are worked out from monitoredLoads, so changing a polling interval or the metrics of a
// profile in step 4 changes them too. Every function here is pure. The units of a state are worked
// out in one pass and kept for as long as the state lives.

// One range of addresses to pack into a collector, and what sits in it.
export interface PlanUnit {
  // The range, like "10.64.0.0/22".
  cidr: string
  // What sits there: "HQ", "data center", "15 stores" ("1 store" for one), or "other" for devices
  // outside every range the plan knows. A part of a halved range keeps the label of the whole.
  label: string
  // How many monitored devices are in the range, and what they load together.
  devices: number
  load: number
  // Null for a range kept whole. For a part of a range that was too big for one collector and was
  // halved: the range it was cut from, and which part this is of how many, counting from 1 in
  // address order ("part 1 of 2: too big for one collector").
  split: { from: string; part: number; of: number } | null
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
// of the site a device is said to be at.
function homeOf(address: number): Home {
  const known = HOMES.find(({ block }) => holds(block, address))
  if (known !== undefined) return known
  const block: Block = { start: Math.floor(address / 256) * 256, bits: 24 }
  return { cidr: cidrOf(block), block, kind: 'other' }
}

// The range a device with this address is kept in, as a CIDR: 10.64.21.14 is in the block of
// stores "10.64.20.0/22", 10.10.25.3 in the HQ's "10.10.24.0/22", 10.10.3.9 in the data center's
// "10.10.0.0/20", and 10.200.1.7, which nothing holds, in its own "10.200.1.0/24". An address that
// is not an address stops with an error.
export function unitCidrOf(ip: string): string {
  return homeOf(addressNumber(ip)).cidr
}

// A monitored device with its address as a number, so it can be put in the right half of a range
// without reading the address again.
interface Member {
  address: number
  entry: Readonly<LoadedDevice>
}

// A range, and the members that sit in it.
interface Part {
  block: Block
  members: Member[]
}

// What the members load together.
function loadOf(members: ReadonlyArray<Member>): number {
  let total = 0
  for (const { entry } of members) total += entry.load
  return total
}

// What sits in a whole range, in the words the plan uses. A block of stores is counted by the
// stores that have a monitored device in it, so a store whose devices are all left out is not
// counted.
function labelOf(kind: Home['kind'], members: ReadonlyArray<Member>): string {
  if (kind === 'hq') return 'HQ'
  if (kind === 'datacenter') return 'data center'
  if (kind === 'other') return 'other'
  const stores = new Set(members.map(({ entry }) => entry.device.siteId)).size
  return stores === 1 ? '1 store' : `${stores} stores`
}

// Halves a range along its CIDR for as long as its devices load more than `limit`: a /20 into two
// /21s, each of those into two /22s, and so on, with the devices going to the half their address is
// in. A half with no device in it is dropped. The parts come back in address order. Halving stops
// early when it cannot help: at one device, which no cut makes smaller, and at a single address.
function halve(part: Part, limit: number): Part[] {
  const { block, members } = part
  if (members.length < 2 || block.bits >= 32 || loadOf(members) <= limit) return [part]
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
// the parts it is halved into, numbered in address order. Every part has the label of the whole.
function unitsOf({ home, members }: Whole, limit: number): PlanUnit[] {
  const label = labelOf(home.kind, members)
  const halved = halve({ block: home.block, members }, limit)
  // Halving that ends in a single part has cut nothing, so the range stays whole.
  const parts = halved.length > 1 ? halved : [{ block: home.block, members }]
  return parts.map((part, i) => ({
    cidr: cidrOf(part.block),
    label,
    devices: part.members.length,
    load: loadOf(part.members),
    split: parts.length > 1 ? { from: home.cidr, part: i + 1, of: parts.length } : null,
  }))
}

// The units for some monitored devices, when a collector takes at most `limit` load. The devices
// are grouped by the range unitCidrOf gives their address, and each group is a unit. A unit that
// loads more than the limit is halved until every part fits, so a subnet is split across
// collectors only when it alone is bigger than one collector can handle. The units come back in
// address order.
export function buildUnits(
  loads: ReadonlyArray<Readonly<LoadedDevice>>,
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

// The monitored devices of a state, in units for collectors that take COLLECTOR_LIMIT each.
function buildPlanUnits(s: NetworkAgentState): ReadonlyArray<Readonly<PlanUnit>> {
  return buildUnits(monitoredLoads(s), COLLECTOR_LIMIT)
}

// The units of a state, in address order. They are worked out once for each state, so a screen that
// asks on every render does not group the devices again. The array and its entries are shared by
// everyone who asks about the state, so they are read-only. There are none until a device is found.
export const planUnits = oncePerState(buildPlanUnits)
