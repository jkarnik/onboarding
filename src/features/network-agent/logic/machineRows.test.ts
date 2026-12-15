import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { skipDiscovery, startDiscovery } from './discovery'
import { failMachine, putInOtherNetwork } from './failover'
import { addEveryMachine, joinMachine } from './joining'
import { PAUSED_FOR_UPGRADE, fleetMachineRows, pollFigures, rateText } from './machineRows'
import type { FleetMachineRow } from './machineRows'
import { setNeverScanText } from './monitor'
import { clusterMachines } from './places'
import {
  clusterCapacityAlerts, growSmallClusters, raiseFlowVolume, roleCapacityAlerts, takesOne,
} from './roleCapacity'
import {
  dcFlow, dcLive, discovered, named, nameOf, sampleReady, savedAs, settle, smallClusters, startedFleet,
  startedPingingFleet, startedWithoutFailover, withPingOnly, withStatus,
} from './testStates'
import { UPGRADE_TICKS, advanceUpgrade, offerUpgrade, upgradeAll } from './upgrade'

beforeEach(() => localStorage.clear())

// The rows of the Overview's table of machines (step 7), on the presenter's whole fleet, started:
// 23 machines, -01 to -12 polling SNMP (9,870 devices), -13 to -20 taking flow (12,000 records a
// second), -21 and -22 syslog (3,000 messages a second) and -23 the failover machine
// (startedFleet). Each machine's one container takes a share of its role's work, and the load is
// that share over what one core takes.

const [ONE, TWO, TEN, THIRTEEN, TWENTY_ONE, FAILOVER] = [1, 2, 10, 13, 21, 23].map(nameOf)

// The started fleet, built on first use and shared: building it ticks through discovery and 22
// joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// The rows of a state by the machine's name, for the tests that look at some machines.
function byName(s: NetworkAgentState): Record<string, FleetMachineRow> {
  return Object.fromEntries(fleetMachineRows(s).map((row) => [row.name, row]))
}

// `count` ticks of the upgrade alone (advanceUpgrade), so the containers stay as they are and no
// free failover machine takes work in between.
function tickUpgrade(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceUpgrade(now)
  return now
}

// The names of the machines whose rows show devices that don't answer their polls.
const timingOut = (s: NetworkAgentState): string[] =>
  fleetMachineRows(s)
    .filter(({ timeouts }) => timeouts !== null && timeouts > 0)
    .map(({ name }) => name)

// The figures of a row that has none: a machine that has stopped responding reports nothing.
const NO_FIGURES = {
  load: null, cpu: null, memory: null, disk: null, networkIn: null, networkOut: null,
  successRate: null, timeouts: null, responseMs: null,
}

test('rows in join order', () => {
  const rows = fleetMachineRows(up())
  expect(rows.map(({ name }) => name)).toEqual(named(1, 23))
  // Each flow and syslog machine holds its slot's address, and -01 the setup's trap address.
  expect(rows.map(({ role }) => role)).toEqual([
    'SNMP polling · holds 10.20.0.23 UDP 162',
    ...Array(11).fill('SNMP polling'),
    ...Array.from({ length: 8 }, (_, i) => `Flow · holds 10.20.0.${31 + i} UDP 9995`),
    'Syslog · holds 10.20.0.41 UDP 514', 'Syslog · holds 10.20.0.42 UDP 514',
    'Failover',
  ])
  // Every machine responds, on the version it came with.
  expect(rows.map(({ status }) => status)).toEqual(Array(23).fill('Online'))
  expect(rows.map(({ version }) => version)).toEqual(Array(23).fill('2.4.0'))
  expect(rows.map(({ paused }) => paused)).toEqual(Array(23).fill(false))
  // An SNMP machine's share is its devices and the ranges they sit in, in address order; the loads
  // are the devices over the 1,030 one core takes.
  const snmp = rows.slice(0, 12)
  expect(snmp[0]).toMatchObject({ share: '710 devices · 10.10.0.0/21', load: 69 })
  expect(snmp[3]).toMatchObject({ share: '872 devices · 10.10.24.0/22, 10.64.60.0/24', load: 85 })
})

