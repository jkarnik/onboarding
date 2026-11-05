import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SCHEDULED_DEVICES } from '../data/scheduled'
import type { DeviceSetting, NetworkAgentState } from '../types'
import {
  DEFAULT_SETTING, MAC_VENDORS, POLLING_CHOICES, devicesInRange, macVendorOf, pollingChoiceOf,
  setMonitorMode, setPolling, setReviewDeferred, settingOf,
} from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { connectAgentNow } from './install'
import { buildInventory } from './inventory'
import { fillSampleMonitor } from './monitor'
import { startSetup } from './setup'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

const PING: DeviceSetting = { mode: 'ping', pollingSeconds: null }

test('stores only settings that differ from the default', () => {
  const base = discovered()
  const ping = setMonitorMode(base, ['dev-1', 'dev-2'], 'ping')
  expect(ping.review.settings).toEqual({ 'dev-1': PING, 'dev-2': PING })
  expect(base.review.settings).toEqual({}) // the state it was given is left alone

  const one = setMonitorMode(ping, ['dev-1'], 'snmp')
  expect(one.review.settings).toEqual({ 'dev-2': PING })

  // Taking the override off leaves dev-2 on Ping only, which is still a choice.
  const slow = setPolling(one, ['dev-2'], 120)
  expect(slow.review.settings['dev-2']).toEqual({ mode: 'ping', pollingSeconds: 120 })
  expect(setPolling(slow, ['dev-2'], null).review.settings).toEqual({ 'dev-2': PING })

  expect(setMonitorMode(one, ['dev-2'], 'snmp').review.settings).toEqual({})
})

test('a choice for several devices also covers the ones that already have it', () => {
  const ping = setMonitorMode(discovered(), ['dev-2'], 'ping')
  const three = setMonitorMode(ping, ['dev-1', 'dev-2', 'dev-3'], 'ping')
  expect(three.review.settings).toEqual({ 'dev-1': PING, 'dev-2': PING, 'dev-3': PING })
  expect(three).not.toBe(ping)
})

test('an override on an SNMP device is stored until it is cleared', () => {
  const slow = setPolling(discovered(), ['dev-3', 'dev-4'], 300)
  expect(slow.review.settings).toEqual({
    'dev-3': { mode: 'snmp', pollingSeconds: 300 },
    'dev-4': { mode: 'snmp', pollingSeconds: 300 },
  })
  expect(setPolling(slow, ['dev-3', 'dev-4'], null).review.settings).toEqual({})
})

test('the mode and the polling override are chosen separately', () => {
  const ignored = setMonitorMode(setPolling(discovered(), ['dev-5'], 30), ['dev-5'], 'ignored')
  expect(settingOf(ignored, 'dev-5')).toEqual({ mode: 'ignored', pollingSeconds: 30 })

  const back = setMonitorMode(ignored, ['dev-5'], 'snmp')
  expect(settingOf(back, 'dev-5')).toEqual({ mode: 'snmp', pollingSeconds: 30 })
})

test('returns the same state when nothing changes', () => {
  const base = discovered()
  const ping = setMonitorMode(base, ['dev-1'], 'ping')
  const slow = setPolling(ping, ['dev-1'], 120)

  expect(setMonitorMode(base, ['dev-1', 'dev-2'], 'snmp')).toBe(base) // the default already
  expect(setMonitorMode(base, [], 'ping')).toBe(base) // no devices
  expect(setMonitorMode(ping, ['dev-1'], 'ping')).toBe(ping)
  expect(setPolling(base, ['dev-1'], null)).toBe(base)
  expect(setPolling(ping, ['dev-1'], null)).toBe(ping) // Ping only stays, with no override
  expect(setPolling(base, [], 60)).toBe(base)
  expect(setPolling(slow, ['dev-1'], 120)).toBe(slow)
  // What is not a device's id has no setting to change, and is never saved.
  expect(setMonitorMode(base, ['banana', 'dev-0', 'dev-01'], 'ping')).toBe(base)
  expect(setPolling(base, ['banana'], 30)).toBe(base)
})

test("a device with no choice is monitored with SNMP at its profile's polling", () => {
  expect(DEFAULT_SETTING).toEqual({ mode: 'snmp', pollingSeconds: null })

  const s = setMonitorMode(discovered(), ['dev-1'], 'ping')
  expect(settingOf(s, 'dev-1')).toEqual(PING)
  expect(settingOf(s, 'dev-2')).toBe(DEFAULT_SETTING)
  expect(settingOf(s, 'constructor')).toBe(DEFAULT_SETTING) // a name every object has is no setting
})

test('polling can be 30, 60, 120 or 300 seconds', () => {
  expect(POLLING_CHOICES).toEqual([30, 60, 120, 300])
})

test('reads a value of a polling list back as the interval it stands for', () => {
  expect(pollingChoiceOf('30')).toBe(30)
  // Every interval on offer comes back as itself.
  const read = POLLING_CHOICES.map((seconds) => pollingChoiceOf(String(seconds)))
  expect(read).toEqual([30, 60, 120, 300])
  // A number that is not on offer stands for no interval, and neither does the empty value of
  // "Profile default" or text that is no number.
  expect(pollingChoiceOf('45')).toBeNull()
  expect(pollingChoiceOf('')).toBeNull()
  expect(pollingChoiceOf('abc')).toBeNull()
})

