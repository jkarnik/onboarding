import { beforeEach, expect, test } from 'vitest'
import type { DeviceEventsState } from '../types'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'

// The repairs of the devices slice: what the Demo has made happen to devices. The rest of a save is
// covered where the store loads a whole save (networkAgentStore.test.ts).

beforeEach(() => localStorage.clear())

const NONE: DeviceEventsState = {
  offline: [], snmpStopped: [], pingBlocked: [], credentialChanged: {}, refuseFailover: [],
  traps: { today: 0, unknownSenders: [] },
}

test('a new setup has no traps answer, no ping-only devices and no device events', () => {
  const s = initialState()
  expect([s.monitor.traps, s.review.pingOnly, s.devices]).toEqual([false, [], NONE])
})

test("saved device events are kept, and what can't be read is dropped", () => {
  const devices = {
    offline: ['dev-1', 'dev-1', 7], snmpStopped: ['dev-2'], pingBlocked: [], refuseFailover: ['dev-3'],
    credentialChanged: { 'dev-4': 'switched', 'dev-5': 'none', 'dev-6': 'maybe' },
    traps: { today: 1204, unknownSenders: ['10.64.3.77', 'not-an-ip'] },
  }
  expect(normalizeNetworkAgent({ devices }, initialState()).devices).toEqual({
    offline: ['dev-1'], snmpStopped: ['dev-2'], pingBlocked: [], refuseFailover: ['dev-3'],
    credentialChanged: { 'dev-4': 'switched', 'dev-5': 'none' },
    traps: { today: 1204, unknownSenders: ['10.64.3.77'] },
  })
})

test("a trap count that isn't a whole number from 0 up loads as 0", () => {
  expect(
    normalizeNetworkAgent({ devices: { traps: { today: -3 } } }, initialState()).devices.traps.today,
  ).toBe(0)
})

test('device events that are already valid come back as they are', () => {
  const devices: DeviceEventsState = {
    offline: ['dev-9', 'dev-1'], snmpStopped: ['dev-2'], pingBlocked: ['dev-10229'],
    credentialChanged: { 'dev-4': 'switched', 'dev-5': 'none' }, refuseFailover: ['dev-3'],
    traps: { today: 1204, unknownSenders: ['10.64.3.77', '10.64.3.78'] },
  }
  const saved: unknown = JSON.parse(JSON.stringify({ devices }))
  if (typeof saved !== 'object' || saved === null) throw new Error('not an object')
  const loaded = normalizeNetworkAgent(saved as Record<string, unknown>, initialState())
  expect(loaded.devices).toEqual(devices)
})
