// The fictional customer's 123 sites. Network management lists them once the topology job has
// run, and the Network Agent's discovery is meant to draw on the same list, so the two agree.
// The list is built once, at module load, from fixed rules: no randomness and no dates.

export type SiteKind = 'hq' | 'datacenter' | 'store'
export type SiteSource = 'network-agent' | 'cisco-meraki' | 'juniper-mist'

export interface AcmeSite {
  /** `site-` plus the lower-cased code. */
  id: string
  kind: SiteKind
  state: string
  city: string
  code: string
  /**
   * One device hostname at the site. The Network Agent inventory reads only how it starts, to spot the
   * two stores that kept factory-style hostnames (kiosk..., lab_...). It names every other site's
   * devices from the site's state, city and code.
   */
  hostnameExample: string
  /** The address range the site's devices sit in: given for the HQ and data centers, a /26 per store. */
  subnet: string
  /** Devices the Network Agent sees. */
  naDevices: number
  merakiDevices: number
  mistDevices: number
  /** The Network Agent, then Cisco Meraki and Juniper Mist where they have devices at the site. */
  sources: SiteSource[]
}

/** A block of store addresses, with the stores in it and their Network Agent devices. */
export interface StoreBlock {
  cidr: string
  stores: number
  devices: number
}

// Shared by every consumer, so typed read-only: copy before sorting.
export const STORE_BLOCKS: ReadonlyArray<Readonly<StoreBlock>> = [
  { cidr: '10.64.0.0/22', stores: 15, devices: 868 },
  { cidr: '10.64.4.0/22', stores: 15, devices: 852 },
  { cidr: '10.64.8.0/22', stores: 15, devices: 846 },
  { cidr: '10.64.12.0/22', stores: 15, devices: 840 },
  { cidr: '10.64.16.0/22', stores: 14, devices: 832 },
  { cidr: '10.64.20.0/22', stores: 14, devices: 830 },
  { cidr: '10.64.24.0/22', stores: 14, devices: 826 },
  { cidr: '10.64.28.0/22', stores: 14, devices: 824 },
  { cidr: '10.64.60.0/24', stores: 4, devices: 232 },
]

interface SiteSeed {
  kind: SiteKind
  state: string
  city: string
  code: string
  hostnameExample: string
  subnet: string
  naDevices: number
  merakiDevices?: number
  mistDevices?: number
}

function makeSite(seed: SiteSeed): AcmeSite {
  const { merakiDevices = 0, mistDevices = 0 } = seed
  const sources: SiteSource[] = ['network-agent']
  if (merakiDevices > 0) sources.push('cisco-meraki')
  if (mistDevices > 0) sources.push('juniper-mist')
  return { ...seed, id: `site-${seed.code.toLowerCase()}`, merakiDevices, mistDevices, sources }
}

const HQ_AND_DATA_CENTERS: SiteSeed[] = [
  {
    kind: 'hq',
    state: 'NY',
    city: 'NYC',
    code: 'HQ01',
    hostnameExample: 'NY-NYC-HQ01-RTR1',
    subnet: '10.10.24.0/22',
    naDevices: 640,
    merakiDevices: 12,
  },
  {
    kind: 'datacenter',
    state: 'TX',
    city: 'DAL',
    code: 'DC01',
    hostnameExample: 'TX-DAL-DC01-FW2',
    subnet: '10.10.0.0/20',
    naDevices: 1420,
  },
  {
    kind: 'datacenter',
    state: 'NJ',
    city: 'SEC',
    code: 'DC02',
    hostnameExample: 'NJ-SEC-DC02-SW14',
    subnet: '10.10.16.0/21',
    naDevices: 860,
  },
]

interface StoreSeed {
  state: string
  city: string
  number: number
  merakiDevices: number
  mistDevices: number
}

// The eight stores the demo calls out, first in the store list: three with only the Network
// Agent, three that also have 4 Meraki devices and two that also have 3 Mist devices.
const SAMPLE_STORES: StoreSeed[] = [
  { state: 'TX', city: 'DAL', number: 405, merakiDevices: 0, mistDevices: 0 },
  { state: 'GA', city: 'ATL', number: 233, merakiDevices: 0, mistDevices: 0 },
  { state: 'OH', city: 'CLE', number: 118, merakiDevices: 0, mistDevices: 0 },
  { state: 'CA', city: 'LAX', number: 318, merakiDevices: 4, mistDevices: 0 },
  { state: 'FL', city: 'MIA', number: 207, merakiDevices: 4, mistDevices: 0 },
  { state: 'IL', city: 'CHI', number: 150, merakiDevices: 4, mistDevices: 0 },
  { state: 'WA', city: 'SEA', number: 420, merakiDevices: 0, mistDevices: 3 },
  { state: 'CO', city: 'DEN', number: 377, merakiDevices: 0, mistDevices: 3 },
]

