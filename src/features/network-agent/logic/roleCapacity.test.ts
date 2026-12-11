import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { addCluster, setClusterFlow, setClusterFlowRate, setClusterTargets } from './clusterEdits'
import { carriedClusters, carriedOver, clusterGroups, clusterPlans, clusterShares } from './clusterPlan'
import { machineShare, startRoles } from './containers'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { failMachine } from './failover'
import { addEveryMachine, joinMachine } from './joining'
import { monitoredLoads } from './load'
import { setSyslog, setSyslogRate } from './monitor'
import { placesOf } from './places'
import { collectorPlan } from './plan'
import { setDefault, setOverride } from './polling'
import {
  clusterCapacityAlerts, fillOrderLine, growSmallClusters, raiseFlowVolume, roleCapacityAlerts,
  takesNextMachine, takesOne,
} from './roleCapacity'
import { roleOf } from './roles'
import { PING_PER_MACHINE, provisionRows, roleNeeds } from './sizing'
import {
  DATA_CENTER_ONLY, HQ_ONLY, dcFlow, dcLive, dcPartlyLive, discovered, nameOf, pollEvery,
  sampleReady, savedAs, savedCluster, settle, smallClusters, startedFleet, withClustersLive,
  withDataCenter, withDataCenterLive,
} from './testStates'

// The tests of the capacity alerts per role (step 7) and of the Demo's raised flow, on the
// presenter's sample with its whole plan joined and started: 23 machines, with 9,870 devices over
// 12 SNMP machines (80% of the 1,030 each takes), 12,000 flow records a second over 8 (75% of the
// 2,000 each takes) and 3,000 syslog messages a second over 2 (75%).

beforeEach(() => localStorage.clear())

// The names of the flow machines -13 to -20 as the alert says them, and -14 to -20 with -13 down.
const EIGHT_FLOW = 'nyc-netagent-13, nyc-netagent-14, nyc-netagent-15, nyc-netagent-16, '
  + 'nyc-netagent-17, nyc-netagent-18, nyc-netagent-19 and nyc-netagent-20'
const SEVEN_FLOW = 'nyc-netagent-14, nyc-netagent-15, nyc-netagent-16, nyc-netagent-17, '
  + 'nyc-netagent-18, nyc-netagent-19 and nyc-netagent-20'
// What the alert tells the customer to do about them.
const POINT_SOME_OF_THEIR =
  'Point some of their devices at the machine you add, once it connects.'

// The same demo with these machines not responding. Their roles stay, as a failed machine's does
// while no failover machine has taken its work.
const withOffline = (s: NetworkAgentState, names: string[]): NetworkAgentState => ({
  ...s,
  machines: s.machines.map((machine) =>
    names.includes(machine.name) ? { ...machine, status: 'offline' as const } : machine,
  ),
})

// The sample with monitoring started on `count` machines: the first and the ones joined after it,
// one by one. Monitoring starts with what fits now, and the machines still to join are not in.
const startedWith = (count: number): NetworkAgentState => {
  let joined = discovered()
  for (let n = 1; n < count; n++) joined = joinMachine(joined)
  return settle(startRoles(joined))
}

// The demo with the data center polled every 30 s. An interval is set for a profile and not for a
// range, so it is set for the profiles only the data center uses: 1,310 of its 1,420 devices.
const dataCenterEvery30 = (s: NetworkAgentState): NetworkAgentState =>
  DATA_CENTER_ONLY.reduce((now, id) => setOverride(now, id, 'snmp', 30), s)

test('the sample has no capacity alert', () => {
  expect(roleCapacityAlerts(startedFleet())).toEqual([])
})

test('nothing alerts before monitoring has started', () => {
  // All 23 machines are in, flow is raised past what its eight take, and Start was not pressed.
  const joined = settle(addEveryMachine(discovered()))
  const raised = raiseFlowVolume(joined)
  expect(raised.golive.started).toBe(false)
  expect(roleCapacityAlerts(raised)).toEqual([])
})

test('raised flow alerts flow', () => {
  // Flow grows from 12,000 to 15,000 records a second, above the ~13,600 that eight machines take.
  // The eight take 16,000 at one core each, so flow is at 94% of it and the plan asks for a ninth.
  const raised = raiseFlowVolume(startedFleet())
  expect(roleNeeds(raised).flow).toBe(9)
  expect(roleCapacityAlerts(raised)).toEqual([{
    role: 'flow',
    text: 'Flow is at 94% of what its 8 machines take',
    percent: 94,
    actions: ['add-machine'],
    nearText: `${EIGHT_FLOW} are each at 94% of what one machine takes. ${POINT_SOME_OF_THEIR}`,
  }])
})

test('a machine that is down is not named', () => {
  // -13 stops responding and keeps its slot, so the role is still at 94% of its 8 machines, but
  // only the seven that are connected are near what one takes: they are named and -13 is not.
  const down = withOffline(raiseFlowVolume(startedFleet()), [nameOf(13)])
  const flow = roleCapacityAlerts(down).find(({ role }) => role === 'flow')
  expect(flow?.percent).toBe(94)
  expect(flow?.nearText).toBe(
    `${SEVEN_FLOW} are each at 94% of what one machine takes. ${POINT_SOME_OF_THEIR}`,
  )
})

test('the machines are named in slot order, with the failover machine that took slot 0 first', () => {
  // -13 holds flow's first slot, fails, and -23 takes the slot over: the near line goes by slot, so
  // it reads -23 before -14, and the failed -13 (which waits in the failover list) is not named.
  const taken = failMachine(raiseFlowVolume(startedFleet()), nameOf(13))
  expect(taken.fleet.roles.flow[0]).toBe(nameOf(23))
  const flow = roleCapacityAlerts(taken).find(({ role }) => role === 'flow')
  expect(flow?.nearText).toBe(
    `${nameOf(23)}, ${SEVEN_FLOW} are each at 94% of what one machine takes. ${POINT_SOME_OF_THEIR}`,
  )
})

