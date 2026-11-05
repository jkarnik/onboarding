import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { DRAFT_MODELS, STANDARD_PROFILES, type DeviceCategory } from '../data/profiles'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import { buildInventory, type Device } from './inventory'
import { ipToNumber, parseTargets } from './targets'

// Everything the first discovery finds. The tests below that lay out the network look at the first
// 9,870 only, `dev-1` to `dev-9870`, which the rest of the sample is built on. The 344 devices after
// them (the HQ's printers, the Axis cameras and the lab) are the ones the sample's rules exclude, and
// have tests of their own further down.
const ALL = buildInventory()
const DEVICES = ALL.slice(0, 9870)

// Each site's devices by site id, in inventory order.
const BY_SITE = new Map<string, Device[]>()
for (const device of DEVICES) {
  const list = BY_SITE.get(device.siteId)
  if (list) list.push(device)
  else BY_SITE.set(device.siteId, [device])
}

const atSite = (code: string): Device[] => BY_SITE.get(`site-${code.toLowerCase()}`) ?? []

// The 120 stores in site-list order, so index 0 is TX-DAL-STR405.
const STORES = ACME_SITES.filter((site) => site.kind === 'store')
const atStore = (index: number): Device[] => BY_SITE.get(STORES[index].id) ?? []

// The addresses in `devices` that sit outside a CIDR range.
function outside(devices: readonly Device[], cidr: string): string[] {
  const { start, end } = parseTargets(cidr).entries[0]
  return devices
    .map((device) => device.ip)
    .filter((ip) => {
      const n = ipToNumber(ip) ?? -1
      return n < start || n > end
    })
}

const countIn = (devices: readonly Device[], cidr: string): number =>
  devices.length - outside(devices, cidr).length

// The code that ends a standard hostname: RTR in TX-DAL-STR405-RTR1. Factory names have none.
const typeOf = (device: Device): string => /-([A-Z]+)\d+$/.exec(device.hostname)?.[1] ?? ''

// The profile or draft model a device is on.
const modelOf = (device: Device): string | null => device.profileId ?? device.draftModelId

const pad = (n: number): string => String(n).padStart(2, '0')

// The numbers from `first` to `last`, both included.
const numbersFrom = (first: number, last: number): number[] =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i)

test('the first discovery finds 10,214 devices', () => {
  expect(ALL).toHaveLength(10214)
  // dev-1 to dev-9870, then dev-9885 to dev-10228: the 14 numbers between, dev-9871 to dev-9884,
  // are the devices a scheduled discovery finds, so no device of either has the id of the other.
  expect(ALL.map((d) => d.id)).toEqual(
    [...numbersFrom(1, 9870), ...numbersFrom(9885, 10228)].map((n) => `dev-${n}`),
  )
  expect(SCHEDULED_DEVICE_IDS[0]).toBe('dev-9871')
  expect(SCHEDULED_DEVICE_IDS[13]).toBe('dev-9884')
  const ids = new Set([...ALL.map((d) => d.id), ...SCHEDULED_DEVICE_IDS])
  expect(ids.size).toBe(10214 + 14)
})

test('the first 9,870 devices come site by site, in ACME_SITES order', () => {
  expect(DEVICES).toHaveLength(9870)
  expect(DEVICES.map((d) => d.id)).toEqual(DEVICES.map((_, i) => `dev-${i + 1}`))
  // Sites come in ACME_SITES order, each one's devices together.
  const order = DEVICES.map((d) => d.siteId).filter((id, i, all) => id !== all[i - 1])
  expect(order).toEqual(ACME_SITES.map((site) => site.id))
})

test('each site has its naDevices count and every IP is inside its subnet', () => {
  for (const site of ACME_SITES) {
    const devices = BY_SITE.get(site.id) ?? []
    expect(devices, site.id).toHaveLength(site.naDevices)
    expect(outside(devices, site.subnet), site.id).toEqual([])
  }
})

