import { expect, test } from 'vitest'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type { NetworkAgentState } from '../types'
import { deviceCounts, deviceRows } from './deviceRows'
import { profileRows } from './profiles'
import { addScheduled, ignoreScheduled } from './scheduled'
import { DC_IDS, HQ_IDS, LINKWAVE_IDS, eventFound, liveOver, settle } from './testStates'

// What the devices a scheduled discovery found reach once the customer has added them. The tests of
// scheduled.test.ts hold the event, the review list and the decisions. These follow the devices that
// are added into the two tables that are built from the devices found, step 4's Devices table and the
// Profiles table, and show that a device still waiting in the review list reaches neither, and that one
// ignored there is excluded: a row of the Devices table, out of every profile.

// The hostnames of the event's devices that have a row in the Devices table, in the order of the table.
function eventHostnames(s: NetworkAgentState): string[] {
  return deviceRows(s, '', 'all')
    .filter(({ id }) => SCHEDULED_DEVICE_IDS.includes(id))
    .map(({ hostname }) => hostname)
}

test('devices added from the event join the Devices table after the rows of discovery, in the order of the data', () => {
  const before = eventFound()
  const s = addScheduled(before, [DC_IDS[1], DC_IDS[0]]) // asked for in the opposite order to the data

  const rows = deviceRows(s, '', 'all')
  expect(rows).toHaveLength(10216)
  expect(rows.slice(10214).map(({ hostname }) => hostname)).toEqual(['NJ-SEC-DC02-SW421', 'NJ-SEC-DC02-SW422'])
  expect(rows.slice(0, 10214)).toEqual(deviceRows(before, '', 'all')) // the rows of discovery are as they were
  expect(deviceCounts(s)).toEqual({ ...deviceCounts(before), all: 10216, snmp: 9872 })
})

// An added device is monitored with the defaults, so its row is the one a device that discovery found
// has: SNMP at the interval of its profile.
test('the row of an added switch is the row of any device found', () => {
  const s = addScheduled(eventFound(), [DC_IDS[0]])

  expect(deviceRows(s, 'NJ-SEC-DC02-SW421', 'all')).toEqual([{
    id: 'dev-9871', hostname: 'NJ-SEC-DC02-SW421', ip: '10.10.19.93', vendorModel: 'Aruba CX 6300M 48G',
    profileName: 'Aruba CX 6300 switches', monitoring: 'SNMP', polling: '60 s', status: 'Ready',
    excludedBy: null,
  }])
})

// Two switches and a router are added, the three access points are ignored, and the other 8 devices
// of the event are still waiting in the review list.
const mixed = (): NetworkAgentState =>
  ignoreScheduled(addScheduled(eventFound(), [...DC_IDS.slice(0, 2), LINKWAVE_IDS[0]]), HQ_IDS)

test('of the devices of the event the added and the ignored have a row, not those waiting', () => {
  const s = mixed()

  expect(eventHostnames(s)).toEqual([
    'NJ-SEC-DC02-SW421', 'NJ-SEC-DC02-SW422', 'NY-NYC-HQ01-AP81', 'NY-NYC-HQ01-AP82', 'NY-NYC-HQ01-AP83',
    'LW-AX3000-7F2C',
  ])
  expect(deviceRows(s, '', 'all')).toHaveLength(10220)
  // "Ignored" in this table is what the customer chose for a device that was found. A device ignored in
  // the review list is excluded by the customer instead, so it counts among the Excluded, with the 344
  // the sample's rules exclude.
  expect(deviceCounts(s)).toMatchObject({ all: 10220, snmp: 9873, ignored: 0, excluded: 347 })
  expect(deviceRows(s, 'NY-NYC-HQ01-AP82', 'all')).toMatchObject([
    { status: 'Excluded', excludedBy: 'you', monitoring: '—', polling: '—' },
  ])
})

// A Linkwave router is of a model with no profile, so it is listed as "Building profile" until the
// draft of its model is monitoring, which the draft reaches by itself some ticks after the event.
test('an added Linkwave router is "Building profile" until its draft is monitoring, and ready after', () => {
  const before = eventFound()
  const s = addScheduled(before, [LINKWAVE_IDS[0]])

  const [building] = deviceRows(s, 'LW-AX3000-7F2C', 'all')
  expect(building).toMatchObject({
    ip: '10.10.40.12', vendorModel: 'Linkwave AX3000', monitoring: 'SNMP',
    profileName: 'Building a profile automatically', status: 'Building profile',
  })
  expect(deviceRows(s, '', 'building').map(({ hostname }) => hostname)).toContain('LW-AX3000-7F2C')
  expect(deviceCounts(s).building).toBe(deviceCounts(before).building + 1)

  const done = settle(s)
  const [ready] = deviceRows(done, 'LW-AX3000-7F2C', 'all')
  expect(ready).toMatchObject({ profileName: 'Linkwave AX3000 (draft)', status: 'Ready' })
  expect(deviceCounts(done).building).toBe(0)
})

// A profile is used by the devices it monitors, which are the devices found that nothing removes. The
// switches of the event are the model of the 200 switches data center 2 has, and the access points the
// model of the HQ's 80, so their profiles are rows the table has already.
const CX = 'aruba-cx-6300' // Aruba CX 6300 switches
const AP = 'aruba-ap-500' // Aruba 500 series access points
const LINKWAVE = 'linkwave-ax3000'

// The number of devices a profile of the Profiles table is used by, undefined for a profile with no row.
const usedBy = (s: NetworkAgentState, profileId: string): number | undefined =>
  profileRows(s).find(({ id }) => id === profileId)?.devices

test('the standard profile of an added switch counts it: two switches make Aruba CX 6300 switches 202, not 200', () => {
  const before = eventFound()
  const s = addScheduled(before, DC_IDS.slice(0, 2))

  expect(usedBy(before, CX)).toBe(200)
  expect(usedBy(s, CX)).toBe(202)
  const others = (state: NetworkAgentState) => profileRows(state).filter(({ id }) => id !== CX)
  expect(others(s)).toEqual(others(before)) // no other profile changes, and none is added or lost
})

test('every added device is counted by a profile: all 14 added make 9,884 monitored devices across the profiles', () => {
  const s = addScheduled(eventFound(), SCHEDULED_DEVICE_IDS)

  expect(deviceRows(s, '', 'all')).toHaveLength(10228) // and the 344 the sample's rules exclude
  expect(profileRows(s).reduce((sum, { devices }) => sum + devices, 0)).toBe(9884)
  expect(usedBy(s, CX)).toBe(209) // the 9 switches join the 200
  expect(usedBy(s, AP)).toBe(83) // and the 3 access points the 80
  expect(usedBy(s, LINKWAVE)).toBe(2)
})

test('devices waiting in the review list, or ignored there, are counted by no profile', () => {
  const rows = profileRows(liveOver())

  expect(profileRows(eventFound())).toEqual(rows) // the event has happened and nobody has decided
  expect(profileRows(ignoreScheduled(eventFound(), SCHEDULED_DEVICE_IDS))).toEqual(rows)
  expect(usedBy(ignoreScheduled(eventFound(), DC_IDS), CX)).toBe(200)
})
