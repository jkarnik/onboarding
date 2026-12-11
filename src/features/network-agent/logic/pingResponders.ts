import { ACME_SITES } from '../../../sample/acmeRetail'
import { LAB_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES } from '../data/scheduled'
import { buildInventory, ipFromNumber } from './inventory'
import { inTargets, ipToNumber, parseTargets } from './targets'

// The 542 devices that answer a ping and not SNMP: the sample's second kind of find. They are records
// of their own and not devices of the inventory, so none joins the devices found (foundDevices), which
// phase 14's list by model is built from, and none has a model for that list to count. discovery.ts
// reads them (pingRespondersFound), so this file builds them without importing discovery.ts.

export interface PingResponder {
  /** `dev-10229` to `dev-10770`, in address order, after the 10,214 devices of the inventory. */
  id: string
  ip: string
  /** The id of the site whose range holds the address. */
  siteId: string
}

const PING_ONLY_COUNT = 542
const FIRST_NUMBER = 10229

// The Lab's ranges. No ping responder sits in them, so the Lab, which scans only these, still finds its
// 68 devices and no more, as phase 15 set the Lab's counts (a ping responder would add to what answers).
const LAB_RANGES = parseTargets(LAB_TARGETS_TEXT).entries

// The addresses of a site's range that no device holds, in order: the inventory's devices and the
// scheduled discovery's, and not the Lab's ranges. The first address of a range is its network address
// and the last its broadcast address, so neither is free.
function freeAddresses(subnet: string, taken: ReadonlySet<number>): number[] {
  const { start, end } = parseTargets(subnet).entries[0]
  const free: number[] = []
  for (let address = start + 1; address < end; address++) {
    if (!taken.has(address) && !inTargets(LAB_RANGES, address)) free.push(address)
  }
  return free
}

// How many of `count` each site takes, given how many free addresses each has: one at a time to each site
// in turn, going round again until all are placed, and passing over a site with none left. So every site
// with a free address has some, and the HQ and the data centers, with the most free addresses, are the
// ones still taking them in the last rounds. Nothing is random: the same sites always give the same.
function quotas(freeCounts: readonly number[], count: number): number[] {
  const quota = freeCounts.map(() => 0)
  let left = count
  while (left > 0) {
    const before = left
    freeCounts.forEach((free, i) => {
      if (left > 0 && quota[i] < free) {
        quota[i]++
        left--
      }
    })
    if (left === before) throw new Error(`The sites have no room for ${count} ping responders`)
  }
  return quota
}

// `count` of the addresses, at an even stride through the list, the first one included. A site's
// responders sit all through its free range and not in one block.
const spaced = (free: readonly number[], count: number): number[] =>
  Array.from({ length: count }, (_, j) => free[Math.floor((j * free.length) / count)])

function buildPingResponders(): PingResponder[] {
  const taken = new Set([...buildInventory(), ...SCHEDULED_DEVICES].map(({ ip }) => ipToNumber(ip) ?? -1))
  const free = ACME_SITES.map((site) => freeAddresses(site.subnet, taken))
  const quota = quotas(free.map((addresses) => addresses.length), PING_ONLY_COUNT)
  const placed = ACME_SITES.flatMap((site, i) =>
    spaced(free[i], quota[i]).map((address) => ({ address, siteId: site.id })),
  )
  return placed
    .sort((a, b) => a.address - b.address)
    .map(({ address, siteId }, i) => ({ id: `dev-${FIRST_NUMBER + i}`, ip: ipFromNumber(address), siteId }))
}

// The 542 devices, in address order, at free addresses of the sites' ranges: the sample's three /16
// ranges hold them, and the separate network (10.200.0.0/16) none, as nothing answers there. Shared by
// every consumer, so typed read-only.
export const PING_RESPONDERS: ReadonlyArray<Readonly<PingResponder>> = buildPingResponders()
