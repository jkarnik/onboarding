import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import {
  MISSED_PINGS_CHOICES, PING_ALWAYS_ON, PING_CHOICES, SNMP_CHOICES, intervalWords, isMissedPings,
  missedPingsWords, offlineAfterHint, overrideOf, profilePolling, setDefault, setOfflineAfter, setOverride,
} from './polling'

// The polling slice: the Ping and SNMP defaults of a setup and the overrides of single profiles. What
// a device then loads is in load.test.ts, and what the Profiles table says in profiles.test.ts.

const RUCKUS = 'ruckus-icx'
const POLY = 'poly-vvx'

test('both default to on, every 60 seconds', () => {
  const s = initialState()

  expect(s.polling).toEqual({
    defaults: { ping: { on: true, seconds: 60 }, snmp: { on: true, seconds: 60 } },
    overrides: {},
    offlineAfter: 3,
  })
  expect(profilePolling(s, RUCKUS)).toEqual({ ping: 60, snmp: 60 })
})

test('Ping is every 10, 30, 60, 120 or 300 seconds, SNMP every 30, 60, 120 or 300', () => {
  expect(PING_CHOICES).toEqual([10, 30, 60, 120, 300])
  expect(SNMP_CHOICES).toEqual([30, 60, 120, 300])
})

test('the offline count runs from 1 to 10, worded for one or more', () => {
  expect(MISSED_PINGS_CHOICES).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  expect([missedPingsWords(1), missedPingsWords(3)]).toEqual(['1 missed ping', '3 missed pings'])
})

test('only a whole number from 1 to 10 is an offline count', () => {
  expect(MISSED_PINGS_CHOICES.every(isMissedPings)).toBe(true)
  for (const bad of [0, 11, -1, 2.5, '4', null, undefined, NaN, [3]]) expect(isMissedPings(bad)).toBe(false)
})

test('the offline count changes to one of its choices, and to nothing else', () => {
  const s = initialState()
  expect(setOfflineAfter(s, 5).polling.offlineAfter).toBe(5)
  for (const n of [3, 0, 11, 2.5]) expect(setOfflineAfter(s, n)).toBe(s)
})

test('the hint gives the time the count adds up to at the Ping default', () => {
  expect(offlineAfterHint(initialState())).toBe('About 3 min with Ping every 1 min. One answered ping brings it back online.')
  const fast = setOfflineAfter(setDefault(initialState(), 'ping', { on: true, seconds: 10 }), 5)
  expect(offlineAfterHint(fast)).toBe('About 50 s with Ping every 10 s. One answered ping brings it back online.')
  const odd = setOfflineAfter(setDefault(initialState(), 'ping', { on: true, seconds: 10 }), 7)
  expect(offlineAfterHint(odd)).toBe('About 1 min 10 s with Ping every 10 s. One answered ping brings it back online.')
})

test('a default sets how every profile polls, and leaves the other kind alone', () => {
  const slower = setDefault(initialState(), 'snmp', { on: true, seconds: 120 })
  const both = setDefault(slower, 'ping', { on: true, seconds: 10 })

  expect(profilePolling(slower, RUCKUS)).toEqual({ ping: 60, snmp: 120 })
  expect(profilePolling(both, RUCKUS)).toEqual({ ping: 10, snmp: 120 })
  expect(profilePolling(both, POLY)).toEqual({ ping: 10, snmp: 120 })
  expect(both.polling.defaults).toEqual({ ping: { on: true, seconds: 10 }, snmp: { on: true, seconds: 120 } })
})

test("Ping can't be turned off, but its interval changes", () => {
  const s = setDefault(initialState(), 'ping', { on: false, seconds: 30 })
  expect(s.polling.defaults.ping).toEqual({ on: true, seconds: 30 })
  expect(setOverride(initialState(), RUCKUS, 'ping', 'off').polling.overrides[RUCKUS]?.ping).toBeUndefined()
})

test('SNMP can be off by default, which leaves every profile pinging only', () => {
  const pingOnly = setDefault(initialState(), 'snmp', { on: false, seconds: 60 })

  expect(profilePolling(pingOnly, RUCKUS)).toEqual({ ping: 60, snmp: null })
  expect(profilePolling(pingOnly, POLY)).toEqual({ ping: 60, snmp: null })
  // Ping stays on whatever is asked of it, and turning SNMP back on brings back the interval it had.
  expect(setDefault(pingOnly, 'ping', { on: false, seconds: 60 })).toBe(pingOnly)
  expect(setDefault(pingOnly, 'snmp', { on: true, seconds: 60 })).toEqual(initialState())
})

