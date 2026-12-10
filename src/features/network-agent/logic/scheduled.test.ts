import { expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { initialState } from '../data/networkAgentStore'
import { normalizeNetworkAgent } from '../data/normalize'
import { DRAFT_MODELS } from '../data/profiles'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS, eventDevices } from '../data/scheduled'
import type { NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { isDeviceId } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  addExclusionRule, exclusionOf, includeDevice, removeExclusionRule, rulePreviews,
} from './exclusions'
import { connectAgentNow } from './install'
import { buildInventory } from './inventory'
import { fillSampleMonitor, setNeverScanText, setTargetsText } from './monitor'
import { collectorPlan, unitCidrOf } from './plan'
import {
  DISCOVERY_RUN_TICKS, UNEXPECTED_TEXT, addScheduled, advanceDiscoveryRun, canRunDiscoveryNow,
  discoveryLine, discoveryRunFraction, ignoreScheduled, pendingDevices, runDiscoveryNow,
  scheduledAlert, triggerScheduledDiscovery,
} from './scheduled'
import { startSetup } from './setup'
import { TICK_MS } from './simulation'
import { inTargets, ipToNumber, parseTargets } from './targets'
import {
  DC_IDS, HQ_IDS, LINKWAVE_IDS, MONITORING_STARTED, eventFound, idsOf, liveOver, running, settle,
  testCluster, withCluster,
} from './testStates'

// The ids of the 14 devices the one simulated scheduled discovery finds. They are the saved state's
// way of telling a decision about one of them from any other key, so they must follow the last of the
// inventory's first 9,870 devices and never be the id of a device the first discovery finds. The 344
// devices the inventory has after those 9,870 are numbered on past the event's.
test('the 14 new devices are numbered right after the first 9,870 of the inventory', () => {
  const inventory = buildInventory()
  const ids = new Set(inventory.map(({ id }) => id))

  expect(SCHEDULED_DEVICE_IDS).toHaveLength(14)
  expect(SCHEDULED_DEVICE_IDS[0]).toBe('dev-9871')
  expect(SCHEDULED_DEVICE_IDS[13]).toBe('dev-9884')
  expect(SCHEDULED_DEVICE_IDS).toEqual(Array.from({ length: 14 }, (_, i) => `dev-${9870 + 1 + i}`))
  expect([inventory[9869].id, inventory[9870].id]).toEqual(['dev-9870', 'dev-9885'])
  expect(SCHEDULED_DEVICE_IDS.every((id) => isDeviceId(id))).toBe(true)
  expect(SCHEDULED_DEVICE_IDS.some((id) => ids.has(id))).toBe(false)
})

// The 14 devices the scheduled discovery finds, in the order the saved state lists them: 9 switches
// in data center 2, 3 access points at the HQ and 2 Linkwave routers in a range of their own. They
// are fixed data, and these tests hold them to the rules the data is written by.
const DC_RANGE = '10.10.16.0/21'
const HQ_RANGE = '10.10.24.0/22'
const LINKWAVE_RANGE = '10.10.40.0/24'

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

// The devices the sites' own layouts give, the first 9,870 of the inventory: the event's devices go on
// from the last of these. The 344 after them (the HQ's printers, the cameras and the lab) are not
// part of the layouts, and sit at addresses and under names of their own.
const LAID_OUT = buildInventory().slice(0, 9870)

// The highest address of a site's devices in the layouts, as a number.
function highestAddress(siteId: string): number {
  const inSite = LAID_OUT.filter((device) => device.siteId === siteId)
  return Math.max(...inSite.map((device) => ipToNumber(device.ip) ?? -1))
}

