import { afterEach, expect, test, vi } from 'vitest'
import type { FleetState } from '../types'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'
import { FIRST_MACHINE } from './sampleData'

// The fleet normalizer checks the key of a container against the roles (MACHINE_ROLES, in
// logic/roles.ts). It has to read them when it runs and not when its module loads: the module is
// imported through the normalizer of the whole state, and a module that reads another's export as
// it loads fails to load, taking the app with it, wherever an import cycle has it load before that
// export is defined. The rest of the fleet is tested with the store, in networkAgentStore.test.ts.

afterEach(() => {
  vi.doUnmock('../logic/roles')
  vi.resetModules()
})

const NO_FLEET: FleetState = {
  roles: { snmp: [], ping: [], flow: [], syslog: [], failover: [] },
  joining: 0,
  flowRaised: false,
  containers: {},
  grownClusters: [],
  otherNetwork: [],
  commandRerun: {},
  secretUnreadable: [],
  removedClusters: {},
  heldKinds: {},
}

test('the fleet normalizer reads the roles when it runs, not when its module loads', async () => {
  // The roles are not defined while the module loads, as in an import cycle, and are by the time
  // it runs. If the module read them as it loads, importing it would fail.
  let roles: readonly string[] | undefined
  vi.resetModules()
  vi.doMock('../logic/roles', () => ({
    get MACHINE_ROLES() {
      return roles
    },
  }))
  const { normalizeFleet } = await import('./normalizeFleet')

  roles = ['snmp', 'flow', 'syslog', 'failover']
  const containers = { 'snmp-0@nyc-netagent-01': 3, 'cashier-0@nyc-netagent-01': 3 }

  expect(normalizeFleet({ containers }, NO_FLEET).containers).toEqual({
    'snmp-0@nyc-netagent-01': 3,
  })
})

test('a save without the ping role or grown clusters loads with none', () => {
  const fleet = {
    roles: { snmp: ['nyc-netagent-01'], flow: [], syslog: [], failover: [] },
    joining: 0, flowRaised: false, containers: {},
  }
  const s = normalizeNetworkAgent({ machines: [FIRST_MACHINE], fleet }, initialState())
  expect([s.fleet.roles.ping, s.fleet.grownClusters]).toEqual([[], []])
})

// The two lists of machines the secret manager adds: the ones that must run the command again, and
// the ones the Demo cut off from their secret. They are repaired on their own, and a name that is no
// saved machine is for the logic to skip, as UpgradeState's are.
test('a new fleet, and a save without the two lists, have none', () => {
  expect([initialState().fleet.commandRerun, initialState().fleet.secretUnreadable]).toEqual([{}, []])
  const { fleet } = normalizeNetworkAgent({ fleet: { joining: 2 } }, initialState())
  expect([fleet.commandRerun, fleet.secretUnreadable]).toEqual([{}, []])
})

test('commandRerun keeps each machine\'s settings key that is text, and nothing else', () => {
  const load = (commandRerun: unknown) =>
    normalizeNetworkAgent({ fleet: { commandRerun } }, initialState()).fleet.commandRerun
  expect(load({ a: 'k1', b: 3, c: 'k2' })).toEqual({ a: 'k1', c: 'k2' })
  for (const damaged of [['a', 'b'], 'k1', 7, null, undefined]) expect(load(damaged)).toEqual({})
})

test('secretUnreadable keeps each machine\'s name once, in order, and drops what is no name', () => {
  const load = (secretUnreadable: unknown) =>
    normalizeNetworkAgent({ fleet: { secretUnreadable } }, initialState()).fleet.secretUnreadable
  expect(load(['a', 'a', 3, 'b'])).toEqual(['a', 'b'])
  for (const damaged of [{ a: 'k1' }, 'a', 7, null]) expect(load(damaged)).toEqual([])
})

