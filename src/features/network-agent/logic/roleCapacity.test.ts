import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { devicesInRange, setPolling } from './devices'
import { applyLiveMonitor } from './discovery'
import { addEveryMachine, joinMachine } from './joining'
import { setFlowRate, setSyslogRate } from './monitor'
import { raiseFlowVolume, roleCapacityAlerts } from './roleCapacity'
import { roleOf } from './roles'
import { roleNeeds } from './sizing'
import { discovered, settle, startedFleet } from './testStates'

// The tests of the capacity alerts per role (step 7) and of the Demo's raised flow, on the
// presenter's sample with its whole plan joined and started: 23 machines, with 9,870 devices over
// 12 SNMP machines (80% of the 1,030 each takes), 12,000 flow records a second over 8 (75% of the
// 2,000 each takes) and 3,000 syslog messages a second over 2 (75%).

beforeEach(() => localStorage.clear())

const nameOf = (n: number): string => `nyc-netagent-${String(n).padStart(2, '0')}`

// The same demo with these machines not responding. Their roles stay, as a failed machine's does
// while no failover machine has taken its work.
const withOffline = (s: NetworkAgentState, names: string[]): NetworkAgentState => ({
  ...s,
  machines: s.machines.map((machine) =>
    names.includes(machine.name) ? { ...machine, status: 'offline' as const } : machine,
  ),
})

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
  // Two of the 12 SNMP machines have stopped responding and no machine has taken their work. The 10
  // that answer take 10,300 devices at 1,030 each, so SNMP polling is at 96%. Polling every 2 min
  // would need 6 machines, half of 12.
  const down = withOffline(startedFleet(), [nameOf(11), nameOf(12)])
  expect(roleCapacityAlerts(down)).toEqual([{
    role: 'snmp',
    text: 'SNMP polling is at 96% of what its 10 machines take',
    percent: 96,
    actions: ['add-machine', 'poll-less'],
    pollLessText: 'would need 6 machines',
  }])
})

test("SNMP's capacity follows the polling settings", () => {
  // The data center's 1,420 devices polled every 30 s each load twice what they did, so a machine
  // takes 900 devices and not 1,030. The plan asks for 15 SNMP machines, and the 12 are at 91%.
  // Polling half as often would need 7.
  const fleet = startedFleet()
  const fast = setPolling(fleet, devicesInRange(fleet, '10.10.0.0/20') ?? [], 30)
  expect(roleNeeds(fast).snmp).toBe(15)
  expect(roleCapacityAlerts(fast)).toEqual([{
    role: 'snmp',
    text: 'SNMP polling is at 91% of what its 12 machines take',
    percent: 91,
    actions: ['add-machine', 'poll-less'],
    pollLessText: 'would need 7 machines',
  }])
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

test('90% is enough for an alert and 89% is not', () => {
  // One of the eight flow machines has stopped responding, so the seven that answer take 14,000 a
  // second at one core each. 12,600 is 90% of that and 12,500 is 89%. Eight machines are what both
  // need, so no machine is short and the use alone decides.
  const down = withOffline(startedFleet(), [nameOf(20)])
  const expecting = (rate: string): NetworkAgentState => applyLiveMonitor(setFlowRate(down, rate))
  expect(roleNeeds(expecting('12,600')).flow).toBe(8)
  expect(roleCapacityAlerts(expecting('12,600'))).toEqual([{
    role: 'flow',
    text: 'Flow is at 90% of what its 7 machines take',
    percent: 90,
    actions: ['add-machine'],
  }])
  expect(roleCapacityAlerts(expecting('12,500'))).toEqual([])
})

test('a role left with one machine, or none, says so', () => {
  // Seven of the eight flow machines stopped responding: the one left takes 2,000 a second of the
  // 12,000. With all eight down there is no use to give, so the alert says no machine is connected.
  const fleet = startedFleet()
  const flowMachines = fleet.fleet.roles.flow
  expect(roleCapacityAlerts(withOffline(fleet, flowMachines.slice(1)))).toEqual([{
    role: 'flow',
    text: 'Flow is at 600% of what its 1 machine takes',
    percent: 600,
    actions: ['add-machine'],
  }])
  expect(roleCapacityAlerts(withOffline(fleet, flowMachines))).toEqual([{
    role: 'flow',
    text: 'Flow has no machine connected',
    percent: 100,
    actions: ['add-machine'],
  }])
})

test('every role that is full alerts, in the order roles are given out', () => {
  const fleet = startedFleet()
  const fast = setPolling(fleet, devicesInRange(fleet, '10.10.0.0/20') ?? [], 30)
  const grown = applyLiveMonitor(setSyslogRate(fast, '3,500'))
  const alerts = roleCapacityAlerts(raiseFlowVolume(grown))
  expect(alerts.map(({ role, percent }) => [role, percent])).toEqual([
    ['snmp', 91], ['flow', 94], ['syslog', 88],
  ])
})
