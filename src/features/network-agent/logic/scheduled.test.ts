import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeNetworkAgent } from '../data/normalize'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type { DiscoverySchedule, NetworkAgentState } from '../types'
import { isDeviceId } from './devices'
import { buildInventory } from './inventory'
import { SCHEDULE_CHOICES, isDiscoverySchedule, setSchedule } from './scheduled'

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
