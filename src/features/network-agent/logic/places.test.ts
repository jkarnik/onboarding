import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { clusterPlans } from './clusterPlan'
import { joinMachine } from './joining'
import { clusterMachines, placeClusters, placesOf } from './places'
import { roleFill } from './roles'
import { dcJoined, lastMachine, nameOf, withClustersLive } from './testStates'

beforeEach(() => localStorage.clear())

// Whose work each place of a role does. A role's list holds the setup's machines and the clusters'
// together: an index in it is a place, and a slot is counted per owner in the order of the places.
// The tests run on the sample with Data center as a cluster that keeps its flow and syslog
// (`dcJoined`): the first machine polls for the setup, and Data center's machines, joined after it,
// take its SNMP polling, then its three flow places, then its one syslog place.

// The state with the first of Data center's flow places held by a failover machine standing in for
// the machine that failed there, as a takeover records it. The stand-in needs no machine of its own:
// the place is read from the takeover.
function stoodIn(s: NetworkAgentState, by = 'stand-in'): NetworkAgentState {
  const [first, ...rest] = s.fleet.roles.flow
  return {
    ...s,
    fleet: { ...s.fleet, roles: { ...s.fleet.roles, flow: [by, ...rest] } },
    recovery: {
      ...s.recovery,
      takeovers: [{ failed: first, by, role: 'flow' as const, slot: 0, version: null, when: null }],
    },
  }
}

test("a cluster's flow machines never hold the setup's flow slots", () => {
  const s = dcJoined()
  expect(placesOf(s, 'flow', null)).toEqual([])
  expect(placesOf(s, 'flow', 'data-center')).toEqual([0, 1, 2])
  expect(roleFill(s).flow).toMatchObject({ need: 5, held: 0, missing: 5 })
})

test("a failover machine standing in keeps the place its cluster's", () => {
  expect(placeClusters(stoodIn(dcJoined()), 'flow', 0)).toEqual(['data-center'])
})

test("a takeover of another role or place leaves the place its machine's", () => {
  // The record names flow place 0, so the stand-in at flow place 1, or a record of SNMP polling,
  // leaves the place to whoever holds it: a name that is no machine works for no cluster.
  const s = stoodIn(dcJoined())
  const [standIn, second, ...rest] = s.fleet.roles.flow
  const atOne = { ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, flow: [second, standIn, ...rest] } } }
  expect(placeClusters(atOne, 'flow', 0)).toEqual(['data-center'])
  expect(placeClusters(atOne, 'flow', 1)).toEqual([])
  const snmpTakeover = { ...s.recovery.takeovers[0], role: 'snmp' as const }
  const elsewhere = { ...s, recovery: { ...s.recovery, takeovers: [snmpTakeover] } }
  expect(placeClusters(elsewhere, 'flow', 0)).toEqual([])
})

test("the setup's own places, an empty place and a name that is no machine work for no cluster", () => {
  const s = dcJoined()
  expect(s.fleet.roles.snmp[0]).toBe(nameOf(1))
  expect(placeClusters(s, 'snmp', 0)).toEqual([])
  expect(placeClusters(s, 'snmp', s.fleet.roles.snmp.length)).toEqual([])
  expect(placeClusters(s, 'failover', 0)).toEqual([])
  const unknown = { ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, syslog: ['no-such-machine'] } } }
  expect(placeClusters(unknown, 'syslog', 0)).toEqual([])
})

test("the places of an owner are in list order, the setup's SNMP polling first here", () => {
  // The first machine polled before Data center's joined, so the setup's slot 0 is place 0 and
  // Data center's slots 0 to k - 1 are places 1 to k.
  const s = dcJoined(), k = clusterPlans(s)[0].machines
  expect(placesOf(s, 'snmp', null)).toEqual([0])
  expect(placesOf(s, 'snmp', 'data-center')).toEqual(Array.from({ length: k }, (_, i) => i + 1))
  expect(placesOf(s, 'syslog', 'data-center')).toEqual([0])
  expect(placesOf(s, 'snmp', 'west')).toEqual([])
})

test("a cluster's machines are the ones named for it, in join order, one holding no role included", () => {
  const s = joinMachine(dcJoined(), { clusters: ['data-center'] })
  const names = s.machines.map(({ name }) => name)
  expect(clusterMachines(s, 'data-center')).toEqual(names.slice(1))
  expect(clusterMachines(s, 'west')).toEqual([])
})

test('a machine named for two clusters works for both at its one SNMP place', () => {
  const s = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  const name = lastMachine(s).name
  const place = s.fleet.roles.snmp.indexOf(name)
  expect(placeClusters(s, 'snmp', place)).toEqual(['west', 'north'])
  expect(placesOf(s, 'snmp', 'west')).toEqual([place])
  expect(placesOf(s, 'snmp', 'north')).toEqual([place])
  expect(clusterMachines(s, 'west')).toEqual([name])
  expect(clusterMachines(s, 'north')).toEqual([name])
})

test("a cluster's own places come before the ones it shares, each in list order", () => {
  // West and North share the machine at place 1; a machine named for West alone is then at place 2,
  // which is West's first slot, and the shared place its second. North has only the shared one.
  const shared = joinMachine(withClustersLive(), { clusters: ['west', 'north'] })
  expect(placesOf(shared, 'snmp', 'west')).toEqual([1])
  const s = joinMachine(shared, { clusters: ['west'] })
  expect(placesOf(s, 'snmp', 'west')).toEqual([2, 1])
  expect(placesOf(s, 'snmp', 'north')).toEqual([1])
  expect(placesOf(s, 'snmp', null)).toEqual([0])
})
