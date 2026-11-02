import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialState } from '../data/networkAgentStore'
import { normalizeNetworkAgent } from '../data/normalize'
import { DRAFT_MODELS, PROFILES_IN_USE } from '../data/profiles'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS, eventDevices } from '../data/scheduled'
import type { DiscoverySchedule, NetworkAgentState } from '../types'
import { isDeviceId } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { startMonitoring } from './golive'
import { connectAgentNow } from './install'
import { buildInventory } from './inventory'
import { fillSampleMonitor, setNeverScanText, setTargetsText } from './monitor'
import { unitCidrOf } from './plan'
import { profileRows } from './profiles'
import {
  SCHEDULE_CHOICES, UNEXPECTED_TEXT, addScheduled, ignoreScheduled, isDiscoverySchedule,
  pendingDevices, scheduledAlert, setSchedule, triggerScheduledDiscovery,
} from './scheduled'
import { startSetup } from './setup'
import { advance } from './simulation'
import { inTargets, ipToNumber, parseTargets } from './targets'
import { noticeText, unrecognizedCards } from './unrecognized'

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

// The go-live part of a demo in which the customer has not pressed Start monitoring, and one in which
// they have. A scan of other ranges may leave no collector to start, and pressing Start needs one, so
// the tests that scan other ranges set the start by hand.
const NOT_STARTED = { started: false, collectors: {} }
const STARTED = { started: true, collectors: {} }

// A demo whose monitoring has started and whose first discovery has run to its end over the given
// ranges, less the never-scan list: the sample's three /16 ranges unless others are given. Monitoring
// has started when the go-live flag says so (`golive.started`), which Start monitoring sets with the
// status. No machine has joined, so no collector is placed.
function liveOver(targetsText = SAMPLE_TARGETS_TEXT, neverScanText = ''): NetworkAgentState {
  const ready = fillSampleMonitor(startSetup(initialState()))
  const configured = setNeverScanText(setTargetsText(ready, targetsText), neverScanText)
  return { ...skipDiscovery(startDiscovery(configured)), status: 'live', golive: STARTED }
}

// The trigger: the Demo menu's "Trigger a scheduled discovery". It works once monitoring has started,
// and only once.
test('the trigger changes nothing before monitoring has started', () => {
  for (const status of ['empty', 'setup'] as const) {
    const s = { ...liveOver(), status, golive: NOT_STARTED }
    expect(triggerScheduledDiscovery(s)).toBe(s)
  }
  const idle = initialState()
  expect(triggerScheduledDiscovery(idle)).toBe(idle)
})

// Setup is over when the status is live, but the collectors are started by Start monitoring, which
// sets `golive.started` too, and that is when scheduled discovery begins to run.
test('the trigger goes by the start of monitoring and not by the status alone', () => {
  const s = { ...liveOver(), golive: NOT_STARTED }

  expect(s.status).toBe('live')
  expect(triggerScheduledDiscovery(s)).toBe(s)
})

// The event looks again at the ranges of the discovery's snapshot, so a state with no snapshot gives
// it nothing to find, and the trigger would spend the one event on nothing.
test('the trigger changes nothing while there is no discovery snapshot, and keeps the event', () => {
  const live = liveOver()
  const noSnapshot: NetworkAgentState = { ...live, discovery: initialState().discovery }

  expect(noSnapshot.discovery.snapshot).toBeNull()
  expect(triggerScheduledDiscovery(noSnapshot)).toBe(noSnapshot)
  expect(noSnapshot.scheduled.found).toBe(false)
  // Once a discovery has taken its snapshot, the same state has its event to spend.
  expect(triggerScheduledDiscovery({ ...noSnapshot, discovery: live.discovery }).scheduled.found).toBe(true)
})

