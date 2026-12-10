import { expect, test } from 'vitest'
import { buildInventory } from '../logic/inventory'
import { selectionCounts, startSelectionOf } from '../logic/profileEditor'
import type { OidData } from '../logic/profileEditor'
import { DRAFT_MODELS, PROFILES_IN_USE, STANDARD_PROFILES, type DeviceCategory } from './profiles'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this test.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')

// What a model's OID data file says its entry should hold, counted the way the profile editor counts
// a profile's start: the OIDs the walk answered, the OIDs the data picks, and the metrics among those
// picks and in the base profiles the data applies.
function countedFrom(modelId: string): { oidsAnswered: number; oidsPicked: number; metrics: number } {
  const data: OidData = JSON.parse(
    readFileSync(resolve(ROOT, `public/profile-editor/oid-data/${modelId}.json`), 'utf8'),
  )
  const start = startSelectionOf(data)
  const answered = data
    .flatMap((section) => section.oids)
    .filter((oid) => (oid.origin ?? 'device') === 'device' && oid.confirmed === true)
  return {
    oidsAnswered: answered.length,
    oidsPicked: start.selected_oids.length,
    metrics: selectionCounts(data, start).metrics,
  }
}

// The 29 standard profiles in catalog order: id, name and the kind of device each one monitors.
const STANDARD: ReadonlyArray<readonly [string, string, DeviceCategory]> = [
  ['ruckus-icx', 'Ruckus ICX switches', 'switch'],
  ['cisco-catalyst-9300', 'Cisco Catalyst 9300 switches', 'switch'],
  ['arista-7050', 'Arista 7050X switches', 'switch'],
  ['arista-7280', 'Arista 7280R switches', 'switch'],
  ['juniper-qfx', 'Juniper QFX switches', 'switch'],
  ['juniper-ex-4300', 'Juniper EX4300 switches', 'switch'],
  ['aruba-cx-6300', 'Aruba CX 6300 switches', 'switch'],
  ['cisco-isr-1100', 'Cisco ISR 1100 routers', 'router'],
  ['cisco-isr-4000', 'Cisco ISR 4000 routers', 'router'],
  ['juniper-mx', 'Juniper MX routers', 'router'],
  ['cisco-asr-1000', 'Cisco ASR 1000 routers', 'router'],
  ['fortinet-fortigate', 'Fortinet FortiGate firewalls', 'firewall'],
  ['palo-alto-pa', 'Palo Alto PA-Series firewalls', 'firewall'],
  ['juniper-srx', 'Juniper SRX firewalls', 'firewall'],
  ['cisco-asa', 'Cisco ASA firewalls', 'firewall'],
  ['ruckus-r-series', 'Ruckus R-series access points', 'access-point'],
  ['aruba-ap-500', 'Aruba 500 series access points', 'access-point'],
  ['apc-smart-ups', 'APC Smart-UPS', 'ups'],
  ['eaton-9px', 'Eaton 9PX UPS', 'ups'],
  ['vertiv-gxt5', 'Vertiv Liebert GXT5 UPS', 'ups'],
  ['apc-rack-pdu', 'APC rack PDUs', 'pdu'],
  ['raritan-px3', 'Raritan PX3 PDUs', 'pdu'],
  ['servertech-pro2', 'Server Technology PRO2 PDUs', 'pdu'],
  ['cradlepoint-ibr900', 'Cradlepoint IBR900 LTE routers', 'lte-router'],
  ['poly-vvx', 'Poly VVX phones', 'ip-phone'],
  ['cisco-ip-phone-8800', 'Cisco IP Phone 8800 series', 'ip-phone'],
  ['zebra-zt', 'Zebra ZT label printers', 'printer'],
  ['hp-laserjet', 'HP LaserJet printers', 'printer'],
  ['axis-q-series', 'Axis network cameras', 'camera'],
]

