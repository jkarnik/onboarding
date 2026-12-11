import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { failMachine } from './failover'
import { fillSampleMonitor } from './monitor'
import { startSetup } from './setup'
import {
  NO_PING_HOSTNAMES, answersPing, deviceStatus, deviceStatusCounts, devicesPolledBy,
} from './deviceStatus'
import { buildInventory } from './inventory'
import { addEveryMachine } from './joining'
import { monitoredLoads } from './load'
import { joinReplacement, startReplacement } from './recovery'
import { discovered, live, settle, withClustersLive, withPingOnly } from './testStates'
import { ipToNumber } from './targets'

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

test('a device that stops answering ping is offline', () => {
  const s = live(), id = monitoredLoads(s)[0].device.id
  expect(deviceStatus(id, s)).toBe('online')
  expect(deviceStatus(id, { ...s, devices: { ...s.devices, offline: [id] } })).toBe('offline')
})

test('a device that blocks ping but answers SNMP is never offline', () => {
  const s = live(), fw = buildInventory().find((d) => d.hostname === 'TX-DAL-DC01-FW1')!
  expect(deviceStatus(fw.id, s)).toBe('online')
  const id = monitoredLoads(s)[1].device.id
  expect(deviceStatus(id, { ...s, devices: { ...s.devices, pingBlocked: [id] } })).toBe('online')
})

test('a device that blocks ping and stops answering SNMP too is offline', () => {
  const s = live(), id = monitoredLoads(s)[1].device.id
  const events = { ...s.devices, pingBlocked: [id], snmpStopped: [id] }
  expect(deviceStatus(id, { ...s, devices: events })).toBe('offline')
  // Stopping SNMP alone is a problem of its own: the device still answers ping, so it stays online.
  expect(deviceStatus(id, { ...s, devices: { ...s.devices, snmpStopped: [id] } })).toBe('online')
})

// A device whose credential the Demo has changed to one that answers none (credentialChanged 'none')
// is not polled any more (answeredTo is null), so it has no SNMP answer to keep it online: it reads
// offline once it blocks ping too, as one in snmpStopped does.
test('a device that blocks ping and answers no credential is offline, as one that stopped SNMP is', () => {
  const s = live(), id = monitoredLoads(s)[1].device.id
  const none = { ...s.devices, pingBlocked: [id], credentialChanged: { [id]: 'none' as const } }
  expect(deviceStatus(id, { ...s, devices: none })).toBe('offline')
  // Answering no credential alone is a problem of its own: the device still answers ping.
  const alone = { ...s.devices, credentialChanged: { [id]: 'none' as const } }
  expect(deviceStatus(id, { ...s, devices: alone })).toBe('online')
  // A credential switched to another that works still answers, so the device stays online.
  const switched = { ...s.devices, pingBlocked: [id], credentialChanged: { [id]: 'switched' as const } }
  expect(deviceStatus(id, { ...s, devices: switched })).toBe('online')
})

test('a device that is only pinged has no SNMP answer to keep it online', () => {
  const s = live(), [responder] = pingRespondersFound(s)
  expect(deviceStatus(responder.id, s)).toBe('online')
  expect(deviceStatus(responder.id, { ...s, devices: { ...s.devices, pingBlocked: [responder.id] } }))
    .toBe('offline')
})

// The state without a failover machine with some of the first SNMP polling machine's devices offline,
// one of the second's offline too, and the first machine failed.
function failedFirst() {
  const s = live({ failover: false })
  const [name, other] = s.fleet.roles.snmp
  const polled = devicesPolledBy(s, name)
  const down = polled.slice(0, 3), elsewhere = devicesPolledBy(s, other)[0]
  const hit = { ...s, devices: { ...s.devices, offline: [...down, elsewhere] } }
  return { s, hit, name, polled, down, elsewhere, failed: failMachine(hit, name) }
}

test('a failed machine\'s devices are unknown, never offline, until its work is taken over', () => {
  const { hit, name, polled, down, failed } = failedFirst()
  expect(polled.length).toBeGreaterThan(0)
  expect(down.every((id) => deviceStatus(id, hit) === 'offline')).toBe(true)
  expect(polled.every((id) => deviceStatus(id, failed) === 'unknown')).toBe(true)
  expect(devicesPolledBy(failed, name)).toEqual(polled)
  // The three it had offline are unknown now: only the other machine's one device is offline.
  expect(deviceStatusCounts(failed).offline).toBe(1)
})

test('with a failover machine, a failed machine\'s devices are online at once', () => {
  const s = live(), name = s.fleet.roles.snmp[0], polled = devicesPolledBy(s, name)
  expect(polled.length).toBeGreaterThan(0)
  const failed = failMachine(s, name)
  const [takeover] = failed.recovery.takeovers
  expect(takeover.failed).toBe(name)
  expect(devicesPolledBy(failed, takeover.by)).toEqual(polled)
  expect(polled.every((id) => deviceStatus(id, failed) === 'online')).toBe(true)
  expect(deviceStatusCounts(failed).unknown).toBe(0)
})

