import type { NetworkAgentState, PollingSeconds } from '../types'
import { foundDevices } from './discovery'
import type { Device } from './inventory'
import { ipToNumber, parseTargets } from './targets'

// What the screens need to know about the devices discovery found: the polling intervals to choose
// from, whether a text is a device id, which devices are inside a range the customer typed, and the
// company that owns each vendor's MAC address block. A device has no choices of its own about how it
// is monitored: its profile says, unless the customer excluded it (exclusions.ts). Every function
// here is pure.

// The polling intervals to choose from, shortest first. The list is built from a record keyed by
// its type, so an interval added to the type and left out of the record fails to compile. A list
// typed out by hand would still compile, and the picker and the check on saved intervals would
// quietly miss the new interval.
const POLLING_MEMBERS: Record<PollingSeconds, true> = { 30: true, 60: true, 120: true, 300: true }

export const POLLING_CHOICES: readonly PollingSeconds[] =
  Object.keys(POLLING_MEMBERS).map(Number) as PollingSeconds[]

// The interval that a value of a polling list stands for: "120" is 120 seconds. A list's values are
// text, so this reads the choice made in it back. It is null for a value that stands for no
// interval, such as the empty value of a "Profile default" choice. A list only gives back its own
// options, so for a value that is no interval this is a check for the types, not a filter.
export function pollingChoiceOf(value: string): PollingSeconds | null {
  return POLLING_CHOICES.find((seconds) => String(seconds) === value) ?? null
}

// Whether a text is a device id as the inventory writes it: `dev-` and a whole number from 1 up. The
// saved lists of excluded and included devices, and the ids of the flow interfaces, keep only such
// ids.
export function isDeviceId(id: string): boolean {
  return /^dev-[1-9]\d*$/.test(id)
}

// Selecting by range: the ids of the found devices inside what the customer typed, in the order
// they were found. The text is exactly one entry as step 2 reads them: a CIDR such as
// 10.64.60.0/24, a single IP address, or a start–end range. It is null for any other text, so the
// screen can point out the mistake instead of selecting nothing. A range that holds no found
// device gives an empty list. Selecting is screen state, and nothing here is saved.
export function devicesInRange(s: NetworkAgentState, text: string): string[] | null {
  const { entries, problems } = parseTargets(text)
  if (entries.length !== 1 || problems.length > 0) return null
  const { start, end } = entries[0]
  return foundDevices(s)
    .filter((device) => {
      const address = ipToNumber(device.ip)
      return address !== null && address >= start && address <= end
    })
    .map((device) => device.id)
}

// The company that owns the MAC address block (OUI) of each vendor's devices, which is the name a
// MAC vendor exclusion rule matches on. Keyed by the vendor as the profile catalog writes it. It has
// an entry for every vendor of a device that a discovery can find, the Linkwave routers that only a
// scheduled discovery finds included, so none of them leans on the fallback of macVendorOf.
export const MAC_VENDORS: Readonly<Record<string, string>> = {
  Poly: 'Polycom',
  HP: 'Hewlett Packard',
  Zebra: 'Zebra Technologies',
  Cisco: 'Cisco Systems',
  Juniper: 'Juniper Networks',
  Arista: 'Arista Networks',
  Aruba: 'Aruba Networks',
  RUCKUS: 'Ruckus Wireless',
  Fortinet: 'Fortinet',
  'Palo Alto Networks': 'Palo Alto Networks',
  APC: 'American Power Conversion',
  Eaton: 'Eaton',
  Vertiv: 'Vertiv',
  Raritan: 'Raritan',
  'Server Technology': 'Server Technology',
  Cradlepoint: 'Cradlepoint',
  Northlink: 'Northlink Systems',
  Voltrix: 'Voltrix Power',
  Linkwave: 'Linkwave Technologies',
  Axis: 'Axis Communications',
}

// The MAC vendor of a device. A vendor with no entry is named as the catalog names it. Only the
// entries of MAC_VENDORS itself count: a plain object also answers to names every object has, so a
// vendor called "constructor" would be given a function and not its own name.
export function macVendorOf(device: Pick<Device, 'vendor'>): string {
  const { vendor } = device
  return Object.prototype.hasOwnProperty.call(MAC_VENDORS, vendor) ? MAC_VENDORS[vendor] : vendor
}