// The highest number in the hostnames of a site's devices of one type: 420 for NJ-SEC-DC02-SW420.
function highestNumber(siteId: string, type: string): number {
  const ending = new RegExp(`-${type}(\\d+)$`)
  const numbers = LAID_OUT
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
  const inventory = LAID_OUT.filter((device) => named.includes(device.siteId))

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

// The go-live part of a demo in which the customer has not pressed Start monitoring. `liveOver` builds
// one in which they have: the go-live flag (`golive.started`) says so, which Start monitoring sets
// with the status.
const NOT_STARTED = { started: false, baseline: null }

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

  // The ticks give the first machine the role the start needs.
  const started = startRoles(settle(discovered))
  expect(started.golive.started).toBe(true)
  expect(triggerScheduledDiscovery(started).scheduled.found).toBe(true)
})

test('once monitoring has started the trigger makes the event find its devices, and nothing else changes', () => {
  const live = liveOver()
  const next = triggerScheduledDiscovery(live)

  expect(next.scheduled).toEqual({
    found: true,
    decisions: {},
    lastRun: { kind: 'scheduled', time: '02:14', found: 14 },
    running: null,
  })
  expect({ ...next, scheduled: live.scheduled }).toEqual(live)
  expect(live.scheduled.found).toBe(false) // the state it was given is left alone
})

