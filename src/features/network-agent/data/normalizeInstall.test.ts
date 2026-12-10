import { beforeEach, expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent, REGISTRY_SOURCES } from './normalize'
import { FIRST_MACHINE, PROXY_EXAMPLE, REGISTRY_EXAMPLE } from './sampleData'

beforeEach(() => localStorage.clear())

// The repair of the install part of a save, loaded with the defaults as the store does: a machine's
// clusters, then the install step's own fields: the data region, which no setup has picked until the
// customer chooses one, the proxy and the image registry. The rest of what a save does to a machine
// is in networkAgentStore.test.ts.

test('a saved machine without clusters loads with none, and only strings are kept', () => {
  const machines = [{ ...FIRST_MACHINE, clusters: undefined }, { ...FIRST_MACHINE, name: 'b', clusters: ['dc', 3] }]
  expect(normalizeNetworkAgent({ machines }, initialState()).machines.map((m) => m.clusters)).toEqual([[], ['dc']])
})

test('no region is picked in a new setup', () => {
  expect(initialState().install.region).toBeNull()
})

test.each(['US', 'US FedRAMP', 'EU', 'JP'])('a saved region %s is kept', (region) => {
  expect(normalizeNetworkAgent({ install: { region } }, initialState()).install.region).toBe(region)
})

test('any other saved region loads as none picked', () => {
  expect(normalizeNetworkAgent({ install: { region: 'Mars' } }, initialState()).install.region).toBeNull()
})

// Before there were four regions the list was US and EU, and US was the default. Once a machine has
// connected the region is locked, so a save with machines and no valid region is in that default, US.
const SAVED_MACHINE = {
  name: 'nyc-netagent-01', vcpu: 4, memoryGb: 8, dockerVersion: '26.1', status: 'connected',
}

test('a save with machines and no valid region loads its region as US, the default it had', () => {
  const machines = [SAVED_MACHINE]
  expect(normalizeNetworkAgent({ machines }, initialState()).install.region).toBe('US')
  expect(normalizeNetworkAgent({ machines, install: {} }, initialState()).install.region).toBe('US')
  expect(
    normalizeNetworkAgent({ machines, install: { region: 'Mars' } }, initialState()).install.region,
  ).toBe('US')
})

// A save from round 1 holds both: its machines are 4 vCPU / 8 GB, which load as 1 vCPU / 1 GB, and it
// has no region and no clusters, so the region loads as US and each machine as one of no cluster.
test('a round 1 save loads its machines at the current size, with no clusters, and in US', () => {
  const loaded = normalizeNetworkAgent({ machines: [SAVED_MACHINE] }, initialState())
  expect(loaded.machines).toEqual([{ ...SAVED_MACHINE, vcpu: 1, memoryGb: 1, clusters: [] }])
  expect(loaded.install.region).toBe('US')
})

test('a save with machines keeps a region that is one of the four', () => {
  const s = normalizeNetworkAgent({ machines: [SAVED_MACHINE], install: { region: 'JP' } }, initialState())
  expect(s.install.region).toBe('JP')
})

test('a save with no machines and no valid region still loads none picked', () => {
  expect(normalizeNetworkAgent({ machines: [] }, initialState()).install.region).toBeNull()
  expect(normalizeNetworkAgent({ install: {} }, initialState()).install.region).toBeNull()
})

test('a new setup has no proxy and uses New Relic\'s registry', () => {
  expect(initialState().install.proxy).toBe('')
  expect(initialState().install.registry).toEqual({ source: 'new-relic', address: '' })
})

test('a saved proxy and company registry are kept as typed', () => {
  const install = {
    proxy: 'http://proxy.acme.com:3128 ',
    registry: { source: 'company', address: 'artifactory.acme.com/netops-mirror' },
  }
  const s = normalizeNetworkAgent({ install }, initialState())
  expect(s.install.proxy).toBe('http://proxy.acme.com:3128 ')
  expect(s.install.registry).toEqual(install.registry)
})

test('a registry with an unknown source falls back to New Relic\'s and keeps its address', () => {
  const s = normalizeNetworkAgent({ install: { registry: { source: 'quay', address: 'x' } } }, initialState())
  expect(s.install.registry).toEqual({ source: 'new-relic', address: 'x' })
})

test('a proxy or registry that is not text, or not a record, loads as the default', () => {
  const s = normalizeNetworkAgent({ install: { proxy: 7, registry: { source: 'company', address: 3 } } }, initialState())
  expect(s.install.proxy).toBe('')
  expect(s.install.registry).toEqual({ source: 'company', address: '' })
  expect(normalizeNetworkAgent({ install: { registry: 'company' } }, initialState()).install.registry)
    .toEqual({ source: 'new-relic', address: '' })
})

test('the example proxy and registry addresses are Acme\'s', () => {
  expect(PROXY_EXAMPLE).toBe('http://proxy.acme.com:3128')
  expect(REGISTRY_EXAMPLE).toBe('artifactory.acme.com/netops-mirror')
})

test('the registry sources are New Relic\'s and the company\'s, in that order', () => {
  expect(REGISTRY_SOURCES).toEqual(['new-relic', 'company'])
})

// The registry check is one of the preflight statuses a save holds, run or not.
test("a save from before the registry check loads it pending, and a saved result for it is kept", () => {
  const old = { preflight: { docker: 'pass', clock: 'warn' } }
  expect(normalizeNetworkAgent({ install: old }, initialState()).install.preflight).toEqual({
    docker: 'pass', permissions: 'pending', outbound: 'pending',
    ports: 'pending', resources: 'pending', clock: 'warn', registry: 'pending',
  })
  const saved = normalizeNetworkAgent({ install: { preflight: { registry: 'pass' } } }, initialState())
  expect(saved.install.preflight.registry).toBe('pass')
  const weird = normalizeNetworkAgent({ install: { preflight: { registry: 'weird' } } }, initialState())
  expect(weird.install.preflight.registry).toBe('pending')
})
