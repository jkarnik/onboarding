import { expect, test } from 'vitest'
import type { PollingState } from '../types'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'
import { normalizePolling } from './normalizePolling'

// The polling part of a save: the Ping and SNMP defaults and the overrides of single profiles. Round 1
// had neither. It kept an interval for a profile in `profiles.polling`, which loads as an SNMP
// override, and the third argument is where that is read from. The rest of a save is covered where the
// store loads a whole one (networkAgentStore.test.ts).

const initial = (): PollingState => initialState().polling

test('a round-1 interval loads as an SNMP override', () => {
  const profiles = { customized: {}, polling: { 'ruckus-icx': 120, 'northlink-lte-200': 300 } }

  expect(normalizePolling(undefined, initial(), profiles)).toEqual({
    defaults: initial().defaults,
    overrides: { 'ruckus-icx': { snmp: 120 }, 'northlink-lte-200': { snmp: 300 } },
    offlineAfter: 3,
  })
})

test('drops a round-1 interval that is no choice or is not under a profile, and one that is not a list', () => {
  const profiles = { polling: { 'ruckus-icx': 120, 'cisco-asa': 45, banana: 120, 'poly-vvx': '300' } }

  expect(normalizePolling(undefined, initial(), profiles).overrides).toEqual({ 'ruckus-icx': { snmp: 120 } })
  for (const bad of [undefined, null, 'x', [], { polling: 'x' }, { polling: [120] }]) {
    expect(normalizePolling(undefined, initial(), bad)).toEqual(initial())
  }
})

// Round 1 never kept 60 s: a profile with no interval polled at it, and setting it took the interval
// out, so its own load dropped one. A 60 in a round-1 save is the default, then, and not an override
// that would keep the profile at 60 s when the default moves.
test('a round-1 interval of 60 s loads as the default, as round 1 loaded it', () => {
  const profiles = { polling: { 'ruckus-icx': 60, 'cisco-asa': 120 } }

  expect(normalizePolling(undefined, initial(), profiles).overrides).toEqual({ 'cisco-asa': { snmp: 120 } })
})

test('an override saved in this version wins over a round-1 interval for the same profile', () => {
  const saved = { overrides: { 'ruckus-icx': { snmp: 30 } } }
  const profiles = { polling: { 'ruckus-icx': 120, 'cisco-asa': 300 } }

  expect(normalizePolling(saved, initial(), profiles).overrides).toEqual({
    'ruckus-icx': { snmp: 30 }, 'cisco-asa': { snmp: 300 },
  })
})

test('repairs intervals not in the choices', () => {
  const saved = {
    defaults: { ping: { on: true, seconds: 45 }, snmp: { on: false, seconds: 10 } },
    overrides: {
      'ruckus-icx': { ping: 5, snmp: 30 },
      'cisco-asa': { ping: 10, snmp: 10 },
      'poly-vvx': { snmp: 'off' },
      'northlink-lte-200': { ping: 'off', snmp: 'default' },
    },
  }

  expect(normalizePolling(saved, initial(), undefined)).toEqual({
    defaults: { ping: { on: true, seconds: 60 }, snmp: { on: false, seconds: 60 } },
    overrides: {
      'ruckus-icx': { snmp: 30 },
      'cisco-asa': { ping: 10 },
      'poly-vvx': { snmp: 'off' },
    },
    offlineAfter: 3,
  })
})

const BAD_INTERVALS: Array<[string, unknown]> = [
  ['an interval that is not a choice', 45],
  ['an interval of 0', 0],
  ['a fraction', 30.5],
  ['an interval written as text', '120'],
  ['null', null],
  ['true', true],
  ['a list', [120]],
  ['an object', { seconds: 120 }],
]

test.each(BAD_INTERVALS)('drops a saved interval that is %s and keeps the one beside it', (_what, bad) => {
  const saved = { overrides: { 'cisco-asa': { ping: bad, snmp: 120 }, 'ruckus-icx': { ping: 30, snmp: bad } } }

  expect(normalizePolling(saved, initial(), undefined).overrides).toEqual({
    'cisco-asa': { snmp: 120 }, 'ruckus-icx': { ping: 30 },
  })
})

test('keeps an override only under the id of a profile', () => {
  // Parsed from text, because an object literal would take "__proto__" for its parent.
  const saved = JSON.parse(
    '{"overrides":{"__proto__":{"snmp":30},"banana":{"snmp":30},"constructor":{"snmp":30},' +
      '"cisco-asa":{"snmp":30},"ruckus-icx":{"snmp":120}}}',
  )
  const { overrides } = normalizePolling(saved, initial(), undefined)

  expect(Object.keys(overrides)).toEqual(['cisco-asa', 'ruckus-icx'])
  expect(Object.getPrototypeOf(overrides)).toBe(Object.prototype)
})