// The other stores take these cities in turn, as STATE-CITY.
const CITIES = [
  'TX-DAL', 'TX-HOU', 'TX-AUS', 'CA-LAX', 'CA-SFO', 'CA-SDG',
  'NY-BUF', 'NY-ALB', 'FL-MIA', 'FL-ORL', 'FL-TPA', 'GA-ATL',
  'IL-CHI', 'OH-CLE', 'OH-CMH', 'WA-SEA', 'CO-DEN', 'AZ-PHX',
  'NV-LAS', 'MA-BOS', 'PA-PHL', 'PA-PIT', 'MI-DET', 'MN-MSP',
  'MO-STL', 'NC-CLT', 'TN-BNA', 'OR-PDX', 'UT-SLC', 'NJ-NWK',
]

// `count` more stores. They cycle through CITIES and are numbered from 101, skipping the sample
// stores' numbers. In each run of three, the first adds 4 Meraki devices, the second adds 3 Mist
// devices and the third has only the Network Agent.
function cycledStores(count: number): StoreSeed[] {
  const taken = new Set(SAMPLE_STORES.map((store) => store.number))
  const stores: StoreSeed[] = []
  let number = 101
  for (let j = 0; j < count; j++) {
    while (taken.has(number)) number++
    const [state, city] = CITIES[j % CITIES.length].split('-')
    stores.push({
      state,
      city,
      number,
      merakiDevices: j % 3 === 0 ? 4 : 0,
      mistDevices: j % 3 === 1 ? 3 : 0,
    })
    number++
  }
  return stores
}

// How many Network Agent devices each store has, in store order. A block's devices are shared
// out over its stores, and the remainder goes to the first stores (868 over 15 is 13 x 58 and
// 2 x 57).
function storeDeviceCounts(): number[] {
  return STORE_BLOCKS.flatMap(({ stores, devices }) => {
    const base = Math.floor(devices / stores)
    const extra = devices % stores
    return Array.from({ length: stores }, (_, i) => (i < extra ? base + 1 : base))
  })
}

// The address `offset` places past the first address of a range, like 10.64.0.0 + 64 = 10.64.0.64.
function addressAfter(cidr: string, offset: number): string {
  const octets = cidr.split('/')[0].split('.').map(Number)
  const address = octets.reduce((total, octet) => total * 256 + octet, 0) + offset
  return [24, 16, 8, 0].map((shift) => Math.floor(address / 2 ** shift) % 256).join('.')
}

// The /26 (64 addresses) each store takes, in store order: a block's first store gets its first /26,
// the next store the /26 after that, and so on. A /22 block holds 16 of them and a /24 holds 4.
function storeSubnets(): string[] {
  return STORE_BLOCKS.flatMap(({ cidr, stores }) =>
    Array.from({ length: stores }, (_, k) => `${addressAfter(cidr, k * 64)}/26`),
  )
}

// The last two stores kept factory-style hostnames, with fewer than three dash-separated parts. The
// Network Agent inventory spots them by these example hostnames and names their devices in the same
// style. Only the Network Agent has devices there.
const UNNAMED_HOSTNAMES = ['kiosk7', 'lab_switch_02']

function buildStores(): AcmeSite[] {
  const deviceCounts = storeDeviceCounts()
  const subnets = storeSubnets()
  const seeds = [...SAMPLE_STORES, ...cycledStores(deviceCounts.length - SAMPLE_STORES.length)]
  const firstUnnamed = seeds.length - UNNAMED_HOSTNAMES.length
  return seeds.map((seed, i) => {
    const unnamed = i >= firstUnnamed
    const code = `STR${seed.number}`
    return makeSite({
      kind: 'store',
      state: seed.state,
      city: seed.city,
      code,
      hostnameExample: unnamed
        ? UNNAMED_HOSTNAMES[i - firstUnnamed]
        : `${seed.state}-${seed.city}-${code}-SW1`,
      subnet: subnets[i],
      naDevices: deviceCounts[i],
      merakiDevices: unnamed ? 0 : seed.merakiDevices,
      mistDevices: unnamed ? 0 : seed.mistDevices,
    })
  })
}

/** The HQ, the two data centers, then the 120 stores. Shared by every consumer, so read-only. */
export const ACME_SITES: ReadonlyArray<Readonly<AcmeSite>> = [
  ...HQ_AND_DATA_CENTERS.map((seed) => makeSite(seed)),
  ...buildStores(),
]
