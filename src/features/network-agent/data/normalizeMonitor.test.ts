import { beforeEach, expect, test } from 'vitest'
import { changeCluster, testCluster, withCluster } from '../logic/testStates'
import { normalizeNetworkAgent } from './normalize'
import { initialState } from './initialState'

beforeEach(() => localStorage.clear())

// The monitor part of a save, and what loading it keeps. A save is whatever the browser held, so these
// build it as plain data and load it with the defaults, as the store does.

// A cluster with everything set, to show each field is kept.
const WEST = { id: 'west-stores', name: 'West stores', seq: 1, targetsText: '10.20.0.0/16',
  neverScanText: '10.20.99.0/24', credentials: 'own',
  ownCredentials: [{ id: 'west-stores-cred-1', version: 'v2c', community: 'w-ro' }], nextCredentialSeq: 2,
  flow: true, flowRate: '4,000', syslog: false, syslogRate: '' }

test('a new setup has no clusters, and its first one will be number 1', () => {
  expect([initialState().monitor.clusters, initialState().monitor.nextClusterSeq]).toEqual([[], 1])
})

test('a saved cluster is kept', () => {
  const { monitor } = normalizeNetworkAgent({ monitor: { clusters: [WEST], nextClusterSeq: 2 } }, initialState())
  expect([monitor.clusters, monitor.nextClusterSeq]).toEqual([[WEST], 2])
})

test('a cluster saved before its own lists, flow and syslog loads with none of them', () => {
  const older = { id: WEST.id, name: WEST.name, targetsText: WEST.targetsText, credentials: WEST.credentials,
    ownCredentials: WEST.ownCredentials, nextCredentialSeq: WEST.nextCredentialSeq }
  const [c] = normalizeNetworkAgent({ monitor: { clusters: [older] } }, initialState()).monitor.clusters
  expect(c).toMatchObject({ seq: 1, neverScanText: '', flow: false, flowRate: '', syslog: false, syslogRate: '' })
})

// Step 2 no longer has IP exclusions, so a cluster has no list of them. A save from before that holds the
// list, and loads without it.
test('a saved cluster that still holds IP exclusions loads without them', () => {
  const saved = { ...WEST, excludeText: '10.20.250.0/24' }
  const [c] = normalizeNetworkAgent({ monitor: { clusters: [saved] } }, initialState()).monitor.clusters
  expect(c).toEqual(WEST)
  expect(c).not.toHaveProperty('excludeText')
})

test('a cluster without a valid number gets the counter\'s next, and the counter passes them all', () => {
  const clusters = [{ ...WEST, seq: 2 }, { ...WEST, id: 'b', name: 'B', seq: undefined },
    { ...WEST, id: 'c', name: 'C', seq: 2 }, { ...WEST, id: 'd', name: 'D', seq: 1.5 }]
  const { monitor } = normalizeNetworkAgent({ monitor: { clusters, nextClusterSeq: 1 } }, initialState())
  expect(monitor.clusters.map((c) => c.seq)).toEqual([2, 3, 4, 5])
  expect(monitor.nextClusterSeq).toBe(6)
  expect(normalizeNetworkAgent({ monitor: { clusters: [WEST], nextClusterSeq: 7 } }, initialState()).monitor.nextClusterSeq).toBe(7)
})

test('a cluster keeps its flow answer as saved, even in a setup without flow', () => {
  const [c] = normalizeNetworkAgent({ monitor: { flow: false, clusters: [WEST] } }, initialState()).monitor.clusters
  expect([c.flow, c.flowRate]).toEqual([true, '4,000'])
})

test('a cluster without an id or name, or repeating an earlier one\'s, is dropped', () => {
  const clusters = [WEST, { ...WEST, name: 'Other' }, { ...WEST, id: 'other', name: ' west STORES ' }, { ...WEST, id: '' }]
  expect(normalizeNetworkAgent({ monitor: { clusters } }, initialState()).monitor.clusters).toEqual([WEST])
})

test('a cluster\'s credentials source falls back to the setup\'s, and its counter passes its ids', () => {
  const saved = { ...WEST, credentials: 'mine', nextCredentialSeq: 1,
    ownCredentials: [...WEST.ownCredentials, { id: 'west-stores-cred-7', version: 'v2c', community: 'b' }, { id: 'x', version: 'v9' }] }
  const [c] = normalizeNetworkAgent({ monitor: { clusters: [saved] } }, initialState()).monitor.clusters
  expect(c.credentials).toBe('setup')
  expect(c.ownCredentials.map((o) => o.id)).toEqual(['west-stores-cred-1', 'west-stores-cred-7'])
  expect(c.nextCredentialSeq).toBe(8)
})

