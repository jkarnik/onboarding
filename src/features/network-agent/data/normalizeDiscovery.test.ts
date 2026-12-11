import { beforeEach, expect, test } from 'vitest'
import { snapshotOfStep2 } from '../logic/discovery'
import { startSetup } from '../logic/setup'
import { filledSample, testCluster, withCluster } from '../logic/testStates'
import { initialState } from './networkAgentStore'
import { normalizeSnapshot } from './normalizeDiscovery'

beforeEach(() => localStorage.clear())

// The snapshot part of a save, read on its own. The rest of what a save does to the discovery is in
// networkAgentStore.test.ts.

const CLUSTER = { id: 'dc', seq: 1, targetsText: '10.10.0.0/20', neverScanText: '', excludeText: '', credentialIds: null,
  flow: true, flowRate: '4,000', syslog: false, syslogRate: '' }
const SNAPSHOT = { targetsText: '10.10.0.0/16', neverScanText: '', credentialIds: ['cred-1'], flow: true, syslog: false }

test('a snapshot\'s clusters are kept, and what can\'t be read is dropped', () => {
  const clusters = [CLUSTER, { id: 3 }, { ...CLUSTER }, { ...CLUSTER, id: 'b', credentialIds: ['x', 4], flowRate: 7 }]
  expect(normalizeSnapshot({ ...SNAPSHOT, clusters })?.clusters)
    .toEqual([CLUSTER, { ...CLUSTER, id: 'b', credentialIds: ['x'], flowRate: '' }])
})

test('a cluster with no id is dropped, as a saved cluster of step 2 with none is', () => {
  const clusters = [{ ...CLUSTER, id: '' }, CLUSTER]
  expect(normalizeSnapshot({ ...SNAPSHOT, clusters })?.clusters).toEqual([CLUSTER])
})

test('a cluster keeps its saved number, and one whose number isn\'t a whole number from 1 up is dropped', () => {
  expect(normalizeSnapshot({ ...SNAPSHOT, clusters: [{ ...CLUSTER, seq: 4 }] })?.clusters).toEqual([{ ...CLUSTER, seq: 4 }])
  const bad = [0, -1, 1.5, '2', null, NaN, Infinity, Number.MAX_SAFE_INTEGER, undefined]
  const clusters = bad.map((seq, i) => ({ ...CLUSTER, id: `bad-${i}`, seq }))
  expect(normalizeSnapshot({ ...SNAPSHOT, clusters: [...clusters, CLUSTER] })?.clusters).toEqual([CLUSTER])
})

test('a snapshot saved before clusters has none to compare', () => {
  expect(normalizeSnapshot(SNAPSHOT)?.clusters).toBeUndefined()
})

test.each<[string, unknown]>([['text', 'dc'], ['a record', { dc: CLUSTER }], ['null', null], ['a number', 3]])(
  'clusters saved as %s are left out, and the rest of the snapshot is kept',
  (_name, clusters) => {
    expect(normalizeSnapshot({ ...SNAPSHOT, clusters })).toStrictEqual(SNAPSHOT)
  },
)

test('a cluster\'s credential ids are null unless saved as a list, and an empty list is kept', () => {
  const saved = [{ ...CLUSTER, id: 'a', credentialIds: 'x' }, { ...CLUSTER, id: 'b', credentialIds: [] }]
  expect(normalizeSnapshot({ ...SNAPSHOT, clusters: saved })?.clusters)
    .toEqual([{ ...CLUSTER, id: 'a', credentialIds: null }, { ...CLUSTER, id: 'b', credentialIds: [] }])
})

test('the matches a snapshot kept for its credentials are kept, and an entry that isn\'t text is dropped', () => {
  const credentialMatches = { 'cred-1': 'acme-community', 'dc:dc-cred-1': 'dc-poller', 'cred-3': 4, 'cred-4': null }
  expect(normalizeSnapshot({ ...SNAPSHOT, credentialMatches })?.credentialMatches)
    .toEqual({ 'cred-1': 'acme-community', 'dc:dc-cred-1': 'dc-poller' })
})

test('a snapshot saved before the matches were kept has none, and so does one whose matches aren\'t a record', () => {
  expect(normalizeSnapshot(SNAPSHOT)).toStrictEqual(SNAPSHOT)
  for (const credentialMatches of ['acme-community', ['acme-community'], null, 3]) {
    expect(normalizeSnapshot({ ...SNAPSHOT, credentialMatches })?.credentialMatches).toBeUndefined()
  }
})

// The fingerprint of each credential is kept as the discovery writes it: an entry that isn't one is
// dropped, and a snapshot saved before they were kept, or with something else in their place, has none.
test('the fingerprints a snapshot kept for each credential are kept, and an entry that isn\'t one is dropped', () => {
  const credentialFingerprints = {
    'cred-1': '1a2b3c4d', 'dc:dc-cred-1': 'ff', 'cred-3': 4, 'cred-4': null,
    'cred-5': 'not a fingerprint', 'cred-6': '1a2b3c4d5',
  }
  expect(normalizeSnapshot({ ...SNAPSHOT, credentialFingerprints })?.credentialFingerprints)
    .toEqual({ 'cred-1': '1a2b3c4d', 'dc:dc-cred-1': 'ff' })
})

test('a snapshot saved before each credential\'s fingerprint was kept has none, nor one that isn\'t a record', () => {
  expect(normalizeSnapshot(SNAPSHOT)).toStrictEqual(SNAPSHOT)
  for (const credentialFingerprints of ['1a2b3c4d', ['1a2b3c4d'], null, 3]) {
    expect(normalizeSnapshot({ ...SNAPSHOT, credentialFingerprints })?.credentialFingerprints).toBeUndefined()
  }
})

// What is saved loads back whole: the clusters keep the number their addresses were built from, and the
// credentials' matches are kept.
test('a snapshot with clusters and matches loads back as it was saved', () => {
  const own = { id: 'dc-cred-1', version: 'v2c' as const, community: 'dc-ro' }
  const s = withCluster(filledSample(startSetup(initialState())), testCluster('dc', 'Data center', '10.10.0.0/20',
    { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 }))
  const snapshot = snapshotOfStep2(s)
  expect(snapshot.clusters).toEqual([expect.objectContaining({ id: 'dc', seq: 1, credentialIds: ['dc-cred-1'] })])
  expect(normalizeSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot)
})
