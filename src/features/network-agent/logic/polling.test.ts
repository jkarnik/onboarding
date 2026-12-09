import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import {
  BOTH_OFF, MISSED_PINGS_CHOICES, PING_CHOICES, SNMP_CHOICES, intervalWords, isMissedPings, missedPingsWords,
  overrideOf, pollingProblem, profilePolling, setDefault, setOverride,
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

test('a default sets how every profile polls, and leaves the other kind alone', () => {
  const slower = setDefault(initialState(), 'snmp', { on: true, seconds: 120 })
  const both = setDefault(slower, 'ping', { on: true, seconds: 10 })

  expect(profilePolling(slower, RUCKUS)).toEqual({ ping: 60, snmp: 120 })
  expect(profilePolling(both, RUCKUS)).toEqual({ ping: 10, snmp: 120 })
  expect(profilePolling(both, POLY)).toEqual({ ping: 10, snmp: 120 })
  expect(both.polling.defaults).toEqual({ ping: { on: true, seconds: 10 }, snmp: { on: true, seconds: 120 } })
})

test("the last one on can't be turned off", () => {
  const pingOnly = setDefault(initialState(), 'snmp', { on: false, seconds: 60 })

  expect(profilePolling(pingOnly, RUCKUS)).toEqual({ ping: 60, snmp: null })
  expect(setDefault(pingOnly, 'ping', { on: false, seconds: 60 })).toBe(pingOnly)

  // With SNMP back on, Ping can go, and then SNMP is the last one.
  const snmpOnly = setDefault(setDefault(pingOnly, 'snmp', { on: true, seconds: 60 }), 'ping', {
    on: false, seconds: 60,
  })
  expect(profilePolling(snmpOnly, RUCKUS)).toEqual({ ping: null, snmp: 60 })
  expect(setDefault(snmpOnly, 'snmp', { on: false, seconds: 60 })).toBe(snmpOnly)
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

test('a profile left with both off by the defaults still pings', () => {
  // Poly's SNMP is off by its own override. Then the default Ping goes off, which the defaults allow
  // because the default SNMP is on. Poly is not left unmonitored: it pings, at the default Ping
  // interval, which the default keeps while it is off.
  const s = setDefault(setOverride(initialState(), POLY, 'snmp', 'off'), 'ping', { on: false, seconds: 30 })

  expect(profilePolling(s, POLY)).toEqual({ ping: 30, snmp: null })
  expect(profilePolling(s, RUCKUS)).toEqual({ ping: null, snmp: 60 })
})

test("an override can't leave a profile with both off", () => {
  const s = setOverride(initialState(), POLY, 'snmp', 'off')

  expect(setOverride(s, POLY, 'ping', 'off')).toBe(s)
  expect(pollingProblem(s, POLY, 'ping', 'off')).toBe('Keep Ping or SNMP on.')
  expect(pollingProblem(s, POLY, 'ping', 30)).toBeNull()
  expect(pollingProblem(s, RUCKUS, 'ping', 'off')).toBeNull()
  expect(setOverride(s, RUCKUS, 'ping', 'off').polling.overrides).toEqual({
    [POLY]: { snmp: 'off' }, [RUCKUS]: { ping: 'off' },
  })
})

test('going back to a default that is off counts too', () => {
  // Poly pings by its own override and has SNMP off, and then the default Ping goes off.
  const poly = setOverride(setOverride(initialState(), POLY, 'ping', 30), POLY, 'snmp', 'off')
  const defaultOff = setDefault(poly, 'ping', { on: false, seconds: 60 })

  expect(setOverride(defaultOff, POLY, 'ping', 'default')).toBe(defaultOff)
  expect(pollingProblem(defaultOff, POLY, 'ping', 'default')).toBe('Keep Ping or SNMP on.')
  expect(pollingProblem(defaultOff, POLY, 'snmp', 'default')).toBeNull()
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

test('the reason a profile would be left with both off is one sentence', () => {
  const s = setOverride(initialState(), POLY, 'snmp', 'off')

  expect(BOTH_OFF).toBe('Keep Ping or SNMP on.')
  expect(pollingProblem(s, POLY, 'ping', 'off')).toBe(BOTH_OFF)
})

test('there is no reason to give for an id that is no profile, or a value that is no choice', () => {
  // Poly has SNMP off, so turning its Ping off would leave it with both off: that is the one reason.
  const s = setOverride(initialState(), POLY, 'snmp', 'off')
  expect(pollingProblem(s, POLY, 'ping', 'off')).toBe(BOTH_OFF)

  // The same asked of something that is no profile's id has no reason, whatever the name. It is asked
  // with the other kind's default off, so that Off for the kind asked would leave a profile with both
  // off: Poly gets the sentence, and an id that is no profile's gets null only because it is none. With
  // both defaults on, null comes back for any id at all, and the guard would go untested.
  const noSnmp = setDefault(initialState(), 'snmp', { on: false, seconds: 60 })
  const noPing = setDefault(initialState(), 'ping', { on: false, seconds: 60 })
  expect(pollingProblem(noSnmp, POLY, 'ping', 'off')).toBe(BOTH_OFF)
  expect(pollingProblem(noPing, POLY, 'snmp', 'off')).toBe(BOTH_OFF)
  for (const id of ['', 'no-such-profile', 'constructor', '__proto__', 'toString']) {
    expect(pollingProblem(noSnmp, id, 'ping', 'off')).toBeNull()
    expect(pollingProblem(noPing, id, 'snmp', 'off')).toBeNull()
  }

  // And so is a value that setOverride would pass over for a reason of its own: a number that is no
  // interval of the kind (10 seconds is for Ping only), or none at all.
  expect(pollingProblem(s, POLY, 'ping', 45)).toBeNull()
  expect(pollingProblem(s, POLY, 'snmp', 10)).toBeNull()
  expect(pollingProblem(s, POLY, 'ping', Number.NaN)).toBeNull()
})