test('commandRerun leaves out a name every object has, and an empty one', () => {
  const saved = JSON.parse('{"__proto__": "k1", "": "k2", "a": "k3"}')
  const { commandRerun } = normalizeNetworkAgent({ fleet: { commandRerun: saved } }, initialState()).fleet
  expect(commandRerun).toEqual({ a: 'k3' })
  expect(Object.getPrototypeOf(commandRerun)).toBe(Object.prototype)
})

test('a save without otherNetwork loads with none, and a saved list keeps its names once each', () => {
  const fleet = {
    roles: { snmp: ['nyc-netagent-01'], flow: [], syslog: [], failover: [] },
    joining: 0, flowRaised: false, containers: {},
  }
  const load = (extra: object) =>
    normalizeNetworkAgent({ machines: [FIRST_MACHINE], fleet: { ...fleet, ...extra } }, initialState())
  expect(load({}).fleet.otherNetwork).toEqual([])
  expect(load({ otherNetwork: [1, 'x', 'x'] }).fleet.otherNetwork).toEqual(['x'])
  expect(load({ otherNetwork: 'x' }).fleet.otherNetwork).toEqual([])
})

test('a save without removedClusters loads with none, and an entry is kept by its name and its kinds', () => {
  const fleet = {
    roles: { snmp: ['nyc-netagent-01'], flow: [], syslog: [], failover: [] },
    joining: 0, flowRaised: false, containers: {},
  }
  const load = (extra: object) =>
    normalizeNetworkAgent({ machines: [FIRST_MACHINE], fleet: { ...fleet, ...extra } }, initialState())
  expect(load({}).fleet.removedClusters).toEqual({})
  expect(load({ removedClusters: 'x' }).fleet.removedClusters).toEqual({})
  // An entry with a name is kept, its kinds cut to flow and syslog once each; anything else is dropped.
  const saved = { dc: { name: 'Data center', kept: ['syslog', 'x', 'syslog'] }, bad: 3 }
  expect(load({ removedClusters: saved }).fleet.removedClusters)
    .toEqual({ dc: { name: 'Data center', kept: ['syslog'] } })
  // The kinds come out in the order flow, syslog; a list that isn't one is none; a name that isn't a
  // string drops the entry.
  expect(load({
    removedClusters: {
      both: { name: 'Both', kept: ['syslog', 'flow'] }, west: { name: 'West', kept: 'flow' },
      numbered: { name: 4, kept: [] }, nameless: { kept: ['flow'] },
    },
  }).fleet.removedClusters).toEqual({
    both: { name: 'Both', kept: ['flow', 'syslog'] }, west: { name: 'West', kept: [] },
  })
  // A key every object has is no cluster id.
  expect(load({ removedClusters: JSON.parse('{"__proto__":{"name":"Hidden","kept":[]}}') })
    .fleet.removedClusters).toEqual({})
})

test('a save without heldKinds loads with none, and a cluster keeps its kinds once each, flow then syslog', () => {
  const fleet = {
    roles: { snmp: ['nyc-netagent-01'], flow: [], syslog: [], failover: [] },
    joining: 0, flowRaised: false, containers: {},
  }
  const load = (extra: object) =>
    normalizeNetworkAgent({ machines: [FIRST_MACHINE], fleet: { ...fleet, ...extra } }, initialState())
  expect(load({}).fleet.heldKinds).toEqual({})
  expect(load({ heldKinds: 'x' }).fleet.heldKinds).toEqual({})
  expect(load({ heldKinds: { dc: ['syslog', 'x', 'flow', 'syslog'], west: ['flow'] } }).fleet.heldKinds)
    .toEqual({ dc: ['flow', 'syslog'], west: ['flow'] })
  // An entry that isn't a list, or holds no kind, is dropped, and so is a key every object has.
  expect(load({ heldKinds: { text: 'flow', none: [], other: ['x'] } }).fleet.heldKinds).toEqual({})
  expect(load({ heldKinds: JSON.parse('{"__proto__":["flow"]}') }).fleet.heldKinds).toEqual({})
})
