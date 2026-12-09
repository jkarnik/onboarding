import { ACME_SITES } from '../../../sample/acmeRetail'
import type { SiteKind } from '../../../sample/acmeRetail'
import type { NetworkAgentState } from '../types'
import { isDeviceId } from './devices'
import { foundDevices, listenersInForce } from './discovery'
import { buildInventory } from './inventory'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { buildSenders } from './senders'

// The Flow page: the flow senders discovery matched to devices, with a choice to keep or drop
// the flow of each device and of each of its interfaces, and an estimate of the ingest a month that
// dropping the rest at the edge saves. The interfaces and the flow each carries come from fixed
// rules over the senders: no randomness and no dates. That is generated data, so it is never saved.
// What is saved is which interfaces the customer dropped (`review.droppedInterfaces`), and every
// other interface is kept. Every reducer here is pure. When nothing would change it gives back the
// very state it was handed, so the store can skip the save.

/** One interface of a flow sender's device. */
export interface FlowInterface {
  /** The device's id and the interface's place on it, 1 to 6: `dev-1:2`. */
  id: string
  /** The name the vendor gives it, like `GigabitEthernet0/0/1`. */
  name: string
  /** What the interface is used for, like "Core LAN". */
  role: string
  /** The flow it sends in a month, in GB. */
  monthlyGb: number
}

/**
 * A flow sender that discovery has matched to a device, with the interfaces it sends flow for.
 * Every state is handed the same objects, so the list of interfaces cannot be changed.
 */
export interface FlowDevice {
  deviceId: string
  hostname: string
  ip: string
  vendorModel: string
  interfaces: ReadonlyArray<Readonly<FlowInterface>>
  /**
   * The flow its six interfaces send in a month, in GB: 2,390 at the HQ and at a data center, and
   * 478 at a store.
   */
  monthlyGb: number
}

/** Whether a device's flow is kept, dropped, or dropped on some of its interfaces only. */
export type FlowDeviceState = 'kept' | 'dropped' | 'partly'

/** The flow of the devices listed in a month, in GB: all of it, and what is dropped and kept. */
export interface FlowIngest {
  totalGb: number
  droppedGb: number
  keptGb: number
}

// The six interfaces each flow sender's device has, in order, and the flow each sends in a month at
// the HQ and at a data center.
const INTERFACE_ROLES: ReadonlyArray<{ role: string; monthlyGb: number }> = [
  { role: 'WAN uplink 1', monthlyGb: 900 },
  { role: 'WAN uplink 2', monthlyGb: 600 },
  { role: 'Core LAN', monthlyGb: 400 },
  { role: 'Server VLAN', monthlyGb: 250 },
  { role: 'Voice VLAN', monthlyGb: 60 },
  { role: 'Guest Wi-Fi', monthlyGb: 180 },
]
// A store carries a fifth of that.
const STORE_DIVISOR = 5

// How a vendor names its interfaces: the text before the number, and the number the first one has.
// A vendor that is not here has port1 to port6. It is a Map so that a vendor named like something
// every object has, "constructor" say, finds nothing.
const INTERFACE_NAMING = new Map<string, { prefix: string; first: number }>([
  ['Cisco', { prefix: 'GigabitEthernet0/0/', first: 0 }],
  ['Juniper', { prefix: 'ge-0/0/', first: 0 }],
  ['Palo Alto Networks', { prefix: 'ethernet1/', first: 1 }],
])
const OTHER_NAMING = { prefix: 'port', first: 1 }

// The six interfaces of one device, named as its vendor names them. The vendor is as the profile
// catalog writes it, and the kind of site decides how much flow each sends.
export function buildInterfaces(
  deviceId: string,
  vendor: string,
  siteKind: SiteKind,
): FlowInterface[] {
  const { prefix, first } = INTERFACE_NAMING.get(vendor) ?? OTHER_NAMING
  return INTERFACE_ROLES.map(({ role, monthlyGb }, i) => ({
    id: `${deviceId}:${i + 1}`,
    name: `${prefix}${first + i}`,
    role,
    monthlyGb: siteKind === 'store' ? monthlyGb / STORE_DIVISOR : monthlyGb,
  }))
}

// Whether a text is an interface id: a device id, a colon and a place from 1 to 6, like `dev-1:2`.
// A choice is kept only under such an id, by the reducers here and by the normalizer alike.
export function isInterfaceId(id: string): boolean {
  const colon = id.indexOf(':')
  if (colon < 0) return false
  const place = id.slice(colon + 1)
  if (!/^[1-9]\d*$/.test(place)) return false
  return isDeviceId(id.slice(0, colon)) && Number(place) <= INTERFACE_ROLES.length
}

// Every device that sends flow, in sender order, with its interfaces, and the same by device id and
// by interface id. It is built once, on the first call, and shared by every state and every render:
// nothing about it depends on the state. Everyone is handed the same one, so none of it can be
// changed.
interface Catalog {
  readonly devices: ReadonlyArray<Readonly<FlowDevice>>
  readonly byId: ReadonlyMap<string, Readonly<FlowDevice>>
  readonly interfaceIds: ReadonlySet<string>
}

let catalog: Catalog | null = null

