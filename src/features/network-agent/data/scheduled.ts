import type { Device } from '../logic/inventory'
import { inRuns, scopeRuns } from '../logic/scanRuns'
import { ipToNumber } from '../logic/targets'
import type { NetworkAgentState } from '../types'
import { DRAFT_MODELS, STANDARD_PROFILES } from './profiles'

// The data behind scheduled discovery: the one event the mocks simulate, in which a scheduled
// discovery finds 14 new devices once monitoring has started. The data is fixed: no randomness and
// no dates. This file imports only types, the profile catalog and the addresses a snapshot scans
// (logic/scanRuns.ts, which reads only target ranges), so that logic/discovery.ts and logic/drafts.ts can
// import it without an import loop.

// The number of devices the event finds, and the number of the first one. The inventory of the first
// discovery starts with 9,870 devices, `dev-1` to `dev-9870`, so the event's devices are numbered from
// the next one, and the 344 devices the inventory has after them go on past the event's, from
// `dev-9885`. None of the event's devices has the id of a device the first discovery finds.
const EVENT_DEVICE_COUNT = 14
const FIRST_EVENT_DEVICE_NUMBER = 9871

// The ids of the event's 14 devices, `dev-9871` to `dev-9884`, in the order the event finds them.
// The saved state keeps what the customer decided about each device under its id, and tells a
// decision about one of them from any other key by this list. Shared by every consumer, so typed
// read-only.
export const SCHEDULED_DEVICE_IDS: readonly string[] = Array.from(
  { length: EVENT_DEVICE_COUNT },
  (_, i) => `dev-${FIRST_EVENT_DEVICE_NUMBER + i}`,
)

// One of the event's devices as it is written down: its hostname, its address, the id of the site it
// sits in ('' for a device that sits in none) and the id of its standard profile or of its draft
// model.
type Seed = readonly [hostname: string, ip: string, siteId: string, modelId: string]

// The 14 devices, a range at a time, in the order the event finds them. Nine are switches in data
// center 2 (10.10.16.0/21), the model of its last switch, NJ-SEC-DC02-SW420. Their hostnames go on
// from that switch and their addresses from the data center's last device, NJ-SEC-DC02-PDU370 at
// 10.10.19.92. Three are access points at the HQ (10.10.24.0/22), the model of its last access point,
// NY-NYC-HQ01-AP80, and they take the next free addresses after its last device, NY-NYC-HQ01-PH450 at
// 10.10.26.128. The last two are Linkwave AX3000 routers, a consumer-grade Wi-Fi router, in a range of
// their own (10.10.40.0/24) that no site claims. They keep the factory names they came with, which
// follow no pattern of the network's.
const SEEDS: readonly Seed[] = [
  ['NJ-SEC-DC02-SW421', '10.10.19.93', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW422', '10.10.19.94', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW423', '10.10.19.95', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW424', '10.10.19.96', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW425', '10.10.19.97', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW426', '10.10.19.98', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW427', '10.10.19.99', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW428', '10.10.19.100', 'site-dc02', 'aruba-cx-6300'],
  ['NJ-SEC-DC02-SW429', '10.10.19.101', 'site-dc02', 'aruba-cx-6300'],
  ['NY-NYC-HQ01-AP81', '10.10.26.129', 'site-hq01', 'aruba-ap-500'],
  ['NY-NYC-HQ01-AP82', '10.10.26.130', 'site-hq01', 'aruba-ap-500'],
  ['NY-NYC-HQ01-AP83', '10.10.26.131', 'site-hq01', 'aruba-ap-500'],
  ['LW-AX3000-7F2C', '10.10.40.12', '', 'linkwave-ax3000'],
  ['LW-AX3000-9A41', '10.10.40.13', '', 'linkwave-ax3000'],
]

// The device a seed stands for, with the id it has in the saved state. What a device takes from its
// model (its category, vendor and model, and which of profile and draft model it has) is read from the
// catalog the way the inventory reads it, so the two cannot disagree about a model.
function deviceOf(id: string, [hostname, ip, siteId, modelId]: Seed): Readonly<Device> {
  const where = { id, hostname, ip, siteId }
  const profile = STANDARD_PROFILES.find((p) => p.id === modelId)
  if (profile !== undefined) {
    const { category, vendor, model } = profile
    return { ...where, category, vendor, model, profileId: profile.id, draftModelId: null }
  }
  const draft = DRAFT_MODELS.find((m) => m.id === modelId)
  if (draft === undefined) throw new Error(`No profile or draft model has the id ${modelId}`)
  const { category, vendor, model } = draft
  return { ...where, category, vendor, model, profileId: null, draftModelId: draft.id }
}

// The 14 devices of the event, in the order the event finds them and the order the saved state's ids
// are in. They are not in the inventory of the first discovery: no id, address or hostname of the
// inventory is theirs. Shared by every consumer, so typed read-only.
export const SCHEDULED_DEVICES: ReadonlyArray<Readonly<Device>> = SEEDS.map((seed, i) =>
  deviceOf(SCHEDULED_DEVICE_IDS[i], seed),
)

const NO_DEVICES: ReadonlyArray<Readonly<Device>> = []

// The devices the event has found in this state: none until the event has happened, and then those of
// the 14 that the last discovery's snapshot reaches. A scheduled discovery looks again at the ranges
// step 2 listed when the discovery started, the clusters' included and less the never-scan lists (the
// setup's, and each cluster's inside its own ranges), as the first discovery scanned them (scopeRuns),
// so a snapshot that does not cover a device's address, or that never scans it, does not find that
// device. That can leave all 14 out, and a state with no snapshot finds none. They come in the order of
// the data. Whether the customer has added a device is a separate matter, kept in `scheduled.decisions`.
export function eventDevices(s: NetworkAgentState): ReadonlyArray<Readonly<Device>> {
  const { snapshot } = s.discovery
  if (!s.scheduled.found || snapshot === null) return NO_DEVICES
  const scanned = scopeRuns(snapshot)
  return SCHEDULED_DEVICES.filter((device) => {
    const address = ipToNumber(device.ip)
    return address !== null && inRuns(scanned, address)
  })
}
