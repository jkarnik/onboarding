import { expect, test } from 'vitest'
import { DISCOVERY_RUN_TICKS } from '../logic/scheduled'
import type { ScheduledState } from '../types'
import { initialState } from './initialState'
import { DISCOVERY_RUN_KINDS, normalizeScheduled } from './normalizeScheduled'

// The repair of the scheduled discovery part of a save: whether the one event has found the new
// devices, what was decided about each, the last discovery that ran and how far a run the customer
// started has come. Each field is repaired on its own. The decisions are covered with the rest of the
// state in networkAgentStore.test.ts, so these cover what the 24-hour discovery added: the last
// discovery, the run in progress, and the schedule choice that went.
const INITIAL: ScheduledState = initialState().scheduled
const SETUP_RUN = { kind: 'setup', time: '02:14', found: 0 } as const

// Two of the 14 devices, one added and one ignored.
const DECIDED: ScheduledState['decisions'] = { 'dev-9871': 'added', 'dev-9880': 'ignored' }

// The scheduled state of a save that holds `lastRun` and `running` as they are given.
const loadRun = (lastRun: unknown) => normalizeScheduled({ found: true, decisions: DECIDED, lastRun }, INITIAL)
const loadRunning = (running: unknown) =>
  normalizeScheduled({ found: true, decisions: DECIDED, running }, INITIAL).running

test('the kinds of discovery a save may hold are setup, scheduled and run by the customer', () => {
  expect(DISCOVERY_RUN_KINDS).toEqual(['setup', 'scheduled', 'manual'])
})

test('the state starts with the last discovery in setup at 02:14 and no run in progress', () => {
  expect(INITIAL).toEqual({ found: false, decisions: {}, lastRun: SETUP_RUN, running: null })
})

// The schedule choice (hourly, every 6 hours, daily) is gone: discovery runs every 24 hours. A save
// from before holds one, and it is not part of the state any more, whatever it says.
test.each<[string, unknown]>([
  ['every hour', 'hourly'],
  ['every 6 hours', 'every-6-hours'],
  ['every day', 'daily'],
  ['an unknown schedule', 'weekly'],
  ['the empty text', ''],
  ['a number', 6],
  ['null', null],
  ['a list', ['daily']],
])('a saved schedule of %s is ignored, and the rest of the save is kept', (_name, schedule) => {
  const lastRun = { kind: 'manual', time: '10:42', found: 3 }
  const loaded = normalizeScheduled({ schedule, found: true, decisions: DECIDED, lastRun, running: 4 }, INITIAL)

  expect(loaded).toEqual({ found: true, decisions: DECIDED, lastRun, running: 4 })
  expect(Object.keys(loaded).sort()).toEqual(['decisions', 'found', 'lastRun', 'running'])
})

// A save made before there was a last discovery has a schedule, and nothing about the last run: it
// loads with the discovery in setup and no run, and the event and the decisions are kept.
test('a save from before the last discovery loads it at the default and keeps found and the decisions', () => {
  const saved = { schedule: 'daily', found: true, decisions: DECIDED }

  expect(normalizeScheduled(saved, INITIAL)).toEqual({
    found: true, decisions: DECIDED, lastRun: SETUP_RUN, running: null,
  })
})

test.each<[string, unknown]>([
  ['nothing', undefined], ['null', null], ['text', 'x'], ['a number', 5], ['true', true], ['a list', []],
])('scheduled saved as %s loads at the default', (_name, saved) => {
  expect(normalizeScheduled(saved, INITIAL)).toEqual(INITIAL)
})

// The last discovery is repaired a field at a time: the kind, the time of day and how many devices it
// found. A field that is not valid takes the default's, and the others beside it are kept.
test.each(DISCOVERY_RUN_KINDS)('keeps a last discovery of kind %s', (kind) => {
  expect(loadRun({ kind, time: '10:42', found: 3 }).lastRun).toEqual({ kind, time: '10:42', found: 3 })
})

test.each<[string, unknown]>([
  ['an unknown kind', 'weekly'],
  ['a kind in another case', 'Manual'],
  ['a label', 'run by you'],
  ['the empty text', ''],
  ['a number', 1],
  ['null', null],
  ['a list', ['manual']],
  ['no value at all', undefined],
])('a kind saved as %s loads as setup, and the time and found beside it are kept', (_name, kind) => {
  expect(loadRun({ kind, time: '10:42', found: 3 }).lastRun).toEqual({ kind: 'setup', time: '10:42', found: 3 })
})

test.each(['00:00', '02:14', '10:42', '19:05', '23:59'])('keeps a time of day of %s', (time) => {
  expect(loadRun({ kind: 'scheduled', time, found: 0 }).lastRun.time).toBe(time)
})

test.each<[string, unknown]>([
  ['24:00', '24:00'],
  ['10:60', '10:60'],
  ['a time without the leading zero', '9:05'],
  ['a time with seconds', '10:42:00'],
  ['a time with text around it', ' 10:42'],
  ['a 12-hour time', '10:42 PM'],
  ['the words of the line', 'today at 10:42'],
  ['the empty text', ''],
  ['a number', 1042],
  ['null', null],
  ['a list', ['10:42']],
  ['no value at all', undefined],
])('a time saved as %s loads as 02:14, and the kind and found beside it are kept', (_name, time) => {
  expect(loadRun({ kind: 'manual', time, found: 3 }).lastRun).toEqual({ kind: 'manual', time: '02:14', found: 3 })
})

