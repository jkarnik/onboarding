import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialState } from '../data/networkAgentStore'
import { normalizeNetworkAgent } from '../data/normalize'
import { DRAFT_MODELS } from '../data/profiles'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS, eventDevices } from '../data/scheduled'
import type { DiscoverySchedule, NetworkAgentState } from '../types'
import { isDeviceId } from './devices'
import { skipDiscovery, startDiscovery } from './discovery'
import { buildInventory } from './inventory'
import { fillSampleMonitor, setNeverScanText, setTargetsText } from './monitor'
import {
  SCHEDULE_CHOICES, isDiscoverySchedule, setSchedule, triggerScheduledDiscovery,
} from './scheduled'
import { startSetup } from './setup'
import { inTargets, ipToNumber, parseTargets } from './targets'

// The ids of the 14 devices the one simulated scheduled discovery finds. They are the saved state's
// way of telling a decision about one of them from any other key, so they must follow the
// inventory's last device and never be the id of a device the first discovery finds.
test('the 14 new devices are numbered right after the 9,870 of the inventory', () => {
  const inventory = buildInventory()
  const ids = new Set(inventory.map(({ id }) => id))

  expect(SCHEDULED_DEVICE_IDS).toHaveLength(14)
  expect(SCHEDULED_DEVICE_IDS[0]).toBe('dev-9871')
  expect(SCHEDULED_DEVICE_IDS[13]).toBe('dev-9884')
  expect(SCHEDULED_DEVICE_IDS).toEqual(
    Array.from({ length: 14 }, (_, i) => `dev-${inventory.length + 1 + i}`),
  )
  expect(SCHEDULED_DEVICE_IDS.every((id) => isDeviceId(id))).toBe(true)
  expect(SCHEDULED_DEVICE_IDS.some((id) => ids.has(id))).toBe(false)
})

// The picker lists the schedules shortest first, and the labels are the words the screen shows.
test('the schedules to choose from are every hour, every 6 hours and every day', () => {
  expect(SCHEDULE_CHOICES).toEqual([
    { value: 'hourly', label: 'Every hour' },
    { value: 'every-6-hours', label: 'Every 6 hours' },
    { value: 'daily', label: 'Every day' },
  ])
})

test.each(['hourly', 'every-6-hours', 'daily'])('%s is a schedule', (value) => {
  expect(isDiscoverySchedule(value)).toBe(true)
})

test.each<[string, unknown]>([
  ['an unknown schedule', 'weekly'],
  ['a schedule in another case', 'Daily'],
  ['a label', 'Every day'],
  ['the empty text', ''],
  ['a number', 6],
  ['null', null],
  ['undefined', undefined],
  ['a list', ['daily']],
])('%s is not a schedule', (_name, value) => {
  expect(isDiscoverySchedule(value)).toBe(false)
})

test('setSchedule sets the schedule and leaves the rest of the state alone', () => {
  const base = initialState()
  const daily = setSchedule(base, 'daily')

  expect(daily).toEqual({ ...base, scheduled: { ...base.scheduled, schedule: 'daily' } })
  expect(base.scheduled.schedule).toBe('every-6-hours') // the state it was given is left alone
  expect(setSchedule(daily, 'hourly').scheduled.schedule).toBe('hourly')
})

// The event's decisions and whether it has found anything are not touched by a change of schedule.
test('setSchedule keeps whether the event found devices and what was decided about them', () => {
  const found: NetworkAgentState = {
    ...initialState(),
    scheduled: { schedule: 'hourly', found: true, decisions: { 'dev-9871': 'added', 'dev-9880': 'ignored' } },
  }

  expect(setSchedule(found, 'daily').scheduled).toEqual({
    schedule: 'daily', found: true, decisions: { 'dev-9871': 'added', 'dev-9880': 'ignored' },
  })
})

test('setSchedule gives back the very state when the schedule is already the one asked for', () => {
  const base = initialState()
  const daily = setSchedule(base, 'daily')

  expect(setSchedule(base, 'every-6-hours')).toBe(base) // the default is set already
  expect(setSchedule(daily, 'daily')).toBe(daily)
})

