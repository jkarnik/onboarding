import { expect, expectTypeOf, test } from 'vitest'
import { ACME_SITES, STORE_BLOCKS } from './acmeRetail'
import type { AcmeSite, SiteKind, SiteSource, StoreBlock } from './acmeRetail'

const storeSites = ACME_SITES.filter((site) => site.kind === 'store')
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const siteName = (site: AcmeSite) => `${site.state}-${site.city}-${site.code}`

test('has 123 sites: 1 HQ, 2 data centers, 120 stores', () => {
  const count = (kind: SiteKind) => ACME_SITES.filter((site) => site.kind === kind).length
  expect(ACME_SITES).toHaveLength(123)
  expect([count('hq'), count('datacenter'), count('store')]).toEqual([1, 2, 120])
  // In this order: the HQ, then the two data centers, then every store.
  const leading = ACME_SITES.slice(0, 3).map((site) => site.kind)
  expect(leading).toEqual(['hq', 'datacenter', 'datacenter'])
})

test('Network Agent devices add up to 9,870', () => {
  expect(sum(ACME_SITES.map((site) => site.naDevices))).toBe(9870)
  // 640 at the HQ, 1,420 and 860 in the data centers, 6,950 across the stores.
  expect(ACME_SITES.slice(0, 3).map((site) => site.naDevices)).toEqual([640, 1420, 860])
  expect(sum(storeSites.map((site) => site.naDevices))).toBe(6950)
})

test("each store block's stores add up to its devices", () => {
  expect(STORE_BLOCKS.map((block) => `${block.cidr} ${block.stores}/${block.devices}`)).toEqual([
    '10.64.0.0/22 15/868',
    '10.64.4.0/22 15/852',
    '10.64.8.0/22 15/846',
    '10.64.12.0/22 15/840',
    '10.64.16.0/22 14/832',
    '10.64.20.0/22 14/830',
    '10.64.24.0/22 14/826',
    '10.64.28.0/22 14/824',
    '10.64.60.0/24 4/232',
  ])
  // Stores fill the blocks in order. The remainder goes to the first stores of a block.
  let first = 0
  for (const { stores, devices } of STORE_BLOCKS) {
    const counts = storeSites.slice(first, first + stores).map((site) => site.naDevices)
    first += stores
    const base = Math.floor(devices / stores)
    expect(sum(counts)).toBe(devices)
    expect(counts).toEqual(counts.map((_, i) => (i < devices % stores ? base + 1 : base)))
  }
  expect(first).toBe(storeSites.length)
})

const NA_ONLY: SiteSource[] = ['network-agent']
const WITH_MERAKI: SiteSource[] = ['network-agent', 'cisco-meraki']
const WITH_MIST: SiteSource[] = ['network-agent', 'juniper-mist']

test('the eight sample stores are present with their sources', () => {
  const sample = storeSites.slice(0, 8).map((site) => ({
    name: siteName(site),
    meraki: site.merakiDevices,
    mist: site.mistDevices,
    sources: site.sources,
  }))
  expect(sample).toEqual([
    { name: 'TX-DAL-STR405', meraki: 0, mist: 0, sources: NA_ONLY },
    { name: 'GA-ATL-STR233', meraki: 0, mist: 0, sources: NA_ONLY },
    { name: 'OH-CLE-STR118', meraki: 0, mist: 0, sources: NA_ONLY },
    { name: 'CA-LAX-STR318', meraki: 4, mist: 0, sources: WITH_MERAKI },
    { name: 'FL-MIA-STR207', meraki: 4, mist: 0, sources: WITH_MERAKI },
    { name: 'IL-CHI-STR150', meraki: 4, mist: 0, sources: WITH_MERAKI },
    { name: 'WA-SEA-STR420', meraki: 0, mist: 3, sources: WITH_MIST },
    { name: 'CO-DEN-STR377', meraki: 0, mist: 3, sources: WITH_MIST },
  ])
})

test('sources list the Network Agent, then Meraki and Mist where they have devices', () => {
  for (const site of ACME_SITES) {
    const expected: SiteSource[] = ['network-agent']
    if (site.merakiDevices > 0) expected.push('cisco-meraki')
    if (site.mistDevices > 0) expected.push('juniper-mist')
    expect(site.sources).toEqual(expected)
  }
})

test('ids and codes are unique', () => {
  expect(new Set(ACME_SITES.map((site) => site.id)).size).toBe(123)
  expect(new Set(ACME_SITES.map((site) => site.code)).size).toBe(123)
  expect(ACME_SITES.every((site) => site.id === `site-${site.code.toLowerCase()}`)).toBe(true)
})

test('exactly two example hostnames have fewer than three dash-separated parts', () => {
  const short = ACME_SITES.filter((site) => site.hostnameExample.split('-').length < 3)
  expect(short.map((site) => site.hostnameExample)).toEqual(['kiosk7', 'lab_switch_02'])
  // They are the last two stores, and only the Network Agent has devices there.
  expect(short).toEqual(ACME_SITES.slice(-2))
  expect(short.map((site) => site.sources)).toEqual([NA_ONLY, NA_ONLY])
  // Every other hostname starts with its own site's state, city and code, so a rule that
  // uses parts 1 to 3 names that site.
  for (const site of ACME_SITES.filter((s) => !short.includes(s))) {
    expect(site.hostnameExample.split('-').slice(0, 3).join('-')).toBe(siteName(site))
  }
})

