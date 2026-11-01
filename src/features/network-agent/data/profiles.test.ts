import { expect, test } from 'vitest'
import { DRAFT_MODELS, PROFILES_IN_USE, STANDARD_PROFILES, type DeviceCategory } from './profiles'

// The 28 standard profiles in catalog order: id, name and the kind of device each one monitors.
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
]

test('lists 28 standard profiles with unique ids', () => {
  expect(STANDARD_PROFILES).toHaveLength(28)
  expect(new Set(STANDARD_PROFILES.map((p) => p.id)).size).toBe(28)
  expect(STANDARD_PROFILES.map((p) => [p.id, p.name, p.category])).toEqual(STANDARD)
  // The selector's 23 picked metrics and the 87 of its six applied base profiles.
  expect(STANDARD_PROFILES.find((p) => p.id === 'ruckus-icx')?.metrics).toBe(110)
})

test('each standard profile has a vendor, model, 60-second polling and 20 to 120 metrics', () => {
  for (const p of STANDARD_PROFILES) {
    expect(p.vendor, `${p.id} vendor`).not.toBe('')
    expect(p.model, `${p.id} model`).not.toBe('')
    expect(p.pollingSeconds, `${p.id} polling`).toBe(60)
    expect(Number.isInteger(p.metrics), `${p.id} metrics`).toBe(true)
    expect(p.metrics, `${p.id} metrics`).toBeGreaterThanOrEqual(20)
    expect(p.metrics, `${p.id} metrics`).toBeLessThanOrEqual(120)
  }
})

test('lists the three draft models with their PRs and counts', () => {
  expect(DRAFT_MODELS).toEqual([
    {
      id: 'ruckus-icx-8200-48pf',
      vendor: 'RUCKUS',
      model: 'ICX 8200-48PF',
      category: 'switch',
      sysObjectId: '1.3.6.1.4.1.1991.1.3.68.2.3',
      devices: 48,
      walkHost: '10.64.21.14',
      oidsAnswered: 84,
      oidsPicked: 41,
      metrics: 110,
      pr: 482,
      draftName: 'RUCKUS ICX 8200-48PF (draft)',
    },
    {
      id: 'northlink-lte-200',
      vendor: 'Northlink',
      model: 'LTE-200',
      category: 'lte-router',
      sysObjectId: '1.3.6.1.4.1.65001.1.200',
      devices: 30,
      walkHost: '10.64.0.5',
      oidsAnswered: 62,
      oidsPicked: 27,
      metrics: 35,
      pr: 483,
      draftName: 'Northlink LTE-200 (draft)',
    },
    {
      id: 'voltrix-pdu-24',
      vendor: 'Voltrix',
      model: 'PDU-24',
      category: 'pdu',
      sysObjectId: '1.3.6.1.4.1.65002.2.24',
      devices: 40,
      walkHost: '10.10.17.235',
      oidsAnswered: 38,
      oidsPicked: 19,
      metrics: 28,
      pr: 484,
      draftName: 'Voltrix PDU-24 (draft)',
    },
  ])
  // 118 devices have no standard profile, so 9,752 of the 9,870 are identified.
  expect(DRAFT_MODELS.reduce((sum, m) => sum + m.devices, 0)).toBe(118)
})

test('31 profiles are in use', () => {
  expect(PROFILES_IN_USE).toBe(31)
  // The 28 standard profiles and the 3 drafts, with no id used twice.
  const ids = [...STANDARD_PROFILES.map((p) => p.id), ...DRAFT_MODELS.map((m) => m.id)]
  expect(new Set(ids).size).toBe(31)
})
