import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { skipDiscovery, startDiscovery } from './discovery'
import { fillSampleMonitor } from './monitor'
import { startSetup } from './setup'
import { NO_PING_HOSTNAMES, answersPing } from './deviceStatus'
import { buildInventory } from './inventory'

beforeEach(() => localStorage.clear())

const done = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
const device = (hostname: string) => buildInventory().find((d) => d.hostname === hostname)!

test('the two data center firewalls are the devices that never answer ping', () => {
  expect(NO_PING_HOSTNAMES).toEqual(['TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2'])
  const s = done()
  expect(answersPing(device('TX-DAL-DC01-FW1'), s)).toBe(false)
  expect(answersPing(device('TX-DAL-DC01-FW2'), s)).toBe(false)
  expect(answersPing(device('TX-DAL-DC01-SW1'), s)).toBe(true)
})

test('a device the Demo has made offline or stopped from answering ping does not answer ping', () => {
  const s = done()
  const rtr = device('NY-NYC-HQ01-RTR1')
  const sw = device('TX-DAL-DC01-SW1')
  const events = { ...s.devices, offline: [rtr.id], pingBlocked: [sw.id] }
  const after = { ...s, devices: events }
  expect(answersPing(rtr, after)).toBe(false)
  expect(answersPing(sw, after)).toBe(false)
  expect(answersPing(device('TX-DAL-DC01-FW1'), after)).toBe(false)
  expect(answersPing(device('NY-NYC-HQ01-SW1'), after)).toBe(true)
})

test('a device that answers only ping is told apart by its address as its hostname', () => {
  expect(answersPing({ id: 'dev-10229', hostname: '10.10.2.199' }, done())).toBe(true)
})
