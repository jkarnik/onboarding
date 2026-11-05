import type {
  DeviceSetting, MonitorMode, NetworkAgentState, PollingSeconds, ReviewState,
} from '../types'
import { foundDevices } from './discovery'
import type { Device } from './inventory'
import { ipToNumber, parseTargets } from './targets'

// Step 4, "Review and customize": what the customer chooses for each device discovery found. A
// device is monitored with SNMP, with ping only, or not at all, and it can poll at an interval of
// its own. Those choices are all that is saved (NetworkAgentState.review). Every function here is
// pure. A reducer takes the whole Network Agent state and gives back the next one. When nothing
// would change it gives back the very state it was handed, so the store can skip the save.

// What a device has until the customer chooses otherwise: SNMP, at the polling interval of its
// profile. Every device without a choice shares it, so it is typed read-only.
export const DEFAULT_SETTING: Readonly<DeviceSetting> = { mode: 'snmp', pollingSeconds: null }

// The polling intervals to choose from, shortest first. The list is built from a record keyed by
// its type, so an interval added to the type and left out of the record fails to compile. A list
// typed out by hand would still compile, and the picker and the check on saved settings would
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

// Whether a text is a device id as the inventory writes it: `dev-` and a whole number from 1 up. A
// choice is kept only under such a key, by the reducers here and by the normalizer alike.
export function isDeviceId(id: string): boolean {
  return /^dev-[1-9]\d*$/.test(id)
}

// Whether a setting is the one every device starts with. That one is never kept.
export function isDefaultSetting(setting: Readonly<DeviceSetting>): boolean {
  const { mode, pollingSeconds } = DEFAULT_SETTING
  return setting.mode === mode && setting.pollingSeconds === pollingSeconds
}

// A device's setting: the customer's choices for it, or the default for a device with none. Only a
// device id can have a choice, which also keeps a name every object has, like "constructor", from
// being found on the object that holds them.
export function settingOf(s: NetworkAgentState, id: string): Readonly<DeviceSetting> {
  if (!isDeviceId(id)) return DEFAULT_SETTING
  return s.review.settings[id] ?? DEFAULT_SETTING
}

// The state with `change` laid over the setting of each device in `ids`, or `s` itself when no
// device's setting would be different. A setting that ends up the default is taken out of the
// list rather than kept, so the save only holds the devices the customer has chosen something
// for. An id that is not a device id is passed over, because it could not be kept.
function patchSettings(
  s: NetworkAgentState,
  ids: readonly string[],
  change: Partial<DeviceSetting>,
): NetworkAgentState {
  const { settings } = s.review
  // Copied on the first device that changes, so the settings of `s` are never touched.
  let next: ReviewState['settings'] | null = null
  for (const id of ids) {
    if (!isDeviceId(id)) continue
    const current = (next ?? settings)[id] ?? DEFAULT_SETTING
    const setting: DeviceSetting = { ...current, ...change }
    if (setting.mode === current.mode && setting.pollingSeconds === current.pollingSeconds) continue
    if (next === null) next = { ...settings }
    if (isDefaultSetting(setting)) delete next[id]
    else next[id] = setting
  }
  return next === null ? s : { ...s, review: { ...s.review, settings: next } }
}

// "Ignore", "Monitor with Ping only" and "Monitor with SNMP": how each of these devices is
// monitored. The polling interval a device has chosen stays with it.
export function setMonitorMode(
  s: NetworkAgentState,
  ids: readonly string[],
  mode: MonitorMode,
): NetworkAgentState {
  return patchSettings(s, ids, { mode })
}

// "Set polling interval": the interval each of these devices polls at, or null to give it back to
// its profile. The way the device is monitored stays as it was.
export function setPolling(
  s: NetworkAgentState,
  ids: readonly string[],
  seconds: PollingSeconds | null,
): NetworkAgentState {
  return patchSettings(s, ids, { pollingSeconds: seconds })
}

// "Do this later" saves that the customer is leaving step 4 for now, and Continue clears it. The
// choices made so far are kept either way.
export function setReviewDeferred(s: NetworkAgentState, deferred: boolean): NetworkAgentState {
  if (s.review.deferred === deferred) return s
  return { ...s, review: { ...s.review, deferred } }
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
