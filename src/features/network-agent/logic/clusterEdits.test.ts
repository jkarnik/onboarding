import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { Cluster } from '../types'
import { clusterShares } from './clusterPlan'
import { keptVolumeProblem, overlapMessage } from './clusters'
import {
  addCluster, addClusterCredential, addOwnCredential, clusterIdShown, clusterLine, clusterNameProblem,
  clusterProblem, draftExcludeCounts, draftOverlap, moveClusterCredential, moveOwnCredential,
  newClusterDraft, removeCluster, removeClusterCredential, removeOwnCredential, renameCluster,
  replaceClusterCredential, replaceOwnCredential, saveCluster, setClusterCredentials,
  setClusterExclude, setClusterFlow, setClusterFlowRate, setClusterNeverScan, setClusterSyslog,
  setClusterSyslogRate, setClusterTargets, withClusterDraft,
} from './clusterEdits'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { addExclusionRule, excludeDevices, includeDevice, removeExclusionRule } from './exclusions'
import { joinMachine } from './joining'
import { setFlow } from './monitor'
import { collectorPlan } from './plan'
import { roleOf } from './roles'
import { startSetup } from './setup'
import {
  dcLive, filledSample, lastMachine, settle, testCluster, withCluster, withClustersLive,
} from './testStates'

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

// The cluster screen's draft and Save cluster.
const filled = () => filledSample(startSetup(initialState()))
const dc = (more: Partial<Cluster> = {}): Cluster =>
  ({ ...newClusterDraft(), name: 'Data center', targetsText: '10.10.0.0/20\n10.10.16.0/21', ...more })