test('the trigger works after the customer presses Start monitoring', () => {
  const sample = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
  const discovered = skipDiscovery(startDiscovery(sample))
  expect(triggerScheduledDiscovery(discovered)).toBe(discovered) // discovery is done, but not started

  const started = startMonitoring(discovered)
  expect(started.golive.started).toBe(true)
  expect(triggerScheduledDiscovery(started).scheduled.found).toBe(true)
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

// The state after the trigger: the scheduled discovery has found its 14 devices, and nobody has
// decided about any of them yet.
const eventFound = (): NetworkAgentState => triggerScheduledDiscovery(liveOver())

// The ids of the devices in each group of the data.
const LINKWAVE_IDS = idsOf(LINKWAVE_ROUTERS)
const HQ_IDS = idsOf(HQ_ACCESS_POINTS)
const DC_IDS = idsOf(DC_SWITCHES)

// The ids of the devices in the review list, in the order it holds them.
const pendingIds = (s: NetworkAgentState): string[] => idsOf(pendingDevices(s).map(({ device }) => device))

// The alert: what the customer is told when a scheduled discovery has found devices that nobody has
// decided about yet. It counts the devices still waiting and the ranges they sit in.
test('there is no alert until the scheduled discovery has found something', () => {
  expect(scheduledAlert(initialState())).toBeNull()
  expect(scheduledAlert(liveOver())).toBeNull() // monitoring has started, but the event has not happened
})

test('after the trigger the alert counts the 14 new devices and the 3 ranges they sit in', () => {
  expect(scheduledAlert(eventFound())).toBe('Scheduled discovery found 14 new devices in 3 ranges')
})

test('the alert counts the devices that are left: ignoring the two Linkwave routers leaves 12 in 2 ranges', () => {
  const s = ignoreScheduled(eventFound(), LINKWAVE_IDS)

  expect(scheduledAlert(s)).toBe('Scheduled discovery found 12 new devices in 2 ranges')
})

test('adding a device takes it out of the alert as ignoring does', () => {
  expect(scheduledAlert(addScheduled(eventFound(), HQ_IDS))).toBe(
    'Scheduled discovery found 11 new devices in 2 ranges',
  )
  expect(scheduledAlert(addScheduled(eventFound(), [...HQ_IDS, ...LINKWAVE_IDS]))).toBe(
    'Scheduled discovery found 9 new devices in 1 range',
  )
})

test('one device in one range is spoken of in the singular', () => {
  const s = ignoreScheduled(eventFound(), SCHEDULED_DEVICE_IDS.slice(1))

  expect(scheduledAlert(s)).toBe('Scheduled discovery found 1 new device in 1 range')
})

test('once every device is decided, added or ignored, there is no alert', () => {
  expect(scheduledAlert(addScheduled(eventFound(), SCHEDULED_DEVICE_IDS))).toBeNull()
  expect(scheduledAlert(ignoreScheduled(eventFound(), SCHEDULED_DEVICE_IDS))).toBeNull()
  const some = addScheduled(eventFound(), [...DC_IDS, ...HQ_IDS])
  expect(scheduledAlert(ignoreScheduled(some, LINKWAVE_IDS))).toBeNull()
})

// Only the devices the last discovery's ranges reach are in the review list, so only they are counted.
test('the alert counts the devices of the event that the discovery reaches', () => {
  const s = triggerScheduledDiscovery(liveOver(`${HQ_RANGE}\n${LINKWAVE_RANGE}`))

  expect(scheduledAlert(s)).toBe('Scheduled discovery found 5 new devices in 2 ranges')
})

// The review list: the devices of the event that nobody has decided about, in the order of the data,
// each with the range its collector would poll it in, and whether its type is new to the customer.
test('the review list is empty until the event has happened', () => {
  expect(pendingDevices(initialState())).toEqual([])
  expect(pendingDevices(liveOver())).toEqual([])
})

test('after the trigger the review list holds the 14 devices, in the order of the data', () => {
  const rows = pendingDevices(eventFound())

  expect(rows).toHaveLength(14)
  rows.forEach(({ device }, i) => expect(device).toBe(SCHEDULED_DEVICES[i]))
})

test('each row names the range of the plan the device sits in: 9 in data center 2, 3 at the HQ, 2 in the new one', () => {
  const ranges = pendingDevices(eventFound()).map(({ range }) => range)

  expect(ranges).toEqual([
    ...Array(9).fill('10.10.16.0/21'), ...Array(3).fill('10.10.24.0/22'), ...Array(2).fill('10.10.40.0/24'),
  ])
  expect([...new Set(ranges)]).toEqual([DC_RANGE, HQ_RANGE, LINKWAVE_RANGE])
  // It is the range the plan keeps the device's address in, which is not the site it is named for.
  for (const { device, range } of pendingDevices(eventFound())) expect(range).toBe(unitCidrOf(device.ip))
})

test('only the two Linkwave routers are marked as a type that is possibly unexpected', () => {
  const rows = pendingDevices(eventFound())

  expect(rows.filter(({ unexpected }) => unexpected).map(({ device }) => device.id)).toEqual(LINKWAVE_IDS)
  expect(rows.slice(0, 12).some(({ unexpected }) => unexpected)).toBe(false)
  expect(UNEXPECTED_TEXT).toBe('New device type: possibly unexpected')
})

// A model is unexpected when only a scheduled discovery finds it, which is what makes it new to a
// customer whose first discovery found every other model.
test('a device is possibly unexpected when its model is one that scheduled discovery finds', () => {
  const scheduledModels = new Set(DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'scheduled').map(({ id }) => id))

  for (const { device, unexpected } of pendingDevices(eventFound())) {
    expect(unexpected).toBe(device.draftModelId !== null && scheduledModels.has(device.draftModelId))
  }
})

test('the review list holds the devices the discovery reaches and no others', () => {
  const s = triggerScheduledDiscovery(liveOver(`${DC_RANGE}\n${LINKWAVE_RANGE}`))

  expect(pendingIds(s)).toEqual([...DC_IDS, ...LINKWAVE_IDS])
})

// Add and Ignore: the customer's decision about devices in the review list. A device that is decided
// leaves the list. "Add" puts it among the devices found, monitored with the defaults, and "Ignore"
// leaves it out. Only a device that is waiting in the list can be decided about, once.
test('adding devices takes them out of the review list and puts them among the devices found', () => {
  const before = eventFound()
  const s = addScheduled(before, HQ_IDS)

  expect(s.scheduled.decisions).toEqual({ 'dev-9880': 'added', 'dev-9881': 'added', 'dev-9882': 'added' })
  expect(pendingIds(s)).toEqual([...DC_IDS, ...LINKWAVE_IDS])
  expect(idsOf(foundDevices(s).slice(-3))).toEqual(HQ_IDS)
  expect(foundDevices(s)).toHaveLength(foundDevices(before).length + 3)
  expect(before.scheduled.decisions).toEqual({}) // the state it was given is left alone
})

test('ignoring devices takes them out of the review list and leaves them out of the devices found', () => {
  const before = eventFound()
  const s = ignoreScheduled(before, LINKWAVE_IDS)

  expect(s.scheduled.decisions).toEqual({ 'dev-9883': 'ignored', 'dev-9884': 'ignored' })
  expect(pendingIds(s)).toEqual([...DC_IDS, ...HQ_IDS])
  expect(foundDevices(s)).toEqual(foundDevices(before)) // an ignored device is never monitored
})

test('a decision changes only the decisions of the devices it names', () => {
  const before = eventFound()
  const s = addScheduled(before, [DC_IDS[0]])

  expect(s.scheduled).toEqual({ schedule: 'every-6-hours', found: true, decisions: { 'dev-9871': 'added' } })
  expect({ ...s, scheduled: before.scheduled }).toEqual(before)
})

test('adding and ignoring can be mixed, and each device keeps its own decision', () => {
  const s = ignoreScheduled(addScheduled(eventFound(), DC_IDS), HQ_IDS)

  expect(Object.entries(s.scheduled.decisions)).toEqual([
    ...DC_IDS.map((id) => [id, 'added']), ...HQ_IDS.map((id) => [id, 'ignored']),
  ])
  expect(pendingIds(s)).toEqual(LINKWAVE_IDS)
})

test('deciding again changes nothing: the very state comes back, whichever way the second decision goes', () => {
  const added = addScheduled(eventFound(), DC_IDS)
  const ignored = ignoreScheduled(eventFound(), HQ_IDS)

  expect(addScheduled(added, DC_IDS)).toBe(added)
  expect(ignoreScheduled(added, DC_IDS)).toBe(added) // an added device is not ignored afterwards
  expect(ignoreScheduled(ignored, HQ_IDS)).toBe(ignored)
  expect(addScheduled(ignored, HQ_IDS)).toBe(ignored) // nor an ignored one added
})

test('of a list that names devices both waiting and decided, only the waiting ones are decided', () => {
  const s = ignoreScheduled(addScheduled(eventFound(), DC_IDS), [...DC_IDS, ...HQ_IDS])

  expect(s.scheduled.decisions).toEqual({
    ...Object.fromEntries(DC_IDS.map((id) => [id, 'added'])),
    ...Object.fromEntries(HQ_IDS.map((id) => [id, 'ignored'])),
  })
  expect(addScheduled(eventFound(), ['dev-9871', 'dev-9871']).scheduled.decisions).toEqual({ 'dev-9871': 'added' })
})

test.each([[[]], [['dev-1']], [['dev-9870']], [['dev-9885']], [['']], [['constructor']], [['__proto__']]])(
  'a list of %j, no device of the review list, changes nothing',
  (ids) => {
    const s = eventFound()

    expect(addScheduled(s, ids)).toBe(s)
    expect(ignoreScheduled(s, ids)).toBe(s)
  },
)

test('there is nothing to decide before the event, so the very state comes back', () => {
  for (const s of [initialState(), liveOver()]) {
    expect(addScheduled(s, SCHEDULED_DEVICE_IDS)).toBe(s)
    expect(ignoreScheduled(s, SCHEDULED_DEVICE_IDS)).toBe(s)
  }
})

test('a device the discovery does not reach is not in the review list, so it cannot be decided', () => {
  const s = triggerScheduledDiscovery(liveOver(DC_RANGE))

  expect(addScheduled(s, [...HQ_IDS, ...LINKWAVE_IDS])).toBe(s)
  expect(ignoreScheduled(s, LINKWAVE_IDS)).toBe(s)
})

test('the state a decision gives loads back as it is', () => {
  const s = ignoreScheduled(addScheduled(eventFound(), DC_IDS), LINKWAVE_IDS)

  expect(normalizeNetworkAgent(JSON.parse(JSON.stringify(s)), initialState())).toEqual(s)
})

// Ticks the whole demo until a tick changes nothing. The cap is for a demo that never settles, which
// fails the test and does not hang it.
function settle(s: NetworkAgentState): NetworkAgentState {
  let now = s
  for (let i = 0; i < 200; i++) {
    const next = advance(now)
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}

// The Linkwave AX3000 is a model with no profile. It gets one automatically, the way the models of step 5
// do, from the moment the event finds a router. Its card on step 5 and its row on the Profiles page
// wait for the customer to add a router.
const LINKWAVE = 'linkwave-ax3000'
const linkwaveCard = (s: NetworkAgentState) => unrecognizedCards(s).find(({ id }) => id === LINKWAVE)
const linkwaveRow = (s: NetworkAgentState) => profileRows(s).find(({ id }) => id === LINKWAVE)

test('until a Linkwave router is added it has no card on step 5 and no row on the Profiles page', () => {
  const waiting = settle(eventFound())
  const ignored = settle(ignoreScheduled(eventFound(), LINKWAVE_IDS))

  for (const s of [waiting, ignored]) {
    expect(s.drafts[LINKWAVE].stage).toBe('monitoring') // the draft is built while the customer decides
    expect(linkwaveCard(s)).toBeUndefined()
    expect(linkwaveRow(s)).toBeUndefined()
    expect(unrecognizedCards(s)).toHaveLength(3)
    expect(profileRows(s)).toHaveLength(PROFILES_IN_USE)
  }
})

test('adding the two routers gives step 5 the card Linkwave AX3000, with pull request #485', () => {
  const card = linkwaveCard(settle(addScheduled(eventFound(), LINKWAVE_IDS)))

  expect(card).toMatchObject({
    id: LINKWAVE, name: 'Linkwave AX3000', sysObjectId: '1.3.6.1.4.1.65003.1.3000',
    devices: 2, rangesText: '2 devices in 10.10.40.0/24', pr: 485, merged: false,
    viewLabel: 'View draft', canView: true,
  })
  expect(card?.lines.map(({ status }) => status)).toEqual(['done', 'done', 'done'])
})

test('one router added makes a card for one device', () => {
  const card = linkwaveCard(addScheduled(eventFound(), [LINKWAVE_IDS[0]]))

  expect(card).toMatchObject({ devices: 1, rangesText: '1 device in 10.10.40.0/24' })
})

test('the Linkwave card is the fourth, and the notice counts its pull request with the others', () => {
  const before = unrecognizedCards(settle(eventFound()))
  const after = unrecognizedCards(settle(addScheduled(eventFound(), LINKWAVE_IDS)))

  expect(before.map(({ pr }) => pr)).toEqual([482, 483, 484])
  expect(after.map(({ pr }) => pr)).toEqual([482, 483, 484, 485])
  expect(noticeText(before)?.first).toMatch(/^3 device models had no profile, so we built profiles/)
  expect(noticeText(after)?.first).toMatch(/^4 device models had no profile, so we built profiles/)
})

test('adding the two routers gives the Profiles page a row for the draft, used by 2 devices', () => {
  const s = settle(addScheduled(eventFound(), LINKWAVE_IDS))

  expect(linkwaveRow(s)).toMatchObject({
    id: LINKWAVE, name: 'Linkwave AX3000 (draft)', devices: 2, model: 'AX3000',
    source: 'draft', draftPr: 485, sourceText: 'Draft · PR #485 open · your account',
  })
  expect(profileRows(s)).toHaveLength(PROFILES_IN_USE + 1)
})

test('a router added before its draft is built shows the card and the row with the draft being built', () => {
  const s = addScheduled(eventFound(), LINKWAVE_IDS)

  expect(linkwaveCard(s)).toMatchObject({ devices: 2, pr: 485, canView: false })
  expect(linkwaveRow(s)).toMatchObject({ devices: 2, draftPr: null, sourceText: 'Draft · being built' })
})
