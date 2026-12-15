import { expect, test } from 'vitest'
import { clustersNotePin } from './clustersNote'
import { problems } from './fleetAlerts'
import { joinMachine } from './joining'
import { fleetMachineRows } from './machineRows'
import { clusterCapacityAlerts } from './roleCapacity'
import {
  dcLive, dcPartlyLive, running, withClusters, withClustersLive, withDataCenterLive,
} from './testStates'

// The Overview's note about clusters is pinned in one place at a time, which is the first of: a cluster
// capacity alert, a row of the Machines table that names its cluster, the first problem of a cluster that
// waits for its machine. These states have each one of them, and some have two.

test('with a cluster capacity alert it pins there, whatever else is on the page', () => {
  // Data center's flow is short of machines, and its machines have rows that name the cluster.
  const partly = dcPartlyLive()
  expect(clusterCapacityAlerts(partly).length).toBeGreaterThan(0)
  expect(fleetMachineRows(partly).some(({ clusters }) => clusters.length > 0)).toBe(true)
  expect(clustersNotePin(partly)).toEqual({ at: 'capacity' })

  // With no machine of its own yet, Data center waits for one as well, and the alert still comes first.
  const waiting = withDataCenterLive()
  expect(clusterCapacityAlerts(waiting).length).toBeGreaterThan(0)
  expect(problems(waiting).some(({ clusters }) => (clusters ?? []).length > 0)).toBe(true)
  expect(clustersNotePin(waiting)).toEqual({ at: 'capacity' })
})

test('with no capacity alert it pins to the Machines table when a row names its cluster', () => {
  expect(clusterCapacityAlerts(dcLive())).toHaveLength(0)
  expect(clustersNotePin(dcLive())).toEqual({ at: 'machines' })

  // West has a machine, North still waits for one, and the table comes before the waiting problem.
  const west = joinMachine(withClustersLive(), { clusters: ['west'] })
  expect(problems(west).map(({ text }) => text)).toContain('North is waiting for its machine')
  expect(clustersNotePin(west)).toEqual({ at: 'machines' })
})

test('with neither it pins to the first problem of a cluster that waits for its machine', () => {
  const s = withClustersLive()
  expect(clusterCapacityAlerts(s)).toHaveLength(0)
  expect(fleetMachineRows(s).some(({ clusters }) => clusters.length > 0)).toBe(false)

  const pin = clustersNotePin(s)
  expect(pin?.at).toBe('problem')
  // It is the very problem the list holds, the first one about clusters, so the list can find it.
  const first = problems(s).find(({ clusters }) => (clusters ?? []).length > 0)
  expect(first?.text).toBe('West is waiting for its machine')
  expect(pin).toEqual({ at: 'problem', problem: first })
  expect(pin?.at === 'problem' && problems(s).includes(pin.problem)).toBe(true)
})

test('it pins nowhere before monitoring starts, or in a setup with no cluster', () => {
  expect(clustersNotePin(withClusters())).toBeNull()
  expect(clustersNotePin(running())).toBeNull()
})