test('one machine near what it takes is named alone, in the singular', () => {
  // Syslog grows to 3,600 messages a second over its two machines, 1,800 each, which is 90% of the
  // 2,000 one takes, and the plan asks for a third. With -22 not responding, only -21 is connected
  // and near: it is named, in the singular, with the percent, since the role has another machine.
  const grown = applyLiveMonitor(setSyslogRate(startedFleet(), '3,600'))
  expect(roleNeeds(grown).syslog).toBe(3)
  const syslog = roleCapacityAlerts(withOffline(grown, [nameOf(22)]))
    .find(({ role }) => role === 'syslog')
  expect(syslog).toEqual({
    role: 'syslog',
    text: 'Syslog is at 90% of what its 2 machines take',
    percent: 90,
    actions: ['add-machine'],
    nearText: `${nameOf(21)} is at 90% of what one machine takes. `
      + 'Point some of its devices at the machine you add, once it connects.',
  })
})

test('a role held by one machine says it is the only one, and not its percent again', () => {
  // Syslog grows to 1,800 messages a second with its first machine alone in: it takes 2,000 at one
  // core, so it is at 90%, and the plan asks for a second. The alert's own text gives the 90%, so the
  // line under it names the machine as the only one and says what to do.
  const grown = savedAs(startedWith(21), { syslogRate: '1,800' })
  expect(roleNeeds(grown).syslog).toBe(2)
  expect(roleCapacityAlerts(grown)).toEqual([{
    role: 'syslog',
    text: 'Syslog is at 90% of what its 1 machine takes',
    percent: 90,
    actions: ['add-machine'],
    nearText: `${nameOf(21)} is the only syslog machine. `
      + 'Point some of its devices at the machine you add, once it connects.',
  }])
})

test("SNMP polling's alert names no machine", () => {
  // Its devices follow the plan's ranges, not an address the customer points them at, so the alert
  // only offers a machine and a slower poll. It has no nearText at all, not an empty one.
  const snmp = roleCapacityAlerts(startedWith(10)).find(({ role }) => role === 'snmp')
  expect(snmp?.percent).toBe(96)
  expect(snmp).not.toHaveProperty('nearText')
})

test('a ninth flow machine clears it', () => {
  // The machine that joins takes the flow slot the plan is short of, and the failover machine stays
  // where it is. Nine machines take 18,000 at one core each, so flow is at 83%.
  const joined = settle(joinMachine(raiseFlowVolume(startedFleet())))
  expect(roleOf(joined, nameOf(24))).toEqual({ role: 'flow', slot: 8 })
  expect(roleOf(joined, nameOf(23))?.role).toBe('failover')
  expect(roleCapacityAlerts(joined)).toEqual([])
})

test('SNMP near capacity offers polling less often', () => {
  // Monitoring started on 10 machines, all SNMP polling, where the plan asks for 12. The 10 take
  // 10,300 devices at 1,030 each, so SNMP polling is at 96% and two machines short. Polling every
  // 2 min would need 6 machines, half of 12. Flow and syslog have no machines yet, so they alert.
  const alerts = roleCapacityAlerts(startedWith(10))
  expect(alerts.map(({ role }) => role)).toEqual(['snmp', 'flow', 'syslog'])
  expect(alerts.filter(({ role }) => role === 'snmp')).toEqual([{
    role: 'snmp',
    text: 'SNMP polling is at 96% of what its 10 machines take',
    percent: 96,
    actions: ['add-machine', 'poll-less'],
    pollLessText: 'would need 6 machines',
  }])
})

test("SNMP's capacity follows the polling settings", () => {
  // The data center's 1,310 devices polled every 30 s each load twice what they did, so the 9,870
  // devices load 11,180. The plan asks for 14 SNMP machines, and the 12 are at 90% of the 12,360
  // they take. Polling half as often would need 7.
  const fast = dataCenterEvery30(startedFleet())
  expect(roleNeeds(fast).snmp).toBe(14)
  expect(roleCapacityAlerts(fast)).toEqual([{
    role: 'snmp',
    text: 'SNMP polling is at 90% of what its 12 machines take',
    percent: 90,
    actions: ['add-machine', 'poll-less'],
    pollLessText: 'would need 7 machines',
  }])
})

test('polling less often says when it would save nothing', () => {
  // Monitoring started on the first machine alone, where the plan asks for 12 SNMP machines:
  // polling every 2 min would need 6, and the wording says that.
  const first = startedWith(1)
  const snmpAlert = (s: NetworkAgentState) =>
    roleCapacityAlerts(s).find(({ role }) => role === 'snmp')
  expect(snmpAlert(first)?.pollLessText).toBe('would need 6 machines')

  // A device that is only pinged is on a Ping only machine and not on an SNMP one, so with SNMP off for
  // every profile, by the default, no device loads SNMP polling: the plan asks for no SNMP machine and
  // there is nothing to alert about on the one that holds the role.
  const ping = setDefault(first, 'snmp', { on: false, seconds: 60 })
  expect(roleNeeds(ping).snmp).toBe(0)
  expect(snmpAlert(ping)).toBeUndefined()

  // With the HQ's three own profiles polled by SNMP (466 devices) and the rest only pinged, SNMP polling
  // needs one machine, and half the polling would still need one: the wording says "still", in the
  // singular. A machine of the role is never full with one collector (a collector is filled to 85%), so
  // the alert is the one for a role with no machine, which the test makes by emptying the role.
  const hq = HQ_ONLY.reduce((now, id) => setOverride(now, id, 'snmp', 60), ping)
  expect(roleNeeds(hq).snmp).toBe(1)
  expect(collectorPlan(hq).whatIf.collectors).toBe(1)
  const none = { ...hq, fleet: { ...hq.fleet, roles: { ...hq.fleet.roles, snmp: [] } } }
  expect(snmpAlert(none)).toEqual({
    role: 'snmp',
    text: 'SNMP polling has no machines yet',
    percent: 100,
    actions: ['add-machine', 'poll-less'],
    pollLessText: 'Polling every 2 min would still need 1 machine',
  })
})

test('raising twice changes nothing', () => {
  // Raising sets the flag and nothing else, and a second press comes back with the same state.
  const fleet = startedFleet()
  const raised = raiseFlowVolume(fleet)
  expect(raised).toEqual({ ...fleet, fleet: { ...fleet.fleet, flowRaised: true } })
  expect(raiseFlowVolume(raised)).toBe(raised)
})