test('each flow and syslog machine holds its own address', () => {
  const rows = byName(up())
  // -13 holds flow slot 0's address and takes 1,500 of the 2,000 records a second one core takes. A
  // machine at 100% would read 80% CPU and 90% memory, so this one reads three quarters of those;
  // its network in is 0.1 kB/s for each record a second, and out is 15% of in, 23 kB/s: a rate under
  // 0.1 MB/s is written in kB/s, so a machine that sends flow on does not read as sending none.
  expect(rows[THIRTEEN]).toEqual({
    name: THIRTEEN, role: 'Flow · holds 10.20.0.31 UDP 9995',
    clusters: [], status: 'Online', version: '2.4.0',
    share: '1,500 records a second', paused: false, load: 75,
    cpu: 60, memory: 68, disk: 20, networkIn: '0.2 MB/s', networkOut: '23 kB/s',
    successRate: null, timeouts: null, responseMs: null,
  })
  // The next flow machine takes the same share and holds the next address.
  expect(rows[nameOf(14)]).toMatchObject({
    role: 'Flow · holds 10.20.0.32 UDP 9995', share: '1,500 records a second', load: 75,
  })
  // The syslog machines hold syslog's addresses, and each takes 1,500 messages a second.
  expect(rows[TWENTY_ONE]).toMatchObject({
    role: 'Syslog · holds 10.20.0.41 UDP 514', share: '1,500 messages a second', load: 75,
    cpu: 60, memory: 68, networkIn: '0.5 MB/s', networkOut: '68 kB/s',
  })
  expect(rows[nameOf(22)]).toMatchObject({
    role: 'Syslog · holds 10.20.0.42 UDP 514', share: '1,500 messages a second', load: 75,
  })
})

test('a rate under 0.1 MB/s is written in kB/s, and 0.1 MB/s and up in MB/s', () => {
  expect(rateText(0)).toBe('0 kB/s')
  expect(rateText(25.005)).toBe('25 kB/s')
  expect(rateText(99.4)).toBe('99 kB/s')
  // A rate that rounds to 100 kB/s reads as 0.1 MB/s, as 100 does.
  expect(rateText(99.6)).toBe('0.1 MB/s')
  expect(rateText(100)).toBe('0.1 MB/s')
  expect(rateText(2300)).toBe('2.3 MB/s')
})

test('the failover row', () => {
  // Nothing is asked of the failover machine until another fails, so its share is none, it has no
  // load to be full, and its host is idle: only the system and the agent are on it.
  expect(byName(up())[FAILOVER]).toEqual({
    name: FAILOVER, role: 'Failover', clusters: [], status: 'Online', version: '2.4.0',
    share: 'none; stands in for any machine', paused: false, load: null,
    cpu: 0, memory: 0, disk: 18, networkIn: '0 kB/s', networkOut: '0 kB/s',
    successRate: null, timeouts: null, responseMs: null,
  })
})

test('an SNMP row has poll figures, a data row has none', () => {
  const rows = byName(up())
  // -01 answers every poll in 18 ms. Its host: 710 devices are 69% of a core, so 55% CPU and 62%
  // memory, with 0.8 kB/s of network in for each device.
  expect(rows[ONE]).toEqual({
    name: ONE, role: 'SNMP polling · holds 10.20.0.23 UDP 162', clusters: [], status: 'Online', version: '2.4.0',
    share: '710 devices · 10.10.0.0/21', paused: false, load: 69,
    cpu: 55, memory: 62, disk: 20, networkIn: '0.6 MB/s', networkOut: '85 kB/s',
    successRate: '100.0%', timeouts: 0, responseMs: 18,
  })
  // Only the machines that poll have them: the flow, syslog and failover machines have none.
  const withPolls = fleetMachineRows(up()).filter(({ successRate }) => successRate !== null)
  expect(withPolls.map(({ name }) => name)).toEqual(named(1, 12))
  for (const row of fleetMachineRows(up()).slice(12)) {
    expect(row).toMatchObject({ successRate: null, timeouts: null, responseMs: null })
  }
})

test("the store that doesn't answer shows on the machine that polls it", () => {
  // -10 takes the 830 devices of 10.64.20.0/22, which hold the store 10.64.21.0/26. 6 of them don't
  // answer, so (830 - 6) / 830 is 99.3%, and the polls take 41 ms.
  expect(timingOut(up())).toEqual([TEN])
  expect(byName(up())[TEN]).toMatchObject({
    share: '830 devices · 10.64.20.0/22', successRate: '99.3%', timeouts: 6, responseMs: 41,
  })
  expect(byName(up())[nameOf(9)]).toMatchObject({
    successRate: '100.0%', timeouts: 0, responseMs: 18,
  })
})

