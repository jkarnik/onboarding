// The SNMP profile catalog behind the Network Agent's discovery. Discovery matches every device it
// finds to a profile, and a device whose model has no profile gets one drafted automatically. So
// the profiles in use are the 28 standard ones plus the 3 draft models: 31 in all.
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

export interface ProfileDef {
  id: string
  /** What the profile is called, such as "Ruckus ICX switches". */
  name: string
  vendor: string
  model: string
  category: DeviceCategory
  /** How many metrics the profile collects from a device. */
  metrics: number
  /** Every profile polls once a minute. */
  pollingSeconds: 60
}

export type DraftModelId = 'ruckus-icx-8200-48pf' | 'northlink-lte-200' | 'voltrix-pdu-24'

// A device model that matched no profile. Discovery pulls an SNMP walk from one of its devices,
// drafts a profile from the walk and opens a pull request to the New Relic profile repo.
export interface DraftModelDef {
  id: DraftModelId
  vendor: string
  model: string
  category: DeviceCategory
  /** The sysObjectID every device of the model answers with. */
  sysObjectId: string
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
  /** The number of the pull request that adds the drafted profile. */
  pr: number
  /** What the drafted profile is called. */
  draftName: string
}

// The 28 profiles that ship in the catalog, grouped by the kind of device they monitor. Shared by
// every consumer, so typed read-only.
export const STANDARD_PROFILES: ReadonlyArray<Readonly<ProfileDef>> = [
  // Switches
  // 110 metrics: the 23 among the selector's 41 picks and the 87 of its six applied base profiles.
  { id: 'ruckus-icx', name: 'Ruckus ICX switches', vendor: 'RUCKUS',
    model: 'ICX 7150-48P', category: 'switch', metrics: 110, pollingSeconds: 60 },
  { id: 'cisco-catalyst-9300', name: 'Cisco Catalyst 9300 switches', vendor: 'Cisco',
    model: 'Catalyst 9300-48P', category: 'switch', metrics: 96, pollingSeconds: 60 },
  { id: 'arista-7050', name: 'Arista 7050X switches', vendor: 'Arista',
    model: 'DCS-7050SX3-48YC8', category: 'switch', metrics: 84, pollingSeconds: 60 },
  { id: 'arista-7280', name: 'Arista 7280R switches', vendor: 'Arista',
    model: 'DCS-7280SR3-48YC8', category: 'switch', metrics: 88, pollingSeconds: 60 },
  { id: 'juniper-qfx', name: 'Juniper QFX switches', vendor: 'Juniper',
    model: 'QFX5120-48Y', category: 'switch', metrics: 92, pollingSeconds: 60 },
  { id: 'juniper-ex-4300', name: 'Juniper EX4300 switches', vendor: 'Juniper',
    model: 'EX4300-48T', category: 'switch', metrics: 76, pollingSeconds: 60 },
  { id: 'aruba-cx-6300', name: 'Aruba CX 6300 switches', vendor: 'Aruba',
    model: 'CX 6300M 48G', category: 'switch', metrics: 72, pollingSeconds: 60 },

  // Routers
  { id: 'cisco-isr-1100', name: 'Cisco ISR 1100 routers', vendor: 'Cisco',
    model: 'ISR1100-4G', category: 'router', metrics: 64, pollingSeconds: 60 },
  { id: 'cisco-isr-4000', name: 'Cisco ISR 4000 routers', vendor: 'Cisco',
    model: 'ISR4451-X', category: 'router', metrics: 82, pollingSeconds: 60 },
  { id: 'juniper-mx', name: 'Juniper MX routers', vendor: 'Juniper',
    model: 'MX480', category: 'router', metrics: 110, pollingSeconds: 60 },
  { id: 'cisco-asr-1000', name: 'Cisco ASR 1000 routers', vendor: 'Cisco',
    model: 'ASR 1001-X', category: 'router', metrics: 104, pollingSeconds: 60 },

  // Firewalls
  { id: 'fortinet-fortigate', name: 'Fortinet FortiGate firewalls', vendor: 'Fortinet',
    model: 'FortiGate 100F', category: 'firewall', metrics: 90, pollingSeconds: 60 },
  { id: 'palo-alto-pa', name: 'Palo Alto PA-Series firewalls', vendor: 'Palo Alto Networks',
    model: 'PA-3220', category: 'firewall', metrics: 86, pollingSeconds: 60 },
  { id: 'juniper-srx', name: 'Juniper SRX firewalls', vendor: 'Juniper',
    model: 'SRX4200', category: 'firewall', metrics: 78, pollingSeconds: 60 },
  { id: 'cisco-asa', name: 'Cisco ASA firewalls', vendor: 'Cisco',
    model: 'ASA 5516-X', category: 'firewall', metrics: 58, pollingSeconds: 60 },

  // Access points
  { id: 'ruckus-r-series', name: 'Ruckus R-series access points', vendor: 'RUCKUS',
    model: 'R650', category: 'access-point', metrics: 46, pollingSeconds: 60 },
  { id: 'aruba-ap-500', name: 'Aruba 500 series access points', vendor: 'Aruba',
    model: 'AP-515', category: 'access-point', metrics: 42, pollingSeconds: 60 },

  // UPSs
  { id: 'apc-smart-ups', name: 'APC Smart-UPS', vendor: 'APC',
    model: 'Smart-UPS SMT1500RM2U', category: 'ups', metrics: 38, pollingSeconds: 60 },
  { id: 'eaton-9px', name: 'Eaton 9PX UPS', vendor: 'Eaton',
    model: '9PX 3000i RT3U', category: 'ups', metrics: 36, pollingSeconds: 60 },
  { id: 'vertiv-gxt5', name: 'Vertiv Liebert GXT5 UPS', vendor: 'Vertiv',
    model: 'Liebert GXT5-3000', category: 'ups', metrics: 34, pollingSeconds: 60 },

  // PDUs
  { id: 'apc-rack-pdu', name: 'APC rack PDUs', vendor: 'APC',
    model: 'AP8959 Rack PDU', category: 'pdu', metrics: 28, pollingSeconds: 60 },
  { id: 'raritan-px3', name: 'Raritan PX3 PDUs', vendor: 'Raritan',
    model: 'PX3-5190R', category: 'pdu', metrics: 34, pollingSeconds: 60 },
  { id: 'servertech-pro2', name: 'Server Technology PRO2 PDUs', vendor: 'Server Technology',
    model: 'Switched PRO2 PDU', category: 'pdu', metrics: 30, pollingSeconds: 60 },

  // LTE backup routers
  { id: 'cradlepoint-ibr900', name: 'Cradlepoint IBR900 LTE routers', vendor: 'Cradlepoint',
    model: 'IBR900-600M', category: 'lte-router', metrics: 42, pollingSeconds: 60 },

  // IP phones
  { id: 'poly-vvx', name: 'Poly VVX phones', vendor: 'Poly',
    model: 'VVX 450', category: 'ip-phone', metrics: 22, pollingSeconds: 60 },
  { id: 'cisco-ip-phone-8800', name: 'Cisco IP Phone 8800 series', vendor: 'Cisco',
    model: 'IP Phone 8851', category: 'ip-phone', metrics: 26, pollingSeconds: 60 },

  // Printers
  { id: 'zebra-zt', name: 'Zebra ZT label printers', vendor: 'Zebra',
    model: 'ZT411', category: 'printer', metrics: 24, pollingSeconds: 60 },
  { id: 'hp-laserjet', name: 'HP LaserJet printers', vendor: 'HP',
    model: 'LaserJet Enterprise M507', category: 'printer', metrics: 32, pollingSeconds: 60 },
]

// The three device models that match no standard profile, 118 devices in all. Discovery pulls a
// walk from one device of each, at its walkHost, and drafts a profile from the answers. The LTE and
// PDU hosts are the first Northlink LTE-200 and the first Voltrix PDU in the Acme Retail inventory.
// Shared by every consumer, so typed read-only.
export const DRAFT_MODELS: ReadonlyArray<Readonly<DraftModelDef>> = [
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
]

// The profiles in use: the standard ones and the draft models, 28 + 3.
export const PROFILES_IN_USE = STANDARD_PROFILES.length + DRAFT_MODELS.length
