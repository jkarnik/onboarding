import { beforeEach, expect, test } from 'vitest'
import { skipDiscovery, snapshotOfStep2, startDiscovery } from '../logic/discovery'
import { setTraps } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { filledSample, testCluster, withCluster } from '../logic/testStates'
import { initialState } from './networkAgentStore'
import { normalizeNetworkAgent } from './normalize'
import { normalizeSnapshot } from './normalizeDiscovery'

beforeEach(() => localStorage.clear())

// The snapshot part of a save, read on its own. The rest of what a save does to the discovery is in
// networkAgentStore.test.ts.

const CLUSTER = { id: 'dc', seq: 1, targetsText: '10.10.0.0/20', neverScanText: '', credentialIds: null,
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

// Step 2 no longer has IP exclusions, so a snapshot's cluster has no list of them. A snapshot saved before
// that holds the list, and loads without it.
test('a snapshot cluster that still holds IP exclusions loads without them', () => {
  const clusters = normalizeSnapshot({ ...SNAPSHOT, clusters: [{ ...CLUSTER, excludeText: '10.10.5.0/24' }] })?.clusters
  expect(clusters).toEqual([CLUSTER])
  expect(clusters?.[0]).not.toHaveProperty('excludeText')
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

test('the matches kept for the devices found are entries of an owner and a match, each once, and none is left out', () => {
  const foundWith = ['|acme-community', 'west|nr-poller', '|acme-community', 'nr-poller', '|', 4, null]
  expect(normalizeSnapshot({ ...SNAPSHOT, foundWith })?.foundWith).toEqual(['|acme-community', 'west|nr-poller'])
  for (const none of [[], 'x|y', null, ['bad']]) {
    expect(normalizeSnapshot({ ...SNAPSHOT, foundWith: none })).toStrictEqual(SNAPSHOT)
  }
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

// The traps answer is kept in a snapshot as a yes or no. A snapshot saved before it was kept has none,
// and loads with step 2's own answer, which was the one in force then (traps took effect at once).
test('the traps answer a snapshot kept is kept, and one that isn\'t true or false is left out', () => {
  expect(normalizeSnapshot({ ...SNAPSHOT, traps: true })?.traps).toBe(true)
  expect(normalizeSnapshot({ ...SNAPSHOT, traps: false })?.traps).toBe(false)
  for (const traps of ['yes', 1, null, ['true']]) expect(normalizeSnapshot({ ...SNAPSHOT, traps })?.traps).toBeUndefined()
})

test('a snapshot with no traps answer takes the one it is given, and one with an answer keeps it', () => {
  expect(normalizeSnapshot(SNAPSHOT, true)?.traps).toBe(true)
  expect(normalizeSnapshot({ ...SNAPSHOT, traps: false }, true)?.traps).toBe(false)
  expect(normalizeSnapshot({ ...SNAPSHOT, traps: 'yes' }, true)?.traps).toBe(true)
})

// A done discovery whose step 2 says Yes to traps, saved as JSON, with the snapshot's answer taken out.
function savedWithoutSnapshotTraps(monitorTraps: boolean): Record<string, unknown> {
  const s = skipDiscovery(startDiscovery(setTraps(filledSample(startSetup(initialState())), monitorTraps)))
  const saved = JSON.parse(JSON.stringify(s)) as { discovery: { snapshot: Record<string, unknown> } }
  delete saved.discovery.snapshot.traps
  return saved as unknown as Record<string, unknown>
}

test.each([true, false])('a saved snapshot without traps loads with step 2\'s answer (%s)', (traps) => {
  const loaded = normalizeNetworkAgent(savedWithoutSnapshotTraps(traps), initialState())
  expect([loaded.monitor.traps, loaded.discovery.snapshot?.traps]).toEqual([traps, traps])
})

test('a saved snapshot with its own traps answer keeps it beside a step 2 that says otherwise', () => {
  const saved = savedWithoutSnapshotTraps(true)
  const discovery = saved.discovery as { snapshot: Record<string, unknown> }
  discovery.snapshot.traps = false
  const loaded = normalizeNetworkAgent(saved, initialState())
  expect([loaded.monitor.traps, loaded.discovery.snapshot?.traps]).toEqual([true, false])
})