test('Save cluster adds a new cluster with its id, its number and its own credentials renamed', () => {
  let draft = addOwnCredential(dc({ credentials: 'own' }), 'v2c')
  draft = replaceOwnCredential(draft, { id: draft.ownCredentials[0].id, version: 'v2c', community: 'dc-ro' })
  expect(clusterIdShown(filled(), draft)).toBe('data-center')
  const s = saveCluster(filled(), draft)
  expect(s.monitor.clusters[0]).toMatchObject({ id: 'data-center', seq: 1, ownCredentials: [{ id: 'data-center-cred-1', community: 'dc-ro' }] })
  expect(s.monitor.nextClusterSeq).toBe(2)
})
test('Save cluster on an edit keeps the id and the number', () => {
  const s = saveCluster(filled(), dc())
  const edited = saveCluster(s, { ...s.monitor.clusters[0], name: 'Data centres ', neverScanText: '10.10.9.0/24' })
  expect(edited.monitor.clusters).toHaveLength(1)
  expect(edited.monitor.clusters[0]).toMatchObject({ id: 'data-center', seq: 1, name: 'Data centres', neverScanText: '10.10.9.0/24' })
  expect(clusterIdShown(edited, { ...edited.monitor.clusters[0], name: 'Other' })).toBe('data-center')
})
test.each([
  [{ name: ' ' }, 'Enter a name.'],
  [{ targetsText: '' }, 'Add at least one IP range or address.'],
  [{ excludeText: '10.10.12' }, 'Fix the lines marked in red.'],
  [{ credentials: 'own' as const }, 'Add at least one complete SNMP credential.'],
  [{ flow: true, flowRate: '' }, 'Enter the flow records you expect each second.'],
  [{ syslog: true, syslogRate: 'lots' }, 'Enter the syslog messages you expect each second.'],
])('Save cluster stays off for %j', (more, problem) => {
  const s = filled()
  expect(clusterProblem(s, dc(more))).toBe(problem)
  expect(saveCluster(s, dc(more))).toBe(s)
})
test('a kind the setup doesn\'t collect asks for no volume', () => {
  expect(clusterProblem(setFlow(filled(), false), dc({ flow: true, flowRate: '' }))).toBeNull()
})
test('the screen previews an overlap and clusters\' volumes, which don\'t stop Save cluster', () => {
  const s = saveCluster(filled(), dc({ flow: true, flowRate: '4,000' }))
  const north = { ...newClusterDraft(), name: 'North', targetsText: '10.10.4.0/22', flow: true, flowRate: '9,000' }
  expect(overlapMessage(draftOverlap(s, north)!)).toBe("Overlaps Data center (10.10.0.0/20). Clusters can't overlap.")
  expect(keptVolumeProblem(withClusterDraft(s, north)))
    .toBe('Clusters keep 13,000 flow records a second, more than the 12,000 expected in all.')
  expect(clusterProblem(s, north)).toBeNull()
  expect(saveCluster(s, north).monitor.clusters).toHaveLength(2)
})
test('once discovery is done, each of the draft\'s IP exclusions counts the devices it takes', () => {
  const draft = dc({ excludeText: '10.10.19.0/27\n10.10.30.0/24' })
  expect(draftExcludeCounts(filled(), draft)).toBeNull()
  expect(draftExcludeCounts(skipDiscovery(startDiscovery(filled())), draft))
    .toEqual([{ entry: '10.10.19.0/27', removes: 32 }, { entry: '10.10.30.0/24', removes: 0 }])
})
test('a new cluster\'s own credentials take their ids from the final id and keep their numbers', () => {
  let draft = addOwnCredential(addOwnCredential(dc({ credentials: 'own' }), 'v2c'), 'v3')
  expect(draft.ownCredentials.map((c) => c.id)).toEqual(['-cred-1', '-cred-2'])
  draft = removeOwnCredential(draft, '-cred-1')
  draft = replaceOwnCredential(draft, { id: '-cred-2', version: 'v3', user: 'dc-poller', authProtocol: 'SHA',
    authPassphrase: 'auth-pass-1', privProtocol: 'AES', privPassphrase: 'priv-pass-1' })
  const s = saveCluster(filled(), draft)
  expect(s.monitor.clusters[0]).toMatchObject({ id: 'data-center', nextCredentialSeq: 3, ownCredentials: [{ id: 'data-center-cred-2' }] })
  // The next own credential carries on from the counter, in the same form.
  expect(addClusterCredential(s, 'data-center', 'v2c').monitor.clusters[0].ownCredentials.map((c) => c.id))
    .toEqual(['data-center-cred-2', 'data-center-cred-3'])
})
test('a new cluster takes the next free id, and a saved one is not held against its own name', () => {
  const s = saveCluster(filled(), dc())
  const again = { ...newClusterDraft(), name: 'Data-center', targetsText: '10.99.0.0/24' }
  expect(clusterIdShown(s, again)).toBe('data-center-2')
  expect(saveCluster(s, again).monitor.clusters.map((c) => [c.id, c.seq])).toEqual([['data-center', 1], ['data-center-2', 2]])
  expect(clusterProblem(s, { ...s.monitor.clusters[0], neverScanText: '10.10.9.0/24' })).toBeNull()
  expect(clusterProblem(s, { ...again, name: 'data CENTER' })).toBe('Another cluster has this name.')
  expect(clusterIdShown(filled(), newClusterDraft())).toBe('cluster')
})
test('saving a cluster as it is gives the state back', () => {
  const s = saveCluster(filled(), dc())
  expect(saveCluster(s, s.monitor.clusters[0])).toBe(s)
  expect(saveCluster(s, { ...s.monitor.clusters[0], name: ' Data center ' })).toBe(s)
})
test('the preview puts the draft in place, and a saved cluster is not an overlap with itself', () => {
  const s = saveCluster(saveCluster(filled(), dc()), { ...newClusterDraft(), name: 'Stores', targetsText: '10.64.0.0/19' })
  const edited = { ...s.monitor.clusters[0], targetsText: '10.10.0.0/20' }
  expect(draftOverlap(s, edited)).toBeNull()
  expect(draftOverlap(s, { ...edited, targetsText: '10.64.1.0/24' })).toMatchObject({ clusterId: 'data-center', otherName: 'Stores', otherEntry: '10.64.0.0/19' })
  expect(withClusterDraft(s, edited).monitor.clusters.map((c) => c.id)).toEqual(['data-center', 'stores'])
  expect(withClusterDraft(s, newClusterDraft()).monitor.clusters.map((c) => c.id)).toEqual(['data-center', 'stores', ''])
  expect(s.monitor.clusters).toHaveLength(2)
})
test('the draft\'s IP exclusions leave out what comes first in step 4', () => {
  const found = () => skipDiscovery(startDiscovery(filled()))
  const draft = dc({ excludeText: '10.10.19.0/27\n10.10.19.0/28\n10.10.19.16/28' })
  expect(draftExcludeCounts(found(), draft)).toEqual([
    { entry: '10.10.19.0/27', removes: 32 }, { entry: '10.10.19.0/28', removes: 0 }, { entry: '10.10.19.16/28', removes: 0 },
  ])
  const inside = foundDevices(found()).filter((d) => d.ip.startsWith('10.10.19.') && Number(d.ip.split('.')[3]) < 32)
  const counts = (s: ReturnType<typeof found>) => draftExcludeCounts(s, dc({ excludeText: '10.10.19.0/27' }))![0].removes
  // A device the customer excluded, and one a rule takes, are left out; an exception is too.
  const byYou = excludeDevices(found(), [inside[0].id])
  expect(counts(byYou)).toBe(31)
  const byRule = addExclusionRule(byYou, 'range', '10.10.19.0/28')
  expect(counts(byRule)).toBe(16)
  // An exception stays one when its rule goes, and the line leaves it out too.
  const excepted = includeDevice(byRule, inside[1].id)
  const ruleGone = removeExclusionRule(excepted, byRule.review.rules[byRule.review.rules.length - 1].id)
  expect(excepted.review.included).toEqual([inside[1].id])
  expect(counts(ruleGone)).toBe(30)
})
test('a line outside the draft\'s ranges takes none, and a line that can\'t be read is no entry', () => {
  const done = skipDiscovery(startDiscovery(filled()))
  const draft = dc({ targetsText: '10.10.16.0/21', excludeText: '10.10.2.0/24\nnot an address\n10.10.17.0/24' })
  expect(draftExcludeCounts(done, draft)).toEqual([{ entry: '10.10.2.0/24', removes: 0 }, { entry: '10.10.17.0/24', removes: 256 }])
})