test('the poll figures go with the store and not with the range the machine has', () => {
  // A store of 4 devices cannot have 6 that don't answer: all 4 time out and none are left to
  // answer.
  expect(pollFigures(4, ['10.64.21.0/26'])).toEqual({
    successRate: '0.0%', timeouts: 4, responseMs: 41,
  })
  // A range that holds only part of the store, or none of it, polls without a problem.
  expect(pollFigures(100, ['10.64.21.0/27', '10.10.0.0/21'])).toEqual({
    successRate: '100.0%', timeouts: 0, responseMs: 18,
  })
  // Any one of a machine's ranges can hold it.
  expect(pollFigures(872, ['10.10.24.0/22', '10.64.20.0/22'])).toMatchObject({ timeouts: 6 })
})

test("a failed machine reads Offline with no figures, and the failover machine's row takes its work", () => {
  // -02 stops responding. -23 takes over its SNMP polling at once, and -02 waits in the failover
  // list: it reads Offline with nothing to report, and as it can't stand in for anything while it is
  // down, its share is none.
  const taken = failMachine(up(), nameOf(2))
  const rows = byName(taken)
  expect(rows[TWO]).toEqual({
    name: TWO, role: 'Failover', clusters: [], status: 'Offline', version: '2.4.0',
    share: 'none', paused: false, ...NO_FIGURES,
  })
  // -23 holds the slot now, with its share. Its container starts as the slot's, so it has no poll
  // figures until it is running.
  expect(rows[FAILOVER]).toMatchObject({
    role: 'SNMP polling', status: 'Online', share: '710 devices · 10.10.8.0/21', load: 69,
    cpu: 55, successRate: null, timeouts: null, responseMs: null,
  })
  expect(byName(settle(taken))[FAILOVER]).toMatchObject({
    successRate: '100.0%', timeouts: 0, responseMs: 18,
  })

  // Flow slot 0's address goes with the slot: -13 held it, and -23 holds it now. Its container is
  // starting, so no data goes on yet: the short gap, which for SNMP is a dash in Polls and for flow
  // and syslog is a dash in Load. Then the data continues, and the load is the share's.
  const flow = byName(failMachine(up(), THIRTEEN))
  expect(flow[FAILOVER]).toMatchObject({
    role: 'Flow · holds 10.20.0.31 UDP 9995', share: '1,500 records a second', load: null,
  })
  expect(byName(settle(failMachine(up(), THIRTEEN)))[FAILOVER]).toMatchObject({
    role: 'Flow · holds 10.20.0.31 UDP 9995', share: '1,500 records a second', load: 75,
  })
  expect(flow[THIRTEEN]).toMatchObject({
    role: 'Failover', status: 'Offline', share: 'none', ...NO_FIGURES,
  })
})

test("a syslog takeover has the same short gap: no load until its container runs", () => {
  const taken = failMachine(up(), TWENTY_ONE)
  expect(byName(taken)[FAILOVER]).toMatchObject({
    role: 'Syslog · holds 10.20.0.41 UDP 514', share: '1,500 messages a second', load: null,
  })
  const running = byName(settle(taken))[FAILOVER]
  expect(running.load).toBe(75)
  // The host, which counts from the first tick, is not part of the gap, and neither is a machine
  // whose container has run: -14 keeps its load through the failure of -13.
  expect(byName(taken)[FAILOVER].cpu).toBe(running.cpu)
  expect(byName(taken)[nameOf(14)].load).toBe(75)
})

test('the failover machine itself, failed, stands in for nothing', () => {
  expect(byName(failMachine(up(), FAILOVER))[FAILOVER]).toEqual({
    name: FAILOVER, role: 'Failover', clusters: [], status: 'Offline', version: '2.4.0',
    share: 'none', paused: false, ...NO_FIGURES,
  })
})

test('a failed machine with no failover machine keeps its role, and its work waits', () => {
  // There is none to take over -05's SNMP polling, so it waits in its slot: the row still says
  // what the work is, and nothing is reported.
  const waiting = byName(failMachine(startedWithoutFailover(), nameOf(5)))
  expect(waiting[nameOf(5)]).toEqual({
    name: nameOf(5), role: 'SNMP polling', clusters: [], status: 'Offline', version: '2.4.0',
    share: '868 devices · 10.64.0.0/22', paused: false, ...NO_FIGURES,
  })
  // Nobody else takes it up: the other machines keep their shares and loads.
  expect(waiting[nameOf(6)]).toMatchObject({ share: '852 devices · 10.64.4.0/22', load: 83 })
})

