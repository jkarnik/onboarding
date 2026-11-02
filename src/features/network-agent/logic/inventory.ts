// The fictional customer's 9,870 network devices: the ones discovery "finds". They are laid out on
// the shared site list in src/sample/acmeRetail.ts, so every screen that shows a device (the
// device tables, the collector plan, Network management) agrees on its name, address and profile.
// The inventory comes from fixed rules: no randomness and no dates. It is generated data, so it is
// never saved.

import { ACME_SITES } from '../../../sample/acmeRetail'
import type { AcmeSite } from '../../../sample/acmeRetail'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DeviceCategory, DraftModelId } from '../data/profiles'
import { ipToNumber } from './targets'

export interface Device {
  /** `dev-` and the device's place in the inventory, counting from 1. */
  id: string
  hostname: string
  ip: string
  /** The id of the site the device sits in. */
  siteId: string
  category: DeviceCategory
  vendor: string
  model: string
  /** The standard profile the device matches. Null while its model has no profile. */
  profileId: string | null
  /** The draft model the device belongs to. Set exactly when `profileId` is null. */
  draftModelId: DraftModelId | null
}

// What a device takes from its profile or draft model. Both kinds of id sit in one map: no
// standard profile shares an id with a draft model.
type CatalogEntry = Pick<Device, 'category' | 'vendor' | 'model' | 'profileId' | 'draftModelId'>

const CATALOG = new Map<string, CatalogEntry>()
for (const p of STANDARD_PROFILES) {
  CATALOG.set(p.id, {
    category: p.category,
    vendor: p.vendor,
    model: p.model,
    profileId: p.id,
    draftModelId: null,
  })
}
for (const m of DRAFT_MODELS) {
  CATALOG.set(m.id, {
    category: m.category,
    vendor: m.vendor,
    model: m.model,
    profileId: null,
    draftModelId: m.id,
  })
}

function catalogEntry(id: string): CatalogEntry {
  const entry = CATALOG.get(id)
  if (!entry) throw new Error(`No profile or draft model has the id ${id}`)
  return entry
}

// The kinds of device, as the codes that end a hostname.
type DeviceType = 'RTR' | 'FW' | 'LTE' | 'SW' | 'UPS' | 'AP' | 'PRN' | 'PDU' | 'PH'

// A group of devices of one type and model: the type, how many, and the id of a standard profile
// or of a draft model. A site lists its groups in device order.
type Group = readonly [type: DeviceType, count: number, modelId: string]

// Each store's host numbers inside its /26, in device order. The devices every store has come
// first: router .1, firewall .2, LTE router .5, switches .10 and .14, UPS .20, access points .21
// to .26, printers .27 to .29, PDU .30. IP phones take the hosts left over, lowest first.
const STORE_FIXED_HOSTS = [1, 2, 5, 10, 14, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]

function storeHosts(): number[] {
  const hosts = [...STORE_FIXED_HOSTS]
  // Hosts .1 to .62: .0 is the network address and .63 the broadcast address.
  for (let host = 1; host <= 62; host++) {
    if (!STORE_FIXED_HOSTS.includes(host)) hosts.push(host)
  }
  return hosts
}

const STORE_HOSTS = storeHosts()

// A store's devices: router, firewall, LTE router, 2 switches, UPS, 6 access points, 3 printers
// and a PDU, then phones for the rest. Stores 0 to 29 have the Northlink LTE-200 and stores 70 to
// 93 have RUCKUS ICX 8200-48PF switches: models with no profile yet.
function storeGroups(storeIndex: number, devices: number): Group[] {
  const lte = storeIndex < 30 ? 'northlink-lte-200' : 'cradlepoint-ibr900'
  const switches = storeIndex >= 70 && storeIndex <= 93 ? 'ruckus-icx-8200-48pf' : 'ruckus-icx'
  return [
    ['RTR', 1, 'cisco-isr-1100'],
    ['FW', 1, 'fortinet-fortigate'],
    ['LTE', 1, lte],
    ['SW', 2, switches],
    ['UPS', 1, 'apc-smart-ups'],
    ['AP', 6, 'ruckus-r-series'],
    ['PRN', 1, 'zebra-zt'],
    ['PRN', 2, 'hp-laserjet'],
    ['PDU', 1, 'apc-rack-pdu'],
    ['PH', devices - STORE_FIXED_HOSTS.length, 'poly-vvx'],
  ]
}

// How the HQ and each data center lay out their devices, by site code. `runs` are stretches of
// consecutive addresses, each as its first address and the number of devices in it. DC01's
// devices fill 710 addresses from 10.10.0.1 and another 710 from 10.10.8.1: one run in each of the
// collector plan's two /21 ranges.
interface FixedLayout {
  groups: readonly Group[]
  runs: ReadonlyArray<readonly [first: string, devices: number]>
}

