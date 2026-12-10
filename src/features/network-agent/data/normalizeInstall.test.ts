import { expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent, REGISTRY_SOURCES } from './normalize'
import { PROXY_EXAMPLE, REGISTRY_EXAMPLE } from './sampleData'

// The repair of the install step's own fields: the data region, which no setup has picked until the
// customer chooses one, the proxy and the image registry.

test('no region is picked in a new setup', () => {
  expect(initialState().install.region).toBeNull()
})

test.each(['US', 'US FedRAMP', 'EU', 'JP'])('a saved region %s is kept', (region) => {
  expect(normalizeNetworkAgent({ install: { region } }, initialState()).install.region).toBe(region)
})

test('any other saved region loads as none picked', () => {
  expect(normalizeNetworkAgent({ install: { region: 'Mars' } }, initialState()).install.region).toBeNull()
})

// A save from before there were four regions had one, US, and no way to change it. Once a machine
// has connected the region is locked, so a save with machines and no valid region is that US.
const SAVED_MACHINE = {
  name: 'nyc-netagent-01', vcpu: 4, memoryGb: 8, dockerVersion: '26.1', status: 'connected',
}

test('a save with machines and no valid region loads its region as US, the one every save had', () => {
  const machines = [SAVED_MACHINE]
  expect(normalizeNetworkAgent({ machines }, initialState()).install.region).toBe('US')
  expect(normalizeNetworkAgent({ machines, install: {} }, initialState()).install.region).toBe('US')
  expect(
    normalizeNetworkAgent({ machines, install: { region: 'Mars' } }, initialState()).install.region,
  ).toBe('US')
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