// logic/testStates.ts's fixtures
test('test clusters are numbered as they are added', () => {
  const s = withCluster(withCluster(initialState(), testCluster('a', 'A', '10.1.0.0/24')), testCluster('b', 'B', '10.2.0.0/24'))
  expect([s.monitor.clusters.map((c) => c.seq), s.monitor.nextClusterSeq]).toEqual([[1, 2], 3])
  expect(changeCluster(s, 'b', { flow: true }).monitor.clusters[1].flow).toBe(true)
})

// Step 2 has no traps answer, so one a save from before holds is not read: the rest of the slice is covered
// where the store loads a whole save (networkAgentStore.test.ts).
test('a saved traps answer is let go', () => {
  const loaded = normalizeNetworkAgent({ monitor: { traps: true } }, initialState())
  expect(loaded.monitor).toEqual(initialState().monitor)
  expect('traps' in loaded.monitor).toBe(false)
})

// Step 2's secret manager: where an SNMPv3 credential is kept. A new setup keeps it in AWS with no
// vault name and no project ID, and a save from before it loads the same way.
const AWS_DEFAULT = { kind: 'aws', vaultName: '', projectId: '' }

test('a new setup, and a save without a secret manager, use AWS with no names', () => {
  expect(initialState().monitor.secretManager).toEqual(AWS_DEFAULT)
  expect(normalizeNetworkAgent({ monitor: { flow: true } }, initialState()).monitor.secretManager).toEqual(AWS_DEFAULT)
  for (const saved of ['gcp', 7, null, ['azure']]) {
    expect(normalizeNetworkAgent({ monitor: { secretManager: saved } }, initialState()).monitor.secretManager).toEqual(AWS_DEFAULT)
  }
})

test('a saved secret manager is kept, each field repaired on its own', () => {
  const load = (secretManager: unknown) =>
    normalizeNetworkAgent({ monitor: { secretManager } }, initialState()).monitor.secretManager
  expect(load({ kind: 'gcp', vaultName: 'kept-as-typed', projectId: 'acme-prod-1' }))
    .toEqual({ kind: 'gcp', vaultName: 'kept-as-typed', projectId: 'acme-prod-1' })
  expect(load({ kind: 'azure', vaultName: 'acme-netops', projectId: 7 }))
    .toEqual({ kind: 'azure', vaultName: 'acme-netops', projectId: '' })
  expect(load({ kind: 'vault', vaultName: 'acme-netops', projectId: 'p' }))
    .toEqual({ kind: 'aws', vaultName: 'acme-netops', projectId: 'p' })
  expect(load({ kind: 'azure' })).toEqual({ kind: 'azure', vaultName: '', projectId: '' })
})

// An SNMPv3 credential kept in a secret manager holds only the secret's name. A save that holds more of it
// (a user, a passphrase) loads as the secret alone, as a credential in the list has only its known fields.
const loadCredentials = (credentials: unknown) =>
  normalizeNetworkAgent({ monitor: { credentials } }, initialState()).monitor.credentials

test('a saved secret is kept as the secret alone, and one still being typed is kept too', () => {
  const secret = { id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' }
  const typing = { id: 'cred-3', version: 'v3', secretName: '' }
  expect(loadCredentials([secret, typing])).toStrictEqual([secret, typing])
  expect(loadCredentials([{ ...secret, user: 'nr-poller', authProtocol: 'SHA', authPassphrase: 'Acme-auth-2026',
    privProtocol: 'AES', privPassphrase: 'Acme-priv-2026', note: 'old' }])).toStrictEqual([secret])
})

test('a saved secret without a text name, or with no id, is dropped and the rest kept', () => {
  const kept = { id: 'cred-1', version: 'v2c', community: 'acme-ro-7Rq2' }
  for (const broken of [
    { id: 'cred-2', version: 'v3', secretName: 7 }, { id: 'cred-2', version: 'v3', secretName: null },
    { id: 2, version: 'v3', secretName: 'snmp/acme-retail-v3' },
    { id: 'cred-2', version: 'v2c', secretName: 'snmp/acme-retail-v3' },
  ]) expect(loadCredentials([kept, broken])).toStrictEqual([kept])
})