test("no two devices share an address, the scheduled discovery's 14 included", () => {
  expect(new Set(ALL.map((d) => d.ip)).size).toBe(ALL.length)
  const all = [...ALL, ...SCHEDULED_DEVICES]
  expect(new Set(all.map((d) => d.ip)).size).toBe(all.length)
  expect(new Set(all.map((d) => d.hostname)).size).toBe(all.length)
})

test("the collector plan's ranges hold the §9 counts", () => {
  const plan: Record<string, number> = {
    '10.10.0.0/21': 710,
    '10.10.8.0/21': 710,
    '10.10.16.0/21': 860,
    '10.10.24.0/22': 640,
    '10.64.0.0/22': 868,
    '10.64.60.0/24': 232,
  }
  for (const [cidr, count] of Object.entries(plan)) expect(countIn(DEVICES, cidr), cidr).toBe(count)
})

test('118 devices have a draft model: 48 + 30 + 40', () => {
  const drafted = DEVICES.filter((d) => d.draftModelId !== null)
  expect(drafted).toHaveLength(118)
  const perModel = (id: string) => drafted.filter((d) => d.draftModelId === id).length
  expect(perModel('ruckus-icx-8200-48pf')).toBe(48)
  expect(perModel('northlink-lte-200')).toBe(30)
  expect(perModel('voltrix-pdu-24')).toBe(40)
  // A device has a standard profile exactly when it has no draft model: 9,752 identified.
  expect(DEVICES.every((d) => (d.profileId === null) === (d.draftModelId !== null))).toBe(true)
  expect(DEVICES.filter((d) => d.profileId !== null)).toHaveLength(9752)
})

test('10.64.21.14 is a RUCKUS ICX 8200-48PF', () => {
  const device = DEVICES.find((d) => d.ip === '10.64.21.14')
  expect(device).toMatchObject({
    category: 'switch',
    vendor: 'RUCKUS',
    model: 'ICX 8200-48PF',
    profileId: null,
    draftModelId: 'ruckus-icx-8200-48pf',
  })
})

test('every standard profile is used', () => {
  const ids = STANDARD_PROFILES.map((p) => p.id)
  const used = new Set(ALL.map((d) => d.profileId))
  expect(ids.filter((id) => !used.has(id))).toEqual([])
  // No device points at a profile outside the catalog, and 32 profiles are in use in all: 31 by the
  // first 9,870 devices, and the Axis cameras' profile, which only the 242 cameras after them use.
  expect(ALL.filter((d) => d.profileId !== null && !ids.includes(d.profileId))).toEqual([])
  expect(new Set(ALL.map(modelOf)).size).toBe(32)
  expect(new Set(DEVICES.map(modelOf)).size).toBe(31)
  expect(ALL.filter((d) => d.profileId === 'axis-q-series')).toHaveLength(242)
})

test('hostnames are unique and include TX-DAL-STR405-SW1, NY-NYC-HQ01-RTR1, kiosk7 and lab_switch_02', () => {
  const names = DEVICES.map((d) => d.hostname)
  expect(new Set(names).size).toBe(names.length)
  for (const name of ['TX-DAL-STR405-SW1', 'NY-NYC-HQ01-RTR1', 'kiosk7', 'lab_switch_02']) {
    expect(names).toContain(name)
  }
  // Every site's example hostname is one of its own devices.
  for (const site of ACME_SITES) {
    const own = (BY_SITE.get(site.id) ?? []).map((d) => d.hostname)
    expect(own, site.id).toContain(site.hostnameExample)
  }
})

test('is the same array on every call', () => {
  expect(buildInventory()).toBe(buildInventory())
})

const lastOctet = (device: Device): number => Number(device.ip.split('.')[3])