const FIXED_LAYOUTS: Record<string, FixedLayout> = {
  HQ01: {
    groups: [
      ['RTR', 4, 'cisco-isr-4000'],
      ['FW', 4, 'palo-alto-pa'],
      ['SW', 40, 'cisco-catalyst-9300'],
      ['AP', 80, 'aruba-ap-500'],
      ['UPS', 12, 'eaton-9px'],
      ['PDU', 20, 'raritan-px3'],
      ['PRN', 30, 'hp-laserjet'],
      ['PH', 450, 'cisco-ip-phone-8800'],
    ],
    runs: [['10.10.24.1', 640]],
  },
  DC01: {
    groups: [
      ['RTR', 24, 'juniper-mx'],
      ['RTR', 16, 'cisco-asr-1000'],
      ['FW', 20, 'palo-alto-pa'],
      ['FW', 10, 'juniper-srx'],
      ['SW', 400, 'arista-7050'],
      ['SW', 150, 'arista-7280'],
      ['SW', 150, 'juniper-qfx'],
      ['UPS', 50, 'vertiv-gxt5'],
      ['PDU', 600, 'servertech-pro2'],
    ],
    runs: [['10.10.0.1', 710], ['10.10.8.1', 710]],
  },
  DC02: {
    groups: [
      ['RTR', 24, 'cisco-asr-1000'],
      ['FW', 16, 'cisco-asa'],
      ['SW', 220, 'juniper-ex-4300'],
      ['SW', 200, 'aruba-cx-6300'],
      ['UPS', 30, 'vertiv-gxt5'],
      ['PDU', 40, 'voltrix-pdu-24'],
      ['PDU', 330, 'raritan-px3'],
    ],
    runs: [['10.10.16.1', 860]],
  },
}

// The number of an address that must be good, so a bad one stops with its text in the message.
export function addressNumber(ip: string): number {
  const address = ipToNumber(ip)
  if (address === null) throw new Error(`Not an IP address: ${ip}`)
  return address
}

// The dotted text of an address number: the way back from `ipToNumber`. Four octets make a number
// up to 2^32, so this divides instead of shifting bits.
export function ipFromNumber(address: number): string {
  return [24, 16, 8, 0].map((shift) => Math.floor(address / 2 ** shift) % 256).join('.')
}

// What `generate` needs to lay out a site: its groups, and the address of each device in order.
interface Placement {
  groups: readonly Group[]
  addresses: number[]
}

function storePlacement(site: Readonly<AcmeSite>, storeIndex: number): Placement {
  const network = addressNumber(site.subnet.split('/')[0])
  return {
    groups: storeGroups(storeIndex, site.naDevices),
    addresses: STORE_HOSTS.map((host) => network + host),
  }
}

function fixedPlacement(site: Readonly<AcmeSite>): Placement {
  const layout = FIXED_LAYOUTS[site.code]
  if (!layout) throw new Error(`No device layout for site ${site.code}`)
  const addresses = layout.runs.flatMap(([first, devices]) => {
    const start = addressNumber(first)
    return Array.from({ length: devices }, (_, i) => start + i)
  })
  return { groups: layout.groups, addresses }
}

// The words a lab hostname uses for each type of device.
const LAB_WORDS: Record<DeviceType, string> = {
  RTR: 'router',
  FW: 'firewall',
  LTE: 'lte',
  SW: 'switch',
  UPS: 'ups',
  AP: 'ap',
  PRN: 'printer',
  PDU: 'pdu',
  PH: 'phone',
}

// Names a device from its type, its number among the site's devices of that type (`n`) and its
// number among all the site's devices (`position`), both counting from 1. Most sites use
// STATE-CITY-SITE-TYPEn. The two stores that kept factory names are spotted by their example
// hostname: kiosk7 means kiosk1, kiosk2... and lab_switch_02 means lab_router_01, lab_switch_01...
type Namer = (type: DeviceType, n: number, position: number) => string

function namerFor(site: Readonly<AcmeSite>): Namer {
  const example = site.hostnameExample
  if (example.startsWith('kiosk')) return (_type, _n, position) => `kiosk${position}`
  if (example.startsWith('lab_')) {
    return (type, n) => `lab_${LAB_WORDS[type]}_${String(n).padStart(2, '0')}`
  }
  return (type, n) => `${site.state}-${site.city}-${site.code}-${type}${n}`
}

function generate(): Device[] {
  const devices: Device[] = []
  let storeIndex = 0
  for (const site of ACME_SITES) {
    const { groups, addresses } =
      site.kind === 'store' ? storePlacement(site, storeIndex++) : fixedPlacement(site)
    const nameOf = namerFor(site)
    const perType = new Map<DeviceType, number>()
    let position = 0
    for (const [type, count, modelId] of groups) {
      const entry = catalogEntry(modelId)
      for (let i = 0; i < count; i++) {
        const n = (perType.get(type) ?? 0) + 1
        perType.set(type, n)
        position++
        devices.push({
          id: `dev-${devices.length + 1}`,
          hostname: nameOf(type, n, position),
          ip: ipFromNumber(addresses[position - 1]),
          siteId: site.id,
          ...entry,
        })
      }
    }
  }
  return devices
}

let inventory: ReadonlyArray<Readonly<Device>> | null = null

/**
 * All 9,870 devices: sites in ACME_SITES order, each site's devices in the order its layout lists
 * them. Built on the first call; every call returns the same array, shared by every consumer, so
 * typed read-only: copy before sorting.
 */
export function buildInventory(): ReadonlyArray<Readonly<Device>> {
  if (inventory === null) inventory = generate()
  return inventory
}
