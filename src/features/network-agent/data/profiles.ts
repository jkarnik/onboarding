// The SNMP profile catalog behind the Network Agent's discovery. Discovery matches every device it
// finds to a profile, and a device whose model has no profile gets one drafted automatically. So
// the profiles in use are the 29 standard ones plus the 3 draft models the first discovery finds:
// 32 in all, less the cameras' profile on the sample, whose rules exclude every camera (see
// PROFILES_IN_USE). A fourth model, found only by scheduled discovery once monitoring has started,
// joins them when its devices are added.
// The data is fixed: no randomness and no dates.

export type DeviceCategory =
  | 'switch'
  | 'router'
  | 'firewall'
  | 'access-point'
  | 'ups'
  | 'pdu'
  | 'lte-router'
  | 'ip-phone'
  | 'printer'
  | 'camera'
  | 'unknown'

export interface ProfileDef {
  id: string
  /** What the profile is called, such as "Ruckus ICX switches". */
  name: string
  vendor: string
  model: string
  category: DeviceCategory
  /** How many metrics the profile collects from a device. */
  metrics: number
}

export type DraftModelId =
  | 'ruckus-icx-8200-48pf'
  | 'northlink-lte-200'
  | 'voltrix-pdu-24'
  | 'linkwave-ax3000'

// Which discovery finds a model's devices: the first one, which scans the customer's ranges and finds
// the 10,214 devices of the inventory, or a scheduled one, which runs once monitoring has started and
// finds devices that are not in the inventory.
export type DraftFoundBy = 'discovery' | 'scheduled'

// A device model that matched no profile. Discovery pulls an SNMP walk from one of its devices,
// drafts a profile from the walk and opens a pull request to the New Relic profile repo.
export interface DraftModelDef {
  id: DraftModelId
  vendor: string
  model: string
  category: DeviceCategory
  /** The sysObjectID every device of the model answers with. */
  sysObjectId: string
  /** Which discovery finds the model's devices. */
  foundBy: DraftFoundBy
  /** How many devices of the model discovery finds. */
  devices: number
  /** The IP of the device the walk is pulled from. */
  walkHost: string
  /** OIDs that answer the walk. */
  oidsAnswered: number
  /** OIDs the drafted profile picks out of those. */
  oidsPicked: number
  /**
   * How many metrics the drafted profile collects: the metrics among the picked OIDs, and those of
   * the base profiles it applies. It is what the model's OID data file starts with, and a test
   * checks it against the file.
   */
  metrics: number
  /**
   * How many MIBs the walk's start draws on: the MIBs that hold an OID the drafted profile picks or
   * applies. The data file's own count, which a test checks against it.
   */
  walkMibs: number
  /** How many of those OIDs are tags: the ones the data suggests as `metric_tag`. Tested like `walkMibs`. */
  walkTags: number
  /** The first three metrics in the order the data file lists them, each with the MIB that holds it. */
  walkMetrics: ReadonlyArray<{ name: string; mib: string }>
  /** The number of the pull request that adds the drafted profile. */
  pr: number
  /** What the drafted profile is called. */
  draftName: string
}