test('upgrading and standing in', () => {
  // The failover machine's own turn comes first. It has no work to stand in for or to pause.
  const all = upgradeAll(offerUpgrade(up()))
  expect(byName(all)[FAILOVER]).toMatchObject({
    status: 'Upgrading to 2.4.1', share: 'none; stands in for any machine', load: null,
    paused: false,
  })

  // Then -23, on the new version, stands in for -01 while it upgrades, and the figures follow the
  // work. -01's row shows its upgrade with nothing on its core: load 0, an idle host and no polls.
  // Its work is not paused, though: -23 does it, and -01's share says where.
  const turn = byName(tickUpgrade(all, UPGRADE_TICKS))
  expect(turn[ONE]).toEqual({
    name: ONE, role: 'SNMP polling · holds 10.20.0.23 UDP 162', clusters: [], status: 'Upgrading to 2.4.1', version: '2.4.0',
    share: `710 devices · 10.10.0.0/21; running on ${FAILOVER}`, paused: false, load: 0,
    cpu: 0, memory: 0, disk: 18, networkIn: '0 kB/s', networkOut: '0 kB/s',
    successRate: null, timeouts: null, responseMs: null,
  })
  // -23's row carries -01's share, load, host figures and polls, as -01's row did, and its share
  // says whom it stands in for.
  expect(turn[FAILOVER]).toEqual({
    name: FAILOVER, role: 'Failover', clusters: [], status: `Standing in for ${ONE}`, version: '2.4.1',
    share: `710 devices · 10.10.0.0/21; stands in for ${ONE}`, paused: false, load: 69,
    cpu: 55, memory: 62, disk: 20, networkIn: '0.6 MB/s', networkOut: '85 kB/s',
    successRate: '100.0%', timeouts: 0, responseMs: 18,
  })
  // Only the machine being upgraded names where its work runs: the others' shares are their own.
  expect(turn[TWO]).toMatchObject({ status: 'Online', share: '710 devices · 10.10.8.0/21' })

  // The store's timeouts move with the work: -10 polls 10.64.21.0/26, and while -23 stands in for
  // it the devices that don't answer are on -23's row, and on no other.
  const store = byName(tickUpgrade(all, 10 * UPGRADE_TICKS))
  expect(store[TEN]).toMatchObject({
    status: 'Upgrading to 2.4.1', share: `830 devices · 10.64.20.0/22; running on ${FAILOVER}`,
    load: 0, successRate: null, timeouts: null, responseMs: null,
  })
  expect(store[FAILOVER]).toMatchObject({
    share: `830 devices · 10.64.20.0/22; stands in for ${TEN}`, load: 81,
    successRate: '99.3%', timeouts: 6, responseMs: 41,
  })
  expect(timingOut(tickUpgrade(all, 10 * UPGRADE_TICKS))).toEqual([FAILOVER])

  // It stands in for a machine of any role: -13 holds 10.20.0.31, and -23 takes its records, with
  // no polls, because flow has none. The address stays on -13's row, since it is -13's slot
  // that holds it: only a takeover moves a slot, and the address with it (the failed machine's
  // test above), and a stand-in only runs the work meanwhile. -23's role is still Failover.
  const flow = byName(tickUpgrade(all, 13 * UPGRADE_TICKS))
  expect(flow[THIRTEEN]).toMatchObject({
    role: 'Flow · holds 10.20.0.31 UDP 9995', status: 'Upgrading to 2.4.1',
    share: `1,500 records a second; running on ${FAILOVER}`, paused: false, load: 0, cpu: 0,
    disk: 18,
  })
  expect(flow[FAILOVER]).toMatchObject({
    role: 'Failover', status: `Standing in for ${THIRTEEN}`, paused: false,
    share: `1,500 records a second; stands in for ${THIRTEEN}`, load: 75,
    cpu: 60, memory: 68, disk: 20, networkIn: '0.2 MB/s', successRate: null, timeouts: null,
  })

  // When the roll is over every machine is online on the new version, -23 is idle again, and no
  // share names another machine.
  const end = fleetMachineRows(tickUpgrade(all, 23 * UPGRADE_TICKS))
  expect(end.map(({ status }) => status)).toEqual(Array(23).fill('Online'))
  expect(end.map(({ version }) => version)).toEqual(Array(23).fill('2.4.1'))
  expect(end[22]).toMatchObject({ share: 'none; stands in for any machine', load: null, cpu: 0 })
  expect(end.filter(({ share }) => share.includes('running on'))).toEqual([])
})