test('a role short of machines alerts', () => {
  // Syslog grows to 3,500 messages a second, three machines' work for the two it has. The two take
  // 4,000 at one core each, so syslog is at 88%: under 90%, but a machine short, so it alerts.
  const grown = applyLiveMonitor(setSyslogRate(startedFleet(), '3,500'))
  expect(roleNeeds(grown).syslog).toBe(3)
  expect(roleCapacityAlerts(grown)).toEqual([{
    role: 'syslog',
    text: 'Syslog is at 88% of what its 2 machines take',
    percent: 88,
    actions: ['add-machine'],
  }])
})

test('the alert starts where the plan asks for another machine', () => {
  // The two syslog machines are filled to 3,400 messages a second, 1,700 each, which is 85% of the
  // 2,000 they take: no alert. One message more and the plan asks for a third machine, so syslog
  // alerts at 85%: under 90%, but a machine short.
  const fleet = startedFleet()
  const at = (rate: string): NetworkAgentState => applyLiveMonitor(setSyslogRate(fleet, rate))
  expect(roleNeeds(at('3,400')).syslog).toBe(2)
  expect(roleCapacityAlerts(at('3,400'))).toEqual([])
  expect(roleNeeds(at('3,401')).syslog).toBe(3)
  expect(roleCapacityAlerts(at('3,401'))).toEqual([{
    role: 'syslog',
    text: 'Syslog is at 85% of what its 2 machines take',
    percent: 85,
    actions: ['add-machine'],
  }])
})

test('a role with one machine, or none, says so', () => {
  // 13 machines are in: the 12 SNMP machines the plan asks for and the first flow machine. That one
  // takes 2,000 a second at one core against the 12,000 expected, which is 600%, and syslog has no
  // machine yet, so it has no use to give and says so. The one flow machine is past what it takes,
  // so it is named, and the role with none names nobody. The line about the one flow machine does not
  // repeat the 600% of the alert's own text.
  expect(roleCapacityAlerts(startedWith(13))).toEqual([
    {
      role: 'flow',
      text: 'Flow is at 600% of what its 1 machine takes',
      percent: 600,
      actions: ['add-machine'],
      nearText: `${nameOf(13)} is the only flow machine. `
        + 'Point some of its devices at the machine you add, once it connects.',
    },
    { role: 'syslog', text: 'Syslog has no machines yet', percent: 100, actions: ['add-machine'] },
  ])
})

test('a role that is off and holds no machine never alerts', () => {
  // The customer turns syslog off once monitoring runs, and the two syslog machines are given up as
  // failover machines. Syslog needs none and holds none, so it has no use and nothing to say.
  const off = settle(applyLiveMonitor(setSyslog(startedFleet(), false)))
  expect(roleNeeds(off).syslog).toBe(0)
  expect(off.fleet.roles.syslog).toEqual([])
  expect(roleCapacityAlerts(off)).toEqual([])
})

test('machines that stopped responding raise no alert', () => {
  // Two SNMP machines fail with no failover machine left to take their work (it is down too), so
  // they keep their slots. A failure is the recovery banner's to say: a role counts every machine
  // that holds it, whatever its status, so SNMP polling stays at 80% of its 12 machines.
  const fleet = startedFleet()
  expect(roleCapacityAlerts(withOffline(fleet, [nameOf(11), nameOf(12), nameOf(23)]))).toEqual([])
  // One of the two syslog machines down does not put syslog at 150% either.
  expect(roleCapacityAlerts(withOffline(fleet, [nameOf(21)]))).toEqual([])
})

// The same, with the real failMachine and not a status edited by hand: the roles it leaves behind,
// the takeover and the failed machine moved to the failover list, still raise no alert.
test('a real failure raises no alert, taken over or waiting', () => {
  // -13 holds flow's first slot, and the failover machine -23 takes it over.
  const taken = failMachine(startedFleet(), nameOf(13))
  expect(taken.fleet.roles.flow[0]).toBe(nameOf(23))
  expect(roleCapacityAlerts(taken)).toEqual([])

  // -12 fails next with no failover machine free: it keeps its SNMP slot and its work waits.
  const waiting = failMachine(taken, nameOf(12))
  expect(roleOf(waiting, nameOf(12))).toEqual({ role: 'snmp', slot: 11 })
  expect(roleCapacityAlerts(waiting)).toEqual([])
})

test('every role that is full alerts, in the order roles are given out', () => {
  const grown = applyLiveMonitor(setSyslogRate(dataCenterEvery30(startedFleet()), '3,500'))
  const alerts = roleCapacityAlerts(raiseFlowVolume(grown))
  expect(alerts.map(({ role, percent }) => [role, percent])).toEqual([
    ['snmp', 90], ['flow', 94], ['syslog', 88],
  ])
})

// The machine that joins next fills the first role that is short of a machine, in the order roles are
// given out (settleRoles): SNMP polling, then flow, then syslog. So when more than one role alerts, one
// line says so, and only the first role short can say the next machine takes its work.
const FILL_ORDER = 'Machines that join fill SNMP polling first, then flow, then syslog.'

test('with one role short the next machine takes its work, and no line is needed', () => {
  // Raised flow is the only alert: flow is short a ninth machine and the roles before it are full.
  const raised = raiseFlowVolume(startedFleet())
  expect(roleCapacityAlerts(raised).map(({ role }) => role)).toEqual(['flow'])
  expect(fillOrderLine(raised)).toBeNull()
  expect(takesNextMachine(raised, 'flow')).toBe(true)
  expect(takesNextMachine(raised, 'snmp')).toBe(false)
  expect(takesNextMachine(raised, 'syslog')).toBe(false)
})

test('with SNMP polling and flow both short, the line is given and only SNMP polling takes the next', () => {
  // 10 machines, all polling SNMP where the plan asks for 12: SNMP is two short, and flow and syslog
  // have no machine yet. The next machine to join polls SNMP.
  const ten = startedWith(10)
  expect(roleCapacityAlerts(ten).map(({ role }) => role)).toEqual(['snmp', 'flow', 'syslog'])
  expect(fillOrderLine(ten)).toBe(FILL_ORDER)
  expect(takesNextMachine(ten, 'snmp')).toBe(true)
  expect(takesNextMachine(ten, 'flow')).toBe(false)
  expect(takesNextMachine(ten, 'syslog')).toBe(false)
})