// A discovery finds at most the event's 14 devices, and a count is a whole number.
test.each([0, 1, 5, 14])('keeps a last discovery that found %s', (found) => {
  expect(loadRun({ kind: 'manual', time: '10:42', found }).lastRun.found).toBe(found)
})

test.each<[string, unknown]>([
  ['15, more than the event has', 15],
  ['a number below 0', -1],
  ['a number with a fraction', 2.5],
  ['a number too large to count on', 2 ** 53],
  ['text', '3'],
  ['true', true],
  ['null', null],
  ['a list', [3]],
  ['no value at all', undefined],
])('a found saved as %s loads as 0, and the kind and time beside it are kept', (_name, found) => {
  expect(loadRun({ kind: 'manual', time: '10:42', found }).lastRun).toEqual({ kind: 'manual', time: '10:42', found: 0 })
})

test.each<[string, unknown]>([
  ['nothing', undefined], ['null', null], ['text', 'x'], ['a number', 5], ['true', true], ['a list', []],
  ['an object with no fields', {}],
])('a last discovery saved as %s loads as the default, which is the one in setup', (_name, lastRun) => {
  expect(loadRun(lastRun).lastRun).toEqual(SETUP_RUN)
})

test('every field of the last discovery is repaired on its own', () => {
  const saved = { kind: 'yesterday', time: '25:00', found: 99 }

  expect(loadRun(saved).lastRun).toEqual(SETUP_RUN)
  expect(loadRun({ ...saved, time: '10:42' }).lastRun).toEqual({ kind: 'setup', time: '10:42', found: 0 })
  expect(loadRun({ ...saved, found: 14 }).lastRun).toEqual({ kind: 'setup', time: '02:14', found: 14 })
})

test('keeps only the fields of the last discovery that are known, and does not share the default', () => {
  const loaded = loadRun({ kind: 'scheduled', time: '02:14', found: 14, next: 'tomorrow' })

  expect(loaded.lastRun).toEqual({ kind: 'scheduled', time: '02:14', found: 14 })
  expect(Object.keys(loaded.lastRun).sort()).toEqual(['found', 'kind', 'time'])
  expect(loadRun(null).lastRun).not.toBe(INITIAL.lastRun) // a copy, so one state never edits another's
})

// How far a run the customer started has come: none in progress, or the ticks it has made, from 0.
test('keeps a run that is not in progress', () => {
  expect(loadRunning(null)).toBeNull()
})

test.each([0, 1, 4, DISCOVERY_RUN_TICKS - 1])('keeps a run at tick %s, so a reload carries on from it', (ticks) => {
  expect(loadRunning(ticks)).toBe(ticks)
})

// At DISCOVERY_RUN_TICKS the run is over and has left `running`, so a count that is higher is a run
// about to end: it stops at the last tick, as a machine being upgraded does (normalizeUpgrade).
test.each([DISCOVERY_RUN_TICKS, DISCOVERY_RUN_TICKS + 1, 1000])('a run saved at tick %s stops at the last tick', (ticks) => {
  expect(loadRunning(ticks)).toBe(DISCOVERY_RUN_TICKS - 1)
})

test.each<[string, unknown]>([
  ['a number below 0', -1],
  ['a number with a fraction', 2.5],
  ['a number too large to count on', 2 ** 53],
  ['not a number', Number.NaN],
  ['text', '4'],
  ['true', true],
  ['false', false],
  ['a list', [4]],
  ['an object', { ticks: 4 }],
  ['no value at all', undefined],
])('a run saved as %s is not in progress', (_name, running) => {
  expect(loadRunning(running)).toBeNull()
})

test('a run saved at -0 loads at tick 0, which is what it is', () => {
  expect(Object.is(loadRunning(-0), 0)).toBe(true)
})

// A save that is valid already has to come back as it went in, and so does what comes back.
test.each<[string, ScheduledState]>([
  ['the default', INITIAL],
  ['a run in progress', { ...INITIAL, running: 4 }],
  ['the last tick of a run', { ...INITIAL, running: DISCOVERY_RUN_TICKS - 1 }],
  ['a scheduled discovery that found 14', {
    found: true, decisions: {}, lastRun: { kind: 'scheduled', time: '02:14', found: 14 }, running: null,
  }],
  ['a run by the customer that found nothing new', {
    found: true, decisions: DECIDED, lastRun: { kind: 'manual', time: '10:42', found: 0 }, running: null,
  }],
  ['a run in progress after one that found 5', {
    found: true, decisions: DECIDED, lastRun: { kind: 'manual', time: '10:42', found: 5 }, running: 7,
  }],
])('keeps valid scheduled state as it is: %s', (_name, scheduled) => {
  const loaded = normalizeScheduled(JSON.parse(JSON.stringify(scheduled)), INITIAL)

  expect(loaded).toEqual(scheduled)
  expect(normalizeScheduled(JSON.parse(JSON.stringify(loaded)), INITIAL)).toEqual(scheduled)
})