test("without a failover machine the upgrading machine's work pauses", () => {
  // -01 upgrades first and nobody stands in for it: its container pauses, so it takes nothing of
  // its core and polls nothing. The row says why where its share would be. It is up, so its host
  // reports an idle machine, and not a dash.
  const all = upgradeAll(offerUpgrade(startedWithoutFailover()))
  expect(all.upgrade.current).toBe(ONE)
  expect(byName(all)[ONE]).toEqual({
    name: ONE, role: 'SNMP polling · holds 10.20.0.23 UDP 162', clusters: [], status: 'Upgrading to 2.4.1', version: '2.4.0',
    share: PAUSED_FOR_UPGRADE, paused: true, load: 0,
    cpu: 0, memory: 0, disk: 18, networkIn: '0 kB/s', networkOut: '0 kB/s',
    successRate: null, timeouts: null, responseMs: null,
  })
  expect(byName(all)[TWO]).toMatchObject({
    status: 'Online', share: '710 devices · 10.10.8.0/21', paused: false,
  })

  // A flow machine pauses too, and keeps its address while it does.
  const flow = byName(tickUpgrade(all, 12 * UPGRADE_TICKS))[THIRTEEN]
  expect(flow).toMatchObject({
    role: 'Flow · holds 10.20.0.31 UDP 9995', status: 'Upgrading to 2.4.1',
    share: PAUSED_FOR_UPGRADE, paused: true, load: 0,
  })
})

test("a machine's load is the figure the role's capacity alert gives", () => {
  // Flow grows to 15,000 records a second. The 8 flow machines take 1,875 each, which is 94% of
  // what one core takes, as the alert says. A machine that nearly fills its core reads close to the
  // 80% CPU and 90% memory a full one does.
  const raised = raiseFlowVolume(up())
  const [alert] = roleCapacityAlerts(raised)
  expect(alert).toMatchObject({ role: 'flow', percent: 94 })
  const flow = fleetMachineRows(raised).slice(12, 20)
  expect(flow.map(({ load }) => load)).toEqual(Array(8).fill(alert.percent))
  expect(flow[0]).toMatchObject({ share: '1,875 records a second', cpu: 75, memory: 84 })

  // The next machine to join becomes the ninth flow machine, and the nine share the 15,000: each
  // row says so, and the alert is gone. -23 stays the failover machine.
  const nine = settle(joinMachine(raised))
  const rows = fleetMachineRows(nine)
  const taking = rows.filter(({ role }) => role.startsWith('Flow'))
  expect(taking).toHaveLength(9)
  expect(taking.map(({ share }) => share)).toEqual(Array(9).fill('1,667 records a second'))
  expect(taking.map(({ load }) => load)).toEqual(Array(9).fill(83))
  // It takes flow slot 8, and holds its address.
  expect(rows[23]).toMatchObject({ name: nameOf(24), role: 'Flow · holds 10.20.0.39 UDP 9995' })
  expect(rows[22]).toMatchObject({ name: FAILOVER, role: 'Failover' })
  expect(roleCapacityAlerts(nine)).toEqual([])
})

test('the same state gives the same figures', () => {
  // The rows of a state are worked out once and shared. A state made again the same way gives the
  // same rows: nothing in them is random or depends on the time.
  const s = up()
  expect(fleetMachineRows(s)).toBe(fleetMachineRows(s))
  expect(fleetMachineRows(startedFleet())).toEqual(fleetMachineRows(s))
})

test('there is nothing to show before monitoring has started', () => {
  // All 23 machines are in and the roles are given, and Start monitoring has not been pressed.
  const waiting: NetworkAgentState = {
    ...up(), status: 'setup', golive: { started: false, baseline: null },
  }
  expect(fleetMachineRows(waiting)).toEqual([])
})

test('a machine that holds no role says so, and has no load', () => {
  // A saved fleet can have a machine that no role lists. It is not left out.
  const s = up()
  const unlisted = { ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, failover: [] } } }
  expect(byName(unlisted)[FAILOVER]).toMatchObject({
    role: 'No role yet', status: 'Online', share: 'none', load: null,
  })
})