test('selects found devices by range', () => {
  const done = discovered()
  const subnet = devicesInRange(done, '10.64.60.0/24')
  expect(subnet).toHaveLength(240) // the 4 stores' 232 devices and their 8 cameras
  // The same devices a plain look at their addresses finds, in the order they were found.
  expect(subnet).toEqual(
    foundDevices(done).filter((d) => d.ip.startsWith('10.64.60.')).map((d) => d.id),
  )

  expect(devicesInRange(done, '10.10.24.164')).toEqual(['dev-164'])
  expect(devicesInRange(done, ' 10.10.24.164 \n')).toEqual(['dev-164']) // spaces and blank lines
  expect(devicesInRange(done, '10.10.24.163-10.10.24.164')).toEqual(['dev-163', 'dev-164'])

  expect(devicesInRange(done, 'banana')).toBeNull() // a mistake, not an empty selection
  expect(devicesInRange(done, '')).toBeNull()
  expect(devicesInRange(done, '10.64.0.0/16\n10.10.0.0/16')).toBeNull() // one at a time
  expect(devicesInRange(done, '10.64.0.0/16\nbanana')).toBeNull()

  expect(devicesInRange(done, '10.200.0.0/16')).toEqual([]) // valid, and nothing found in it
  expect(devicesInRange(sampleReady(), '10.64.60.0/24')).toEqual([]) // before discovery
})

test('selects only the devices found so far', () => {
  let mid = startDiscovery(sampleReady())
  for (let i = 0; i < 30; i++) mid = advanceDiscovery(mid)
  const found = foundDevices(mid)
  expect(found.length).toBeGreaterThan(0)
  expect(found.length).toBeLessThan(buildInventory().length)

  const inRange = devicesInRange(mid, '10.10.0.0/16')
  expect(inRange).toEqual(found.filter((d) => d.ip.startsWith('10.10.')).map((d) => d.id))
  expect(devicesInRange(mid, '10.64.60.0/24')).toEqual([]) // the stores come last
})

test.each<[vendor: string, owner: string]>([
  ['Poly', 'Polycom'], ['HP', 'Hewlett Packard'], ['Zebra', 'Zebra Technologies'],
  ['Cisco', 'Cisco Systems'], ['Juniper', 'Juniper Networks'], ['Arista', 'Arista Networks'],
  ['Aruba', 'Aruba Networks'], ['RUCKUS', 'Ruckus Wireless'], ['Fortinet', 'Fortinet'],
  ['Palo Alto Networks', 'Palo Alto Networks'], ['APC', 'American Power Conversion'],
  ['Eaton', 'Eaton'], ['Vertiv', 'Vertiv'], ['Raritan', 'Raritan'],
  ['Server Technology', 'Server Technology'], ['Cradlepoint', 'Cradlepoint'],
  ['Northlink', 'Northlink Systems'], ['Voltrix', 'Voltrix Power'], ['Linkwave', 'Linkwave Technologies'],
  ['Axis', 'Axis Communications'],
])('a %s device has the MAC vendor %s', (vendor, owner) => {
  expect(macVendorOf({ vendor })).toBe(owner)
})

test("Axis cameras' MAC vendor is Axis Communications", () => {
  const cameras = buildInventory().filter((device) => device.category === 'camera')
  expect(cameras).toHaveLength(242)
  expect(cameras.every((device) => macVendorOf(device) === 'Axis Communications')).toBe(true)
  // No other device has it, so a rule on it takes the cameras and nothing else.
  const owned = buildInventory().filter((device) => macVendorOf(device) === 'Axis Communications')
  expect(owned).toEqual(cameras)
})

test("names each device's MAC vendor", () => {
  const phone = buildInventory().find((device) => device.vendor === 'Poly')
  if (phone === undefined) throw new Error('The inventory has no Poly device')
  expect(macVendorOf(phone)).toBe('Polycom')

  expect(buildInventory().every((device) => macVendorOf(device) !== '')).toBe(true)
  // Every vendor of a device that a discovery can find has an entry of its own, so none leans on the
  // fallback, and no entry is left over for a vendor no device has. The first discovery finds the
  // inventory, and the scheduled one finds its 14 devices, which add the Linkwave routers.
  const vendors = [...new Set([...buildInventory(), ...SCHEDULED_DEVICES].map((device) => device.vendor))]
  expect(Object.keys(MAC_VENDORS).sort()).toEqual(vendors.sort())
})

test('a vendor with no entry is named as it is', () => {
  expect(macVendorOf({ vendor: 'Acme' })).toBe('Acme')
})

// MAC_VENDORS is a plain object, and a plain object answers to names like these without having an
// entry for them. A vendor called one of them is named as it is, not by a function or an object.
test.each(['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__'])(
  'a vendor named "%s" has no entry, so it is named as it is',
  (vendor) => {
    expect(macVendorOf({ vendor })).toBe(vendor)
  },
)

test('Do this later is saved and cleared', () => {
  const base = discovered()
  const ping = setMonitorMode(base, ['dev-1'], 'ping')

  const later = setReviewDeferred(ping, true)
  expect(later.review.deferred).toBe(true)
  expect(later.review.settings).toEqual(ping.review.settings) // the choices are kept

  const cleared = setReviewDeferred(later, false)
  expect(cleared.review.deferred).toBe(false)
  expect(cleared.review).toEqual(ping.review)

  expect(setReviewDeferred(later, true)).toBe(later)
  expect(setReviewDeferred(base, false)).toBe(base)
})