test('with flow and syslog short, flow takes the next machine', () => {
  // 13 machines: the 12 SNMP machines the plan asks for and the first flow machine. SNMP polling is
  // full, so the next machine joins flow, which is short, and syslog comes after it.
  const thirteen = startedWith(13)
  expect(roleCapacityAlerts(thirteen).map(({ role }) => role)).toEqual(['flow', 'syslog'])
  expect(fillOrderLine(thirteen)).toBe(FILL_ORDER)
  expect(takesNextMachine(thirteen, 'flow')).toBe(true)
  expect(takesNextMachine(thirteen, 'syslog')).toBe(false)
})

test('the machine that joins lands in the role takesNextMachine names', () => {
  // The role the next machine takes is the first short, or none: with no role short the machine
  // joins as another failover machine.
  const ROLES = ['snmp', 'flow', 'syslog'] as const
  const states = [
    startedWith(10), startedWith(12), startedWith(13), raiseFlowVolume(startedFleet()), startedFleet(),
  ]
  for (const before of states) {
    const named = ROLES.filter((role) => takesNextMachine(before, role))
    const after = joinMachine(before)
    const joiner = after.machines[after.machines.length - 1].name
    expect(roleOf(after, joiner)?.role).toBe(named[0] ?? 'failover')
    expect(named.length).toBeLessThanOrEqual(1)
  }
})

test('with no role short, the next machine takes no role, and there is no line', () => {
  const fleet = startedFleet()
  expect(roleCapacityAlerts(fleet)).toEqual([])
  expect(fillOrderLine(fleet)).toBeNull()
  for (const role of ['snmp', 'flow', 'syslog'] as const) {
    expect(takesNextMachine(fleet, role)).toBe(false)
  }
})

// The Ping only role. A core takes 10,300 devices that are only pinged, which does not follow the
// polling settings, and the role alerts at 90% of that as every role does, though the plan asks for a
// machine for every 8,750. Its alert is the one a role with no address and nothing to poll less often
// has: add a machine.
const pingOnly = (s: NetworkAgentState, devices: number): NetworkAgentState => ({
  ...s,
  review: { ...s.review, pingOnly: monitoredLoads(s).slice(0, devices).map((l) => l.device.id) },
})

// The whole fleet with 58 devices moved to ping only after monitoring started: the plan asks for a
// Ping only machine and none is in.
const pingingFleet = (devices = 58): NetworkAgentState => pingOnly(startedFleet(), devices)

// A fleet of 24 machines, the 24th the Ping only machine, started, with `devices` only pinged.
const withPingMachine = (devices: number): NetworkAgentState => {
  const joined = joinMachine(pingOnly(startedFleet(), 58))
  expect(roleOf(joined, nameOf(24))).toEqual({ role: 'ping', slot: 0 })
  return pingOnly(joined, devices)
}

test('one core pings 10,300 devices, whatever the polling settings, and the plan asks 8,750 of a machine', () => {
  const base = startedFleet()
  // Like the other roles' figure, it is all a machine has and not what the plan fills it to.
  expect(takesOne(base, 'ping')).toBe(10300)
  expect(PING_PER_MACHINE).toBe(8750)
  expect(PING_PER_MACHINE).toBeLessThan(takesOne(base, 'ping'))
  // SNMP polling's figure follows the settings and Ping only's does not.
  const slow = pollEvery(base, 120)
  expect(takesOne(slow, 'snmp')).toBeGreaterThan(takesOne(base, 'snmp'))
  expect(takesOne(slow, 'ping')).toBe(10300)
  const others = [takesOne(base, 'snmp'), takesOne(base, 'flow'), takesOne(base, 'syslog')]
  expect(others).toEqual([1030, 2000, 2000])
})

test('a Ping only role no machine holds alerts, and offers a machine and nothing else', () => {
  const s = pingingFleet()
  expect(roleNeeds(s).ping).toBe(1)
  expect(roleCapacityAlerts(s)).toEqual([{
    role: 'ping',
    text: 'Ping only has no machines yet',
    percent: 100,
    actions: ['add-machine'],
  }])
  expect(takesNextMachine(s, 'ping')).toBe(true)
  expect(takesNextMachine(s, 'snmp')).toBe(false)
})

test("a Ping only machine's use is its devices over the 10,300 a core takes", () => {
  // 58 devices are 1% of it, and 8,050 are 78%: the plan still says one machine takes 8,750 and
  // asks for one, so neither alerts.
  expect(roleCapacityAlerts(withPingMachine(58))).toEqual([])
  const near = withPingMachine(8050)
  expect(roleNeeds(near).ping).toBe(1)
  expect(roleCapacityAlerts(near)).toEqual([])
  expect(provisionRows(near).find(({ role }) => role === 'ping')?.takes).toBe('~8,750')
})

test('a Ping only machine alerts when the plan needs a second, at the use of its core', () => {
  // 8,751 devices need two machines and one holds the role: it is short, at 85% of what it takes.
  const s = withPingMachine(8751)
  expect(roleNeeds(s).ping).toBe(2)
  expect(roleCapacityAlerts(s)).toEqual([{
    role: 'ping',
    text: 'Ping only is at 85% of what its 1 machine takes',
    percent: 85,
    actions: ['add-machine'],
  }])
  // With every one of the 9,870 devices pinged, the one machine is at 96%.
  expect(roleCapacityAlerts(withPingMachine(9870)).map(({ percent }) => percent)).toEqual([96])
})

test('9,500 devices on the one Ping only machine read 92% of what it takes', () => {
  // 9,500 devices are only pinged: the plan asks for two machines (8,750 each) and one holds the
  // role, so it takes them all, 92% of the 10,300 a core pings. Its card says so too.
  const s = withPingMachine(9500)
  expect(roleNeeds(s).ping).toBe(2)
  expect(roleCapacityAlerts(s)).toEqual([{
    role: 'ping',
    text: 'Ping only is at 92% of what its 1 machine takes',
    percent: 92,
    actions: ['add-machine'],
  }])
  expect(machineShare(s, nameOf(24))?.text).toBe('9,500 devices')
})