// A schedule that is not a choice could not be kept: the store would load it back as every 6 hours.
test('setSchedule passes over a schedule that is not one of the choices', () => {
  const base = initialState()

  expect(setSchedule(base, 'weekly' as DiscoverySchedule)).toBe(base)
  expect(setSchedule(base, undefined as unknown as DiscoverySchedule)).toBe(base)
})

// The store saves what a reducer gives and runs the normalizer over it on the next load, so a
// state the reducer made has to come back from the normalizer unchanged.
test.each(SCHEDULE_CHOICES)('the state setSchedule gives for $value loads back as it is', ({ value }) => {
  const next = setSchedule(initialState(), value)
  const reloaded = normalizeNetworkAgent(JSON.parse(JSON.stringify(next)), initialState())

  expect(reloaded).toEqual(next)
})

// The 14 devices the scheduled discovery finds, in the order the saved state lists them: 9 switches
// in data center 2, 3 access points at the HQ and 2 Linkwave routers in a range of their own. They
// are fixed data, and these tests hold them to the rules the data is written by.
const DC_RANGE = '10.10.16.0/21'
const HQ_RANGE = '10.10.24.0/22'
const LINKWAVE_RANGE = '10.10.40.0/24'

const idsOf = (devices: ReadonlyArray<{ id: string }>): string[] => devices.map(({ id }) => id)
const ipsOf = (devices: ReadonlyArray<{ ip: string }>): string[] => devices.map(({ ip }) => ip)
const hostnamesOf = (devices: ReadonlyArray<{ hostname: string }>): string[] =>
  devices.map(({ hostname }) => hostname)

// The devices of the event, by the group they come in.
const DC_SWITCHES = SCHEDULED_DEVICES.slice(0, 9)
const HQ_ACCESS_POINTS = SCHEDULED_DEVICES.slice(9, 12)
const LINKWAVE_ROUTERS = SCHEDULED_DEVICES.slice(12)

// The ids of the event's devices that sit inside one range.
function idsInside(cidr: string): string[] {
  const { entries } = parseTargets(cidr)
  return idsOf(SCHEDULED_DEVICES.filter((device) => inTargets(entries, ipToNumber(device.ip) ?? -1)))
}

test('the 14 devices are dev-9871 to dev-9884, the ids the saved state tells them by', () => {
  expect(SCHEDULED_DEVICES).toHaveLength(14)
  expect(idsOf(SCHEDULED_DEVICES)).toEqual(SCHEDULED_DEVICE_IDS)
  expect(SCHEDULED_DEVICES[0].id).toBe('dev-9871')
  expect(SCHEDULED_DEVICES[13].id).toBe('dev-9884')
})

test('9 devices sit in data center 2, 3 at the HQ and 2 in the new range, in that order', () => {
  const ids = idsOf(SCHEDULED_DEVICES)

  expect(idsInside(DC_RANGE)).toEqual(ids.slice(0, 9))
  expect(idsInside(HQ_RANGE)).toEqual(ids.slice(9, 12))
  expect(idsInside(LINKWAVE_RANGE)).toEqual(ids.slice(12))
})

test.each(['id', 'ip', 'hostname'] as const)(
  'no device of the event shares its %s with the inventory or with another device of the event',
  (key) => {
    const own = SCHEDULED_DEVICES.map((device) => device[key])
    const taken = new Set(buildInventory().map((device) => device[key]))

    expect(new Set(own).size).toBe(14)
    expect(own.some((value) => taken.has(value))).toBe(false)
  },
)

// The highest address of a site's devices in the inventory, as a number.
function highestAddress(siteId: string): number {
  const inSite = buildInventory().filter((device) => device.siteId === siteId)
  return Math.max(...inSite.map((device) => ipToNumber(device.ip) ?? -1))
}