test('lists 29 standard profiles with unique ids', () => {
  expect(STANDARD_PROFILES).toHaveLength(29)
  expect(new Set(STANDARD_PROFILES.map((p) => p.id)).size).toBe(29)
  expect(STANDARD_PROFILES.map((p) => [p.id, p.name, p.category])).toEqual(STANDARD)
  // The selector's 23 picked metrics and the 87 of its six applied base profiles.
  expect(STANDARD_PROFILES.find((p) => p.id === 'ruckus-icx')?.metrics).toBe(110)
  // The cameras' profile, which the sample's rules leave no device on.
  expect(STANDARD_PROFILES.find((p) => p.id === 'axis-q-series')).toEqual({
    id: 'axis-q-series', name: 'Axis network cameras', vendor: 'Axis', model: 'Q3536-LVE',
    category: 'camera', metrics: 48,
  })
})

test('each standard profile has a vendor, a model and 20 to 120 metrics', () => {
  for (const p of STANDARD_PROFILES) {
    expect(p.vendor, `${p.id} vendor`).not.toBe('')
    expect(p.model, `${p.id} model`).not.toBe('')
    expect(Number.isInteger(p.metrics), `${p.id} metrics`).toBe(true)
    expect(p.metrics, `${p.id} metrics`).toBeGreaterThanOrEqual(20)
    expect(p.metrics, `${p.id} metrics`).toBeLessThanOrEqual(120)
  }
})

test('lists the four draft models with their PRs, counts and who finds them', () => {
  expect(DRAFT_MODELS).toEqual([
    {
      id: 'ruckus-icx-8200-48pf',
      vendor: 'RUCKUS',
      model: 'ICX 8200-48PF',
      category: 'switch',
      sysObjectId: '1.3.6.1.4.1.1991.1.3.68.2.3',
      foundBy: 'discovery',
      devices: 48,
      walkHost: '10.64.21.14',
      oidsAnswered: 84,
      oidsPicked: 41,
      metrics: 110,
      walkMibs: 9,
      walkTags: 31,
      walkMetrics: [
        { name: 'snAgGblCpuUtil1MinAvg', mib: 'FOUNDRY-SN-AGENT-MIB' },
        { name: 'snChasActualTemperature', mib: 'FOUNDRY-SN-AGENT-MIB' },
        { name: 'snAgentBrd2ModuleStatus', mib: 'FOUNDRY-SN-AGENT-MIB' },
      ],
      pr: 482,
      draftName: 'RUCKUS ICX 8200-48PF (draft)',
    },
    {
      id: 'northlink-lte-200',
      vendor: 'Northlink',
      model: 'LTE-200',
      category: 'lte-router',
      sysObjectId: '1.3.6.1.4.1.65001.1.200',
      foundBy: 'discovery',
      devices: 30,
      walkHost: '10.64.0.5',
      oidsAnswered: 62,
      oidsPicked: 27,
      metrics: 35,
      walkMibs: 3,
      walkTags: 17,
      walkMetrics: [
        { name: 'nlSysCpuLoad', mib: 'NORTHLINK-LTE-MIB' },
        { name: 'nlSysMemoryUsed', mib: 'NORTHLINK-LTE-MIB' },
        { name: 'nlSysTemperature', mib: 'NORTHLINK-LTE-MIB' },
      ],
      pr: 483,
      draftName: 'Northlink LTE-200 (draft)',
    },
    {
      id: 'voltrix-pdu-24',
      vendor: 'Voltrix',
      model: 'PDU-24',
      category: 'pdu',
      sysObjectId: '1.3.6.1.4.1.65002.2.24',
      foundBy: 'discovery',
      devices: 40,
      walkHost: '10.10.17.235',
      oidsAnswered: 38,
      oidsPicked: 19,
      metrics: 28,
      walkMibs: 3,
      walkTags: 16,
      walkMetrics: [
        { name: 'vtInputVoltage', mib: 'VOLTRIX-PDU-MIB' },
        { name: 'vtInputCurrent', mib: 'VOLTRIX-PDU-MIB' },
        { name: 'vtInputActivePower', mib: 'VOLTRIX-PDU-MIB' },
      ],
      pr: 484,
      draftName: 'Voltrix PDU-24 (draft)',
    },
    // Not in the inventory: only scheduled discovery finds it, in the new range 10.10.40.0/24.
    {
      id: 'linkwave-ax3000',
      vendor: 'Linkwave',
      model: 'AX3000',
      category: 'access-point',
      sysObjectId: '1.3.6.1.4.1.65003.1.3000',
      foundBy: 'scheduled',
      devices: 2,
      walkHost: '10.10.40.12',
      oidsAnswered: 34,
      oidsPicked: 15,
      metrics: 27,
      walkMibs: 3,
      walkTags: 13,
      walkMetrics: [
        { name: 'lwSysCpuLoad', mib: 'LINKWAVE-AX-MIB' },
        { name: 'lwSysMemoryUsed', mib: 'LINKWAVE-AX-MIB' },
        { name: 'lwSysTemperature', mib: 'LINKWAVE-AX-MIB' },
      ],
      pr: 485,
      draftName: 'Linkwave AX3000 (draft)',
    },
  ])
  // 118 devices have no standard profile, so 10,096 of the 10,214 are identified. The 2 Linkwave
  // routers are not among them: scheduled discovery finds them later.
  const found = (by: 'discovery' | 'scheduled') =>
    DRAFT_MODELS.filter((m) => m.foundBy === by).reduce((sum, m) => sum + m.devices, 0)
  expect(found('discovery')).toBe(118)
  expect(found('scheduled')).toBe(2)
})

