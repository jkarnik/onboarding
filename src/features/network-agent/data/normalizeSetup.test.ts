import { expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent, SETUP_MODES } from './normalize'

// The repair of the setup's own fields, the ones that sit beside its slices and not inside one. For
// now that is the mode, simple or advanced, which says how much of the setup the customer is shown.

test('a new setup is simple', () => {
  expect(initialState().mode).toBe('simple')
})

test('a save without a mode loads as advanced, so nothing set up before is hidden', () => {
  expect(normalizeNetworkAgent({}, initialState()).mode).toBe('advanced')
  expect(normalizeNetworkAgent({ mode: 'expert' }, initialState()).mode).toBe('advanced')
})

test('a saved mode is kept', () => {
  expect(normalizeNetworkAgent({ mode: 'simple' }, initialState()).mode).toBe('simple')
  expect(normalizeNetworkAgent({ mode: 'advanced' }, initialState()).mode).toBe('advanced')
})

test('the modes are simple and advanced, in that order', () => {
  expect(SETUP_MODES).toEqual(['simple', 'advanced'])
})

// Until going back to simple was refused (phase 10), a setup could be switched to simple with clusters, the
// company registry or polling overrides still in use, and a demo saved then holds one. Loading it as simple
// would hide parts the customer set up, as for a save with no mode, so it loads as advanced.
const WEST = { id: 'west', name: 'West', seq: 1, targetsText: '10.20.0.0/16', credentials: 'own', ownCredentials: [] }
const COMPANY_REGISTRY = { source: 'company', address: 'artifactory.acme.com/netops-mirror' }

test('a saved simple setup on the company registry loads as advanced', () => {
  const saved = { mode: 'simple', install: { registry: COMPANY_REGISTRY } }
  const s = normalizeNetworkAgent(saved, initialState())
  expect([s.mode, s.install.registry]).toEqual(['advanced', COMPANY_REGISTRY])
})

test('a saved simple setup with a cluster in step 2 loads as advanced', () => {
  const s = normalizeNetworkAgent({ mode: 'simple', monitor: { clusters: [WEST] } }, initialState())
  expect([s.mode, s.monitor.clusters.map((c) => c.id)]).toEqual(['advanced', ['west']])
})

test('a saved simple setup with a polling override loads as advanced', () => {
  const s = normalizeNetworkAgent({ mode: 'simple', polling: { overrides: { 'ruckus-icx': { snmp: 30 } } } }, initialState())
  expect([s.mode, s.polling.overrides]).toEqual(['advanced', { 'ruckus-icx': { snmp: 30 } }])
})

// A setup switched to simple before phase 16 could not hold a secret, but a save from a demo that kept
// cred-2 in a secret manager and then went back to simple (a refusal that was not yet there) holds one, and
// a simple setup has no way to move it back.
test('a saved simple setup with a credential in the secret manager loads as advanced', () => {
  const saved = {
    mode: 'simple',
    monitor: { credentials: [{ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' }] },
  }
  const s = normalizeNetworkAgent(saved, initialState())
  expect([s.mode, s.monitor.credentials]).toEqual([
    'advanced', [{ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' }],
  ])
})

// The check reads the setup once it is normalized, so a cluster the normalizer drops doesn't count.
test('a saved simple setup whose only cluster is dropped stays simple', () => {
  const s = normalizeNetworkAgent({ mode: 'simple', monitor: { clusters: [{ ...WEST, id: '' }] } }, initialState())
  expect([s.mode, s.monitor.clusters]).toEqual(['simple', []])
})

test('a saved simple setup with nothing advanced in use stays simple', () => {
  const saved = { mode: 'simple', install: { registry: { source: 'new-relic', address: '' } }, polling: { overrides: {} } }
  expect(normalizeNetworkAgent(saved, initialState()).mode).toBe('simple')
})

test('a saved advanced setup stays advanced, with or without advanced parts in use', () => {
  expect(normalizeNetworkAgent({ mode: 'advanced' }, initialState()).mode).toBe('advanced')
  expect(normalizeNetworkAgent({ mode: 'advanced', install: { registry: COMPANY_REGISTRY } }, initialState()).mode).toBe('advanced')
})