test('without a failover machine, they are online again once the replacement joins', () => {
  const { failed, name, polled, down } = failedFirst()
  const back = joinReplacement(startReplacement(failed, name))
  expect(back.recovery.failed).toEqual([])
  expect(devicesPolledBy(back, name)).toEqual(polled)
  expect(deviceStatusCounts(back).unknown).toBe(0)
  const rest = polled.filter((id) => !down.includes(id))
  expect(rest.every((id) => deviceStatus(id, back) === 'online')).toBe(true)
  // The three that were offline before the failure are offline again, as they never stopped being.
  expect(down.every((id) => deviceStatus(id, back) === 'offline')).toBe(true)
})

test('the counts add up, with some devices of each kind', () => {
  const { failed, polled } = failedFirst()
  const c = deviceStatusCounts(failed)
  expect(c.monitored).toBe(10412)
  expect(c.unknown).toBe(polled.length)
  expect(c.offline).toBe(1)
  expect(c.online).toBe(c.monitored - c.unknown - c.offline)
  expect(c.online + c.offline + c.unknown).toBe(c.monitored)
})

test('live() monitors 10,412 devices, 542 of them only pinged, on one Ping only machine', () => {
  const s = live()
  expect(deviceStatusCounts(s)).toEqual({ monitored: 10412, online: 10412, offline: 0, unknown: 0 })
  expect(s.fleet.roles.ping).toHaveLength(1)
  expect(s.fleet.roles.failover).toHaveLength(1)
  expect(s.golive.started).toBe(true)
  expect(s.monitor.traps).toBe(false)
})

test('live() can leave out the failover machine or turn traps on', () => {
  const bare = live({ failover: false }), trapped = live({ traps: true })
  expect(bare.machines).toHaveLength(23)
  expect(bare.fleet.roles.failover).toEqual([])
  expect(bare.golive.started).toBe(true)
  expect(trapped.monitor.traps).toBe(true)
  expect(trapped.machines).toHaveLength(24)
})

test('each monitored device is polled by one machine, and flow, syslog and failover poll none', () => {
  const s = live(), { snmp, ping, flow, syslog, failover } = s.fleet.roles
  const all = [...snmp, ...ping].flatMap((name) => devicesPolledBy(s, name))
  expect(new Set(all).size).toBe(all.length)
  expect(all).toHaveLength(deviceStatusCounts(s).monitored)
  expect(devicesPolledBy(s, ping[0])).toHaveLength(542)
  for (const name of [flow[0], syslog[0], failover[0], 'no-such-machine']) {
    expect(devicesPolledBy(s, name)).toEqual([])
  }
})

test('Ping only machines take the devices that are only pinged in address order, the first the most', () => {
  const s = settle(startRoles(settle(addEveryMachine(withPingOnly(discovered(), 9500)))))
  const [first, second] = s.fleet.roles.ping.map((name) => devicesPolledBy(s, name))
  expect(s.fleet.roles.ping).toHaveLength(2)
  expect([first.length, second.length]).toEqual([4750, 4750])
  const ips = new Map(monitoredLoads(s).map(({ device }) => [device.id, ipToNumber(device.ip)!]))
  const addresses = [...first, ...second].map((id) => ips.get(id)!)
  expect(addresses).toEqual([...addresses].sort((a, b) => a - b))
  expect(new Set([...first, ...second]).size).toBe(9500)
})

test('a cluster\'s machine polls the devices in its ranges, and the setup\'s machines the rest', () => {
  const s = settle(addEveryMachine(withClustersLive()))
  const [west, north] = s.machines.filter(({ clusters }) => clusters.length > 0)
  expect([west.clusters, north.clusters]).toEqual([['west'], ['north']])
  const inWest = devicesPolledBy(s, west.name), inNorth = devicesPolledBy(s, north.name)
  expect(inWest).toHaveLength(868)
  expect(inNorth).toHaveLength(852)
  const polled = [...s.fleet.roles.snmp, ...s.fleet.roles.ping].flatMap((n) => devicesPolledBy(s, n))
  expect(new Set(polled).size).toBe(polled.length)
  expect(polled).toHaveLength(deviceStatusCounts(s).monitored)
  // The failover machine that takes West's place polls West's devices, so they stay online.
  const failed = failMachine(s, west.name)
  expect(devicesPolledBy(failed, failed.recovery.takeovers[0].by)).toEqual(inWest)
  expect(inWest.every((id) => deviceStatus(id, failed) === 'online')).toBe(true)
})