test('the problem goes with the store, not with the number of the machine', () => {
  // With the first half of data center 1 never scanned, the plan needs 11 SNMP machines and the
  // range with the store falls to the ninth: -09 shows the timeouts and -10 answers every poll.
  const never = setNeverScanText(sampleReady(), '10.10.0.0/21')
  const found = settle(skipDiscovery(startDiscovery(never)))
  const fleet = settle(startRoles(settle(addEveryMachine(found))))
  const rows = byName(fleet)
  expect(rows[nameOf(9)]).toMatchObject({
    share: '830 devices · 10.64.20.0/22', successRate: '99.3%', timeouts: 6, responseMs: 41,
  })
  expect(rows[TEN]).toMatchObject({ successRate: '100.0%', timeouts: 0, responseMs: 18 })
  expect(timingOut(fleet)).toEqual([nameOf(9)])
})

test('either sign of a machine that has stopped responding is enough', () => {
  // A failure sets both the machine's status and the list of the machines that failed. A saved
  // fleet can have one alone, and the machine reads Offline either way.
  const s = up()
  const status = withStatus(s, 5, 'offline')
  const listed = { ...s, recovery: { ...s.recovery, failed: [nameOf(5)] } }
  for (const state of [status, listed]) {
    expect(byName(state)[nameOf(5)]).toEqual({
      name: nameOf(5), role: 'SNMP polling', clusters: [], status: 'Offline', version: '2.4.0',
      share: '868 devices · 10.64.0.0/22', paused: false, ...NO_FIGURES,
    })
  }
})

test('a flow volume that cannot be read leaves the load out', () => {
  // A Yes with no number still has its machine, for the address, but nothing to measure: the share
  // says so, there is no load, and the host is idle.
  const unread = savedAs(up(), { flowRate: 'lots' })
  expect(byName(unread)[THIRTEEN]).toMatchObject({
    role: 'Flow · holds 10.20.0.31 UDP 9995', share: 'volume not entered', load: null,
    cpu: 0, memory: 0, disk: 20, networkIn: '0 kB/s',
  })
})

// The Ping only role's rows. The fleet of 24 (startedPingingFleet) has -13 pinging the 58 devices
// that are only pinged, and -24 as the failover machine.

const [PING, PING_FAILOVER] = [13, 24].map(nameOf)

test('a Ping only row says the role and its devices, with the load of its core', () => {
  const rows = byName(startedPingingFleet())

  // The role has no address, and the share has no range. 58 devices are 1% of the 10,300 a core
  // pings, so the host is nearly idle: the system and the agent are on it, and 2% of the disk is for
  // its container. A pinged device brings in a tenth of what a polled one does (0.08 kB/s), so the
  // 58 bring in 4.6 kB/s, with 15% of that going out.
  expect(rows[PING]).toEqual({
    name: PING, role: 'Ping only', clusters: [], status: 'Online', version: '2.4.0', share: '58 devices',
    paused: false, load: 1, cpu: 0, memory: 1, disk: 20, networkIn: '5 kB/s', networkOut: '1 kB/s',
    successRate: null, timeouts: null, responseMs: null,
  })
  // Its neighbours are as they were: the SNMP machines poll the rest and the failover machine idles.
  expect(rows[nameOf(12)]).toMatchObject({ role: 'SNMP polling', successRate: '100.0%' })
  expect(rows[PING_FAILOVER]).toMatchObject({ role: 'Failover', share: 'none; stands in for any machine' })
})

test("a Ping only machine's load is the figure of its role's capacity alert", () => {
  // 9,500 devices are only pinged: the plan asks for two machines and one holds the role, so it
  // takes them all, which is 92% of the 10,300 a core pings, as the alert says.
  const short = withPingOnly(startedPingingFleet(), 9500)
  const [alert] = roleCapacityAlerts(short)
  expect(alert).toMatchObject({ role: 'ping', percent: 92 })
  expect(fleetMachineRows(short).find(({ name }) => name === PING)).toMatchObject({
    share: '9,500 devices', load: alert.percent, cpu: 74, memory: 83,
    networkIn: '0.8 MB/s', networkOut: '0.1 MB/s',
  })
  expect(takesOne(short, 'ping')).toBe(10300)
})

test('a failed Ping only machine reads Offline, and the failover machine takes its devices', () => {
  const taken = byName(failMachine(startedPingingFleet(), PING))
  expect(taken[PING]).toEqual({
    name: PING, role: 'Failover', clusters: [], status: 'Offline', version: '2.4.0',
    share: 'none', paused: false, ...NO_FIGURES,
  })
  // The standing-in machine reads the failed one's figures, network included.
  expect(taken[PING_FAILOVER]).toMatchObject({
    role: 'Ping only', status: 'Online', share: '58 devices', load: 1,
    networkIn: '5 kB/s', networkOut: '1 kB/s',
  })
})