// The 29 profiles that ship in the catalog, grouped by the kind of device they monitor. Shared by
// every consumer, so typed read-only.
export const STANDARD_PROFILES: ReadonlyArray<Readonly<ProfileDef>> = [
  // Switches
  // 110 metrics: the 23 among the selector's 41 picks and the 87 of its six applied base profiles.
  { id: 'ruckus-icx', name: 'Ruckus ICX switches', vendor: 'RUCKUS',
    model: 'ICX 7150-48P', category: 'switch', metrics: 110 },
  { id: 'cisco-catalyst-9300', name: 'Cisco Catalyst 9300 switches', vendor: 'Cisco',
    model: 'Catalyst 9300-48P', category: 'switch', metrics: 96 },
  { id: 'arista-7050', name: 'Arista 7050X switches', vendor: 'Arista',
    model: 'DCS-7050SX3-48YC8', category: 'switch', metrics: 84 },
  { id: 'arista-7280', name: 'Arista 7280R switches', vendor: 'Arista',
    model: 'DCS-7280SR3-48YC8', category: 'switch', metrics: 88 },
  { id: 'juniper-qfx', name: 'Juniper QFX switches', vendor: 'Juniper',
    model: 'QFX5120-48Y', category: 'switch', metrics: 92 },
  { id: 'juniper-ex-4300', name: 'Juniper EX4300 switches', vendor: 'Juniper',
    model: 'EX4300-48T', category: 'switch', metrics: 76 },
  { id: 'aruba-cx-6300', name: 'Aruba CX 6300 switches', vendor: 'Aruba',
    model: 'CX 6300M 48G', category: 'switch', metrics: 72 },

  // Routers
  { id: 'cisco-isr-1100', name: 'Cisco ISR 1100 routers', vendor: 'Cisco',
    model: 'ISR1100-4G', category: 'router', metrics: 64 },
  { id: 'cisco-isr-4000', name: 'Cisco ISR 4000 routers', vendor: 'Cisco',
    model: 'ISR4451-X', category: 'router', metrics: 82 },
  { id: 'juniper-mx', name: 'Juniper MX routers', vendor: 'Juniper',
    model: 'MX480', category: 'router', metrics: 110 },
  { id: 'cisco-asr-1000', name: 'Cisco ASR 1000 routers', vendor: 'Cisco',
    model: 'ASR 1001-X', category: 'router', metrics: 104 },

  // Firewalls
  { id: 'fortinet-fortigate', name: 'Fortinet FortiGate firewalls', vendor: 'Fortinet',
    model: 'FortiGate 100F', category: 'firewall', metrics: 90 },
  { id: 'palo-alto-pa', name: 'Palo Alto PA-Series firewalls', vendor: 'Palo Alto Networks',
    model: 'PA-3220', category: 'firewall', metrics: 86 },
  { id: 'juniper-srx', name: 'Juniper SRX firewalls', vendor: 'Juniper',
    model: 'SRX4200', category: 'firewall', metrics: 78 },
  { id: 'cisco-asa', name: 'Cisco ASA firewalls', vendor: 'Cisco',
    model: 'ASA 5516-X', category: 'firewall', metrics: 58 },

  // Access points
  { id: 'ruckus-r-series', name: 'Ruckus R-series access points', vendor: 'RUCKUS',
    model: 'R650', category: 'access-point', metrics: 46 },
  { id: 'aruba-ap-500', name: 'Aruba 500 series access points', vendor: 'Aruba',
    model: 'AP-515', category: 'access-point', metrics: 42 },

  // UPSs
  { id: 'apc-smart-ups', name: 'APC Smart-UPS', vendor: 'APC',
    model: 'Smart-UPS SMT1500RM2U', category: 'ups', metrics: 38 },
  { id: 'eaton-9px', name: 'Eaton 9PX UPS', vendor: 'Eaton',
    model: '9PX 3000i RT3U', category: 'ups', metrics: 36 },
  { id: 'vertiv-gxt5', name: 'Vertiv Liebert GXT5 UPS', vendor: 'Vertiv',
    model: 'Liebert GXT5-3000', category: 'ups', metrics: 34 },

  // PDUs
  { id: 'apc-rack-pdu', name: 'APC rack PDUs', vendor: 'APC',
    model: 'AP8959 Rack PDU', category: 'pdu', metrics: 28 },
  { id: 'raritan-px3', name: 'Raritan PX3 PDUs', vendor: 'Raritan',
    model: 'PX3-5190R', category: 'pdu', metrics: 34 },
  { id: 'servertech-pro2', name: 'Server Technology PRO2 PDUs', vendor: 'Server Technology',
    model: 'Switched PRO2 PDU', category: 'pdu', metrics: 30 },

  // LTE backup routers
  { id: 'cradlepoint-ibr900', name: 'Cradlepoint IBR900 LTE routers', vendor: 'Cradlepoint',
    model: 'IBR900-600M', category: 'lte-router', metrics: 42 },

  // IP phones
  { id: 'poly-vvx', name: 'Poly VVX phones', vendor: 'Poly',
    model: 'VVX 450', category: 'ip-phone', metrics: 22 },
  { id: 'cisco-ip-phone-8800', name: 'Cisco IP Phone 8800 series', vendor: 'Cisco',
    model: 'IP Phone 8851', category: 'ip-phone', metrics: 26 },

  // Printers
  { id: 'zebra-zt', name: 'Zebra ZT label printers', vendor: 'Zebra',
    model: 'ZT411', category: 'printer', metrics: 24 },
  { id: 'hp-laserjet', name: 'HP LaserJet printers', vendor: 'HP',
    model: 'LaserJet Enterprise M507', category: 'printer', metrics: 32 },

  // Cameras. The sample's rules exclude all 242, so the Profiles table lists this one only when they
  // are taken away.
  { id: 'axis-q-series', name: 'Axis network cameras', vendor: 'Axis',
    model: 'Q3536-LVE', category: 'camera', metrics: 48 },
]

// The device models that match no standard profile. The first three are found by the first discovery:
// 118 devices in all, in the Acme Retail inventory. The fourth, the Linkwave AX3000, is found only by
// scheduled discovery, 2 devices in a range that is in no inventory. Discovery pulls a walk from one
// device of each, at its walkHost, and drafts a profile from the answers. The LTE and PDU hosts are the
// first Northlink LTE-200 and the first Voltrix PDU in the inventory, and the Linkwave host is the
// first of its two routers. Shared by every consumer, so typed read-only.
export const DRAFT_MODELS: ReadonlyArray<Readonly<DraftModelDef>> = [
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
  // A consumer-grade Wi-Fi router. Its OID data is public/profile-editor/oid-data/linkwave-ax3000.json:
  // 34 OIDs answer the walk, 15 are picked, and 27 metrics are 13 of those picks and 14 of the base
  // profiles it applies.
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
]

// The profiles in use on the presenter's sample, which is what the Profiles table lists: the standard
// ones and the draft models the first discovery finds, 28 + 3. The cameras' profile is not counted,
// because the sample's rules exclude every camera and so no device uses it (taking the rules away
// lists it, which is 32). The Linkwave's draft is not counted either. It is built only after scheduled
// discovery has found a Linkwave router, and it is in use only if the customer adds one.
export const PROFILES_IN_USE =
  STANDARD_PROFILES.filter(({ category }) => category !== 'camera').length +
  DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery').length

// The metrics a profile collects as it ships, by its id: a standard profile's and a draft model's.
// Undefined for an id that is neither. The load of a device counts the metrics its profile has now
// against these (load.ts), and the editor saves a profile's count as these plus the metrics the
// customer added or took out (savedCounts, in profileEditor.ts).
const SHIPPED_METRICS: ReadonlyMap<string, number> = new Map<string, number>([
  ...STANDARD_PROFILES.map(({ id, metrics }): [string, number] => [id, metrics]),
  ...DRAFT_MODELS.map(({ id, metrics }): [string, number] => [id, metrics]),
])

export function shippedMetricsOf(profileId: string): number | undefined {
  return SHIPPED_METRICS.get(profileId)
}
