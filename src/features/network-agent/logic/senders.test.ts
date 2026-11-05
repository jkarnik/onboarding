import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { buildInventory, type Device } from './inventory'
import { buildSenders, type Sender } from './senders'

const DEVICES = buildInventory()
const DEVICE_BY_ID = new Map<string, Device>(DEVICES.map((device) => [device.id, device]))

const SENDERS = buildSenders()
const FLOW = SENDERS.filter((sender) => sender.kind === 'flow')
const SYSLOG = SENDERS.filter((sender) => sender.kind === 'syslog')

// The 120 stores in site-list order, so index 0 is TX-DAL-STR405.
const STORES = ACME_SITES.filter((site) => site.kind === 'store')

// The inventory device behind a sender. Throws when the sender has none, or points at a device
// that isn't in the inventory.
function deviceOf(sender: Sender): Device {
  const device = sender.deviceId === null ? undefined : DEVICE_BY_ID.get(sender.deviceId)
  if (!device) throw new Error(`${sender.id} has no device in the inventory`)
  return device
}

const hostnamesOf = (senders: readonly Sender[]): string[] =>
  senders.map((sender) => deviceOf(sender).hostname)

// `prefix` with 1 up to `count` on the end: ('flow-', 2) gives flow-1 and flow-2.
const numbered = (prefix: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`)

test('37 flow and 120 syslog senders', () => {
  expect(FLOW).toHaveLength(37)
  expect(SYSLOG).toHaveLength(120)
  expect(SENDERS).toHaveLength(157)
})

test('none of the 344 devices after the first 9,870 sends, the lab included', () => {
  const extra = DEVICES.slice(9870)
  expect(extra).toHaveLength(344)
  // The lab has 8 routers and 16 firewalls in the HQ's site, which would be taken for the HQ's own.
  const labRouters = extra.filter((d) => d.siteId === 'site-hq01' && /-LAB-(RTR|FW)/.test(d.hostname))
  expect(labRouters).toHaveLength(24)
  const ids = new Set(extra.map((device) => device.id))
  expect(SENDERS.filter((sender) => sender.deviceId !== null && ids.has(sender.deviceId))).toEqual([])
})

test("every sender with a device has that device's IP", () => {
  const withDevice = SENDERS.filter((sender) => sender.deviceId !== null)
  // 37 flow senders and 118 syslog senders: only the two 10.200 senders have no device.
  expect(withDevice).toHaveLength(155)
  expect(withDevice.map((sender) => sender.ip)).toEqual(
    withDevice.map((sender) => deviceOf(sender).ip),
  )
})

test('the two 10.200 senders have no device', () => {
  const without = SENDERS.filter((sender) => sender.deviceId === null)
  expect(without.map((sender) => [sender.kind, sender.ip])).toEqual([
    ['syslog', '10.200.0.21'],
    ['syslog', '10.200.0.22'],
  ])
  // No device in the inventory sits in 10.200.0.0/16, so discovery can never match them.
  expect(DEVICES.filter((device) => device.ip.startsWith('10.200.'))).toEqual([])
})

test('flow: HQ routers and firewalls, 12 routers per data center, 5 store routers', () => {
  expect(hostnamesOf(FLOW)).toEqual([
    ...numbered('NY-NYC-HQ01-RTR', 4),
    ...numbered('NY-NYC-HQ01-FW', 4),
    // DC01 has 40 routers and DC02 has 24: only the first 12 of each send flow.
    ...numbered('TX-DAL-DC01-RTR', 12),
    ...numbered('NJ-SEC-DC02-RTR', 12),
    // A store's LTE backup router doesn't send flow: only its router does.
    ...STORES.slice(0, 5).map((site) => `${site.state}-${site.city}-${site.code}-RTR1`),
  ])
  expect(new Set(FLOW.map((sender) => deviceOf(sender).category))).toEqual(
    new Set(['router', 'firewall']),
  )
})

test('syslog: the firewalls of stores 0 to 117, then the two 10.200 senders', () => {
  const stores = SYSLOG.slice(0, 118)
  expect(stores.map((sender) => deviceOf(sender).siteId)).toEqual(
    STORES.slice(0, 118).map((site) => site.id),
  )
  expect(hostnamesOf(stores)).toEqual(
    STORES.slice(0, 118).map((site) => `${site.state}-${site.city}-${site.code}-FW1`),
  )
  expect(new Set(stores.map((sender) => deviceOf(sender).category))).toEqual(new Set(['firewall']))
  // The two senders after them are the 10.200 ones, so stores 118 and 119 have no syslog sender.
  expect(SYSLOG.slice(118).map((sender) => sender.deviceId)).toEqual([null, null])
})

test('ids count from 1 within each kind, flow first, and no kind repeats an IP', () => {
  const ids = (kind: string, count: number): string[] => numbered(`${kind}-`, count)
  expect(SENDERS.map((sender) => sender.id)).toEqual([...ids('flow', 37), ...ids('syslog', 120)])
  expect(new Set(FLOW.map((sender) => sender.ip)).size).toBe(37)
  expect(new Set(SYSLOG.map((sender) => sender.ip)).size).toBe(120)
})

test('senders are built once and shared', () => {
  expect(buildSenders()).toBe(buildSenders())
})