// The highest number in the hostnames of a site's devices of one type: 420 for NJ-SEC-DC02-SW420.
function highestNumber(siteId: string, type: string): number {
  const ending = new RegExp(`-${type}(\\d+)$`)
  const numbers = buildInventory()
    .filter((device) => device.siteId === siteId)
    .flatMap(({ hostname }) => {
      const match = ending.exec(hostname)
      return match === null ? [] : [Number(match[1])]
    })
  return Math.max(...numbers)
}

const addressesOf = (devices: ReadonlyArray<{ ip: string }>): Array<number | null> =>
  devices.map(({ ip }) => ipToNumber(ip))

test('the 9 switches take the next free addresses of data center 2 and its next switch numbers', () => {
  const last = highestAddress('site-dc02')
  const first = highestNumber('site-dc02', 'SW') + 1

  expect(addressesOf(DC_SWITCHES)).toEqual(Array.from({ length: 9 }, (_, i) => last + 1 + i))
  expect(ipsOf(DC_SWITCHES)).toEqual(Array.from({ length: 9 }, (_, i) => `10.10.19.${93 + i}`))
  expect(hostnamesOf(DC_SWITCHES)).toEqual(
    Array.from({ length: 9 }, (_, i) => `NJ-SEC-DC02-SW${first + i}`),
  )
})

test('the 3 access points take the next free addresses of the HQ and its next access point numbers', () => {
  const last = highestAddress('site-hq01')
  const first = highestNumber('site-hq01', 'AP') + 1

  expect(addressesOf(HQ_ACCESS_POINTS)).toEqual(Array.from({ length: 3 }, (_, i) => last + 1 + i))
  expect(ipsOf(HQ_ACCESS_POINTS)).toEqual(['10.10.26.129', '10.10.26.130', '10.10.26.131'])
  expect(hostnamesOf(HQ_ACCESS_POINTS)).toEqual(
    Array.from({ length: 3 }, (_, i) => `NY-NYC-HQ01-AP${first + i}`),
  )
})

// STATE-CITY-SITE-TYPE##, the way the inventory names the devices of the HQ and the data centers.
const SITE_HOSTNAME = /^[A-Z]{2}-[A-Z]{3}-[A-Z]{2}\d{2}-[A-Z]{2,3}\d+$/

test('the hostnames of the 12 follow STATE-CITY-SITE-TYPE## and the two Linkwave routers break it', () => {
  const named = ['site-dc02', 'site-hq01']
  const inventory = buildInventory().filter((device) => named.includes(device.siteId))

  expect(inventory.every(({ hostname }) => SITE_HOSTNAME.test(hostname))).toBe(true) // the pattern is theirs
  expect(SCHEDULED_DEVICES.slice(0, 12).every(({ hostname }) => SITE_HOSTNAME.test(hostname))).toBe(true)
  expect(hostnamesOf(LINKWAVE_ROUTERS)).toEqual(['LW-AX3000-7F2C', 'LW-AX3000-9A41'])
  expect(LINKWAVE_ROUTERS.some(({ hostname }) => SITE_HOSTNAME.test(hostname))).toBe(false)
})

// What a device takes from its profile or draft model.
const modelOf = ({ category, vendor, model, profileId, draftModelId }: (typeof SCHEDULED_DEVICES)[number]) => ({
  category, vendor, model, profileId, draftModelId,
})

test('the switches are the model of data center 2\'s last switch and the access points the HQ\'s', () => {
  const inventory = buildInventory()
  const lastSwitch = inventory.find(({ hostname }) => hostname === 'NJ-SEC-DC02-SW420')
  const lastAccessPoint = inventory.find(({ hostname }) => hostname === 'NY-NYC-HQ01-AP80')

  expect(lastSwitch?.profileId).toBe('aruba-cx-6300')
  expect(lastAccessPoint?.profileId).toBe('aruba-ap-500')
  expect(DC_SWITCHES.map(modelOf)).toEqual(Array(9).fill(modelOf(lastSwitch!)))
  expect(HQ_ACCESS_POINTS.map(modelOf)).toEqual(Array(3).fill(modelOf(lastAccessPoint!)))
})

