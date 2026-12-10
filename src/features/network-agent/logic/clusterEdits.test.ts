import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import {
  addCluster, addClusterCredential, addOwnCredential, clusterNameProblem, moveClusterCredential,
  moveOwnCredential, removeCluster, removeClusterCredential, removeOwnCredential, renameCluster,
  replaceClusterCredential, replaceOwnCredential, setClusterCredentials, setClusterExclude,
  setClusterFlow, setClusterFlowRate, setClusterNeverScan, setClusterSyslog, setClusterSyslogRate,
  setClusterTargets,
} from './clusterEdits'
import { testCluster } from './testStates'

test('a cluster gets its id from its name, and keeps it when renamed', () => {
  const s = addCluster(initialState(), 'West stores')
  expect(s.monitor.clusters).toEqual([{ id: 'west-stores', name: 'West stores', seq: 1, targetsText: '',
    neverScanText: '', excludeText: '', credentials: 'setup', ownCredentials: [], nextCredentialSeq: 1,
    flow: false, flowRate: '', syslog: false, syslogRate: '' }])
  expect(s.monitor.nextClusterSeq).toBe(2)
  expect(renameCluster(s, 'west-stores', 'Pacific stores').monitor.clusters[0]).toMatchObject({ id: 'west-stores', name: 'Pacific stores' })
})
test('names must be given and unique', () => {
  const s = addCluster(initialState(), 'West stores')
  expect(clusterNameProblem(s, '  ')).toBe('Enter a name.')
  expect(clusterNameProblem(s, ' west STORES')).toBe('Another cluster has this name.')
  expect(clusterNameProblem(s, 'West stores', 'west-stores')).toBeNull()
  expect(addCluster(s, 'West Stores')).toBe(s)
})
test('a cluster\'s own list is edited like the setup\'s', () => {
  let s = setClusterCredentials(addCluster(initialState(), 'Data center'), 'data-center', 'own')
  s = addClusterCredential(addClusterCredential(s, 'data-center', 'v3'), 'data-center', 'v2c')
  expect(s.monitor.clusters[0].ownCredentials.map((c) => c.id)).toEqual(['data-center-cred-1', 'data-center-cred-2'])
  s = moveClusterCredential(s, 'data-center', 'data-center-cred-2', -1)
  expect(s.monitor.clusters[0].ownCredentials.map((c) => c.id)).toEqual(['data-center-cred-2', 'data-center-cred-1'])
  s = removeClusterCredential(s, 'data-center', 'data-center-cred-2')
  expect(s.monitor.clusters[0]).toMatchObject({ nextCredentialSeq: 3, ownCredentials: [{ id: 'data-center-cred-1' }] })
})
test('removing a cluster frees its id for a new one, but never its number', () => {
  const s = removeCluster(addCluster(initialState(), 'West stores'), 'west-stores')
  expect(addCluster(s, 'West stores').monitor.clusters[0]).toMatchObject({ id: 'west-stores', seq: 2 })
})
test('a cluster\'s own lists, flow and syslog are kept as typed', () => {
  let s = addCluster(initialState(), 'Data center')
  s = setClusterExclude(setClusterNeverScan(s, 'data-center', '10.10.9.0/24'), 'data-center', '10.10.12.0/24')
  s = setClusterFlowRate(setClusterFlow(s, 'data-center', true), 'data-center', '4,000')
  s = setClusterSyslogRate(setClusterSyslog(s, 'data-center', true), 'data-center', '800')
  expect(s.monitor.clusters[0]).toMatchObject({ neverScanText: '10.10.9.0/24', excludeText: '10.10.12.0/24',
    flow: true, flowRate: '4,000', syslog: true, syslogRate: '800' })
  expect(setClusterFlow(s, 'data-center', false).monitor.clusters[0]).toMatchObject({ flow: false, flowRate: '4,000' })
  expect(setClusterFlow(s, 'nowhere', false)).toBe(s)
})
test('a draft\'s own list is edited on the cluster itself', () => {
  const draft = addOwnCredential(addOwnCredential(testCluster('dc', 'DC', ''), 'v2c'), 'v3')
  expect(draft.ownCredentials.map((c) => c.id)).toEqual(['dc-cred-1', 'dc-cred-2'])
  expect(moveOwnCredential(draft, 'dc-cred-1', -1)).toBe(draft)
  expect(removeOwnCredential(draft, 'dc-cred-1')).toMatchObject({ nextCredentialSeq: 3, ownCredentials: [{ id: 'dc-cred-2' }] })
})
test('a rename that has a problem, or changes nothing, gives the state back', () => {
  const s = addCluster(addCluster(initialState(), 'West stores'), 'East stores')
  expect(renameCluster(s, 'west-stores', 'east STORES')).toBe(s)
  expect(renameCluster(s, 'west-stores', ' ')).toBe(s)
  expect(renameCluster(s, 'west-stores', 'West stores')).toBe(s)
  expect(renameCluster(s, 'nowhere', 'Pacific')).toBe(s)
  expect(renameCluster(s, 'west-stores', ' WEST stores ').monitor.clusters[0].name).toBe('WEST stores')
})
test('ranges and the credential source are set on one cluster and kept when switched back', () => {
  let s = addCluster(addCluster(initialState(), 'West stores'), 'East stores')
  s = setClusterTargets(s, 'east-stores', '10.64.0.0/19')
  s = setClusterCredentials(addClusterCredential(s, 'east-stores', 'v2c'), 'east-stores', 'own')
  expect(s.monitor.clusters[0]).toMatchObject({ targetsText: '', credentials: 'setup' })
  expect(setClusterCredentials(s, 'east-stores', 'setup').monitor.clusters[1])
    .toMatchObject({ targetsText: '10.64.0.0/19', credentials: 'setup', ownCredentials: [{ id: 'east-stores-cred-1' }] })
  expect(setClusterTargets(s, 'east-stores', '10.64.0.0/19')).toBe(s)
  expect(setClusterCredentials(s, 'nowhere', 'setup')).toBe(s)
})
test('replacing an own credential keeps its place; an unknown or unchanged one changes nothing', () => {
  const draft = addOwnCredential(addOwnCredential(testCluster('dc', 'DC', ''), 'v2c'), 'v3')
  const filled = { id: 'dc-cred-1', version: 'v2c' as const, community: 'dc-ro' }
  expect(replaceOwnCredential(draft, filled).ownCredentials.map((c) => c.id)).toEqual(['dc-cred-1', 'dc-cred-2'])
  expect(replaceOwnCredential(draft, filled).ownCredentials[0]).toEqual(filled)
  expect(replaceOwnCredential(draft, draft.ownCredentials[0])).toBe(draft)
  expect(replaceOwnCredential(draft, { ...filled, id: 'dc-cred-9' })).toBe(draft)
  expect(removeOwnCredential(draft, 'dc-cred-9')).toBe(draft)
  expect(moveOwnCredential(draft, 'dc-cred-2', 1)).toBe(draft)
})
test('the state\'s credential reducers apply to the cluster with that id and nothing else', () => {
  const s = addClusterCredential(addCluster(addCluster(initialState(), 'DC'), 'Lab'), 'lab', 'v2c')
  const filled = { id: 'lab-cred-1', version: 'v2c' as const, community: 'lab-ro' }
  expect(replaceClusterCredential(s, 'lab', filled).monitor.clusters).toMatchObject([{ ownCredentials: [] }, { ownCredentials: [filled] }])
  expect(replaceClusterCredential(s, 'dc', filled)).toBe(s)
  expect(moveClusterCredential(s, 'lab', 'lab-cred-1', 1)).toBe(s)
  expect(removeClusterCredential(s, 'dc', 'lab-cred-1')).toBe(s)
  expect(addClusterCredential(s, 'nowhere', 'v3')).toBe(s)
})