test('drops an override with nothing left in it', () => {
  const saved = { overrides: { 'cisco-asa': {}, 'ruckus-icx': { other: 1 }, 'poly-vvx': 'x', 'juniper-mx': null } }

  expect(normalizePolling(saved, initial(), undefined).overrides).toEqual({})
})

test.each(['[]', 'null', '"x"', '5', '{}'])('loads the defaults and no overrides for polling saved as %s', (json) => {
  expect(normalizePolling(JSON.parse(json), initial(), undefined)).toEqual(initial())
})

test('repairs the defaults and the overrides on their own', () => {
  const overrides = { 'ruckus-icx': { snmp: 120 } }
  const snmp = { on: false, seconds: 120 }

  expect(normalizePolling({ defaults: 'x', overrides }, initial(), undefined)).toEqual({
    defaults: initial().defaults, overrides, offlineAfter: 3,
  })
  expect(normalizePolling({ defaults: { snmp }, overrides: 'x' }, initial(), undefined)).toEqual({
    defaults: { ping: { on: true, seconds: 60 }, snmp }, overrides: {}, offlineAfter: 3,
  })
})

test('repairs a setting a field at a time', () => {
  const saved = { defaults: { ping: { on: 'yes', seconds: 120 }, snmp: { seconds: 300 } } }

  expect(normalizePolling(saved, initial(), undefined).defaults).toEqual({
    ping: { on: true, seconds: 120 }, snmp: { on: true, seconds: 300 },
  })
})

test('keeps Ping on when a save has both defaults off', () => {
  const saved = { defaults: { ping: { on: false, seconds: 30 }, snmp: { on: false, seconds: 120 } } }

  expect(normalizePolling(saved, initial(), undefined).defaults).toEqual({
    ping: { on: true, seconds: 30 }, snmp: { on: false, seconds: 120 },
  })
})

test('a save with Ping off loads with Ping on, keeping everything else', () => {
  const polling = { defaults: { ping: { on: false, seconds: 10 }, snmp: { on: true, seconds: 120 } },
    overrides: { 'ruckus-icx': { ping: 'off', snmp: 30 }, 'poly-vvx': { snmp: 'off' } } }
  const s = normalizeNetworkAgent({ polling }, initialState())
  expect(s.polling.defaults.ping).toEqual({ on: true, seconds: 10 })
  expect(s.polling.defaults.snmp).toEqual({ on: true, seconds: 120 })
  expect(s.polling.overrides).toEqual({ 'ruckus-icx': { snmp: 30 }, 'poly-vvx': { snmp: 'off' } })
})

test('a profile that only had Ping off loads with no override', () => {
  const saved = { overrides: { 'ruckus-icx': { ping: 'off' }, 'poly-vvx': { ping: 'off', snmp: 'off' } } }

  expect(normalizePolling(saved, initial(), undefined).overrides).toEqual({ 'poly-vvx': { snmp: 'off' } })
})

test('a polling that is valid already comes back as it is', () => {
  const valid: PollingState = {
    defaults: { ping: { on: true, seconds: 10 }, snmp: { on: true, seconds: 120 } },
    overrides: { 'ruckus-icx': { ping: 30, snmp: 30 }, 'poly-vvx': { snmp: 'off' } },
    offlineAfter: 6,
  }
  const once = normalizePolling(valid, initial(), undefined)

  expect(once).toEqual(valid)
  expect(normalizePolling(JSON.parse(JSON.stringify(once)), initial(), undefined)).toEqual(valid)
})

// How many missed pings in a row make a device offline: one number for the whole setup, 1 to 10, and
// 3 for a new setup and for a save from before the number was kept.
test('a new setup marks a device offline after 3 missed pings', () => {
  expect(initialState().polling.offlineAfter).toBe(3)
})

test.each([[1, 1], [5, 5], [10, 10], [0, 3], [11, 3], [2.5, 3], ['4', 3], [undefined, 3]])(
  'a saved offline count of %s loads as %s', (saved, loaded) => {
    const polling = { ...initialState().polling, offlineAfter: saved }

    expect(normalizeNetworkAgent({ polling }, initialState()).polling.offlineAfter).toBe(loaded)
  })

test('the offline count is repaired apart from the rest of the polling', () => {
  const saved = { defaults: { snmp: { on: false, seconds: 120 } }, overrides: { 'ruckus-icx': { snmp: 120 } } }

  expect(normalizePolling({ ...saved, offlineAfter: 7 }, initial(), undefined)).toEqual({
    defaults: { ping: { on: true, seconds: 60 }, snmp: { on: false, seconds: 120 } },
    overrides: { 'ruckus-icx': { snmp: 120 } },
    offlineAfter: 7,
  })
  expect(normalizePolling({ ...saved, offlineAfter: 99 }, initial(), undefined).offlineAfter).toBe(3)
})