function buildCatalog(): Catalog {
  const siteKinds = new Map(ACME_SITES.map((site) => [site.id, site.kind]))
  // The devices of the flow senders. A Set keeps them in sender order, each once.
  const senderIds = new Set<string>()
  for (const sender of buildSenders()) {
    if (sender.kind === 'flow' && sender.deviceId !== null) senderIds.add(sender.deviceId)
  }
  const inventory = new Map<string, Readonly<Device>>()
  for (const device of buildInventory()) {
    if (senderIds.has(device.id)) inventory.set(device.id, device)
  }

  const devices: FlowDevice[] = []
  for (const id of senderIds) {
    const device = inventory.get(id)
    if (device === undefined) continue
    const siteKind = siteKinds.get(device.siteId)
    if (siteKind === undefined) throw new Error(`No site has the id ${device.siteId}`)
    const interfaces = buildInterfaces(id, device.vendor, siteKind)
    devices.push({
      deviceId: id,
      hostname: device.hostname,
      ip: device.ip,
      vendorModel: `${device.vendor} ${device.model}`,
      interfaces,
      monthlyGb: interfaces.reduce((gb, i) => gb + i.monthlyGb, 0),
    })
  }
  return {
    devices,
    byId: new Map(devices.map((device) => [device.deviceId, device])),
    interfaceIds: new Set(devices.flatMap((device) => device.interfaces.map((i) => i.id))),
  }
}

function catalogOf(): Catalog {
  if (catalog === null) catalog = buildCatalog()
  return catalog
}

function computeFlowDevices(s: NetworkAgentState): ReadonlyArray<Readonly<FlowDevice>> {
  const { devices, byId } = catalogOf()
  const found = new Set<string>()
  for (const device of foundDevices(s)) if (byId.has(device.id)) found.add(device.id)
  return devices.filter((device) => found.has(device.deviceId))
}

// The flow senders whose device discovery has found by now, in sender order. Each device is the one
// object it always is, with its six interfaces, so a screen can tell it is the same device from one
// render to the next. The list is worked out once for a state and shared, so it and the devices in
// it are read-only.
export const flowDevices = oncePerState(computeFlowDevices)

// Whether flow is arriving: monitoring has started and flow is on in force, which is the saved
// answer once the first discovery is done (listenersInForce), so an edit of step 2 that is not saved
// moves nothing. The Flow page and its link in the nav wait for it, and go when flow is turned off
// and saved.
export function isFlowLive(s: NetworkAgentState): boolean {
  return s.golive.started && listenersInForce(s).flow
}

// Whether the flow of an interface is kept. Every interface is until the customer drops it.
export function interfaceKept(s: NetworkAgentState, id: string): boolean {
  return !s.review.droppedInterfaces.includes(id)
}

// Whether a device sends all its flow on (`kept`), none of it (`dropped`) or the flow of some of
// its interfaces only (`partly`).
export function deviceFlowState(
  s: NetworkAgentState,
  device: Readonly<FlowDevice>,
): FlowDeviceState {
  const dropped = device.interfaces.filter(({ id }) => !interfaceKept(s, id)).length
  if (dropped === 0) return 'kept'
  return dropped === device.interfaces.length ? 'dropped' : 'partly'
}

// The state with these interfaces kept or dropped, or `s` itself when each already is. The list
// stays sorted and holds each interface once, so the order of the clicks leaves no trace in the
// save.
function setKept(s: NetworkAgentState, ids: readonly string[], keep: boolean): NetworkAgentState {
  const { droppedInterfaces } = s.review
  // An interface changes when it is dropped and is to be kept, or is kept and is to be dropped.
  const changing = ids.filter((id) => droppedInterfaces.includes(id) === keep)
  if (changing.length === 0) return s
  const next = keep
    ? droppedInterfaces.filter((id) => !changing.includes(id))
    : [...droppedInterfaces, ...changing].sort()
  return { ...s, review: { ...s.review, droppedInterfaces: next } }
}

// "Keep" or "Drop" for one interface. An id that is not an interface of a flow sender's device is
// passed over, because it could not be kept. A device does not have to be found yet: the choice is
// saved, and it counts once the device is listed.
export function setInterfaceKept(
  s: NetworkAgentState,
  id: string,
  keep: boolean,
): NetworkAgentState {
  return catalogOf().interfaceIds.has(id) ? setKept(s, [id], keep) : s
}

// "Keep" or "Drop" for all six interfaces of a device at once. A device that is not a flow sender
// is passed over.
export function setDeviceKept(
  s: NetworkAgentState,
  deviceId: string,
  keep: boolean,
): NetworkAgentState {
  const device = catalogOf().byId.get(deviceId)
  return device === undefined ? s : setKept(s, device.interfaces.map((i) => i.id), keep)
}

// The flow of the devices listed in a month: all of it, the part of it the customer dropped, and
// the part kept. A choice for a device that is not listed yet is not counted.
export function flowIngest(s: NetworkAgentState): FlowIngest {
  let totalGb = 0
  let droppedGb = 0
  for (const device of flowDevices(s)) {
    for (const { id, monthlyGb } of device.interfaces) {
      totalGb += monthlyGb
      if (!interfaceKept(s, id)) droppedGb += monthlyGb
    }
  }
  return { totalGb, droppedGb, keptGb: totalGb - droppedGb }
}

const GB_PER_TB = 1000

// An amount of ingest as the screen writes it: whole GB below 1,000 ("820 GB"), TB with one decimal
// from there ("1.4 TB"). A part of a GB is rounded before the unit is chosen, so 999.6 is "1.0 TB".
// The TB are counted in whole tenths, so a figure halfway between two tenths goes up, as it reads.
export function formatIngest(gb: number): string {
  if (Math.round(gb) < GB_PER_TB) return `${Math.round(gb)} GB`
  const tenthsOfTb = Math.round(gb / (GB_PER_TB / 10))
  const tb = (tenthsOfTb / 10).toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return `${tb} TB`
}

// The line under the list: what dropping the flow chosen at the edge saves, or that nothing is.
export function flowSavingLine(s: NetworkAgentState): string {
  const { droppedGb } = flowIngest(s)
  if (droppedGb === 0) return 'Nothing is dropped yet'
  return `Dropping these at the edge saves about ${formatIngest(droppedGb)} of ingest a month`
}