test('a Ping only machine upgrades with the failover machine standing in for it', () => {
  const all = upgradeAll(offerUpgrade(startedPingingFleet()))
  // -13 is the 13th turn, after the failover machine's own.
  const turn = byName(tickUpgrade(all, 13 * UPGRADE_TICKS))
  expect(turn[PING]).toMatchObject({
    role: 'Ping only', status: 'Upgrading to 2.4.1', share: `58 devices; running on ${PING_FAILOVER}`,
    paused: false, load: 0, cpu: 0, disk: 18,
  })
  expect(turn[PING_FAILOVER]).toMatchObject({
    role: 'Failover', status: `Standing in for ${PING}`, share: `58 devices; stands in for ${PING}`,
    load: 1, successRate: null, timeouts: null,
  })

  // The roll takes it in its turn like any machine, and ends with every machine on the new version.
  const end = fleetMachineRows(tickUpgrade(all, 24 * UPGRADE_TICKS))
  expect(end.map(({ version }) => version)).toEqual(Array(24).fill('2.4.1'))
  expect(end[12]).toMatchObject({ name: PING, status: 'Online', share: '58 devices' })

  // Without a failover machine its work pauses, as any role's does: the plan's 23 machines and no
  // 24th, started, with -01 to -12 upgraded before -13's turn.
  let joined = withPingOnly(discovered(), 58)
  for (let i = 1; i < 23; i++) joined = joinMachine(joined)
  const bare = upgradeAll(offerUpgrade(settle(startRoles(joined))))
  expect(bare.fleet.roles.failover).toEqual([])
  expect(byName(tickUpgrade(bare, 12 * UPGRADE_TICKS))[PING]).toMatchObject({
    role: 'Ping only', status: 'Upgrading to 2.4.1', share: PAUSED_FOR_UPGRADE, paused: true, load: 0,
  })
})

// The rows of a setup with a cluster (Task 5b), on Data center's setup, live (dcLive): Data center keeps
// 4,000 flow records and 800 syslog messages a second on machines of its own, 3 for flow and 1 for syslog,
// at their own addresses (10.30.1.31 to .33, 10.30.1.41) and with a trap address of their own, 10.30.1.23.
// The setup's machines keep the setup's (10.20.0.x). Built once: no test changes a state in place.
let dcBuilt: NetworkAgentState | undefined
function dc(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}

test("a cluster's flow and syslog machines hold the cluster's addresses and take its live share", () => {
  const rows = byName(dc())
  const [first, second, third] = dcFlow(dc())
  expect(rows[first]).toMatchObject({
    role: 'Flow · holds 10.30.1.31 UDP 9995', share: '1,333 records a second', load: 67,
    clusters: ['Data center'],
  })
  expect(rows[second].role).toBe('Flow · holds 10.30.1.32 UDP 9995')
  expect(rows[third].role).toBe('Flow · holds 10.30.1.33 UDP 9995')
  // Its syslog machine is the one after its flow machines: 800 messages a second on one machine.
  const syslog = fleetMachineRows(dc()).find(({ role }) => role.startsWith('Syslog'))
  expect(syslog).toMatchObject({
    role: 'Syslog · holds 10.30.1.41 UDP 514', share: '800 messages a second', load: 40,
    clusters: ['Data center'],
  })
})

test("the setup's own machines keep the setup's addresses, with no cluster", () => {
  const rows = fleetMachineRows(dc()).filter(({ clusters }) => clusters.length === 0)
  expect(rows.map(({ role }) => role)).toEqual([
    'SNMP polling · holds 10.20.0.23 UDP 162', ...Array(8).fill('SNMP polling'),
    ...Array.from({ length: 5 }, (_, i) => `Flow · holds 10.20.0.${31 + i} UDP 9995`),
    'Syslog · holds 10.20.0.41 UDP 514', 'Syslog · holds 10.20.0.42 UDP 514', 'Failover',
  ])
})

test('the machine that holds a trap address says so in its role, the setup\'s and a cluster\'s', () => {
  const rows = byName(dc())
  const [first, second] = clusterMachines(dc(), 'data-center')
  expect(rows[nameOf(1)].role).toBe('SNMP polling · holds 10.20.0.23 UDP 162')
  expect(rows[first].role).toBe('SNMP polling · holds 10.30.1.23 UDP 162')
  // Another machine of Data center's polls its devices and holds no address.
  expect(rows[second].role).toBe('SNMP polling')
})