test("a store's devices sit on fixed hosts and its phones on the hosts left over", () => {
  const store = atStore(0) // TX-DAL-STR405 on 10.64.0.0/26, with 58 devices
  expect(store).toHaveLength(58)
  const names = ['RTR1', 'FW1', 'LTE1', 'SW1', 'SW2', 'UPS1', 'AP1', 'AP2', 'AP3', 'AP4', 'AP5',
    'AP6', 'PRN1', 'PRN2', 'PRN3', 'PDU1']
  expect(store.slice(0, 16).map((d) => d.hostname)).toEqual(names.map((n) => `TX-DAL-STR405-${n}`))
  expect(store.slice(0, 16).map(lastOctet)).toEqual(
    [1, 2, 5, 10, 14, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
  )
  // 42 phones: .3 .4 .6-.9 .11-.13 .15-.19, then .31 upwards.
  const above = Array.from({ length: 28 }, (_, i) => 31 + i)
  expect(store.slice(16).map(lastOctet)).toEqual(
    [3, 4, 6, 7, 8, 9, 11, 12, 13, 15, 16, 17, 18, 19, ...above],
  )
  expect(store.slice(16).map((d) => d.hostname)).toEqual(
    Array.from({ length: 42 }, (_, i) => `TX-DAL-STR405-PH${i + 1}`),
  )
})

test('a store without draft models uses the standard profile for each type', () => {
  const store = atStore(40)
  expect(store.slice(0, 16).map(modelOf)).toEqual([
    'cisco-isr-1100', 'fortinet-fortigate', 'cradlepoint-ibr900', 'ruckus-icx', 'ruckus-icx',
    'apc-smart-ups', ...Array<string>(6).fill('ruckus-r-series'), 'zebra-zt', 'hp-laserjet',
    'hp-laserjet', 'apc-rack-pdu',
  ])
  expect(new Set(store.slice(16).map(modelOf))).toEqual(new Set(['poly-vvx']))
})

test("store addresses match Network management's sample devices", () => {
  const ip = (hostname: string) => DEVICES.find((d) => d.hostname === hostname)?.ip
  expect(ip('TX-DAL-STR405-SW1')).toBe('10.64.0.10')
  expect(ip('TX-DAL-STR405-UPS1')).toBe('10.64.0.20')
  expect(ip('GA-ATL-STR233-PDU1')).toBe('10.64.0.94')
  expect(ip('OH-CLE-STR118-LTE1')).toBe('10.64.0.133')
  expect(ip('NY-NYC-HQ01-RTR1')).toBe('10.10.24.1')
})

test('draft models sit in stores 0-29 (LTE), stores 70-93 (switches) and DC02 (40 PDUs)', () => {
  STORES.forEach((site, i) => {
    const drafted = atStore(i).filter((d) => d.draftModelId !== null)
    const expected: string[] = []
    if (i < 30) expected.push('LTE:northlink-lte-200')
    if (i >= 70 && i <= 93) expected.push(...Array<string>(2).fill('SW:ruckus-icx-8200-48pf'))
    expect(drafted.map((d) => `${typeOf(d)}:${d.draftModelId}`), site.id).toEqual(expected)
  })
  expect([...atSite('HQ01'), ...atSite('DC01')].filter((d) => d.draftModelId !== null)).toEqual([])
  const pdus = atSite('DC02').filter((d) => typeOf(d) === 'PDU')
  expect(pdus).toHaveLength(370)
  expect(pdus.slice(0, 40).every((d) => d.draftModelId === 'voltrix-pdu-24')).toBe(true)
  expect(pdus.slice(40).every((d) => d.profileId === 'raritan-px3')).toBe(true)
})

test('the last two stores keep factory hostnames: kiosk1... and lab_<type>_NN', () => {
  const kiosks = atStore(118)
  expect(kiosks.map((d) => d.hostname)).toEqual(kiosks.map((_, i) => `kiosk${i + 1}`))
  const labs = atStore(119).map((d) => d.hostname)
  expect(labs.slice(0, 16)).toEqual([
    'lab_router_01', 'lab_firewall_01', 'lab_lte_01', 'lab_switch_01', 'lab_switch_02',
    'lab_ups_01', ...[1, 2, 3, 4, 5, 6].map((n) => `lab_ap_0${n}`), 'lab_prt_01',
    'lab_prt_02', 'lab_prt_03', 'lab_pdu_01',
  ])
  expect(labs.slice(16)).toEqual(
    Array.from({ length: labs.length - 16 }, (_, i) => `lab_phone_${pad(i + 1)}`),
  )
  // Otherwise they are laid out like store 117, which has as many devices. A store's /26 starts
  // on a multiple of 64, so `% 64` is the host number inside it.
  const hosts = (store: Device[]) => store.map((d) => lastOctet(d) % 64)
  for (const store of [atStore(118), atStore(119)]) {
    expect(hosts(store)).toEqual(hosts(atStore(117)))
    expect(store.map(modelOf)).toEqual(atStore(117).map(modelOf))
  }
})

// Runs of the same type and model in device order, like ['RTR cisco-isr-4000', 4].
function runs(devices: readonly Device[]): Array<[string, number]> {
  const result: Array<[string, number]> = []
  for (const device of devices) {
    const key = `${typeOf(device)} ${modelOf(device)}`
    const last = result[result.length - 1]
    if (last && last[0] === key) last[1]++
    else result.push([key, 1])
  }
  return result
}

test('the HQ and the data centers hold the device mix in the order given', () => {
  expect(runs(atSite('HQ01'))).toEqual([
    ['RTR cisco-isr-4000', 4], ['FW palo-alto-pa', 4], ['SW cisco-catalyst-9300', 40],
    ['AP aruba-ap-500', 80], ['UPS eaton-9px', 12], ['PDU raritan-px3', 20],
    ['PRN hp-laserjet', 30], ['PH cisco-ip-phone-8800', 450],
  ])
  expect(runs(atSite('DC01'))).toEqual([
    ['RTR juniper-mx', 24], ['RTR cisco-asr-1000', 16], ['FW palo-alto-pa', 20],
    ['FW juniper-srx', 10], ['SW arista-7050', 400], ['SW arista-7280', 150],
    ['SW juniper-qfx', 150], ['UPS vertiv-gxt5', 50], ['PDU servertech-pro2', 600],
  ])
  expect(runs(atSite('DC02'))).toEqual([
    ['RTR cisco-asr-1000', 24], ['FW cisco-asa', 16], ['SW juniper-ex-4300', 220],
    ['SW aruba-cx-6300', 200], ['UPS vertiv-gxt5', 30], ['PDU voltrix-pdu-24', 40],
    ['PDU raritan-px3', 330],
  ])
})

test('hostnames count each type from 1 with no padding', () => {
  const names = (code: string, type: string) =>
    atSite(code).filter((d) => typeOf(d) === type).map((d) => d.hostname)
  expect(names('DC01', 'PDU')).toEqual(
    Array.from({ length: 600 }, (_, i) => `TX-DAL-DC01-PDU${i + 1}`),
  )
  expect(names('DC01', 'FW')[1]).toBe('TX-DAL-DC01-FW2')
  expect(names('DC02', 'SW')[13]).toBe('NJ-SEC-DC02-SW14')
  expect(names('HQ01', 'PH').pop()).toBe('NY-NYC-HQ01-PH450')
})

test('the HQ and the data centers take consecutive addresses from .1 of their ranges', () => {
  const ips = (code: string) => atSite(code).map((d) => d.ip)
  const gaps = (list: string[]) =>
    list.slice(1).filter((ip, i) => (ipToNumber(ip) ?? 0) - (ipToNumber(list[i]) ?? 0) !== 1)
  const hq = ips('HQ01')
  expect([hq[0], hq[639]]).toEqual(['10.10.24.1', '10.10.26.128'])
  expect(gaps(hq)).toEqual([])
  const dc2 = ips('DC02')
  expect([dc2[0], dc2[859]]).toEqual(['10.10.16.1', '10.10.19.92'])
  expect(gaps(dc2)).toEqual([])
  // DC01 fills 710 addresses from 10.10.0.1, then starts again at 10.10.8.1.
  const dc1 = ips('DC01')
  expect([dc1[0], dc1[709], dc1[710], dc1[1419]]).toEqual(
    ['10.10.0.1', '10.10.2.198', '10.10.8.1', '10.10.10.198'],
  )
  expect(gaps(dc1)).toEqual(['10.10.8.1'])
})

test('each draft model walks a host that is one of its devices', () => {
  // The Linkwave AX3000 is found by scheduled discovery and is in no inventory, so it is left out.
  for (const model of DRAFT_MODELS.filter((m) => m.foundBy === 'discovery')) {
    const device = DEVICES.find((d) => d.ip === model.walkHost)
    expect(device?.draftModelId, model.id).toBe(model.id)
    expect(DEVICES.filter((d) => d.draftModelId === model.id), model.id).toHaveLength(model.devices)
  }
  // The LTE and PDU walks start from the first device of the model in inventory order. (The
  // RUCKUS walk host, 10.64.21.14, is one of its 48 switches but not the first.)
  const firstWalks = [['northlink-lte-200', '10.64.0.5'], ['voltrix-pdu-24', '10.10.17.235']]
  for (const [id, ip] of firstWalks) {
    expect(DEVICES.find((d) => d.draftModelId === id)?.ip, id).toBe(ip)
    expect(DRAFT_MODELS.find((m) => m.id === id)?.walkHost, id).toBe(ip)
  }
  expect(DEVICES.find((d) => d.draftModelId === 'ruckus-icx-8200-48pf')?.ip).not.toBe('10.64.21.14')
  // The Linkwave's walk host is in a range of its own, 10.10.40.0/24, that no inventory device is in.
  expect(ALL.some((d) => d.ip.startsWith('10.10.40.'))).toBe(false)
})

test("a device's vendor, model and category come from its profile or draft model", () => {
  const catalog = new Map<string, { vendor: string; model: string; category: DeviceCategory }>()
  for (const profile of STANDARD_PROFILES) catalog.set(profile.id, profile)
  for (const model of DRAFT_MODELS) catalog.set(model.id, model)
  const mismatched = ALL.filter((d) => {
    const source = catalog.get(modelOf(d) ?? '')
    if (!source) return true
    return source.vendor !== d.vendor || source.model !== d.model || source.category !== d.category
  })
  expect(mismatched.map((d) => d.hostname)).toEqual([])
})

test("a standard hostname's type code fits the device's category", () => {
  const categoryOf: Record<string, DeviceCategory> = {
    RTR: 'router', FW: 'firewall', LTE: 'lte-router', SW: 'switch', UPS: 'ups',
    AP: 'access-point', PRN: 'printer', PDU: 'pdu', PH: 'ip-phone', CAM: 'camera',
  }
  const wrong = ALL.filter((d) => typeOf(d) !== '' && categoryOf[typeOf(d)] !== d.category)
  expect(wrong.map((d) => d.hostname)).toEqual([])
  // Of the first 9,870 only the two factory-named stores, 58 devices each, have no type code.
  expect(DEVICES.filter((d) => typeOf(d) === '')).toHaveLength(116)
})

// The sample's hostname rule is "printer", so exactly the 38 printers the HQ got for it have the word.
// The lab store's printers were lab_printer_01 to 03 and are lab_prt_01 to 03 now, to keep it so.
test('nothing but the 38 has printer in its hostname', () => {
  const named = [...ALL, ...SCHEDULED_DEVICES].filter((d) => /printer/i.test(d.hostname))
  expect(named.map((d) => d.hostname)).toEqual(numbersFrom(1, 38).map((n) => `printer-hq-${pad(n)}`))
  expect(named.map((d) => d.ip)).toEqual(numbersFrom(1, 38).map((n) => `10.10.27.${n}`))
  expect(named.every((d) => d.siteId === 'site-hq01' && d.profileId === 'hp-laserjet')).toBe(true)
  expect(outside(named, '10.10.24.0/22')).toEqual([]) // inside the HQ's own range
  // They come first of the devices after the 9,870, in this order.
  expect(ALL.slice(9870, 9870 + 38)).toEqual(named)
  expect(named[0].id).toBe('dev-9885')
  expect(named[37].id).toBe('dev-9922')
  expect(ALL.filter((d) => d.hostname.startsWith('lab_prt_')).map((d) => d.id)).toEqual(
    ['dev-9825', 'dev-9826', 'dev-9827'],
  )
})

// What a few devices of the first 9,870 were before the sample got its 344: the hostname, the address
// and the profile or draft model. Only the lab store's printers have another hostname now.
const AS_BEFORE: ReadonlyArray<readonly [id: string, hostname: string, ip: string, model: string]> = [
  ['dev-1', 'NY-NYC-HQ01-RTR1', '10.10.24.1', 'cisco-isr-4000'],
  ['dev-161', 'NY-NYC-HQ01-PRN1', '10.10.24.161', 'hp-laserjet'],
  ['dev-640', 'NY-NYC-HQ01-PH450', '10.10.26.128', 'cisco-ip-phone-8800'],
  ['dev-641', 'TX-DAL-DC01-RTR1', '10.10.0.1', 'juniper-mx'],
  ['dev-1461', 'TX-DAL-DC01-PDU1', '10.10.8.111', 'servertech-pro2'],
  ['dev-2551', 'NJ-SEC-DC02-PDU1', '10.10.17.235', 'voltrix-pdu-24'],
  ['dev-2924', 'TX-DAL-STR405-SW1', '10.64.0.10', 'ruckus-icx'],
  ['dev-7403', 'FL-TPA-STR173-SW2', '10.64.21.14', 'ruckus-icx-8200-48pf'],
  ['dev-9761', 'kiosk7', '10.64.60.149', 'ruckus-r-series'],
  ['dev-9825', 'lab_prt_01', '10.64.60.219', 'zebra-zt'], // was lab_printer_01
  ['dev-9826', 'lab_prt_02', '10.64.60.220', 'hp-laserjet'], // was lab_printer_02
  ['dev-9827', 'lab_prt_03', '10.64.60.221', 'hp-laserjet'], // was lab_printer_03
  ['dev-9870', 'lab_phone_42', '10.64.60.250', 'poly-vvx'],
]

// How many of the first 9,870 devices each profile or draft model has.
const COUNTS_AS_BEFORE = {
  'cisco-isr-4000': 4, 'cisco-isr-1100': 120, 'juniper-mx': 24, 'cisco-asr-1000': 40,
  'fortinet-fortigate': 120, 'palo-alto-pa': 24, 'juniper-srx': 10, 'cisco-asa': 16,
  'ruckus-icx': 192, 'cisco-catalyst-9300': 40, 'arista-7050': 400, 'arista-7280': 150,
  'juniper-qfx': 150, 'juniper-ex-4300': 220, 'aruba-cx-6300': 200, 'ruckus-r-series': 720,
  'aruba-ap-500': 80, 'apc-smart-ups': 120, 'eaton-9px': 12, 'vertiv-gxt5': 80, 'apc-rack-pdu': 120,
  'raritan-px3': 350, 'servertech-pro2': 600, 'cradlepoint-ibr900': 90, 'poly-vvx': 5030,
  'cisco-ip-phone-8800': 450, 'zebra-zt': 120, 'hp-laserjet': 270, 'ruckus-icx-8200-48pf': 48,
  'northlink-lte-200': 30, 'voltrix-pdu-24': 40,
}

test('the first 9,870 devices are as before', () => {
  for (const [id, hostname, ip, model] of AS_BEFORE) {
    const device = DEVICES.find((d) => d.id === id)
    expect(device, id).toMatchObject({ hostname, ip })
    expect(device === undefined ? null : modelOf(device), id).toBe(model)
  }
  const counts: Record<string, number> = {}
  for (const device of DEVICES) {
    const model = modelOf(device) ?? ''
    counts[model] = (counts[model] ?? 0) + 1
  }
  expect(counts).toEqual(COUNTS_AS_BEFORE)
  // None of them is a camera or in the lab, or has an address in the ranges the 344 take at the HQ.
  expect(DEVICES.some((d) => d.category === 'camera' || d.hostname.includes('-LAB-'))).toBe(false)
  expect(DEVICES.some((d) => d.ip.startsWith('10.10.27.') || d.ip.startsWith('10.10.30.'))).toBe(false)
})

// The 242 Axis cameras after the printers: two at the HQ, then two at each of the 120 stores.
const CAMERAS = ALL.slice(9870 + 38, 9870 + 38 + 242)

test('cameras sit at .61 and .62 of their store', () => {
  expect(CAMERAS.map((d) => d.id)).toEqual(numbersFrom(9923, 10164).map((n) => `dev-${n}`))
  expect(ALL.filter((d) => d.category === 'camera')).toEqual(CAMERAS)
  expect(CAMERAS.every((d) => d.vendor === 'Axis' && d.profileId === 'axis-q-series')).toBe(true)
  // The sites in site-list order, the HQ and then the stores, with two cameras each.
  const sites = ACME_SITES.filter((site) => site.kind !== 'datacenter')
  expect(CAMERAS.map((d) => d.siteId)).toEqual(sites.flatMap((site) => [site.id, site.id]))
  for (const site of sites) {
    const own = CAMERAS.filter((d) => d.siteId === site.id)
    // A /26 starts on a multiple of 64, so `% 64` is the host number inside it. The HQ's two are
    // 10.10.27.61 and .62, inside its /22.
    expect(own.map((d) => lastOctet(d) % 64), site.id).toEqual([61, 62])
    expect(outside(own, site.subnet), site.id).toEqual([])
  }
  expect(CAMERAS.slice(0, 2).map((d) => [d.hostname, d.ip])).toEqual([
    ['NY-NYC-HQ01-CAM1', '10.10.27.61'], ['NY-NYC-HQ01-CAM2', '10.10.27.62'],
  ])
  expect(CAMERAS.slice(2, 4).map((d) => [d.hostname, d.ip])).toEqual([
    ['TX-DAL-STR405-CAM1', '10.64.0.61'], ['TX-DAL-STR405-CAM2', '10.64.0.62'],
  ])
})

test('the cameras are named like the store they are in', () => {
  const storeCameras = (index: number) => CAMERAS.filter((d) => d.siteId === STORES[index].id)
  const stores = STORES.slice(0, 118)
  stores.forEach((site, i) => {
    const prefix = `${site.state}-${site.city}-${site.code}`
    expect(storeCameras(i).map((d) => d.hostname), site.id).toEqual([`${prefix}-CAM1`, `${prefix}-CAM2`])
  })
  // The two factory-named stores number their cameras on from their other devices, in their own style.
  expect(storeCameras(118).map((d) => d.hostname)).toEqual(['kiosk59', 'kiosk60'])
  expect(storeCameras(119).map((d) => d.hostname)).toEqual(['lab_camera_01', 'lab_camera_02'])
})

// The 64 devices after the cameras: a lab in 10.10.30.0/24, which belongs to the HQ but sits outside
// its /22. Its devices are named NY-NYC-LAB-<type><n>, counting each type from 1.
const LAB = ALL.slice(9870 + 38 + 242)

test('the lab has 64 devices at 10.10.30.1 to .64, in the HQ site', () => {
  expect(LAB.map((d) => d.id)).toEqual(numbersFrom(10165, 10228).map((n) => `dev-${n}`))
  expect(LAB.map((d) => d.ip)).toEqual(numbersFrom(1, 64).map((n) => `10.10.30.${n}`))
  expect(LAB.every((d) => d.siteId === 'site-hq01')).toBe(true)
  // In the HQ's site, and outside its /22, which is what keeps the lab's routers and firewalls from
  // being taken for the HQ's own flow senders (senders.ts).
  expect(outside(LAB, '10.10.24.0/22')).toHaveLength(64)
  expect(runs(LAB)).toEqual([
    ['SW cisco-catalyst-9300', 16], ['SW ruckus-icx', 8], ['RTR juniper-mx', 8],
    ['FW palo-alto-pa', 8], ['FW fortinet-fortigate', 8], ['AP aruba-ap-500', 16],
  ])
  const named = (type: string, count: number) =>
    numbersFrom(1, count).map((n) => `NY-NYC-LAB-${type}${n}`)
  expect(LAB.map((d) => d.hostname)).toEqual([
    ...named('SW', 24), ...named('RTR', 8), ...named('FW', 16), ...named('AP', 16),
  ])
})