test('the switches and access points sit in their sites, and the Linkwave routers in none', () => {
  const siteOf = (code: string) => ACME_SITES.find((site) => site.code === code)?.id

  expect(DC_SWITCHES.map(({ siteId }) => siteId)).toEqual(Array(9).fill(siteOf('DC02')))
  expect(HQ_ACCESS_POINTS.map(({ siteId }) => siteId)).toEqual(Array(3).fill(siteOf('HQ01')))
  expect(siteOf('DC02')).toBe('site-dc02')
  expect(siteOf('HQ01')).toBe('site-hq01')
  expect(LINKWAVE_ROUTERS.map(({ siteId }) => siteId)).toEqual(['', ''])
})

test('the two Linkwave routers are the new device type, found at the address the draft is walked from', () => {
  expect(ipsOf(LINKWAVE_ROUTERS)).toEqual(['10.10.40.12', '10.10.40.13'])
  for (const router of LINKWAVE_ROUTERS) {
    expect(router).toMatchObject({
      category: 'access-point', vendor: 'Linkwave', model: 'AX3000',
      profileId: null, draftModelId: 'linkwave-ax3000',
    })
  }
})

// A device has a standard profile exactly when it has no draft model, as the inventory's devices do.
test('each of the 14 has a standard profile or a draft model, never both', () => {
  for (const device of SCHEDULED_DEVICES) {
    expect(device.profileId === null).toBe(device.draftModelId !== null)
  }
})

test('the models only a scheduled discovery finds have the devices and the walk host the event holds', () => {
  const scheduled = DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'scheduled')

  expect(scheduled.map(({ id }) => id)).toEqual(['linkwave-ax3000'])
  for (const { id, devices, walkHost } of scheduled) {
    const own = SCHEDULED_DEVICES.filter(({ draftModelId }) => draftModelId === id)
    expect(own).toHaveLength(devices)
    expect(ipsOf(own)).toContain(walkHost)
  }
  // The devices of a model the first discovery finds are the inventory's, so none of them is the event's.
  const first: ReadonlyArray<string | null> = DRAFT_MODELS
    .filter(({ foundBy }) => foundBy === 'discovery')
    .map(({ id }) => id)
  expect(SCHEDULED_DEVICES.some(({ draftModelId }) => first.includes(draftModelId))).toBe(false)
})

// A demo whose monitoring has started and whose first discovery has run to its end over the given
// ranges, less the never-scan list: the sample's three /16 ranges unless others are given. The go-live
// phase is what sets the status to live, and until it has merged that is how monitoring is told to
// have started.
function liveOver(targetsText = SAMPLE_TARGETS_TEXT, neverScanText = ''): NetworkAgentState {
  const ready = fillSampleMonitor(startSetup(initialState()))
  const configured = setNeverScanText(setTargetsText(ready, targetsText), neverScanText)
  return { ...skipDiscovery(startDiscovery(configured)), status: 'live' }
}

// The trigger: the Demo menu's "Trigger a scheduled discovery". It works once monitoring has started,
// and only once.
test('the trigger changes nothing before monitoring has started', () => {
  for (const status of ['empty', 'setup'] as const) {
    const s = { ...liveOver(), status }
    expect(triggerScheduledDiscovery(s)).toBe(s)
  }
  const idle = initialState()
  expect(triggerScheduledDiscovery(idle)).toBe(idle)
})

test('once monitoring has started the trigger makes the event find its devices, and nothing else changes', () => {
  const live = liveOver()
  const next = triggerScheduledDiscovery(live)

  expect(next.scheduled).toEqual({ schedule: 'every-6-hours', found: true, decisions: {} })
  expect({ ...next, scheduled: live.scheduled }).toEqual(live)
  expect(live.scheduled.found).toBe(false) // the state it was given is left alone
})

