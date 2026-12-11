import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { clusterPlans } from './clusterPlan'
import { startRoles } from './containers'
import { failMachine } from './failover'
import { joinMachine } from './joining'
import { machineGroups } from './machineGroups'
import { clusterMachines } from './places'
import { provisionRows } from './sizing'
import { dcJoined, fleetOf, lastMachine, nameOf, settle, withClustersLive } from './testStates'

beforeEach(() => localStorage.clear())

// The machines by group: a group for each row of the provision table (provisionRows), in its order,
// with the machines at the places of the row's role that work for the row's clusters, and the flow or
// syslog addresses they hold. The setup's rows are the machines of no cluster.

// Data center's machines, as dcJoined joins them (its k SNMP polling machines, 3 for flow and 1 for
// syslog), and the setup's own machines joined after them, as Task 2b's tests do: the first machine
// and 20 more.
function withSetupMachines(): NetworkAgentState {
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  return s
}

test("Data center's machines are in groups of its own, apart from the setup's", () => {
  const s = withSetupMachines()
  const k = clusterPlans(s)[0].machines
  const dc = clusterMachines(s, 'data-center')
  const groups = machineGroups(s)
  expect(groups.map(({ label }) => label)).toEqual(provisionRows(s).map(({ label }) => label))
  const group = (label: string) => groups.find((g) => g.label === label)!
  expect(group('SNMP polling · Data center')).toMatchObject({
    role: 'snmp', clusters: ['data-center'], names: dc.slice(0, k), addresses: [],
  })
  expect(group('Flow · Data center').names).toEqual(dc.slice(k, k + 3))
  expect(group('Flow · Data center').addresses.map(({ ip }) => ip)).toEqual([
    '10.30.1.31', '10.30.1.32', '10.30.1.33',
  ])
  expect(group('Syslog · Data center')).toMatchObject({ names: [dc[k + 3]] })
  expect(group('Syslog · Data center').addresses.map(({ ip }) => ip)).toEqual(['10.30.1.41'])
})

test("the setup's own groups hold the machines of no cluster, at the setup's addresses", () => {
  const s = withSetupMachines()
  const groups = machineGroups(s)
  const other = groups.find(({ label }) => label === 'Flow · Other devices')!
  expect(other).toMatchObject({ role: 'flow', clusters: [] })
  expect(other.names).toHaveLength(5)
  expect(other.names.some((name) => clusterMachines(s, 'data-center').includes(name))).toBe(false)
  expect(other.addresses.map(({ ip }) => ip)).toEqual([
    '10.20.0.31', '10.20.0.32', '10.20.0.33', '10.20.0.34', '10.20.0.35',
  ])
  // The first machine to join polls for the setup, and none of Data center's does.
  const rest = groups.find(({ label }) => label === 'SNMP polling · Devices in no cluster')!
  expect(rest).toMatchObject({ role: 'snmp', clusters: [] })
  expect(rest.names[0]).toBe(nameOf(1))
  expect(rest.names).toEqual(s.fleet.roles.snmp.filter((name) => !clusterMachines(s, 'data-center').includes(name)))
})

test('failover has every machine in its list, and no address', () => {
  const s = fleetOf(23)
  const failover = machineGroups(s).find(({ role }) => role === 'failover')!
  expect(failover).toEqual({
    role: 'failover', label: 'Failover', clusters: [], names: [nameOf(23)], addresses: [],
  })
  // With no cluster the groups are the setup's own, one for each role the plan has.
  expect(machineGroups(s).map(({ label, names }) => [label, names.length])).toEqual([
    ['SNMP polling', 12], ['Flow', 8], ['Syslog', 2], ['Failover', 1],
  ])
})

test('a machine named for two clusters is in their one shared group, once', () => {
  const s = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  const shared = lastMachine(s).name
  const groups = machineGroups(s)
  expect(groups.filter(({ names }) => names.includes(shared))).toEqual([{
    role: 'snmp', label: 'SNMP polling · West + North', clusters: ['west', 'north'],
    names: [shared], addresses: [],
  }])
  expect(groups.find(({ label }) => label === 'SNMP polling · Devices in no cluster')!.names).toEqual([nameOf(1)])
})

test('a place of a cluster stays in its group while a failover machine stands in', () => {
  // Monitoring has started on Data center's machines and the setup's. One of Data center's flow
  // machines fails and a failover machine takes its place, which is still the cluster's. The failed
  // machine waits in no role, so in no group, as a cluster's machine never takes failover, and the
  // failover machine that stands in is still the setup's: it is in failover's group too, last.
  let s = dcJoined()
  for (let i = 0; i < 25; i++) s = joinMachine(s)
  s = settle(startRoles(s))
  const failed = clusterMachines(s, 'data-center')[clusterPlans(s)[0].machines]
  const after = failMachine(s, failed)
  const [takeover] = after.recovery.takeovers
  expect(takeover).toMatchObject({ failed, role: 'flow', slot: 0 })
  const groups = machineGroups(after)
  const flow = groups.find(({ label }) => label === 'Flow · Data center')!
  expect(flow.names[0]).toBe(takeover.by)
  expect(groups.filter(({ names }) => names.includes(failed))).toEqual([])
  const failover = groups.find(({ role }) => role === 'failover')!
  expect(failover.names[failover.names.length - 1]).toBe(takeover.by)
  expect(groups.filter(({ names }) => names.includes(takeover.by)).map(({ label }) => label))
    .toEqual(['Flow · Data center', failover.label])
})

test('there are no groups until discovery is done, as the table has no rows', () => {
  const s = dcJoined()
  expect(machineGroups(s)).not.toEqual([])
  expect(machineGroups({ ...s, discovery: { ...s.discovery, status: 'running' } })).toEqual([])
})