// Step 2's line for a cluster.
test.each([
  [{ credentials: 'own' as const, flow: true, syslog: true }, 'Data center · 10.10.0.0/20 + 1 more · own credentials, flow and syslog'],
  [{ credentials: 'own' as const, flow: true }, 'Data center · 10.10.0.0/20 + 1 more · own credentials and flow'],
  [{ credentials: 'own' as const, syslog: true }, 'Data center · 10.10.0.0/20 + 1 more · own credentials and syslog'],
  [{ credentials: 'own' as const }, 'Data center · 10.10.0.0/20 + 1 more · own credentials'],
  [{ flow: true, syslog: true }, 'Data center · 10.10.0.0/20 + 1 more · own flow and syslog'],
  [{ flow: true }, 'Data center · 10.10.0.0/20 + 1 more · own flow'],
  [{ syslog: true }, 'Data center · 10.10.0.0/20 + 1 more · own syslog'],
  [{}, "Data center · 10.10.0.0/20 + 1 more · the setup's credentials"],
  [{ targetsText: '' }, "Data center · no ranges · the setup's credentials"],
])('the line for %j', (more, line) => {
  expect(clusterLine(filled(), testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', more))).toBe(line)
})
test('a kind the setup doesn\'t collect isn\'t named', () => {
  const west = testCluster('west', 'West', '10.20.0.0/16', { flow: true })
  expect(clusterLine(setFlow(filled(), false), west)).toBe("West · 10.20.0.0/16 · the setup's credentials")
})
test('the line gives the first range as typed, and a line that can\'t be read is no range', () => {
  const line = (text: string) => clusterLine(filled(), testCluster('w', 'West', text))
  expect(line('  10.20.0.5-10.20.0.9 \nnonsense\n10.30.0.0/24')).toBe("West · 10.20.0.5-10.20.0.9 + 1 more · the setup's credentials")
  expect(line('nonsense')).toBe("West · no ranges · the setup's credentials")
})

// A removal before go live also frees the machines that were set up for the cluster.
const withMachines = (s: ReturnType<typeof filled>, lists: string[][]) => ({
  ...s,
  machines: lists.map((clusters, i) => ({
    name: `m-${i + 1}`, vcpu: 1, memoryGb: 1, dockerVersion: '26.1.0', status: 'connected' as const, clusters,
  })),
})
test('removing a cluster before go live takes its id off every machine, and a machine left with none is the setup\'s', () => {
  let s = withCluster(withCluster(filled(), testCluster('west', 'West', '10.20.0.0/16')), testCluster('north', 'North', '10.30.0.0/16'))
  s = withMachines(s, [['west'], ['west', 'north'], ['north'], []])
  const removed = removeCluster(s, 'west')
  expect(removed.machines.map((m) => m.clusters)).toEqual([[], ['north'], ['north'], []])
  expect(removed.monitor.clusters.map((c) => c.id)).toEqual(['north'])
  // A cluster added under the same name afterwards takes none of them over.
  const again = addCluster(removed, 'West')
  expect(again.monitor.clusters.map((c) => c.id)).toEqual(['north', 'west'])
  expect(again.machines.filter((m) => m.clusters.includes('west'))).toEqual([])
})
test('removing a cluster after go live leaves the machines as they are', () => {
  let s = withCluster(filled(), testCluster('west', 'West', '10.20.0.0/16'))
  s = withMachines({ ...s, golive: { ...s.golive, started: true } }, [['west'], []])
  const removed = removeCluster(s, 'west')
  expect(removed.machines).toBe(s.machines)
  expect(removed.monitor.clusters).toEqual([])
})
test('removing a cluster no machine is set up for leaves the machines alone', () => {
  const s = withMachines(withCluster(filled(), testCluster('west', 'West', '10.20.0.0/16')), [[], ['other']])
  expect(removeCluster(s, 'west').machines).toBe(s.machines)
})

// A cluster removed after go live (09 Task 2): a machine is still named for it, so what it kept is
// recorded, its devices go back to the setup's machines, and the machine holds no role.
test("removing West after go live gives its devices back to the setup, and its machine polls nothing", () => {
  const live = settle(joinMachine(withClustersLive(), { clusters: ['west'] }))
  const west = lastMachine(live).name
  expect(roleOf(live, west)).toEqual({ role: 'snmp', slot: 1 })
  expect(clusterShares(live)[west]).toBe(868)
  const away = collectorPlan(live).devices
  const s = settle(removeCluster(live, 'west'))
  expect(collectorPlan(s).devices).toBe(away + 868)
  expect(roleOf(s, west)).toBeNull()
  expect(clusterShares(s)[west] ?? 0).toBe(0)
  // The machine is still named for West, and the state records what West was.
  expect(s.machines.find((m) => m.name === west)?.clusters).toEqual(['west'])
  expect(s.fleet.removedClusters).toEqual({ west: { name: 'West', kept: [] } })
})
test("a removed cluster keeps the kinds its machines held, though it had moved them back", () => {
  // Data center's flow and syslog both moved back and were saved, so it keeps neither now, and the
  // removal still records both: they are where its devices were pointed (`fleet.heldKinds`).
  const moved = settle(applyLiveMonitor(setClusterSyslog(setClusterFlow(dcLive(), 'data-center', false), 'data-center', false)))
  expect(moved.fleet.heldKinds).toEqual({ 'data-center': ['flow', 'syslog'] })
  const s = removeCluster(moved, 'data-center')
  expect(s.fleet.removedClusters).toEqual({ 'data-center': { name: 'Data center', kept: ['flow', 'syslog'] } })
  expect(s.fleet.heldKinds).toEqual({})
  // A kind it keeps now is recorded too, and one the setup stopped collecting is not.
  expect(removeCluster(dcLive(), 'data-center').fleet.removedClusters['data-center'].kept).toEqual(['flow', 'syslog'])
  const noFlow = settle(applyLiveMonitor(setFlow(dcLive(), false)))
  expect(removeCluster(noFlow, 'data-center').fleet.removedClusters['data-center'].kept).toEqual(['syslog'])
})
test("a removal clears the kinds recorded for the cluster, whatever machines are named for it", () => {
  const before = withCluster(filled(), testCluster('west', 'West', '10.20.0.0/16'))
  const state = { ...before, fleet: { ...before.fleet, heldKinds: { west: ['flow' as const], other: ['syslog' as const] } } }
  expect(removeCluster(state, 'west').fleet.heldKinds).toEqual({ other: ['syslog'] })
  expect(removeCluster(state, 'nobody').fleet.heldKinds).toEqual(state.fleet.heldKinds)
})
test("a removal before go live records nothing, and so does one no machine is set up for", () => {
  const before = withCluster(filled(), testCluster('west', 'West', '10.20.0.0/16'))
  expect(removeCluster(withMachines(before, [['west']]), 'west').fleet.removedClusters).toEqual({})
  const live = { ...before, golive: { ...before.golive, started: true } }
  expect(removeCluster(withMachines(live, [[], ['other']]), 'west').fleet.removedClusters).toEqual({})
})
test("a removed cluster's id is not given again, so a new West takes none of its machines over", () => {
  const live = settle(joinMachine(withClustersLive(), { clusters: ['west'] }))
  const west = lastMachine(live).name
  const removed = settle(removeCluster(live, 'west'))
  const again = addCluster(removed, 'West')
  expect(again.monitor.clusters.map((c) => [c.id, c.seq])).toEqual([['north', 2], ['west-2', 3]])
  // Save cluster and the id the screen shows count the removed id as taken too.
  const draft = { ...newClusterDraft(), name: 'West', targetsText: '10.99.0.0/24' }
  expect(clusterIdShown(removed, draft)).toBe('west-2')
  expect(saveCluster(removed, draft).monitor.clusters.map((c) => c.id)).toEqual(['north', 'west-2'])
  expect(roleOf(settle(again), west)).toBeNull()
})
