import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { addCluster, setClusterTargets } from './clusterEdits'
import { carriedOver, clusterShares } from './clusterPlan'
import { startRoles } from './containers'
import { applyLiveMonitor, pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { moveToPingOnly } from './exclusions'
import { failMachine } from './failover'
import { fillSampleMonitor } from './monitor'
import { startSetup } from './setup'
import {
  NO_PING_HOSTNAMES, answersPing, deviceStatus, deviceStatusCounts, devicesPolledBy,
} from './deviceStatus'
import { buildInventory } from './inventory'
import { addEveryMachine, joinMachine } from './joining'
import { monitoredLoads } from './load'
import { collectorPlan, pingedMeanwhile } from './plan'
import { joinReplacement, startReplacement } from './recovery'
import { settleRoles } from './roles'
import { pingOnlyCount } from './sizing'
import {
  discovered, lastMachine, live, settle, startedFleet, startedWithoutFailover, withClustersLive,
  withPingOnly,
} from './testStates'
import { inTargets, ipToNumber, parseTargets } from './targets'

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

// A cluster added after go live (West, 10.64.0.0/22, saved the way the live save does): its devices that
// were monitored before are carried over, and the setup's machines keep polling them until the cluster's
// machine for their block connects (carriedOver). 868 of the fleet's devices sit in West. The fleets are
// built once and shared, as no test changes a state in place.
const westAdded = (s: NetworkAgentState): NetworkAgentState =>
  applyLiveMonitor(setClusterTargets(addCluster(s, 'West'), 'west', '10.64.0.0/22'))
const withWestMachine = (s: NetworkAgentState): NetworkAgentState =>
  settleRoles(joinMachine(s, { clusters: ['west'] }))

let started: NetworkAgentState | undefined
const startedOnce = (): NetworkAgentState => (started ??= startedFleet())
let bare: NetworkAgentState | undefined
const bareOnce = (): NetworkAgentState => (bare ??= startedWithoutFailover())
let pinging: NetworkAgentState | undefined
const pingingOnce = (): NetworkAgentState => (pinging ??= live())

// The ids the setup's SNMP polling machines poll, the machines of the role before a cluster's machine joins.
const polledBySetup = (s: NetworkAgentState): string[] =>
  s.fleet.roles.snmp.flatMap((name) => devicesPolledBy(s, name))

test("the setup's machines poll each device a new cluster carried over, once, until its machine joins", () => {
  const s = startedOnce(), added = westAdded(s)
  const carried = carriedOver(added)
  expect(carried).toHaveLength(868)
  const polled = polledBySetup(added), polledSet = new Set(polled)
  expect(polledSet.size).toBe(polled.length)
  expect(carried.every((id) => polledSet.has(id))).toBe(true)
  expect(polled).toHaveLength(collectorPlan(added).devices)
  expect(polled).toHaveLength(polledBySetup(s).length)
})

// The setup's SNMP polling machine that polls a carried device, the first of them: the one a test fails.
function carrierOf(s: NetworkAgentState): string {
  const carried = new Set(carriedOver(s))
  const holder = s.fleet.roles.snmp.find((name) => devicesPolledBy(s, name).some((id) => carried.has(id)))
  expect(holder).toBeDefined()
  return holder!
}

test("when the machine that polls the carried devices fails, a failover machine stands in for it", () => {
  const added = westAdded(startedOnce()), carried = new Set(carriedOver(added))
  const holder = carrierOf(added)
  const polled = devicesPolledBy(added, holder)
  const failed = failMachine(added, holder)
  const [takeover] = failed.recovery.takeovers
  expect(takeover.failed).toBe(holder)
  expect(devicesPolledBy(failed, takeover.by)).toEqual(polled)
  expect(polled.filter((id) => carried.has(id)).every((id) => deviceStatus(id, failed) === 'online')).toBe(true)
  expect(deviceStatusCounts(failed).unknown).toBe(0)
})

test("with no failover machine free, the carried devices of a failed machine are unknown, not online", () => {
  const added = westAdded(bareOnce()), carried = new Set(carriedOver(added))
  const holder = carrierOf(added)
  const polled = devicesPolledBy(added, holder)
  const failed = failMachine(added, holder)
  expect(failed.recovery.takeovers).toEqual([])
  const mine = polled.filter((id) => carried.has(id))
  expect(mine.length).toBeGreaterThan(0)
  expect(mine.every((id) => deviceStatus(id, added) === 'online')).toBe(true)
  expect(mine.every((id) => deviceStatus(id, failed) === 'unknown')).toBe(true)
  expect(devicesPolledBy(failed, holder)).toEqual(polled)
  expect(deviceStatusCounts(failed).unknown).toBe(polled.length)
})

test("once the cluster's machine joins, the devices move to it and none of the setup's machines polls them", () => {
  const added = westAdded(startedOnce()), carried = carriedOver(added)
  const before = new Set(polledBySetup(added))
  expect(carried.every((id) => before.has(id))).toBe(true)
  const joined = withWestMachine(added)
  const west = lastMachine(joined).name
  expect(carriedOver(joined)).toEqual([])
  expect([...devicesPolledBy(joined, west)].sort()).toEqual([...carried].sort())
  const setups = [...joined.fleet.roles.snmp.filter((name) => name !== west), ...joined.fleet.roles.ping]
  const left = new Set(setups.flatMap((name) => devicesPolledBy(joined, name)))
  expect(carried.some((id) => left.has(id))).toBe(false)
  expect(left.size + carried.length).toBe(deviceStatusCounts(joined).monitored)
})

test("carried devices that are only pinged are on the setup's Ping only machines", () => {
  const s = pingingOnce(), added = westAdded(s)
  const west = parseTargets('10.64.0.0/22').entries
  const responders = pingRespondersFound(s).filter(({ ip }) => inTargets(west, ipToNumber(ip)!))
  expect(responders).toHaveLength(32)
  const pinged = added.fleet.roles.ping.flatMap((name) => devicesPolledBy(added, name))
  const pingedSet = new Set(pinged)
  expect(pingedSet.size).toBe(pinged.length)
  expect(pinged).toHaveLength(pingOnlyCount(added))
  expect(responders.every(({ id }) => pingedSet.has(id))).toBe(true)
  // The 868 devices polled with SNMP are on the SNMP machines, and the 32 stop being the setup's once
  // the cluster's machine joins.
  const joined = withWestMachine(added)
  const left = new Set(joined.fleet.roles.ping.flatMap((name) => devicesPolledBy(joined, name)))
  expect(left.size).toBe(pingOnlyCount(joined))
  expect(responders.some(({ id }) => left.has(id))).toBe(false)
  expect(devicesPolledBy(joined, lastMachine(joined).name)).toHaveLength(868 + 32)
})

// Devices moved to ping only after go live (pingedMeanwhile, plan.ts): until a Ping only machine connects
// the SNMP machines that polled them keep pinging them, so they are in those machines' lists, and a
// machine's failure leaves them unknown. The fleets have no Ping only machine, so the 58 PDUs are moved
// here, after go live.
const pdusMoved = (s: NetworkAgentState): NetworkAgentState => {
  const moved = moveToPingOnly(s, withPingOnly(s, 58).review.pingOnly)
  expect(moved.golive.started).toBe(true)
  expect(moved.fleet.roles.ping).toEqual([])
  return moved
}

test("the SNMP machines that ping the 58 devices moved after go live have them in their lists, once", () => {
  const started = startedOnce(), moved = pdusMoved(started)
  const held = pingedMeanwhile(moved).map(({ device }) => device.id)
  expect(held).toHaveLength(58)
  const polled = polledBySetup(moved), polledSet = new Set(polled)
  expect(polledSet.size).toBe(polled.length)
  expect(held.every((id) => polledSet.has(id))).toBe(true)
  // The same machines poll the same devices as before, 9,870 in all, and all are monitored.
  expect(polled).toHaveLength(collectorPlan(started).devices)
  expect(polled).toHaveLength(deviceStatusCounts(moved).monitored)
  expect(deviceStatusCounts(moved)).toMatchObject({ unknown: 0, offline: 0 })
})

test("when the machine that pings them fails, with no failover machine free, they are unknown, not online", () => {
  const moved = pdusMoved(bareOnce()), held = new Set(pingedMeanwhile(moved).map(({ device }) => device.id))
  const holder = moved.fleet.roles.snmp.find((name) => devicesPolledBy(moved, name).some((id) => held.has(id)))
  expect(holder).toBeDefined()
  const polled = devicesPolledBy(moved, holder!)
  const mine = polled.filter((id) => held.has(id))
  expect(mine.length).toBeGreaterThan(0)
  expect(mine.every((id) => deviceStatus(id, moved) === 'online')).toBe(true)
  const failed = failMachine(moved, holder!)
  expect(failed.recovery.takeovers).toEqual([])
  expect(mine.every((id) => deviceStatus(id, failed) === 'unknown')).toBe(true)
  expect(deviceStatusCounts(failed).unknown).toBe(polled.length)
})

test("a failover machine that stands in for the machine pings them, and they stay online", () => {
  const moved = pdusMoved(startedOnce()), held = new Set(pingedMeanwhile(moved).map(({ device }) => device.id))
  const holder = moved.fleet.roles.snmp.find((name) => devicesPolledBy(moved, name).some((id) => held.has(id)))!
  const polled = devicesPolledBy(moved, holder)
  const failed = failMachine(moved, holder)
  const [takeover] = failed.recovery.takeovers
  expect(takeover.failed).toBe(holder)
  expect(devicesPolledBy(failed, takeover.by)).toEqual(polled)
  expect(polled.filter((id) => held.has(id)).every((id) => deviceStatus(id, failed) === 'online')).toBe(true)
  expect(deviceStatusCounts(failed).unknown).toBe(0)
})

test("once a Ping only machine takes the ping role, the 58 are its devices and none of the SNMP machines'", () => {
  const started = startedOnce(), moved = pdusMoved(started)
  const held = pingedMeanwhile(moved).map(({ device }) => device.id)
  const joined = joinMachine(moved), pinger = lastMachine(joined).name
  expect(joined.fleet.roles.ping).toEqual([pinger])
  expect(pingedMeanwhile(joined)).toEqual([])
  expect([...devicesPolledBy(joined, pinger)].sort()).toEqual([...held].sort())
  const left = new Set(polledBySetup(joined))
  expect(held.some((id) => left.has(id))).toBe(false)
  expect(left.size + held.length).toBe(deviceStatusCounts(joined).monitored)
})

// A cluster of several blocks with one of its machines in (Ruling E3, 09 phase review): Data center
// (10.10.0.0/20 and 10.10.16.0/21, 2,280 devices) is added after go live with 3 blocks of SNMP polling, and
// the machine for the first connects. It polls that block's 710 devices; the other 1,570 are carried
// over, still polled by the setup's machines; and every monitored device has one poller and is online.
const dataCenterAdded = (s: NetworkAgentState): NetworkAgentState =>
  applyLiveMonitor(setClusterTargets(addCluster(s, 'Data center'), 'data-center', '10.10.0.0/20\n10.10.16.0/21'))
const withDataCenterMachine = (s: NetworkAgentState): NetworkAgentState =>
  settleRoles(joinMachine(s, { clusters: ['data-center'] }))

// Every device the machines of the SNMP and Ping only roles poll, one entry for each time it is listed.
const polledByAll = (s: NetworkAgentState): string[] =>
  [...s.fleet.roles.snmp, ...s.fleet.roles.ping].flatMap((name) => devicesPolledBy(s, name))

// What holds with Data center's first machine in, by the machine that polls its block: that machine's
// devices are its block and none of them is carried, the carried 1,570 are on the setup's machines
// alone, and each of the 9,870 monitored devices is listed by one machine.
function expectBlockAndCarry(s: NetworkAgentState, block: string[], dataCenter: string): void {
  const carried = carriedOver(s), carriedSet = new Set(carried)
  expect(carried).toHaveLength(1570)
  expect(block).toHaveLength(710)
  expect(block.some((id) => carriedSet.has(id))).toBe(false)
  const range = parseTargets('10.10.0.0/20\n10.10.16.0/21').entries
  const addressOf = new Map(buildInventory().map(({ id, ip }) => [id, ip]))
  expect(block.every((id) => inTargets(range, ipToNumber(addressOf.get(id)!)!))).toBe(true)
  const setups = s.fleet.roles.snmp.filter((name) => name !== dataCenter)
  const held = new Set(setups.flatMap((name) => devicesPolledBy(s, name)))
  expect(carried.every((id) => held.has(id))).toBe(true)
  expect(block.some((id) => held.has(id))).toBe(false)
  const polled = polledByAll(s)
  expect(new Set(polled).size).toBe(polled.length)
  expect(polled).toHaveLength(deviceStatusCounts(s).monitored)
}

test("Data center added live with one of its 3 machines in: it polls its block, the setup's carry the other 1,570", () => {
  const added = dataCenterAdded(startedOnce())
  expect(carriedOver(added)).toHaveLength(2280)
  const s = withDataCenterMachine(added), machine = lastMachine(s).name
  expect(clusterShares(s)[machine]).toBe(710)
  expectBlockAndCarry(s, devicesPolledBy(s, machine), machine)
  expect(deviceStatusCounts(s)).toEqual({ monitored: 9870, online: 9870, offline: 0, unknown: 0 })
})

test("when that machine fails, a failover machine takes its block, and the same holds with every device online", () => {
  const s = withDataCenterMachine(dataCenterAdded(startedOnce())), machine = lastMachine(s).name
  const block = devicesPolledBy(s, machine)
  const failed = failMachine(s, machine)
  const [takeover] = failed.recovery.takeovers
  expect(takeover.failed).toBe(machine)
  expect(devicesPolledBy(failed, takeover.by)).toEqual(block)
  expectBlockAndCarry(failed, devicesPolledBy(failed, takeover.by), takeover.by)
  expect(deviceStatusCounts(failed)).toEqual({ monitored: 9870, online: 9870, offline: 0, unknown: 0 })
})