test('polling less often counts SNMP machines only, and Ping only never offers it', () => {
  // SNMP off by default and the HQ's three profiles polled by SNMP (466 devices): SNMP polling needs
  // one machine, with half the polling still needing one, and the other 9,404 devices are pinged, which
  // takes two Ping only machines. With neither role held by a machine, both alert (as flow and syslog
  // do, which are left out). The effect line of SNMP polling counts its own machines (1), not the
  // plan's, and Ping only has none.
  const first = startedWith(1)
  const off = setDefault(first, 'snmp', { on: false, seconds: 60 })
  const hq = HQ_ONLY.reduce((now, id) => setOverride(now, id, 'snmp', 60), off)
  const bare = { ...hq, fleet: { ...hq.fleet, roles: { ...hq.fleet.roles, snmp: [], ping: [] } } }
  expect(roleNeeds(bare)).toMatchObject({ snmp: 1, ping: 2 })
  const polling = roleCapacityAlerts(bare).filter(({ role }) => role === 'snmp' || role === 'ping')
  expect(polling).toEqual([
    {
      role: 'snmp',
      text: 'SNMP polling has no machines yet',
      percent: 100,
      actions: ['add-machine', 'poll-less'],
      pollLessText: 'Polling every 2 min would still need 1 machine',
    },
    { role: 'ping', text: 'Ping only has no machines yet', percent: 100, actions: ['add-machine'] },
  ])
})

test('the order line names Ping only when the plan has the role, and takes the machine that joins', () => {
  // Ping only is given before flow: with flow raised past what its eight take and 58 devices moved to
  // ping only, both are short, the line says the order with Ping only second, and the next machine
  // joins Ping only.
  const both = raiseFlowVolume(pingingFleet())
  expect(roleCapacityAlerts(both).map(({ role }) => role)).toEqual(['ping', 'flow'])
  expect(fillOrderLine(both)).toBe(
    'Machines that join fill SNMP polling first, then ping only, then flow, then syslog.',
  )
  expect(takesNextMachine(both, 'ping')).toBe(true)
  expect(takesNextMachine(both, 'flow')).toBe(false)
  const after = joinMachine(both)
  expect(roleOf(after, after.machines[after.machines.length - 1].name)?.role).toBe('ping')
  // One alert alone needs no line, and a plan with no Ping only role keeps the line it had.
  expect(fillOrderLine(pingingFleet())).toBeNull()
  expect(fillOrderLine(startedWith(10))).toBe(FILL_ORDER)
})

// Clusters (07, Task 5). Data center keeps 4,000 flow records and 800 syslog messages a second on
// machines of its own: 3 flow machines and 1 syslog machine. dcLive has all its machines in, the
// setup's too; dcPartlyLive has its k SNMP polling machines and 2 of the 3 flow machines, none for
// syslog. Each takes a few seconds to build, so each is built on first use and shared, as no test
// below changes a state in place.
let dcBuilt: NetworkAgentState | undefined
function dc(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}
let dcPartBuilt: NetworkAgentState | undefined
function dcPart(): NetworkAgentState {
  if (dcPartBuilt === undefined) dcPartBuilt = dcPartlyLive()
  return dcPartBuilt
}

const DC = ['data-center']

test('Data center with all its machines, and the setup with all its own, has no alert of any kind', () => {
  expect(roleCapacityAlerts(dc())).toEqual([])
  expect(clusterCapacityAlerts(dc())).toEqual([])
})

test("the setup's flow counts its own machines only, and not Data center's", () => {
  // 8 flow machines are in, the setup's 5 (8,000 records a second) and Data center's 3. Raised to 15,000
  // the setup's alone are at 150% of the 10,000 its 5 take, not 94% of the 16,000 all 8 take.
  const raised = raiseFlowVolume(dc())
  expect(raised.fleet.roles.flow).toHaveLength(8)
  const [alert, ...others] = roleCapacityAlerts(raised)
  expect(others).toEqual([])
  expect(alert.text).toBe('Flow is at 150% of what its 5 machines take')
  expect(alert.percent).toBe(150)
  // It names the setup's machines, none of Data center's, and raising the setup's flow leaves Data
  // center's own machines at 4,000 of the 6,000 their 3 take.
  for (const name of dcFlow(raised)) expect(alert.nearText).not.toContain(name)
  expect(clusterCapacityAlerts(raised)).toEqual([])
})

test("the setup's SNMP polling counts its own machines only, and not Data center's", () => {
  const s = pollEvery(dc(), 30)
  const own = placesOf(s, 'snmp', null).length
  // Data center's machines are in the list too, so counting every machine would say another number.
  expect(s.fleet.roles.snmp.length).toBeGreaterThan(own)
  const alert = roleCapacityAlerts(s).find(({ role }) => role === 'snmp')
  expect(alert?.text).toMatch(new RegExp(`^SNMP polling is at \\d+% of what its ${own} machines take$`))
})

test("fillOrderLine counts the setup's alerts and not the clusters'", () => {
  // The setup's flow is full and Data center's flow and syslog are short, so three alerts in all, but
  // the order of the roles is about the setup's roles, of which one alerts.
  const raised = raiseFlowVolume(dcPart())
  expect(roleCapacityAlerts(raised)).toHaveLength(1)
  expect(clusterCapacityAlerts(raised)).toHaveLength(2)
  expect(fillOrderLine(raised)).toBeNull()
})

test("a cluster's flow short of a machine says its 2 are full, and its syslog with none says so", () => {
  const [one, two] = dcFlow(dcPart())
  expect(dcFlow(dcPart())).toHaveLength(2)
  expect(roleCapacityAlerts(dcPart())).toEqual([])
  expect(clusterCapacityAlerts(dcPart())).toEqual([
    {
      role: 'flow',
      text: "Data center's flow is at 100% of what its 2 machines take",
      percent: 100,
      actions: ['add-machine'],
      clusters: DC,
      nearText: `${one} and ${two} are each at 100% of what one machine takes. ${POINT_SOME_OF_THEIR}`,
    },
    {
      role: 'syslog',
      text: "Data center's syslog has no machines yet",
      percent: 100,
      actions: ['add-machine'],
      clusters: DC,
    },
  ])
})