test('31 profiles are in use', () => {
  expect(PROFILES_IN_USE).toBe(31)
  // The 29 standard profiles and the 3 drafts discovery finds, with no id used twice. The Linkwave's
  // draft is not in use until scheduled discovery finds a Linkwave router, but its id is still its own.
  // The cameras' profile is not in use on the sample either: its rules exclude all 242 cameras.
  const found = DRAFT_MODELS.filter((m) => m.foundBy === 'discovery')
  const ids = [...STANDARD_PROFILES.map((p) => p.id), ...found.map((m) => m.id)]
  expect(found).toHaveLength(3)
  expect(new Set(ids).size).toBe(32)
  expect(ids.filter((id) => id !== 'axis-q-series')).toHaveLength(PROFILES_IN_USE)
  expect(new Set([...ids, ...DRAFT_MODELS.map((m) => m.id)]).size).toBe(33)
})

// The inventory is what the first discovery finds: all the devices of its three models, and none of the
// Linkwave routers that a scheduled discovery finds later.
test('the inventory holds the devices of every discovery model and none of the scheduled one', () => {
  const inventory = buildInventory()

  expect(DRAFT_MODELS.filter((m) => m.foundBy === 'scheduled').map((m) => m.id)).toEqual(['linkwave-ax3000'])
  for (const model of DRAFT_MODELS) {
    const inInventory = inventory.filter((device) => device.draftModelId === model.id)

    expect(inInventory, model.id).toHaveLength(model.foundBy === 'discovery' ? model.devices : 0)
  }
  expect(inventory).toHaveLength(10214)
})

// A model's counts are not typed in by hand: they are what its OID data file gives.
test("each draft model's counts are those of its OID data", () => {
  for (const model of DRAFT_MODELS) {
    expect(model, model.id).toMatchObject(countedFrom(model.id))
  }
  // The numbers the Linkwave's file gives: 34 OIDs answered, 15 picked, and 27 metrics, which are 13 of
  // the picks and the 14 of the base profiles it applies.
  expect(countedFrom('linkwave-ax3000')).toEqual({ oidsAnswered: 34, oidsPicked: 15, metrics: 27 })
})
