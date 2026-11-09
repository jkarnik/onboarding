import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { applyLiveMonitor } from './discovery'
import { failMachine } from './failover'
import { addEveryMachine, joinMachine } from './joining'
import { setSyslog, setSyslogRate } from './monitor'
import { collectorPlan } from './plan'
import { setDefault, setOverride } from './polling'
import { raiseFlowVolume, roleCapacityAlerts } from './roleCapacity'
import { roleOf } from './roles'
import { roleNeeds } from './sizing'
import { DATA_CENTER_ONLY, discovered, nameOf, settle, startedFleet } from './testStates'

// The tests of the capacity alerts per role (step 7) and of the Demo's raised flow, on the
// presenter's sample with its whole plan joined and started: 23 machines, with 9,870 devices over
// 12 SNMP machines (80% of the 1,030 each takes), 12,000 flow records a second over 8 (75% of the
// 2,000 each takes) and 3,000 syslog messages a second over 2 (75%).

beforeEach(() => localStorage.clear())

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
  }])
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

  // A device that is only pinged loads the same whatever its interval, so with SNMP off for every
  // profile, by the default, the 9,870 devices need 2 SNMP machines either way. The one machine is
  // at 96% of the 1,030 it takes, and polling every 2 min would still need 2.
  const ping = setDefault(first, 'snmp', { on: false, seconds: 60 })
  expect(collectorPlan(ping).whatIf.collectors).toBe(roleNeeds(ping).snmp)
  expect(snmpAlert(ping)).toEqual({
    role: 'snmp',
    text: 'SNMP polling is at 96% of what its 1 machine takes',
    percent: 96,
    actions: ['add-machine', 'poll-less'],
    pollLessText: 'Polling every 2 min would still need 2 machines',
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
  // machine yet, so it has no use to give and says so.
  expect(roleCapacityAlerts(startedWith(13))).toEqual([
    {
      role: 'flow',
      text: 'Flow is at 600% of what its 1 machine takes',
      percent: 600,
      actions: ['add-machine'],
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