test("the machines a cluster joins fill its flow and then its syslog, and clear their alerts", () => {
  const flowFull = joinMachine(dcPart(), { clusters: DC })
  expect(dcFlow(flowFull)).toHaveLength(3)
  expect(clusterCapacityAlerts(flowFull).map(({ text }) => text)).toEqual([
    "Data center's syslog has no machines yet",
  ])
  const all = joinMachine(flowFull, { clusters: DC })
  expect(clusterCapacityAlerts(all)).toEqual([])
})

test("a cluster's one flow machine says it is the only one, and its machine in the singular", () => {
  // Data center with its k SNMP polling machines and one for flow, monitoring started on what fits.
  let s = withDataCenter()
  const [{ machines }] = clusterPlans(s)
  for (let i = 0; i < machines + 1; i++) s = joinMachine(s, { clusters: DC })
  const started = settle(startRoles(s))
  const [flow] = clusterCapacityAlerts(started)
  const [only] = dcFlow(started)
  expect(flow.text).toBe("Data center's flow is at 200% of what its 1 machine takes")
  expect(flow.nearText).toBe(
    `${only} is the only flow machine. `
      + 'Point some of its devices at the machine you add, once it connects.',
  )
})

test('no cluster alerts before monitoring has started', () => {
  const joined = joinMachine(withDataCenter(), { clusters: DC })
  expect(joined.golive.started).toBe(false)
  expect(clusterCapacityAlerts(joined)).toEqual([])
})

test('a cluster with no machine has no alert: it is waiting for one, which the Overview says', () => {
  const s = withClustersLive()
  expect(s.golive.started).toBe(true)
  expect(clusterCapacityAlerts(s)).toEqual([])
})

// West (10.64.0.0/22, 868 devices) and North (10.64.4.0/22, 852), started, with their machines.
const WEST_NORTH = ['west', 'north']
const SHARED = 'West and North need more than this machine takes. Set up another machine for one of them.'

test('West and North on a machine of their own each are at 84% and 83%, so there is no alert', () => {
  const s = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['north'] })
  expect(clusterGroups(s).map(({ clusterIds }) => clusterIds)).toEqual([['west'], ['north']])
  expect(clusterCapacityAlerts(s)).toEqual([])
})

test('West and North sharing one machine need more than it takes, as one alert for both', () => {
  const s = joinMachine(withClustersLive(), { clusters: WEST_NORTH })
  // 1,720 devices on the one machine that takes 1,030: 167%, though the plan counts 2 machines.
  expect(clusterCapacityAlerts(s)).toEqual([
    { role: 'snmp', text: SHARED, percent: 167, actions: ['add-machine'], clusters: WEST_NORTH },
  ])
})

test("a cluster that needs more than its machines hold alerts at 90%, not for being short", () => {
  // Polled every 30 s each device loads twice as much, so West's 868 devices load 1,736 of the 1,030
  // its one machine takes: its alert says its one machine "takes".
  const s = pollEvery(joinMachine(withClustersLive(), { clusters: ['west'] }), 30)
  const [west] = clusterCapacityAlerts(s)
  expect(west.text).toBe('West is at 169% of what its 1 machine takes')
  expect(west.percent).toBe(169)
  expect(west.clusters).toEqual(['west'])
  expect(west.actions).toEqual(['add-machine'])
})

test('a shared group is not short of its machines until it is at 90%, whatever its plan counts', () => {
  // The plan counts a machine for each cluster (2), and the shared machine is one, but 232 devices
  // are 23% of what it takes.
  const pair = ['stores-north', 'stores-south']
  const s = joinMachine(settle(startRoles(smallClusters())), { clusters: pair })
  const [group] = clusterGroups(s)
  expect([group.clusterIds, group.machines.length, group.needs]).toEqual([pair, 1, 2])
  expect(clusterCapacityAlerts(s)).toEqual([])
})

// The two small clusters, Stores north and Stores south, on one machine named for both, monitoring
// started: 232 devices together, 23% of what the machine takes.
const PAIR = ['stores-north', 'stores-south']
const sharingPair = (): NetworkAgentState =>
  joinMachine(settle(startRoles(smallClusters())), { clusters: PAIR })

test('growing the small clusters makes the machine they share too small for them, at 90%', () => {
  const small = sharingPair()
  expect(clusterCapacityAlerts(small)).toEqual([])
  const grown = growSmallClusters(small)
  expect(grown.fleet.grownClusters).toEqual(PAIR)
  const [group] = clusterGroups(grown)
  expect([group.devices, group.load]).toEqual([232, 928])
  expect(clusterCapacityAlerts(grown)).toEqual([{
    role: 'snmp',
    text: 'Stores north and Stores south need more than this machine takes. '
      + 'Set up another machine for one of them.',
    percent: 90,
    actions: ['add-machine'],
    clusters: PAIR,
  }])
})

test('growing twice changes nothing, and neither does it when no cluster is small', () => {
  const grown = growSmallClusters(sharingPair())
  expect(growSmallClusters(grown)).toBe(grown)
  // West and North take most of a machine each, and Data center keeps flow and syslog.
  const bigClusters = withClustersLive()
  expect(growSmallClusters(bigClusters)).toBe(bigClusters)
  expect(growSmallClusters(dcPart())).toBe(dcPart())
})

test('growing adds to the clusters already grown, and keeps them', () => {
  const small = sharingPair()
  const grown = growSmallClusters({ ...small, fleet: { ...small.fleet, grownClusters: ['other'] } })
  expect(grown.fleet.grownClusters).toEqual(['other', ...PAIR])
})

// A machine for one of two sharing clusters (Q25): a cluster's own machine comes first, so the way
// out the alert tells the customer, "Set up another machine for one of them", takes its slot. The
// pair share nyc-netagent-02 (the first machine, -01, polls for the setup); a machine joined next is -03.
const [SHARING_MACHINE, NEXT_MACHINE] = [nameOf(2), nameOf(3)]
const [NORTH, SOUTH] = PAIR