test('the event happens only once: the second trigger gives back the very state', () => {
  const next = triggerScheduledDiscovery(liveOver())

  expect(triggerScheduledDiscovery(next)).toBe(next)
})

test('the trigger keeps the schedule the customer chose', () => {
  const daily = setSchedule(liveOver(), 'daily')

  expect(triggerScheduledDiscovery(daily).scheduled).toEqual({
    schedule: 'daily', found: true, decisions: {},
  })
})

test('the state the trigger gives loads back as it is', () => {
  const next = triggerScheduledDiscovery(liveOver())

  expect(normalizeNetworkAgent(JSON.parse(JSON.stringify(next)), initialState())).toEqual(next)
})

// What the event finds: the devices of the 14 that sit inside the ranges of the discovery's snapshot,
// and outside its never-scan list, once the trigger has made it happen.
test('the event finds no device until it has happened', () => {
  expect(eventDevices(initialState())).toEqual([])
  expect(eventDevices(liveOver())).toEqual([]) // monitoring has started, but the event has not
})

test('once it has happened the event finds the 14 devices of the data, in the order of the data', () => {
  const found = eventDevices(triggerScheduledDiscovery(liveOver()))

  expect(found).toHaveLength(14)
  found.forEach((device, i) => expect(device).toBe(SCHEDULED_DEVICES[i]))
})

test('a state that says the event happened, with no discovery snapshot, finds none', () => {
  const base = initialState()

  expect(eventDevices({ ...base, scheduled: { ...base.scheduled, found: true } })).toEqual([])
})

// The places in the data of the devices from `from` to `to`, both included.
const places = (from: number, to: number): number[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)

test.each<[string, string, string, number[]]>([
  ['the sample\'s three /16 ranges', SAMPLE_TARGETS_TEXT, '', places(0, 13)],
  ['10.10.0.0/16 alone', '10.10.0.0/16', '', places(0, 13)],
  ['10.64.0.0/16 alone, which holds none of them', '10.64.0.0/16', '', []],
  ['data center 2\'s range alone', DC_RANGE, '', places(0, 8)],
  ['the HQ\'s range and the new range', `${HQ_RANGE}\n${LINKWAVE_RANGE}`, '', places(9, 13)],
  ['one address', '10.10.40.12', '', [12]],
  ['a start–end range', '10.10.19.95-10.10.19.97', '', [2, 3, 4]],
  ['the sample, less the new range', SAMPLE_TARGETS_TEXT, LINKWAVE_RANGE, places(0, 11)],
  ['the sample, less one address', SAMPLE_TARGETS_TEXT, '10.10.19.93', places(1, 13)],
])('a discovery over %s finds the devices of the event inside it', (_name, targets, neverScan, at) => {
  const s = triggerScheduledDiscovery(liveOver(targets, neverScan))

  expect(idsOf(eventDevices(s))).toEqual(at.map((i) => SCHEDULED_DEVICE_IDS[i]))
})

// It is the snapshot of the discovery that is re-scanned, so editing step 2 afterwards changes nothing
// until a new discovery starts.
test('the snapshot of the discovery decides, not what step 2 says now', () => {
  const s = triggerScheduledDiscovery(liveOver())
  const edited = setNeverScanText(setTargetsText(s, '10.64.0.0/16'), '10.10.0.0/16')

  expect(idsOf(eventDevices(edited))).toEqual(SCHEDULED_DEVICE_IDS)
})

test('a new discovery over other ranges decides which of the 14 are inside, and the old ones come back', () => {
  const s = triggerScheduledDiscovery(liveOver())
  const narrower = startDiscovery(setTargetsText(s, '10.64.0.0/16'))
  const again = startDiscovery(setTargetsText(narrower, SAMPLE_TARGETS_TEXT))

  expect(narrower.discovery.snapshot?.targetsText).toBe('10.64.0.0/16')
  expect(eventDevices(narrower)).toEqual([])
  expect(idsOf(eventDevices(again))).toEqual(SCHEDULED_DEVICE_IDS)
})