test("an override sets one profile's interval or turns one off", () => {
  const base = initialState()
  const faster = setOverride(base, RUCKUS, 'snmp', 30)
  const pingsOnly = setOverride(faster, POLY, 'snmp', 'off')

  expect(profilePolling(faster, RUCKUS)).toEqual({ ping: 60, snmp: 30 })
  expect(profilePolling(faster, POLY)).toEqual({ ping: 60, snmp: 60 })
  expect(profilePolling(pingsOnly, POLY)).toEqual({ ping: 60, snmp: null })
  expect(profilePolling(pingsOnly, RUCKUS)).toEqual({ ping: 60, snmp: 30 })
  expect(setOverride(base, RUCKUS, 'ping', 10).polling.overrides).toEqual({ [RUCKUS]: { ping: 10 } })
  expect(base.polling.overrides).toEqual({}) // the state it was given is not changed
  // Nothing else in the state is touched.
  expect(faster).toEqual({ ...base, polling: faster.polling })
  expect(faster.profiles).toBe(base.profiles)
})

test('setting an override back to Default removes it', () => {
  const set = setOverride(setOverride(initialState(), RUCKUS, 'snmp', 30), RUCKUS, 'ping', 10)
  expect(set.polling.overrides).toEqual({ [RUCKUS]: { ping: 10, snmp: 30 } })

  const one = setOverride(set, RUCKUS, 'snmp', 'default')
  expect(one.polling.overrides).toEqual({ [RUCKUS]: { ping: 10 } })
  expect(profilePolling(one, RUCKUS)).toEqual({ ping: 10, snmp: 60 })

  // An override with nothing left in it is dropped, not kept as an empty one.
  expect(setOverride(one, RUCKUS, 'ping', 'default').polling.overrides).toEqual({})
})

test("an override can't turn Ping off, and a profile with SNMP off still pings", () => {
  const s = setOverride(initialState(), POLY, 'snmp', 'off')

  expect(setOverride(s, POLY, 'ping', 'off')).toBe(s)
  expect(setOverride(s, RUCKUS, 'ping', 'off')).toBe(s)
  expect(profilePolling(s, POLY)).toEqual({ ping: 60, snmp: null })

  // The interval of Ping still changes for a profile that has SNMP off, and it goes with the default
  // again when the override is taken out.
  const faster = setOverride(s, POLY, 'ping', 10)
  expect(profilePolling(faster, POLY)).toEqual({ ping: 10, snmp: null })
  expect(setOverride(faster, POLY, 'ping', 'default').polling.overrides).toEqual({ [POLY]: { snmp: 'off' } })
})

test('gives back the same state when nothing changes or the change cannot be kept', () => {
  const base = initialState()
  const set = setOverride(base, RUCKUS, 'snmp', 120)

  expect(setDefault(base, 'ping', { on: true, seconds: 60 })).toBe(base)
  expect(setOverride(base, RUCKUS, 'snmp', 'default')).toBe(base)
  expect(setOverride(set, RUCKUS, 'snmp', 120)).toBe(set)
  expect(setOverride(set, RUCKUS, 'ping', 'default')).toBe(set)

  // An interval that is no choice for its kind (10 seconds is for Ping only), or no interval at all.
  expect(setOverride(base, RUCKUS, 'snmp', 10)).toBe(base)
  expect(setOverride(base, RUCKUS, 'ping', 45)).toBe(base)
  expect(setOverride(base, RUCKUS, 'snmp', Number.NaN)).toBe(base)
  expect(setDefault(base, 'snmp', { on: true, seconds: 10 })).toBe(base)
  expect(setDefault(base, 'snmp', { on: false, seconds: 45 })).toBe(base)
})

test('an id that is no profile polls at the defaults, whatever the name', () => {
  const base = initialState()

  for (const id of ['', 'no-such-profile', 'constructor', '__proto__', 'toString']) {
    expect(setOverride(base, id, 'snmp', 30)).toBe(base)
    expect(overrideOf(base, id)).toBeUndefined()
    expect(profilePolling(base, id)).toEqual({ ping: 60, snmp: 60 })
  }
})

test('an override equal to the default stays, so the profile stays put when the default moves', () => {
  const pinned = setOverride(initialState(), RUCKUS, 'snmp', 60)
  const moved = setDefault(pinned, 'snmp', { on: true, seconds: 300 })

  expect(pinned.polling.overrides).toEqual({ [RUCKUS]: { snmp: 60 } })
  expect(overrideOf(moved, RUCKUS)).toEqual({ snmp: 60 })
  expect(profilePolling(moved, RUCKUS)).toEqual({ ping: 60, snmp: 60 })
  expect(profilePolling(moved, POLY)).toEqual({ ping: 60, snmp: 300 })
})

test('an interval is worded in seconds up to 30 and in minutes from 60', () => {
  expect(PING_CHOICES.map(intervalWords)).toEqual(['10 s', '30 s', '1 min', '2 min', '5 min'])
  expect(SNMP_CHOICES.map(intervalWords)).toEqual(['30 s', '1 min', '2 min', '5 min'])
})

test('an interval that is not a whole number of minutes keeps its seconds', () => {
  expect([30, 60, 70, 90, 180].map(intervalWords)).toEqual(['30 s', '1 min', '1 min 10 s', '1 min 30 s', '3 min'])
})

test('the reason Ping stays on is one sentence', () => {
  expect(PING_ALWAYS_ON).toBe('Ping is always on, since it decides whether a device is online or offline.')
})