test('a machine named for one of two sharing clusters polls it, and the shared machine keeps the other', () => {
  const grown = growSmallClusters(sharingPair())
  expect(clusterCapacityAlerts(grown).map(({ percent }) => percent)).toEqual([90])
  const s = joinMachine(grown, { clusters: [SOUTH] })
  // The new machine holds Stores south's SNMP polling, as its first place.
  expect(roleOf(s, NEXT_MACHINE)?.role).toBe('snmp')
  expect(placesOf(s, 'snmp', SOUTH)[0]).toBe(roleOf(s, NEXT_MACHINE)?.slot)
  // The shared machine polls Stores north's block alone, and the new one Stores south's.
  const [north, south] = clusterPlans(s)
  expect(clusterShares(s)).toMatchObject({ [SHARING_MACHINE]: north.devices, [NEXT_MACHINE]: south.devices })
  // The two are no longer a group, and nothing alerts: each is at 45% of what its machine takes.
  expect(clusterGroups(s).map(({ clusterIds, machines }) => [clusterIds, machines])).toEqual([
    [[NORTH], [SHARING_MACHINE]], [[SOUTH], [NEXT_MACHINE]],
  ])
  expect(clusterCapacityAlerts(s)).toEqual([])
})

test('a second machine named for both of the sharing clusters holds no role, and the alert stays', () => {
  const grown = growSmallClusters(sharingPair())
  const s = joinMachine(grown, { clusters: PAIR })
  expect(roleOf(s, NEXT_MACHINE)).toBeNull()
  expect(s.fleet.roles).toEqual(grown.fleet.roles)
  expect(clusterCapacityAlerts(s)).toEqual(clusterCapacityAlerts(grown))
  expect(clusterGroups(s)).toEqual(clusterGroups(grown))
})

test('a machine named for both clusters, once each has a machine of its own, holds no role', () => {
  const own = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['north'] })
  const s = joinMachine(own, { clusters: WEST_NORTH })
  expect(roleOf(s, nameOf(4))).toBeNull()
  expect(s.fleet.roles).toEqual(own.fleet.roles)
  expect(clusterGroups(s).map(({ clusterIds }) => clusterIds)).toEqual([['west'], ['north']])
  expect(clusterCapacityAlerts(s)).toEqual(clusterCapacityAlerts(own))
})

test('the small pair, not grown, still polls on the one machine they share', () => {
  const s = sharingPair()
  const [north, south] = clusterPlans(s)
  expect(roleOf(s, SHARING_MACHINE)?.role).toBe('snmp')
  expect(clusterShares(s)[SHARING_MACHINE]).toBe(north.devices + south.devices)
  const [group, ...others] = clusterGroups(s)
  expect([group.clusterIds, group.machines, group.needs, others]).toEqual([PAIR, [SHARING_MACHINE], 2, []])
  expect(clusterCapacityAlerts(s)).toEqual([])
})

test('a shared machine no cluster needs any more is given up, and each cluster polls on its own', () => {
  // The grown pair has outgrown the machine they share. Stores south's own machine joined, and then
  // Stores north's: the shared machine has nothing left to poll.
  const south = joinMachine(growSmallClusters(sharingPair()), { clusters: [SOUTH] })
  const s = settle(joinMachine(south, { clusters: [NORTH] }))
  expect(roleOf(s, SHARING_MACHINE)).toBeNull()
  expect(roleOf(s, NEXT_MACHINE)?.role).toBe('snmp')
  expect(roleOf(s, nameOf(4))?.role).toBe('snmp')
  expect(clusterGroups(s).map(({ clusterIds }) => clusterIds)).toEqual([[NORTH], [SOUTH]])
})

test('a machine named for one of two clusters the shared machine takes is for its flow, not its polling', () => {
  // The pair take a /25 each, as before, and Stores north keeps 500 flow records a second on machines
  // of its own. The machine they share is at 23% of what it takes, so it goes on polling both, and
  // the machine named for Stores north alone takes its flow (Q25: only a shared machine the clusters
  // have outgrown is passed over for the cluster's own).
  const keeping = savedCluster(sampleReady(), 'Stores north', '10.64.60.0/25', {
    flow: true, flowRate: '500',
  })
  const pair = settle(skipDiscovery(startDiscovery(
    savedCluster(keeping, 'Stores south', '10.64.60.128/25'),
  )))
  const shared = joinMachine(settle(startRoles(pair)), { clusters: PAIR })
  const s = joinMachine(shared, { clusters: [NORTH] })
  expect(roleOf(s, NEXT_MACHINE)?.role).toBe('flow')
  expect(roleOf(s, SHARING_MACHINE)?.role).toBe('snmp')
  const [north, south] = clusterPlans(s)
  expect(clusterShares(s)[SHARING_MACHINE]).toBe(north.devices + south.devices)
  expect(clusterGroups(s).map(({ clusterIds, machines }) => [clusterIds, machines])).toEqual([
    [PAIR, [SHARING_MACHINE]],
  ])
  expect(clusterCapacityAlerts(s)).toEqual([])
})

// A cluster whose flow moved onto machines of its own after go live (carriedClusters, 09 Task 1b):
// Data center (10.10.0.0/20 and 10.10.16.0/21, 4,000 flow records a second) is added to the whole fleet,
// started, and saved, so the setup's machines carry its flow until its own take it. Its plan: 3 SNMP
// polling machines, then 3 for flow, in the order the machines that join are given work. Until they are
// in its alert reads only what its own machines hold, so being short of machines, which the carry is,
// says nothing of its own here: the Overview's problem says the rest (fleetAlerts.ts).
const dcCarried = (): NetworkAgentState => {
  let s = addCluster(startedFleet(), 'Data center')
  s = setClusterTargets(s, 'data-center', '10.10.0.0/20\n10.10.16.0/21')
  return applyLiveMonitor(setClusterFlowRate(setClusterFlow(s, 'data-center', true), 'data-center', '4000'))
}