// The event happens once. A scheduled discovery after it finds again the devices nobody has decided
// about, and moves the line on (see the tests of the line below), but the devices found before and
// what was decided about them stay as they were.
test('the event happens only once: a second trigger leaves the devices found and the decisions alone', () => {
  const first = addScheduled(triggerScheduledDiscovery(liveOver()), DC_IDS)
  const second = triggerScheduledDiscovery(first)

  expect(second.scheduled.found).toBe(true)
  expect(second.scheduled.decisions).toEqual(first.scheduled.decisions)
  expect(pendingIds(second)).toEqual(pendingIds(first))
  expect({ ...second, scheduled: first.scheduled }).toEqual(first)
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

// A cluster's own Never scan takes off the event's devices inside the cluster's ranges, as it does the first
// discovery's, and a cluster's ranges outside the main list's are scanned again too.
const clusterEvent = (ranges: string, neverScan: string, main = SAMPLE_TARGETS_TEXT): NetworkAgentState => {
  const ready = withCluster(setTargetsText(fillSampleMonitor(startSetup(initialState())), main),
    testCluster('dc2', 'Data center 2', ranges, { neverScanText: neverScan }))
  const discovered = skipDiscovery(startDiscovery(ready))
  const golive = { ...MONITORING_STARTED.golive, baseline: discovered.discovery.snapshot }
  return triggerScheduledDiscovery({ ...discovered, ...MONITORING_STARTED, golive })
}

test.each<[string, string, string, string, number[]]>([
  ['a cluster\'s Never scan inside its ranges', DC_RANGE, '10.10.19.93-10.10.19.95', SAMPLE_TARGETS_TEXT, places(3, 13)],
  ['a cluster\'s Never scan outside its ranges', DC_RANGE, '10.10.40.12\n10.10.26.129', SAMPLE_TARGETS_TEXT, places(0, 13)],
  ['a cluster outside the main list, less its own Never scan', LINKWAVE_RANGE, '10.10.40.12', '10.64.0.0/16', [13]],
])('the event finds the devices of the 14 that %s leaves', (_name, ranges, neverScan, main, at) => {
  expect(idsOf(eventDevices(clusterEvent(ranges, neverScan, main)))).toEqual(at.map((i) => SCHEDULED_DEVICE_IDS[i]))
})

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

// A model is unexpected when only a scheduled discovery finds it, which is what makes it new to a
// customer whose first discovery found every other model. That is the Linkwave AX3000 alone.
test('only the two Linkwave routers are marked as a type that is possibly unexpected', () => {
  const rows = pendingDevices(eventFound())

  expect(rows.filter(({ unexpected }) => unexpected).map(({ device }) => device.id)).toEqual(LINKWAVE_IDS)
  expect(rows.slice(0, 12).some(({ unexpected }) => unexpected)).toBe(false)
  expect(UNEXPECTED_TEXT).toBe('New device type: possibly unexpected')
})

test('the review list holds the devices the discovery reaches and no others', () => {
  const s = triggerScheduledDiscovery(liveOver(`${DC_RANGE}\n${LINKWAVE_RANGE}`))

  expect(pendingIds(s)).toEqual([...DC_IDS, ...LINKWAVE_IDS])
})

// Add and Ignore: the customer's decision about devices in the review list. A device that is decided
// leaves the list. "Add" puts it among the devices found, monitored with the defaults, and "Ignore"
// puts it there too, excluded by the customer as step 4's Exclude does, so it is never monitored. Only
// a device that is waiting in the list can be decided about, once.
test('adding devices takes them out of the review list and puts them among the devices found', () => {
  const before = eventFound()
  const s = addScheduled(before, HQ_IDS)

  expect(s.scheduled.decisions).toEqual({ 'dev-9880': 'added', 'dev-9881': 'added', 'dev-9882': 'added' })
  expect(pendingIds(s)).toEqual([...DC_IDS, ...LINKWAVE_IDS])
  expect(idsOf(foundDevices(s).slice(-3))).toEqual(HQ_IDS)
  expect(foundDevices(s)).toHaveLength(foundDevices(before).length + 3)
  expect(before.scheduled.decisions).toEqual({}) // the state it was given is left alone
})

test('ignoring a new device excludes it', () => {
  const before = eventFound()
  const s = ignoreScheduled(before, LINKWAVE_IDS)

  expect(s.scheduled.decisions).toEqual({ 'dev-9883': 'ignored', 'dev-9884': 'ignored' })
  expect(pendingIds(s)).toEqual([...DC_IDS, ...HQ_IDS])
  expect(s.review.excluded).toEqual(LINKWAVE_IDS)
  // They are found now, after the devices of discovery, and excluded by the customer.
  expect(idsOf(foundDevices(s).slice(-2))).toEqual(LINKWAVE_IDS)
  expect(foundDevices(s)).toHaveLength(foundDevices(before).length + 2)
  for (const device of foundDevices(s).slice(-2)) expect(exclusionOf(s, device)).toEqual({ kind: 'you' })
  // None of them is monitored, so the plan has no more devices than it had.
  expect(collectorPlan(s).devices).toBe(collectorPlan(before).devices)
  expect(before.scheduled.decisions).toEqual({}) // the state it was given is left alone
  expect(before.review.excluded).toEqual([])
})

test('ignoring excludes only the devices it decides, and not one that was added', () => {
  const s = ignoreScheduled(addScheduled(eventFound(), DC_IDS), [...DC_IDS, ...HQ_IDS])

  expect(s.review.excluded).toEqual(HQ_IDS)
  for (const device of DC_SWITCHES) expect(exclusionOf(s, device)).toEqual({ kind: 'monitored' })
})

test('ignoring changes only the decisions and the devices the customer excluded', () => {
  const before = eventFound()
  const s = ignoreScheduled(before, [DC_IDS[0]])

  expect(s.scheduled).toEqual({ ...before.scheduled, decisions: { 'dev-9871': 'ignored' } })
  expect(s.review).toEqual({ ...before.review, excluded: ['dev-9871'] })
  expect({ ...s, scheduled: before.scheduled, review: before.review }).toEqual(before)
})

// What the customer decided comes before the rules: an ignored device that a rule excludes too is the
// customer's exclusion, so it stays out when the rule goes, and it is not the rule's to count.
test('an ignored device that a rule excludes too stays excluded when the rule goes', () => {
  const ruled = addExclusionRule(eventFound(), 'hostname', 'lw-ax3000')
  const ruleId = ruled.review.rules[ruled.review.rules.length - 1].id
  const removedBy = (state: NetworkAgentState) =>
    rulePreviews(state).find(({ rule }) => rule.id === ruleId)?.removes
  const s = ignoreScheduled(ruled, LINKWAVE_IDS)

  for (const device of LINKWAVE_ROUTERS) expect(exclusionOf(s, device)).toEqual({ kind: 'you' })
  expect(removedBy(s)).toBe(0)
  const without = removeExclusionRule(s, ruleId)
  for (const device of LINKWAVE_ROUTERS) expect(exclusionOf(without, device)).toEqual({ kind: 'you' })
  // Added instead, the same routers are left to the rule.
  const added = addScheduled(ruled, LINKWAVE_IDS)
  for (const device of LINKWAVE_ROUTERS) expect(exclusionOf(added, device).kind).toBe('rule')
  expect(removedBy(added)).toBe(2)
})

// Step 4 can include an ignored device again. It is monitored then, and the decision stands, so the
// device does not come back to the review list, nor when a discovery looks again.
test('an ignored device included in step 4 is monitored and stays out of the review list', () => {
  const ignored = ignoreScheduled(eventFound(), LINKWAVE_IDS)
  const [first, second] = LINKWAVE_ROUTERS
  const s = includeDevice(ignored, first.id)

  expect(exclusionOf(s, first)).toEqual({ kind: 'monitored' })
  expect(exclusionOf(s, second)).toEqual({ kind: 'you' }) // the other router is still excluded
  expect(s.review.excluded).toEqual([second.id])
  expect(collectorPlan(s).devices).toBe(collectorPlan(ignored).devices + 1)
  // It is still decided about, so it is not waiting: it is not in the list, and not in the alert.
  expect(s.scheduled.decisions).toEqual(ignored.scheduled.decisions)
  expect(pendingIds(s)).toEqual([...DC_IDS, ...HQ_IDS])
  expect(scheduledAlert(s)).toBe('Scheduled discovery found 12 new devices in 2 ranges')
  // A decision is final, and a discovery that looks again finds the 12 that wait and not this one.
  expect(ignoreScheduled(s, [first.id])).toBe(s)
  expect(addScheduled(s, [first.id])).toBe(s)
  const again = triggerScheduledDiscovery(s)
  expect(again.scheduled.lastRun.found).toBe(12)
  expect(pendingIds(again)).toEqual([...DC_IDS, ...HQ_IDS])
})

// An added device is monitored with the defaults, and the plan keeps it with the others of its subnet:
// the nine switches of data center 2 join the collector that polls 10.10.16.0/21, which stays on the
// SNMP machine whose slot takes it.
test('added devices are monitored and go to the SNMP machine for their subnet', () => {
  const before = triggerScheduledDiscovery(running(12))
  const s = addScheduled(before, DC_IDS)
  const pollingDc = (state: NetworkAgentState) =>
    collectorPlan(state).collectors.find(({ ranges }) => ranges.some(({ cidr }) => cidr === DC_RANGE))
  const [was, now] = [pollingDc(before), pollingDc(s)]
  if (was === undefined || now === undefined) throw new Error('a collector polls data center 2')

  for (const device of DC_SWITCHES) expect(exclusionOf(s, device)).toEqual({ kind: 'monitored' })
  expect(collectorPlan(s).devices).toBe(collectorPlan(before).devices + 9)
  expect(now.devices).toBe(was.devices + 9)
  // Slot k of SNMP polling takes collector k of the plan, so the machine is the one at its place.
  const machineOf = (state: NetworkAgentState, collector: typeof was): string | undefined =>
    state.fleet.roles.snmp[collectorPlan(state).collectors.findIndex(({ id }) => id === collector.id)]
  const machine = machineOf(before, was)
  expect(typeof machine).toBe('string') // it runs on a machine that has joined
  expect(machineOf(s, now)).toBe(machine)
})

test('a decision changes only the decisions of the devices it names', () => {
  const before = eventFound()
  const s = addScheduled(before, [DC_IDS[0]])

  expect(s.scheduled).toEqual({ ...before.scheduled, decisions: { 'dev-9871': 'added' } })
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

// Discovery after go live: every 24 hours on its own, or when the customer presses Run discovery now.
// The last discovery is always described in one line, with when the next one runs. The sample's setup
// discovery ran at 02:14, and the demo has no clock: a run by the customer is at 10:42, the demo's
// fixed "now", and a scheduled one is at the time of day of the discovery before it.
const SETUP_LINE = 'Last discovery: during setup · Next: tomorrow at 02:14'
const SCHEDULED_LINE =
  'Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at 02:14'
const RUN_LINE = 'Last discovery: today at 10:42 (run by you) · 14 new devices · Next: tomorrow at 10:42'
const NOTHING_NEW_LINE =
  'Last discovery: today at 10:42 (run by you) · nothing new · Next: tomorrow at 10:42'

// The state after `count` ticks of a run of discovery, the way the ticker makes them.
function tickRun(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceDiscoveryRun(now)
  return now
}

// The state once a run the customer starts has gone on to its end.
const runToEnd = (s: NetworkAgentState): NetworkAgentState =>
  tickRun(runDiscoveryNow(s), DISCOVERY_RUN_TICKS)

test('a run takes 10 ticks, which is 5 seconds', () => {
  expect(DISCOVERY_RUN_TICKS).toBe(10)
  expect(DISCOVERY_RUN_TICKS * TICK_MS).toBe(5000) // the ticker's 500 ms a tick, so the title is true
})

test('before any run the line says during setup', () => {
  expect(initialState().scheduled.lastRun).toEqual({ kind: 'setup', time: '02:14', found: 0 })
  expect(initialState().scheduled.running).toBeNull()
  expect(discoveryLine(initialState())).toBe(SETUP_LINE)
  expect(discoveryLine(liveOver())).toBe(SETUP_LINE) // monitoring has started, but no run has happened
})

test('a scheduled run moves the line on', () => {
  const next = triggerScheduledDiscovery(liveOver())

  expect(next.scheduled.lastRun).toEqual({ kind: 'scheduled', time: '02:14', found: 14 })
  expect(discoveryLine(next)).toBe(SCHEDULED_LINE)
})

// A scheduled run happens 24 hours after the last discovery, whoever started that one, so it is at the
// time of day of the one before it. The run by the customer left the 14 waiting for a decision, so the
// scheduled run finds those 14 again.
test('a scheduled run is at the time of day of the discovery before it', () => {
  const byYou = runToEnd(liveOver())

  expect(byYou.scheduled.lastRun.time).toBe('10:42')
  expect(triggerScheduledDiscovery(byYou).scheduled.lastRun).toEqual({
    kind: 'scheduled', time: '10:42', found: 14,
  })
  expect(discoveryLine(triggerScheduledDiscovery(byYou))).toBe(
    'Last discovery: today at 10:42 (scheduled) · 14 new devices · Next: tomorrow at 10:42',
  )
})

// Run discovery now: the run shows its progress for DISCOVERY_RUN_TICKS ticks, finds nothing while it
// runs, and on its last tick finds the event's devices.
test('Run discovery now runs for DISCOVERY_RUN_TICKS ticks, then finds the 14', () => {
  const live = liveOver()
  const started = runDiscoveryNow(live)

  expect(started.scheduled.running).toBe(0)
  expect(discoveryLine(started)).toBe('Discovering… 0%')
  expect(live.scheduled.running).toBeNull() // the state it was given is left alone

  // Each tick but the last moves the run on, and nothing is found yet.
  let now = started
  for (let tick = 1; tick < DISCOVERY_RUN_TICKS; tick++) {
    now = advanceDiscoveryRun(now)
    expect(now.scheduled.running).toBe(tick)
    expect(now.scheduled.found).toBe(false)
    expect(scheduledAlert(now)).toBeNull()
  }
  expect(discoveryLine(now)).toBe('Discovering… 90%')

  const done = advanceDiscoveryRun(now)
  expect(done.scheduled.running).toBeNull()
  expect(done.scheduled.lastRun).toEqual({ kind: 'manual', time: '10:42', found: 14 })
  expect(discoveryLine(done)).toBe(RUN_LINE)
  expect(pendingIds(done)).toEqual(SCHEDULED_DEVICE_IDS)
  expect(scheduledAlert(done)).toBe('Scheduled discovery found 14 new devices in 3 ranges')
})

test('the run shows how far it has come, as a fraction and as a percent', () => {
  expect(discoveryRunFraction(liveOver())).toBeNull()
  const started = runDiscoveryNow(liveOver())

  expect(discoveryRunFraction(started)).toBe(0)
  expect(discoveryRunFraction(tickRun(started, 4))).toBe(0.4)
  expect(discoveryLine(tickRun(started, 4))).toBe('Discovering… 40%')
  expect(discoveryRunFraction(tickRun(started, DISCOVERY_RUN_TICKS - 1))).toBe(0.9)
  expect(discoveryRunFraction(runToEnd(liveOver()))).toBeNull() // and nothing once it is over
})

// Without a run in progress the tick has nothing to do, so the store skips the write.
test('a tick with no run in progress gives back the very state', () => {
  for (const s of [initialState(), liveOver(), eventFound(), runToEnd(liveOver())]) {
    expect(advanceDiscoveryRun(s)).toBe(s)
  }
})

// Two presses make one run: the second changes nothing, and the run goes on from the tick it is at.
test('one run at a time', () => {
  const started = runDiscoveryNow(liveOver())

  expect(canRunDiscoveryNow(liveOver())).toBe(true)
  expect(canRunDiscoveryNow(started)).toBe(false)
  expect(runDiscoveryNow(started)).toBe(started)
  const half = tickRun(started, 4)
  expect(runDiscoveryNow(half)).toBe(half)
  expect(half.scheduled.running).toBe(4)
})

test('Run discovery now waits for monitoring to start, and for a discovery to look at again', () => {
  const live = liveOver()
  const notStarted = { ...live, golive: NOT_STARTED }
  const noSnapshot = { ...live, discovery: initialState().discovery }

  for (const s of [initialState(), notStarted, noSnapshot]) {
    expect(canRunDiscoveryNow(s)).toBe(false)
    expect(runDiscoveryNow(s)).toBe(s)
  }
  expect(canRunDiscoveryNow(live)).toBe(true)
})

// What a run finds is the devices in the review list: those of the 14 the last discovery's ranges reach
// that nobody has decided about. Once every one is decided there is nothing new, and no alert.
test('a run finds nothing new once every device is decided', () => {
  const decidedAll = addScheduled(ignoreScheduled(eventFound(), LINKWAVE_IDS), [...DC_IDS, ...HQ_IDS])
  const done = runToEnd(decidedAll)

  expect(done.scheduled.lastRun).toEqual({ kind: 'manual', time: '10:42', found: 0 })
  expect(discoveryLine(done)).toBe(NOTHING_NEW_LINE)
  expect(scheduledAlert(done)).toBeNull()
  expect(done.scheduled.decisions).toEqual(decidedAll.scheduled.decisions) // what was decided stays
})

test('a run finds again the devices nobody has decided about yet, and only those', () => {
  const done = runToEnd(addScheduled(eventFound(), DC_IDS))

  expect(done.scheduled.lastRun).toEqual({ kind: 'manual', time: '10:42', found: 5 })
  expect(discoveryLine(done)).toBe(
    'Last discovery: today at 10:42 (run by you) · 5 new devices · Next: tomorrow at 10:42',
  )
  expect(scheduledAlert(done)).toBe('Scheduled discovery found 5 new devices in 2 ranges')
  expect(pendingIds(done)).toEqual([...HQ_IDS, ...LINKWAVE_IDS])
})

test('one device found is spoken of in the singular', () => {
  const done = runToEnd(ignoreScheduled(eventFound(), SCHEDULED_DEVICE_IDS.slice(1)))

  expect(discoveryLine(done)).toBe(
    'Last discovery: today at 10:42 (run by you) · 1 new device · Next: tomorrow at 10:42',
  )
})

// The run looks at the ranges of the discovery's snapshot, as the event does, so it finds the devices
// of the 14 inside them and not all 14.
test('a run finds the devices of the event that the discovery reaches', () => {
  const done = runToEnd(liveOver(DC_RANGE))

  expect(done.scheduled.lastRun.found).toBe(9)
  expect(discoveryLine(done)).toContain('· 9 new devices ·')
  expect(pendingIds(done)).toEqual(DC_IDS)
  expect(triggerScheduledDiscovery(liveOver(DC_RANGE)).scheduled.lastRun.found).toBe(9)
})

test('a run over ranges that reach none of the 14 finds nothing new', () => {
  const done = runToEnd(liveOver('10.64.0.0/16'))

  expect(done.scheduled.lastRun).toEqual({ kind: 'manual', time: '10:42', found: 0 })
  expect(discoveryLine(done)).toBe(NOTHING_NEW_LINE)
  expect(scheduledAlert(done)).toBeNull()
})

// A run changes only the scheduled part: its progress, what it found and the last discovery.
test('a run changes nothing outside the scheduled part of the state', () => {
  const live = liveOver()
  const started = runDiscoveryNow(live)
  const half = tickRun(started, 5)
  const done = tickRun(half, DISCOVERY_RUN_TICKS - 5)

  for (const s of [started, half, done]) expect({ ...s, scheduled: live.scheduled }).toEqual(live)
})

// The Demo's "Trigger a scheduled discovery" and a run the customer started are both discoveries, and
// one runs at a time: the trigger does nothing until the run has ended.
test('the trigger waits while a run is in progress, and works again once it has ended', () => {
  const started = runDiscoveryNow(liveOver())
  const half = tickRun(started, 3)

  expect(triggerScheduledDiscovery(started)).toBe(started)
  expect(triggerScheduledDiscovery(half)).toBe(half)
  expect(half.scheduled.found).toBe(false) // the event is still to happen, by the run or by the trigger

  // The run found the devices and nobody has decided about them, so the trigger that follows it finds
  // those 14 again, as another run would.
  const over = tickRun(half, DISCOVERY_RUN_TICKS - 3)
  expect(triggerScheduledDiscovery(over).scheduled.lastRun).toEqual({
    kind: 'scheduled', time: '10:42', found: 14,
  })
})

// The trigger and Run discovery now wait on the same three things (canRunDiscoveryNow): monitoring
// started, a snapshot of a discovery to look at again, and no run in progress. The event is still to
// happen in each of these demos, so the trigger would change something in every one it works in, and it
// gives back the very state exactly when a run could not start.
test.each<[string, boolean, boolean, number | null]>([
  ['all three hold', true, true, null],
  ['monitoring not started', false, true, null],
  ['no snapshot of a discovery', true, false, null],
  ['a run in progress', true, true, 3],
  ['monitoring not started and no snapshot', false, false, null],
  ['monitoring not started and a run in progress', false, true, 3],
  ['no snapshot and a run in progress', true, false, 3],
  ['none of the three holds', false, false, 3],
])('the trigger works exactly when Run discovery now could start: %s', (_name, started, snapshot, running) => {
  const live = liveOver()
  const s: NetworkAgentState = {
    ...live,
    golive: started ? live.golive : NOT_STARTED,
    discovery: snapshot ? live.discovery : initialState().discovery,
    scheduled: { ...live.scheduled, running },
  }

  expect(canRunDiscoveryNow(s)).toBe(started && snapshot && running === null)
  expect(triggerScheduledDiscovery(s) === s).toBe(!canRunDiscoveryNow(s))
})

// The trigger does not happen once only: after the event it is a discovery like a run the customer
// starts, so it finds what a run finds, which is the devices of the 14 that nobody has decided about.
// While those are what the last discovery found, doing it again changes nothing, so the Demo's button
// goes off.
test('a second scheduled discovery finds the same 14 still waiting, so it changes nothing', () => {
  const first = triggerScheduledDiscovery(liveOver())

  expect(first.scheduled.lastRun).toEqual({ kind: 'scheduled', time: '02:14', found: 14 })
  expect(triggerScheduledDiscovery(first)).toBe(first)
})

// Deciding about some of the 14 changes what a discovery finds, so the trigger has something to do once
// more, and after that nothing again.
test('a scheduled discovery after some devices are decided finds the ones still waiting', () => {
  const decided = addScheduled(triggerScheduledDiscovery(liveOver()), DC_IDS) // 9 added, 5 wait
  const second = triggerScheduledDiscovery(decided)

  expect(second.scheduled.lastRun).toEqual({ kind: 'scheduled', time: '02:14', found: 5 })
  expect(discoveryLine(second)).toBe(
    'Last discovery: today at 02:14 (scheduled) · 5 new devices · Next: tomorrow at 02:14',
  )
  expect(scheduledAlert(second)).toBe('Scheduled discovery found 5 new devices in 2 ranges')
  expect(second.scheduled.decisions).toEqual(decided.scheduled.decisions) // what was decided stays
  expect(triggerScheduledDiscovery(second)).toBe(second)
})

// The trigger and Run discovery now start the same discovery, so over the same state they find the
// same devices: the ones nobody has decided about, and none once every device is decided.
test.each<[string, () => NetworkAgentState, number]>([
  ['the 14 waiting after a run by the customer', () => runToEnd(liveOver()), 14],
  ['9 added and 5 waiting', () => addScheduled(eventFound(), DC_IDS), 5],
  ['the 2 Linkwave routers ignored and 12 waiting', () => ignoreScheduled(eventFound(), LINKWAVE_IDS), 12],
  ['every device decided', () => addScheduled(eventFound(), SCHEDULED_DEVICE_IDS), 0],
])('after the event the trigger finds what a run finds: %s', (_name, make, waiting) => {
  const s = make()

  expect(runToEnd(s).scheduled.lastRun.found).toBe(waiting)
  expect(triggerScheduledDiscovery(s).scheduled.lastRun.found).toBe(waiting)
})

test('the trigger after every device is decided says nothing new, and raises no alert', () => {
  const decidedAll = addScheduled(eventFound(), SCHEDULED_DEVICE_IDS)
  const next = triggerScheduledDiscovery(decidedAll)

  expect(discoveryLine(next)).toBe(
    'Last discovery: today at 02:14 (scheduled) · nothing new · Next: tomorrow at 02:14',
  )
  expect(scheduledAlert(next)).toBeNull()
})

// The store saves what a reducer gives, and a reload runs the normalizer over it, so the state a run
// gives has to come back unchanged, in the middle of the run too: it carries on from its tick.
test('a reload in the middle of a run carries on from its tick', () => {
  const half = tickRun(runDiscoveryNow(liveOver()), 4)
  const reloaded = normalizeNetworkAgent(JSON.parse(JSON.stringify(half)), initialState())

  expect(reloaded).toEqual(half)
  expect(discoveryLine(reloaded)).toBe('Discovering… 40%')
  expect(tickRun(reloaded, DISCOVERY_RUN_TICKS - 4)).toEqual(runToEnd(liveOver()))
})

test('the state a finished run, or a trigger, gives loads back as it is', () => {
  for (const s of [runToEnd(liveOver()), runToEnd(eventFound()), eventFound(), triggerScheduledDiscovery(eventFound())]) {
    expect(normalizeNetworkAgent(JSON.parse(JSON.stringify(s)), initialState())).toEqual(s)
  }
})