test('the HQ and the two data centers keep their given names, hostnames and devices', () => {
  const [hq, firstDataCenter, secondDataCenter] = ACME_SITES
  expect(hq).toEqual({
    id: 'site-hq01', kind: 'hq', state: 'NY', city: 'NYC', code: 'HQ01',
    hostnameExample: 'NY-NYC-HQ01-RTR1', subnet: '10.10.24.0/22',
    naDevices: 640, merakiDevices: 12, mistDevices: 0, sources: WITH_MERAKI,
  })
  expect(firstDataCenter).toEqual({
    id: 'site-dc01', kind: 'datacenter', state: 'TX', city: 'DAL', code: 'DC01',
    hostnameExample: 'TX-DAL-DC01-FW2', subnet: '10.10.0.0/20',
    naDevices: 1420, merakiDevices: 0, mistDevices: 0, sources: NA_ONLY,
  })
  expect(secondDataCenter).toEqual({
    id: 'site-dc02', kind: 'datacenter', state: 'NJ', city: 'SEC', code: 'DC02',
    hostnameExample: 'NJ-SEC-DC02-SW14', subnet: '10.10.16.0/21',
    naDevices: 860, merakiDevices: 0, mistDevices: 0, sources: NA_ONLY,
  })
})

test('the other 112 stores cycle the cities and count up from 101, skipping sample numbers', () => {
  const cycled = storeSites.slice(8)
  expect(cycled).toHaveLength(112)
  expect(cycled.slice(0, 4).map(siteName)).toEqual([
    'TX-DAL-STR101', 'TX-HOU-STR102', 'TX-AUS-STR103', 'CA-LAX-STR104',
  ])
  // The numbers jump over 118 (OH-CLE), the cities wrap after the 30th, and the last is STR215.
  expect(cycled.slice(16, 18).map(siteName)).toEqual(['CO-DEN-STR117', 'AZ-PHX-STR119'])
  expect(siteName(cycled[30])).toBe('TX-DAL-STR132')
  expect(siteName(cycled[111])).toBe('PA-PIT-STR215')
})

test('store example hostnames are state-city-code-SW1, except for the last two stores', () => {
  const regular = storeSites.slice(0, -2)
  expect(regular).toHaveLength(118)
  expect(regular.every((site) => site.hostnameExample === `${siteName(site)}-SW1`)).toBe(true)
})

test('every third cycled store adds 4 Meraki devices and the one after it 3 Mist devices', () => {
  // The last two stores are the exception: they only have Network Agent devices.
  const cycled = storeSites.slice(8, -2)
  expect(cycled).toHaveLength(110)
  cycled.forEach((site, j) => {
    const expected = [j % 3 === 0 ? 4 : 0, j % 3 === 1 ? 3 : 0]
    expect([site.merakiDevices, site.mistDevices]).toEqual(expected)
  })
})

test('868 devices over the first 15 stores is 13 stores of 58 and 2 of 57', () => {
  const counts = storeSites.slice(0, 15).map((site) => site.naDevices)
  expect(counts).toEqual([...Array(13).fill(58), 57, 57])
})

// The k-th /26 of a block, worked out octet by octet from the block's first address.
function nthSlash26(cidr: string, k: number): string {
  const [a, b, c, d] = cidr.split('/')[0].split('.').map(Number)
  const offset = d + k * 64
  return `${a}.${b}.${c + Math.floor(offset / 256)}.${offset % 256}/26`
}

test('each store gets the next /26 of its block, in list order', () => {
  // Block 10.64.0.0/22: store 0 is 10.64.0.0/26, store 1 is 10.64.0.64/26, store 4 is 10.64.1.0/26.
  expect(storeSites.slice(0, 5).map((site) => site.subnet)).toEqual([
    '10.64.0.0/26', '10.64.0.64/26', '10.64.0.128/26', '10.64.0.192/26', '10.64.1.0/26',
  ])
  // The next block starts again at its own first address.
  expect(storeSites[14].subnet).toBe('10.64.3.128/26')
  expect(storeSites[15].subnet).toBe('10.64.4.0/26')
  // Block 10.64.60.0/24 holds the last four stores, one /26 each.
  expect(storeSites.slice(-4).map((site) => site.subnet)).toEqual([
    '10.64.60.0/26', '10.64.60.64/26', '10.64.60.128/26', '10.64.60.192/26',
  ])
  let first = 0
  for (const { cidr, stores } of STORE_BLOCKS) {
    const subnets = storeSites.slice(first, first + stores).map((site) => site.subnet)
    first += stores
    expect(subnets).toEqual(subnets.map((_, k) => nthSlash26(cidr, k)))
  }
})

// Checked when the project compiles (`tsc -b`), not when the tests run: every consumer shares these
// two lists, so a sort or a push in one place would reorder or grow them for all the others.
test('the shared site lists are typed read-only, so no consumer can sort or push in place', () => {
  expectTypeOf(ACME_SITES).toEqualTypeOf<ReadonlyArray<Readonly<AcmeSite>>>()
  expectTypeOf(STORE_BLOCKS).toEqualTypeOf<ReadonlyArray<Readonly<StoreBlock>>>()
})