const withDcJoined = (s: NetworkAgentState, count: number): NetworkAgentState => {
  let joined = s
  for (let i = 0; i < count; i++) joined = joinMachine(joined, { clusters: DC })
  return joined
}

test("a carried cluster's flow with no machine of its own has no alert, as the setup's machines carry it", () => {
  const s = dcCarried()
  expect(carriedClusters(s)).toHaveLength(1)
  expect(placesOf(s, 'flow', 'data-center')).toHaveLength(0)
  expect(clusterCapacityAlerts(s)).toEqual([])
})

test("a carried cluster's alert reads what its machines hold, so its first of 3 flow machines is not full", () => {
  const s = dcCarried()
  const first = withDcJoined(s, clusterPlans(s)[0].machines + 1)
  expect(placesOf(first, 'flow', 'data-center')).toHaveLength(1)
  // Its 4,000 over the one machine would be 200%, but the machine holds 1,333 of it, 67% of what it takes.
  expect(clusterCapacityAlerts(first)).toEqual([])
  expect(clusterCapacityAlerts(withDcJoined(first, 1))).toEqual([])
})

test('with every place held the carry is over, and its 4,000 over 3 machines is 67%, no alert', () => {
  const s = dcCarried()
  const all = withDcJoined(s, clusterPlans(s)[0].machines + 3)
  expect(carriedClusters(all)).toEqual([])
  expect(clusterCapacityAlerts(all)).toEqual([])
})

// A cluster added after go live that is short of its SNMP polling machines (09 phase review I2): the
// devices whose block has no machine are still polled by the setup's machines (carriedOver), so the
// alert reads what the machines in hold and not the whole cluster over them. Data center's plan is 3
// SNMP polling machines for its 2,280 devices; the first holds 710 of them.
test("a cluster added after go live says nothing of its SNMP polling while its machines join", () => {
  const s = dcCarried()
  for (const count of [1, 2]) {
    const joined = withDcJoined(s, count)
    expect(clusterGroups(joined)[0].machines).toHaveLength(count)
    // Devices are still carried by the setup's machines, and the whole cluster's load is over what
    // the machines in take (221% with one in, 111% with two).
    expect(carriedOver(joined).length).toBeGreaterThan(0)
    expect(clusterCapacityAlerts(joined)).toEqual([])
  }
  expect(carriedOver(withDcJoined(s, 3))).toEqual([])
  expect(clusterCapacityAlerts(withDcJoined(s, 3))).toEqual([])
})

test('a cluster in force at go live with part of its SNMP polling machines in alerts as it did', () => {
  // Data center kept its flow and syslog from the start and nothing is carried for it, so its 2,280
  // devices read over the one machine in, 221% of what it takes, and over two, 111%.
  const started = withDataCenterLive()
  expect(carriedOver(started)).toEqual([])
  const one = joinMachine(started, { clusters: DC })
  expect(clusterCapacityAlerts(one)[0]).toMatchObject({
    role: 'snmp', percent: 221, text: 'Data center is at 221% of what its 1 machine takes',
  })
  const two = joinMachine(one, { clusters: DC })
  expect(clusterCapacityAlerts(two)[0]).toMatchObject({
    role: 'snmp', percent: 111, text: 'Data center is at 111% of what its 2 machines take',
  })
})

// West (10.64.0.0/22, 868 devices) and North (10.64.4.0/22, 852) added after go live and saved, the
// two taking one machine named for both. West is grown (`fleet.grownClusters`): its devices load four
// times, so its plan needs 7 machines and its carried devices count at four times, as clusterPlan's
// tests have them.
const westNorthAdded = (grown: string[]): NetworkAgentState => {
  const west = setClusterTargets(addCluster(startedFleet(), 'West'), 'west', '10.64.0.0/22')
  const both = setClusterTargets(addCluster(west, 'North'), 'north', '10.64.4.0/22')
  const added = applyLiveMonitor(both)
  return { ...added, fleet: { ...added.fleet, grownClusters: grown } }
}

test("a grown cluster's carried devices are left out at four times the load, so its one machine is not full", () => {
  const s = joinMachine(westNorthAdded(['west']), { clusters: ['west'] })
  // The setup's machines carry West's other 752 devices and all of North's 852, which has no machine.
  expect(carriedOver(s)).toHaveLength(752 + 852)
  // Its 3,472 over the one machine would read 337%. Left out at one times each, 2,720 would still read 264%.
  expect(clusterCapacityAlerts(s)).toEqual([])
})

test('a grown cluster mid-carry still alerts when the machine it shares holds more than it takes', () => {
  const s = joinMachine(westNorthAdded(['west']), { clusters: ['west', 'north'] })
  expect(carriedOver(s)).toHaveLength(752)
  // The shared machine holds West's first block, 464 of its load, and North's 852: 1,316 of the 1,030
  // it takes, 128%. The 3,008 of West's load that the setup's machines carry is not on it.
  expect(clusterCapacityAlerts(s)).toEqual([{
    role: 'snmp',
    text: 'West and North need more than this machine takes. Set up another machine for one of them.',
    percent: 128,
    actions: ['add-machine'],
    clusters: ['west', 'north'],
  }])
})

// Data center kept its syslog (800 messages a second, no machine of its own) from go live and not its
// flow; its flow is turned on after go live, 4,000 a second (1b-iii minor 2(a)).
const dcSyslogThenFlow = (): NetworkAgentState => {
  const kept = savedCluster(sampleReady(), 'Data center', '10.10.0.0/20\n10.10.16.0/21', {
    syslog: true, syslogRate: '800',
  })
  const started = settle(startRoles(settle(skipDiscovery(startDiscovery(kept)))))
  const flow = setClusterFlowRate(setClusterFlow(started, 'data-center', true), 'data-center', '4000')
  return applyLiveMonitor(flow)
}

test("a carried cluster's other kind, which it kept from the start, still has no machines yet", () => {
  const s = dcSyslogThenFlow()
  expect(carriedClusters(s).map(({ kinds }) => kinds)).toEqual([['flow']])
  expect(clusterCapacityAlerts(s)).toEqual([{
    role: 'syslog',
    text: "Data center's syslog has no machines yet",
    percent: 100,
    actions: ['add-machine'],
    clusters: DC,
  }])
})