test("once the machine holding a cluster's trap address has failed, the failover machine holds it", () => {
  const [first] = clusterMachines(dc(), 'data-center'), [standIn] = dc().fleet.roles.failover
  const rows = byName(failMachine(dc(), first))
  expect(rows[standIn]).toMatchObject({
    role: 'SNMP polling · holds 10.30.1.23 UDP 162', clusters: ['Data center'],
  })
  // The failed machine keeps the role it had, and no address: it went with the work.
  expect(rows[first]).toMatchObject({ role: 'SNMP polling', status: 'Offline', clusters: ['Data center'] })
})

test("a cluster's failed machine keeps the role it had, and the failover machine in its place says it stands in", () => {
  const [flow] = dcFlow(dc()), [standIn] = dc().fleet.roles.failover
  const rows = byName(failMachine(dc(), flow))
  // The failed machine holds no role in the lists (a cluster's machine never waits as a failover machine),
  // but its row still says what it was: Flow, with the address gone to the machine in its place.
  expect(rows[flow]).toMatchObject({
    role: 'Flow', status: 'Offline', share: 'none', clusters: ['Data center'], ...NO_FIGURES,
  })
  // The failover machine holds the slot and its address, for Data center, until the cluster has a machine again.
  expect(rows[standIn]).toMatchObject({
    role: 'Flow · holds 10.30.1.31 UDP 9995', status: `Standing in for ${flow}`,
    share: '1,333 records a second', clusters: ['Data center'],
  })
  // The cluster's other machines are as they were.
  expect(rows[dcFlow(dc())[1]]).toMatchObject({ role: 'Flow · holds 10.30.1.32 UDP 9995', status: 'Online' })
})

test("the setup's failed machine is a failover machine, and the machine in its place is online", () => {
  // Only a cluster's place is stood in at: the setup's own work moves to the failover machine for good.
  const rows = byName(failMachine(up(), THIRTEEN))
  expect(rows[THIRTEEN]).toMatchObject({ role: 'Failover', status: 'Offline' })
  expect(rows[FAILOVER]).toMatchObject({ role: 'Flow · holds 10.20.0.31 UDP 9995', status: 'Online' })
})

test("in another network a cluster's failed machine keeps its trap address, and the failover machine has none", () => {
  const away = putInOtherNetwork(dc(), 'data-center')
  const [first] = clusterMachines(away, 'data-center'), [standIn] = away.fleet.roles.failover
  const rows = byName(failMachine(away, first))
  expect(rows[first]).toMatchObject({ role: 'SNMP polling · holds 10.30.1.23 UDP 162', status: 'Offline' })
  expect(rows[standIn]).toMatchObject({ role: 'SNMP polling', status: `Standing in for ${first}` })
})

// Stores north and Stores south, 232 devices together, on the one machine named for both (-02; the first
// machine, -01, polls for the setup), monitoring started: 23% of what the machine takes. The Demo's "Grow the
// small store clusters" has their devices send four times as much, which fills it (Q25b): the alert says 90%.
const PAIR = ['stores-north', 'stores-south']
const sharingPair = (): NetworkAgentState =>
  joinMachine(settle(startRoles(smallClusters())), { clusters: PAIR })
const [SHARED, OWN] = [nameOf(2), nameOf(3)]

test('the machine two clusters share names both, and its load is what they load, the alert\'s figure', () => {
  const small = byName(sharingPair())[SHARED]
  expect(small).toMatchObject({ clusters: ['Stores north', 'Stores south'], load: 23 })
  // Grown, the same 232 devices load 928 of the 1,030 the machine takes, which is the alert's 90%, and
  // the row says so, with the same share of the machine's CPU and memory.
  const grown = growSmallClusters(sharingPair())
  const [alert] = clusterCapacityAlerts(grown)
  expect(alert.percent).toBe(90)
  expect(byName(grown)[SHARED]).toMatchObject({
    share: small.share, load: alert.percent, cpu: 72, memory: 81, clusters: ['Stores north', 'Stores south'],
  })
})

test('a shared machine names only the clusters it polls, and reads the load of those', () => {
  // A machine named for Stores south alone takes its place, so the shared machine polls Stores north and
  // names it alone, at 45% of what it takes, the alert's old figure for it. The new machine names the other.
  const s = joinMachine(growSmallClusters(sharingPair()), { clusters: ['stores-south'] })
  const rows = byName(s)
  expect(rows[SHARED]).toMatchObject({ clusters: ['Stores north'], load: 45 })
  expect(rows[OWN]).toMatchObject({ clusters: ['Stores south'], load: 45 })
})
