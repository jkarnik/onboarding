// The fictional customer's flow and syslog senders: the devices that push flow records and syslog
// messages to the addresses of the flow and syslog machines. During discovery each sender is
// matched to the discovered device with its address, so a device's flow, syslog and SNMP data land
// on one entity. The list comes from fixed rules over the device inventory: no randomness and no
// dates. It is generated data, so it is never saved.

import { ACME_SITES } from '../../../sample/acmeRetail'
import type { AcmeSite, SiteKind } from '../../../sample/acmeRetail'
import type { DeviceCategory } from '../data/profiles'
import { buildInventory } from './inventory'
import type { Device } from './inventory'
import type { DataKind } from './sizing'
import { inTargets, ipToNumber, parseTargets } from './targets'

export interface Sender {
  /** `flow-` or `syslog-` and the sender's place among the senders of its kind, counting from 1. */
  id: string
  kind: DataKind
  ip: string
  /** The inventory device that sends. Null when no device in the inventory has the address. */
  deviceId: string | null
}

// Every data center's first 12 routers send flow, and so do the routers of the first 5 stores.
const DATA_CENTER_FLOW_ROUTERS = 12
const FLOW_STORES = 5

// The firewalls of the first 118 stores send syslog: the last two stores (the ones with
// factory-style hostnames) send none.
const SYSLOG_STORES = 118

// Two more syslog senders sit in 10.200.0.0/16, the separate network that doesn't answer from the
// agent's machine. No device in the inventory has either address, so discovery never matches them.
const UNMATCHED_SYSLOG_IPS = ['10.200.0.21', '10.200.0.22']

// What a sender takes from its device: the address, and which device that is.
type Source = Pick<Sender, 'ip' | 'deviceId'>

const fromDevice = (device: Readonly<Device>): Source => ({ ip: device.ip, deviceId: device.id })

// Gives the senders of one kind their ids, counting from 1 in the order given.
function numbered(kind: Sender['kind'], sources: readonly Source[]): Sender[] {
  return sources.map((source, i) => ({ id: `${kind}-${i + 1}`, kind, ...source }))
}

function generate(): Sender[] {
  // The inventory's devices at each site, in inventory order. Only those on the site's own network
  // count: the lab belongs to the HQ but sits in 10.10.30.0/24, outside its /22, and its routers and
  // firewalls send nothing to the agent.
  const ranges = new Map(ACME_SITES.map((site) => [site.id, parseTargets(site.subnet).entries]))
  const bySite = new Map<string, Device[]>()
  for (const device of buildInventory()) {
    const address = ipToNumber(device.ip)
    if (address === null || !inTargets(ranges.get(device.siteId) ?? [], address)) continue
    const list = bySite.get(device.siteId)
    if (list) list.push(device)
    else bySite.set(device.siteId, [device])
  }
  const devicesAt = (site: Readonly<AcmeSite>, category: DeviceCategory): Device[] =>
    (bySite.get(site.id) ?? []).filter((device) => device.category === category)
  const sitesOf = (kind: SiteKind): ReadonlyArray<Readonly<AcmeSite>> =>
    ACME_SITES.filter((site) => site.kind === kind)
  const stores = sitesOf('store')

  // Flow: the HQ's routers and firewalls, then the data centers' routers, then the store routers.
  // An LTE backup router is a different category, so it never counts as a store's router.
  const flowDevices = [
    ...sitesOf('hq').flatMap((site) => [
      ...devicesAt(site, 'router'),
      ...devicesAt(site, 'firewall'),
    ]),
    ...sitesOf('datacenter').flatMap((site) =>
      devicesAt(site, 'router').slice(0, DATA_CENTER_FLOW_ROUTERS),
    ),
    ...stores.slice(0, FLOW_STORES).flatMap((site) => devicesAt(site, 'router')),
  ]
  const syslogDevices = stores.slice(0, SYSLOG_STORES).flatMap((s) => devicesAt(s, 'firewall'))

  return [
    ...numbered('flow', flowDevices.map(fromDevice)),
    ...numbered('syslog', [
      ...syslogDevices.map(fromDevice),
      ...UNMATCHED_SYSLOG_IPS.map((ip) => ({ ip, deviceId: null })),
    ]),
  ]
}

let senders: ReadonlyArray<Readonly<Sender>> | null = null

/**
 * All 157 senders: the 37 flow senders, then the 120 syslog senders, each kind in inventory order.
 * Built on the first call; every call returns the same array, shared by every consumer, so typed
 * read-only: copy before sorting.
 */
export function buildSenders(): ReadonlyArray<Readonly<Sender>> {
  if (senders === null) senders = generate()
  return senders
}
