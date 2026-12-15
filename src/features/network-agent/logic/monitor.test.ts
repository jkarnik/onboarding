import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import {
  DATA_CENTER_NEVER_SCAN, SAMPLE_CLUSTERS, SAMPLE_CREDENTIALS, SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT,
} from '../data/sampleData'
import type { ExclusionRule, NetworkAgentState } from '../types'
import {
  addCluster, addClusterCredential, setClusterCredentials, setClusterTargets,
} from './clusterEdits'
import { clusterOverlaps, keptVolume, keptVolumeProblem } from './clusters'
import { newCredential, type SnmpCredential } from './credentials'
import { answeredTo } from './deviceCredentials'
import { foundDevices, skipDiscovery, snapshotOfStep2, startDiscovery } from './discovery'
import { excludeCounts } from './exclusions'
import { connectAgentNow } from './install'
import { buildInventory } from './inventory'
import { monitoredLoads } from './load'
import {
  addCredential,
  addTargetAddress,
  fillSampleMonitor,
  monitorTargets,
  moveCredential,
  parseVolume,
  removeCredential,
  replaceCredential,
  seqPast,
  setFlow,
  setFlowRate,
  setNeverScanText,
  setSyslog,
  setSyslogRate,
  setTargetsText,
  setTraps,
  startDiscoveryProblem,
  unfinishedCredentialProblem,
  volumeProblem,
} from './monitor'
import { scopeRuns, sizeOfRuns } from './scanRuns'
import { setSecretManagerKind, setSecretProjectId, setSecretVaultName } from './secretManagers'
import { setSetupMode, startSetup } from './setup'
import { volumeLeft } from './sizing'
import { inTargets, ipToNumber, parseTargets } from './targets'
import { filledSample, live, secretLive, testCluster, withCluster } from './testStates'

const empty = initialState()
const started = startSetup(empty)

// The ids of the credentials in the order they are tried.
const idsOf = (s: NetworkAgentState) => s.monitor.credentials.map((c) => c.id)

// Three empty credentials with the ids cred-1, cred-2 and cred-3.
const three = addCredential(addCredential(addCredential(started, 'v2c'), 'v3'), 'v2c')

test('sets the targets and never-scan text; the same text changes nothing', () => {
  const targets = setTargetsText(empty, '10.10.0.0/16')
  expect(targets.monitor.targetsText).toBe('10.10.0.0/16')
  expect(empty.monitor.targetsText).toBe('') // the state that went in is not changed
  expect(setTargetsText(targets, '10.10.0.0/16')).toBe(targets)

  const never = setNeverScanText(targets, '10.10.5.0/24')
  expect(never.monitor).toEqual({ ...targets.monitor, neverScanText: '10.10.5.0/24' })
  expect(setNeverScanText(never, '10.10.5.0/24')).toBe(never)
})

test('adds an empty credential with the next id, and never hands an id out twice', () => {
  const one = addCredential(empty, 'v2c')
  expect(one.monitor.credentials).toEqual([newCredential('cred-1', 'v2c')])
  expect(one.monitor.nextCredentialSeq).toBe(2)
  expect(empty.monitor.credentials).toEqual([])

  const two = addCredential(one, 'v3')
  expect(two.monitor.credentials).toEqual([newCredential('cred-1', 'v2c'), newCredential('cred-2', 'v3')])
  expect(two.monitor.nextCredentialSeq).toBe(3)

  // cred-2 is gone, but its id is not used again.
  const again = addCredential(removeCredential(two, 'cred-2'), 'v3')
  expect(idsOf(again)).toEqual(['cred-1', 'cred-3'])
  expect(again.monitor.nextCredentialSeq).toBe(4)
})

test('replaces a credential by id and keeps its place; no change gives back the same state', () => {
  const filled: SnmpCredential = { id: 'cred-2', version: 'v2c', community: 'acme-ro-7Rq2' }
  const next = replaceCredential(three, filled)

  const [first, , last] = three.monitor.credentials
  expect(next.monitor.credentials).toEqual([first, filled, last])
  expect(next.monitor.credentials[0]).toBe(first) // the others are left as they were
  expect(next.monitor.nextCredentialSeq).toBe(three.monitor.nextCredentialSeq)
  expect(idsOf(three)).toEqual(['cred-1', 'cred-2', 'cred-3']) // the state that went in is not changed

  // The same data in a new object is no change. An id that is not in the list is no change either.
  expect(replaceCredential(next, { ...filled })).toBe(next)
  expect(replaceCredential(next, { ...filled, id: 'cred-9' })).toBe(next)
})

test('moves a credential one place; at either end, or for an unknown id, nothing changes', () => {
  expect(idsOf(moveCredential(three, 'cred-2', -1))).toEqual(['cred-2', 'cred-1', 'cred-3'])
  expect(idsOf(moveCredential(three, 'cred-2', 1))).toEqual(['cred-1', 'cred-3', 'cred-2'])
  expect(idsOf(moveCredential(three, 'cred-1', 1))).toEqual(['cred-2', 'cred-1', 'cred-3'])
  expect(idsOf(moveCredential(three, 'cred-3', -1))).toEqual(['cred-1', 'cred-3', 'cred-2'])
  expect(idsOf(three)).toEqual(['cred-1', 'cred-2', 'cred-3']) // the state that went in is not changed

  expect(moveCredential(three, 'cred-1', -1)).toBe(three)
  expect(moveCredential(three, 'cred-3', 1)).toBe(three)
  expect(moveCredential(three, 'cred-9', -1)).toBe(three)
  expect(moveCredential(empty, 'cred-1', 1)).toBe(empty)
})

test('removes a credential by id; an unknown id changes nothing', () => {
  const without = removeCredential(three, 'cred-2')
  expect(idsOf(without)).toEqual(['cred-1', 'cred-3'])
  expect(without.monitor.nextCredentialSeq).toBe(4)
  expect(idsOf(three)).toEqual(['cred-1', 'cred-2', 'cred-3']) // the state that went in is not changed

  expect(removeCredential(three, 'cred-9')).toBe(three)
  expect(removeCredential(empty, 'cred-1')).toBe(empty)
})

test('flow is its own yes or no, and turning it back to the same answer changes nothing', () => {
  const flow = setFlow(empty, true)
  expect(flow.monitor.flow).toBe(true)
  expect(setFlow(flow, true)).toBe(flow)

  const flowOff = setFlow(flow, false)
  expect(flowOff).not.toBe(flow)
  expect(flowOff.monitor.flow).toBe(false)
  expect(flow.monitor.flow).toBe(true) // the state that went in is not changed
  expect(setFlow(flowOff, false)).toBe(flowOff)
})

test('syslog is its own yes or no and does not touch flow', () => {
  const on = setSyslog(setFlow(empty, true), true)
  expect(on.monitor).toMatchObject({ flow: true, syslog: true })
  expect(setSyslog(on, true)).toBe(on)

  const off = setSyslog(on, false)
  expect(off.monitor).toMatchObject({ flow: true, syslog: false })
  expect(setSyslog(off, false)).toBe(off)
  expect(setFlow(on, false).monitor.syslog).toBe(true)
})

test('the two volumes are saved as typed, each on its own; the same text changes nothing', () => {
  expect(empty.monitor).toMatchObject({ flowRate: '', syslogRate: '' })

  const flow = setFlowRate(empty, '12,0')
  expect(flow.monitor).toEqual({ ...empty.monitor, flowRate: '12,0' }) // half typed is kept as it is
  expect(setFlowRate(flow, '12,0')).toBe(flow)
  expect(empty.monitor.flowRate).toBe('') // the state that went in is not changed

  const both = setSyslogRate(flow, ' 3000 ')
  expect(both.monitor).toEqual({ ...flow.monitor, syslogRate: ' 3000 ' })
  expect(setSyslogRate(both, ' 3000 ')).toBe(both)

  // A volume is not tied to its answer: turning the answer off and on again finds the number there.
  const roundTrip = setFlow(setFlow(setFlowRate(setFlow(empty, true), '12,000'), false), true)
  expect(roundTrip.monitor.flowRate).toBe('12,000')
})

test('fills the sample values during setup, and only then', () => {
  const filled = fillSampleMonitor(started)
  expect(filled.monitor).toEqual({
    targetsText: SAMPLE_TARGETS_TEXT,
    neverScanText: SAMPLE_NEVER_SCAN,
    credentials: SAMPLE_CREDENTIALS,
    nextCredentialSeq: 3,
    flow: true,
    syslog: true,
    flowRate: '12,000',
    syslogRate: '3,000',
    clusters: [],
    nextClusterSeq: 1,
    traps: true,
    secretManager: { kind: 'aws', vaultName: '', projectId: '' },
  })
  expect(filled.status).toBe('setup')
  expect(started.monitor).toEqual(initialState().monitor) // the state that went in is not changed
  // The state holds its own copies, so changing it can never change the sample data.
  expect(filled.monitor.credentials[0]).not.toBe(SAMPLE_CREDENTIALS[0])
  expect(filled.monitor.credentials[1]).not.toBe(SAMPLE_CREDENTIALS[1])
  expect(fillSampleMonitor(filled)).toBe(filled)

  const live: NetworkAgentState = { ...empty, status: 'live' }
  expect(fillSampleMonitor(empty)).toBe(empty)
  expect(fillSampleMonitor(live)).toBe(live)
})

// The setup in advanced mode, where the sample keeps Acme's SNMPv3 user in AWS Secrets Manager.
const advanced = setSetupMode(started, 'advanced')

test('in an advanced setup the fill keeps cred-2 in AWS Secrets Manager', () => {
  const filled = fillSampleMonitor(advanced)
  expect(filled.monitor.credentials).toEqual([
    SAMPLE_CREDENTIALS[0], { id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' },
  ])
  expect(filled.monitor.secretManager).toEqual({ kind: 'aws', vaultName: '', projectId: '' })
  expect(filled.monitor.nextCredentialSeq).toBe(3)
  // New Relic keeps none of the user or its passphrases, so none of them is in what the fill saved.
  const saved = JSON.stringify(filled.monitor)
  for (const gone of ['nr-poller', 'Acme-auth-2026', 'Acme-priv-2026']) expect(saved).not.toContain(gone)
  // The secret is complete, and AWS needs no vault or project, so the filled step 2 can start discovery.
  expect(startDiscoveryProblem(filled)).toBeNull()
  expect(filled.monitor.credentials[0]).not.toBe(SAMPLE_CREDENTIALS[0])
  expect(fillSampleMonitor(filled)).toBe(filled)
  expect(advanced.monitor).toEqual(initialState().monitor) // the state that went in is not changed
})

test('the advanced fill puts the manager back to AWS and keeps the rest of the sample', () => {
  const azure = setSecretVaultName(setSecretManagerKind(advanced, 'azure'), 'acme-netops')
  const { monitor } = fillSampleMonitor(azure)
  expect(monitor.secretManager).toEqual({ kind: 'aws', vaultName: '', projectId: '' })
  expect(monitor).toMatchObject({ targetsText: SAMPLE_TARGETS_TEXT, flow: true, syslog: true, flowRate: '12,000' })
})

test('a simple setup\'s fill is as it was: the SNMPv3 user typed in, and the manager left as it is', () => {
  const azure = setSecretVaultName(setSecretManagerKind(started, 'azure'), 'acme-netops')
  const { monitor } = fillSampleMonitor(azure)
  expect(monitor.credentials).toEqual(SAMPLE_CREDENTIALS)
  expect(monitor.secretManager).toEqual({ kind: 'azure', vaultName: 'acme-netops', projectId: '' })
})

test('secretLive is live() in an advanced setup with cred-2 in the secret manager, and nobody to run a command again', () => {
  const plain = live()
  const kept = secretLive()
  expect(kept.mode).toBe('advanced')
  expect(kept.status).toBe('live')
  expect(kept.monitor.credentials[1]).toEqual({ id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' })
  expect(kept.monitor.secretManager).toEqual({ kind: 'aws', vaultName: '', projectId: '' })
  expect(kept.fleet.commandRerun).toEqual({})
  expect(kept.fleet.secretUnreadable).toEqual([])
  expect(kept.fleet.roles).toEqual(plain.fleet.roles)
  // The secret holds the sample's user, so every device answers to the credential it answered to before.
  const answers = (s: NetworkAgentState) =>
    monitoredLoads(s).map(({ device }) => [device.id, answeredTo(device, s)?.credentialId ?? null])
  expect(answers(kept)).toEqual(answers(plain))
  expect(answers(kept).filter(([, credential]) => credential === 'cred-2').length).toBeGreaterThan(0)
})

test('filling replaces what was typed, and the next credential still gets a new id', () => {
  // Flow is on with a volume typed, syslog is off with another typed, and both text boxes have
  // something in them.
  const typed = setSyslogRate(setFlowRate(setFlow(three, true), '500'), '40')
  const filled = fillSampleMonitor(setNeverScanText(setTargetsText(typed, '192.168.0.0/24'), '192.168.0.9'))

  expect(filled.monitor).toEqual({
    targetsText: SAMPLE_TARGETS_TEXT,
    neverScanText: SAMPLE_NEVER_SCAN,
    credentials: SAMPLE_CREDENTIALS,
    nextCredentialSeq: 4, // the counter was already past the sample's ids, and it does not move back
    flow: true,
    syslog: true,
    flowRate: '12,000',
    syslogRate: '3,000',
    clusters: [],
    nextClusterSeq: 1,
    traps: true,
    secretManager: { kind: 'aws', vaultName: '', projectId: '' },
  })
  expect(idsOf(addCredential(filled, 'v3'))).toEqual(['cred-1', 'cred-2', 'cred-4'])

  // From a fresh start the counter is moved past the sample's two ids.
  expect(idsOf(addCredential(fillSampleMonitor(started), 'v2c'))).toEqual(['cred-1', 'cred-2', 'cred-3'])
})

test('filling leaves the setup\'s clusters and their counter as they are', () => {
  const clustered = withCluster(withCluster(started, testCluster('a', 'A', '10.1.0.0/24')), testCluster('b', 'B', '10.2.0.0/24'))
  const { monitor } = fillSampleMonitor(clustered)
  expect(monitor.clusters).toEqual(clustered.monitor.clusters)
  expect(monitor.nextClusterSeq).toBe(3)
})

test('the fill turns traps on, and gives an advanced setup the four clusters', () => {
  const simple = fillSampleMonitor(startSetup(initialState()))
  expect([simple.monitor.traps, simple.monitor.clusters]).toEqual([true, []])
  const advanced = fillSampleMonitor(startSetup({ ...initialState(), mode: 'advanced' }))
  expect(advanced.monitor.traps).toBe(true)
  expect(advanced.monitor.clusters.map((c) => c.name)).toEqual(['Data center', 'Stores', 'Stores north', 'Stores south'])
  expect(clusterOverlaps(advanced.monitor.clusters)).toEqual([])
  expect(startDiscoveryProblem(advanced)).toBeNull()
})

const filledAdvanced = () => fillSampleMonitor(startSetup({ ...initialState(), mode: 'advanced' }))

test('each cluster gets its seq, and the counter goes past them', () => {
  const s = filledAdvanced()
  expect([s.monitor.clusters.map((c) => c.seq), s.monitor.nextClusterSeq]).toEqual([[1, 2, 3, 4], 5])
})

test('Data center keeps its own flow, syslog and Never scan; the others none', () => {
  const s = filledAdvanced()
  const [dc, ...rest] = s.monitor.clusters
  expect(dc).toMatchObject({ neverScanText: '10.10.8.61-10.10.8.110\n10.10.19.0/27' })
  expect([keptVolume(dc, 'flow'), keptVolume(dc, 'syslog')]).toEqual([4000, 800])
  expect([volumeLeft(s, 'flow'), volumeLeft(s, 'syslog'), keptVolumeProblem(s)]).toEqual([8000, 2200, null])
  for (const c of rest) expect(c).toMatchObject({ neverScanText: '', flow: false, syslog: false })
})

test("Data center's lists hold real devices, inside its ranges", () => {
  const within = (text: string) => buildInventory().filter((d) => inTargets(parseTargets(text).entries, ipToNumber(d.ip)!))
  const [upsLines, pduLines] = DATA_CENTER_NEVER_SCAN.split('\n')
  expect(within(upsLines).map((d) => d.hostname))
    .toEqual(Array.from({ length: 50 }, (_, i) => `TX-DAL-DC01-UPS${i + 1}`))
  const pdus = within(pduLines)
  expect([pdus.length, pdus[0].hostname, pdus[31].hostname]).toEqual([32, 'NJ-SEC-DC02-PDU278', 'NJ-SEC-DC02-PDU309'])
  expect(pdus.every((d) => d.category === 'pdu' && d.profileId === 'raritan-px3')).toBe(true)
  // Together the two lines are the whole list: 82 devices Data center never scans.
  expect(within(DATA_CENTER_NEVER_SCAN)).toHaveLength(82)
})

test('the Lab keeps traps off and its clusters as they are, in an advanced setup too', () => {
  const lab = { ...startSetup({ ...initialState(), mode: 'advanced' }), id: 'setup-2' }
  const { monitor } = fillSampleMonitor(lab)
  expect([monitor.traps, monitor.clusters, monitor.nextClusterSeq]).toEqual([false, [], 1])
})

test('the simple fill takes no cluster seq', () => {
  const s = fillSampleMonitor(startSetup(initialState()))
  expect(s.monitor.nextClusterSeq).toBe(1)
})

test('the advanced fill holds its own copies of the clusters, and a second fill changes nothing', () => {
  const s = filledAdvanced()
  const before = JSON.stringify(SAMPLE_CLUSTERS)
  s.monitor.clusters[0].ownCredentials[0].id = 'changed'
  s.monitor.clusters[1].targetsText = '10.99.0.0/24'
  expect(JSON.stringify(SAMPLE_CLUSTERS)).toBe(before)
  const again = filledAdvanced()
  expect(fillSampleMonitor(again)).toBe(again)
})

test("the fill's counter never moves back: it goes past a counter that is already past the four", () => {
  const far = startSetup({ ...initialState(), mode: 'advanced' })
  const s = fillSampleMonitor({ ...far, monitor: { ...far.monitor, nextClusterSeq: 9 } })
  expect([s.monitor.clusters.map((c) => c.seq), s.monitor.nextClusterSeq]).toEqual([[1, 2, 3, 4], 9])
})

test('filledSample is the save from before 2026-11-30: no sample clusters, traps off, the two rules', () => {
  for (const mode of ['simple', 'advanced'] as const) {
    const s = filledSample(startSetup({ ...initialState(), mode }))
    expect([s.monitor.clusters, s.monitor.nextClusterSeq, s.monitor.traps]).toEqual([[], 1, false])
    expect(s.review.rules.map((r) => r.id)).toEqual(['rule-1', 'rule-2'])
    expect(s.review.nextRuleSeq).toBe(3)
  }
  // A setup's own clusters and counter stay as they are.
  const clustered = withCluster(withCluster(started, testCluster('a', 'A', '10.1.0.0/24')), testCluster('b', 'B', '10.2.0.0/24'))
  const kept = filledSample(clustered)
  expect([kept.monitor.clusters, kept.monitor.nextClusterSeq]).toEqual([clustered.monitor.clusters, 3])
})

test('the fill sets 12,000 and 3,000', () => {
  const { monitor } = fillSampleMonitor(started)

  expect(monitor).toMatchObject({ flowRate: '12,000', syslogRate: '3,000' })
  // Both are good numbers, so the filled step 2 can start a discovery.
  expect(volumeProblem(monitor.flowRate)).toBeNull()
  expect(volumeProblem(monitor.syslogRate)).toBeNull()
  expect(startDiscoveryProblem(fillSampleMonitor(started))).toBeNull()
})

test("the fill sets step 2's Never scan and nothing of step 4's", () => {
  const filled = fillSampleMonitor(started)

  // The lab's 10.10.30.0/24 is the setup's Never scan list, and no rule is made for it.
  expect(SAMPLE_NEVER_SCAN).toBe('10.10.30.0/24')
  expect(filled.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  expect(started.monitor.neverScanText).toBe('') // the state that went in is not changed
  // Nothing is set in the review slice: step 4's rules are made there, or by the Demo's own control.
  expect(filled.review).toEqual(started.review)
  expect(filled.review.rules).toEqual([])
  expect(filled.review.nextRuleSeq).toBe(started.review.nextRuleSeq)
  // The fill replaces a Never scan that was typed.
  const typed = fillSampleMonitor(setNeverScanText(started, '192.168.0.0/24'))
  expect(typed.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  // Changing the list afterwards leaves the next fill, and the sample, as they were.
  expect(setNeverScanText(filled, '10.99.0.0/24').monitor.neverScanText).toBe('10.99.0.0/24')
  expect(fillSampleMonitor(started).monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
})

test("Production's fill puts the lab, and Data center's UPS and PDUs, on Never scan lists, so they are never found; the Lab's fill leaves Never scan empty", () => {
  const inventory = buildInventory()
  const labDevices = inventory.filter((d) => d.ip.startsWith('10.10.30.'))
  expect(labDevices).toHaveLength(64)

  // A simple setup: the setup's Never scan is the lab's /24, and discovery never finds its 64 devices.
  const simple = fillSampleMonitor(connectAgentNow(started))
  expect(simple.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  const foundSimple = foundDevices(skipDiscovery(startDiscovery(simple)))
  expect(foundSimple).toHaveLength(inventory.length - 64)
  expect(foundSimple.filter((d) => d.ip.startsWith('10.10.30.'))).toEqual([])

  // An advanced setup: the same Never scan, and Data center's own list holds its 50 UPS and 32 PDUs, so
  // none of those 82 is found either.
  const advancedFill = fillSampleMonitor(connectAgentNow(startSetup({ ...initialState(), mode: 'advanced' })))
  const [dc] = advancedFill.monitor.clusters
  expect(advancedFill.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  expect(dc.neverScanText).toBe(DATA_CENTER_NEVER_SCAN)
  const neverScanned = (text: string) =>
    inventory.filter((d) => inTargets(parseTargets(text).entries, ipToNumber(d.ip)!)).map((d) => d.id)
  const dataCenterNever = neverScanned(DATA_CENTER_NEVER_SCAN)
  expect(dataCenterNever).toHaveLength(82)
  const foundAdvanced = foundDevices(skipDiscovery(startDiscovery(advancedFill))).map((d) => d.id)
  expect(foundAdvanced).toHaveLength(inventory.length - 64 - 82)
  for (const id of [...dataCenterNever, ...labDevices.map((d) => d.id)]) expect(foundAdvanced).not.toContain(id)

  // The Lab's fill (any setup but the first) leaves Never scan empty, even over a list that was typed,
  // and so the lab's 64 devices are found there.
  const lab = { ...startSetup(initialState()), id: 'setup-2' }
  expect(fillSampleMonitor(lab).monitor.neverScanText).toBe('')
  expect(fillSampleMonitor(setNeverScanText(lab, '192.168.0.0/24')).monitor.neverScanText).toBe('')
  const labAdvanced = fillSampleMonitor({ ...startSetup({ ...initialState(), mode: 'advanced' }), id: 'setup-2' })
  expect([labAdvanced.monitor.neverScanText, labAdvanced.monitor.clusters]).toEqual(['', []])
})

test("filling keeps step 4's rules and the rule counter as they are, and replaces step 2's Never scan", () => {
  const typed: ExclusionRule[] = [
    { id: 'rule-5', kind: 'mac-vendor', value: 'Polycom' },
    { id: 'rule-6', kind: 'hostname', value: 'lab' },
  ]
  const ruled: NetworkAgentState = {
    ...setNeverScanText(started, '192.168.0.0/24'),
    review: { ...started.review, rules: typed, nextRuleSeq: 7 },
  }
  const filled = fillSampleMonitor(ruled)

  // Step 4's rules stay where they were, and the counter does not move.
  expect(filled.review).toEqual(ruled.review)
  expect(filled.review.nextRuleSeq).toBe(7)
  expect(filled.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  expect(ruled.review.rules).toEqual(typed) // the state that went in is not changed
  expect(ruled.monitor.neverScanText).toBe('192.168.0.0/24')
  // Step 2 filled in already, with rules after it: the fill changes nothing.
  const sameStep2 = fillSampleMonitor({ ...fillSampleMonitor(started), review: ruled.review })
  expect(sameStep2.review).toEqual(filled.review)
  expect(sameStep2.monitor).toEqual(filled.monitor)
})

test("a step 2 filled in changes nothing, whatever step 4 holds", () => {
  const filled = fillSampleMonitor(started)
  expect(fillSampleMonitor(filled)).toBe(filled)

  // A rule of step 4 beside it does not matter.
  const hostname: ExclusionRule = { id: 'rule-1', kind: 'hostname', value: 'printer' }
  const ruled: NetworkAgentState = {
    ...filled, review: { ...filled.review, rules: [hostname], nextRuleSeq: 2 },
  }
  expect(fillSampleMonitor(ruled)).toBe(ruled)
})

test('after the fill alone discovery leaves 10,150 devices to monitor', () => {
  // The 64 devices of 10.10.30.0/24 are never scanned, so never found; the printers and the cameras are monitored until step 4.
  const found = skipDiscovery(startDiscovery(fillSampleMonitor(connectAgentNow(started))))

  expect(excludeCounts(found)).toEqual({ found: 10150, monitored: 10150, excluded: 0 })
})

const NOT_A_TARGET = 'Not an IP address, CIDR range or start–end range'

test('counts the sample targets and estimates the discovery time', () => {
  const t = monitorTargets(fillSampleMonitor(started))

  expect(t.entries.map((e) => e.text)).toEqual(['10.10.0.0/16', '10.64.0.0/16', '10.200.0.0/16'])
  expect(t.problems).toEqual([])
  // The sample's never-scan list is the lab's /24: 256 of the 196,608 addresses are not scanned.
  expect(t.excluded.entries.map((e) => e.text)).toEqual([SAMPLE_NEVER_SCAN])
  expect(t.excluded.problems).toEqual([])
  expect(t.skipped).toBe(256)
  expect(t.neverScanSkipped).toBe(256)
  expect(t.ipCount).toBe(196608 - 256)
  expect(t.estimate).toBe('≈1 h 30 min') // the 256 addresses are too few to move the rounded estimate

  // With nothing typed there is nothing to scan, nothing skipped and no estimate.
  expect(monitorTargets(started)).toEqual({
    entries: [], problems: [], excluded: { entries: [], problems: [] }, ipCount: 0, skipped: 0, neverScanSkipped: 0, estimate: '',
  })
})

test('takes the never-scan list off the count and reports the bad lines of both lists', () => {
  const typed = setTargetsText(started, '10.10.0.0/16\nbanana\n10.10.5.20')
  const t = monitorTargets(setNeverScanText(typed, '10.10.250.0/24\n\n10.1.1.300'))

  expect(t.entries.map((e) => e.text)).toEqual(['10.10.0.0/16', '10.10.5.20'])
  expect(t.problems).toEqual([{ line: 2, text: 'banana', message: NOT_A_TARGET }])
  expect(t.excluded.entries.map((e) => e.text)).toEqual(['10.10.250.0/24'])
  expect(t.excluded.problems).toEqual([{ line: 3, text: '10.1.1.300', message: NOT_A_TARGET }])
  // The /16 is 65,536 addresses and the single IP sits inside it; the never-scan /24 takes 256 off.
  expect(t.ipCount).toBe(65280)
  expect(t.skipped).toBe(256)
  expect(t.estimate).toBe('≈30 min')
})

// Step 2 with these lines typed in the targets box and the never-scan box, and what it makes of them.
const targetsOf = (targets: string, neverScan = '') =>
  monitorTargets(setNeverScanText(setTargetsText(started, targets), neverScan))

test('reports how many of the target IPs the never-scan list skips', () => {
  // A /24 inside a /16: 256 of its 65,536 addresses are left out.
  const t = targetsOf('10.10.0.0/16', '10.10.250.0/24')
  expect(t.skipped).toBe(256)
  expect(t.ipCount).toBe(65280)
  expect(t.skipped + t.ipCount).toBe(65536) // together they are every target address, once

  // Only a target's own addresses can be skipped: a never-scan list outside every target, even right
  // next door, skips nothing, and a bigger one skips just the part that was a target.
  expect(targetsOf('10.10.0.0/16', '192.168.0.0/16').skipped).toBe(0)
  expect(targetsOf('10.10.0.0/16', '10.11.0.0/16').skipped).toBe(0)
  expect(targetsOf('10.10.5.0/24', '10.10.0.0/16').skipped).toBe(256)

  // An address on two never-scan lines, or in two targets, is skipped once.
  expect(targetsOf('10.10.5.0/24\n10.10.5.20', '10.10.5.0/25\n10.10.5.0/26').skipped).toBe(128)
  expect(targetsOf('10.10.5.0/24\n10.10.5.0/25', '10.10.5.0/24').skipped).toBe(256)

  // All of it, which is also when Start discovery has nothing left to scan.
  expect(targetsOf('10.10.5.0/24', '10.10.5.0/24')).toMatchObject({ skipped: 256, ipCount: 0 })

  // A never-scan line that cannot be read skips nothing, and nothing typed skips nothing.
  expect(targetsOf('10.10.5.0/24', 'banana\n10.10.5.0/25').skipped).toBe(128)
  expect(targetsOf('10.10.5.0/24', 'banana').skipped).toBe(0)
  expect(targetsOf('', '10.10.0.0/16').skipped).toBe(0)
  expect(targetsOf('10.10.5.0/24').skipped).toBe(0)
})

// `skipped` counts what every never-scan list takes off, the clusters' own included; `neverScanSkipped` is
// what the setup's own list takes off, which is the number under the setup's Never scan box.
test("counts what the setup's own never-scan list skips, apart from the clusters' own lists", () => {
  // Nothing typed in the setup's box: the cluster's own list skips 50 addresses, and the setup's skips none.
  const dataCenter = testCluster('dc', 'Data center', '10.10.8.0/24', { neverScanText: '10.10.8.61-10.10.8.110' })
  const own = monitorTargets(withCluster(started, dataCenter))
  expect([own.skipped, own.neverScanSkipped]).toEqual([50, 0])

  // The setup's list reaches a cluster's ranges too, and an address on both lists is the setup's once.
  const both = monitorTargets(setNeverScanText(withCluster(started, dataCenter), '10.10.8.100-10.10.8.139'))
  expect([both.skipped, both.neverScanSkipped]).toEqual([79, 40])

  // With its own targets as well, it counts every target address it takes off once.
  const t = monitorTargets(setNeverScanText(
    setTargetsText(withCluster(started, dataCenter), '10.10.5.0/24'), '10.10.5.0/25\n10.10.8.0/30',
  ))
  expect(t.neverScanSkipped).toBe(128 + 4)
  expect(targetsOf('10.10.0.0/16', '192.168.0.0/16').neverScanSkipped).toBe(0)
  expect(targetsOf('10.10.0.0/16').neverScanSkipped).toBe(0)
})

test('seqPast is the first counter value past every cred-N id', () => {
  expect(seqPast([])).toBe(1)
  expect(seqPast(three.monitor.credentials)).toBe(4)

  // Order does not matter, and an id of any other form does not count.
  const ids = ['cred-7', 'x', 'cred-2', 'cred-', 'cred-1a', 'my-cred-9']
  expect(seqPast(ids.map((id) => newCredential(id, 'v2c')))).toBe(8)
})

const NEED_TARGET = 'Add at least one IP range or address.'
const ALL_NEVER_SCAN = 'Every address you listed is on the never-scan list.'
const FIX_LINES = 'Fix the lines marked in red.'
const NEED_CREDENTIAL = 'Add at least one complete SNMP credential.'

type V3Credential = Extract<SnmpCredential, { version: 'v3' }>

const v2c: SnmpCredential = { id: 'cred-1', version: 'v2c', community: 'acme-ro-7Rq2' }
const v3 = (change: Partial<V3Credential> = {}): SnmpCredential => ({
  id: 'cred-2',
  version: 'v3',
  user: 'nr-poller',
  authProtocol: 'SHA',
  authPassphrase: '12345678',
  privProtocol: 'AES',
  privPassphrase: '12345678',
  ...change,
})

// Step 2 with these lines typed in and these credentials listed.
function typed(targets: string, credentials: SnmpCredential[] = [], neverScan = ''): NetworkAgentState {
  const monitor = { ...started.monitor, targetsText: targets, neverScanText: neverScan, credentials }
  return { ...started, monitor }
}

test('Start discovery asks for a target first', () => {
  expect(startDiscoveryProblem(started)).toBe(NEED_TARGET)
  expect(startDiscoveryProblem(typed('', [v2c]))).toBe(NEED_TARGET)
  expect(startDiscoveryProblem(typed(' \n\n  ', [v2c]))).toBe(NEED_TARGET) // blank lines are not a target
  // A never-scan list is no target.
  expect(startDiscoveryProblem(typed('', [v2c], '10.10.5.0/24'))).toBe(NEED_TARGET)
  expect(startDiscoveryProblem(typed(' \n', [v2c], '10.10.0.0/16'))).toBe(NEED_TARGET)
})

test('Start discovery says so when the never-scan list covers every address listed', () => {
  // The /24 and the single IP both sit inside the never-scan /16.
  expect(startDiscoveryProblem(typed('10.10.5.0/24\n10.10.5.20', [v2c], '10.10.0.0/16'))).toBe(ALL_NEVER_SCAN)
  // Several never-scan lines can cover a target between them, and one can match it exactly.
  expect(startDiscoveryProblem(typed('10.10.5.0/24', [v2c], '10.10.5.0/25\n10.10.5.128/25'))).toBe(ALL_NEVER_SCAN)
  expect(startDiscoveryProblem(typed('10.10.5.20', [v2c], '10.10.5.20'))).toBe(ALL_NEVER_SCAN)
  // Something to scan comes before a missing credential.
  expect(startDiscoveryProblem(typed('10.10.5.20', [], '10.10.5.20'))).toBe(ALL_NEVER_SCAN)

  // Half of the /24 is left over, and that is still something to scan.
  expect(startDiscoveryProblem(typed('10.10.5.0/24', [v2c], '10.10.5.0/25'))).toBeNull()
  // A target line that cannot be read is a mistake to fix, whatever the never-scan list covers.
  expect(startDiscoveryProblem(typed('10.10.5.20\nbanana', [v2c], '10.10.5.20'))).toBe(FIX_LINES)
})

test('Start discovery asks to fix any line marked in red, in either list', () => {
  expect(startDiscoveryProblem(typed('10.10.0.0/16\nbanana', [v2c]))).toBe(FIX_LINES)
  expect(startDiscoveryProblem(typed('10.10.0.0/16', [v2c], '10.10.5.0/24\nbanana'))).toBe(FIX_LINES)
  // A line that cannot be read is a mistake to fix, not a missing target.
  expect(startDiscoveryProblem(typed('banana', [v2c]))).toBe(FIX_LINES)
  // Red lines come before a missing credential.
  expect(startDiscoveryProblem(typed('10.10.0.0/16\nbanana'))).toBe(FIX_LINES)
})

test('Start discovery asks for one complete credential', () => {
  const targets = SAMPLE_TARGETS_TEXT
  expect(startDiscoveryProblem(typed(targets))).toBe(NEED_CREDENTIAL)
  expect(startDiscoveryProblem(typed(targets, [newCredential('cred-1', 'v2c')]))).toBe(NEED_CREDENTIAL)
  expect(startDiscoveryProblem(typed(targets, [newCredential('cred-1', 'v3')]))).toBe(NEED_CREDENTIAL)

  // A 7-character passphrase is too short, in either field, so the gate stays closed.
  expect(startDiscoveryProblem(typed(targets, [v3({ authPassphrase: '1234567' })]))).toBe(NEED_CREDENTIAL)
  expect(startDiscoveryProblem(typed(targets, [v3({ privPassphrase: '1234567' })]))).toBe(NEED_CREDENTIAL)
})

test('Start discovery opens with a target and one complete credential', () => {
  expect(startDiscoveryProblem(typed('10.10.5.20', [v2c]))).toBeNull()
  expect(startDiscoveryProblem(typed('10.10.1.1-10.10.1.200', [v3()]))).toBeNull()
  expect(startDiscoveryProblem(typed(SAMPLE_TARGETS_TEXT, SAMPLE_CREDENTIALS))).toBeNull()
  expect(startDiscoveryProblem(fillSampleMonitor(started))).toBeNull()

  // One complete credential is enough, even with an unfinished one beside it.
  const unfinished = newCredential('cred-3', 'v3')
  expect(startDiscoveryProblem(typed('10.10.5.20', [unfinished, v2c]))).toBeNull()
  // A never-scan list that leaves something to scan does not block.
  expect(startDiscoveryProblem(typed('10.10.0.0/16', [v2c], '10.10.5.0/24'))).toBeNull()
})

const NEED_FLOW_VOLUME = 'Enter the flow records you expect each second.'
const NEED_SYSLOG_VOLUME = 'Enter the syslog messages you expect each second.'

// Step 2 as the sample leaves it, with both answers a Yes and these volumes typed.
const withVolumes = (flowRate: string, syslogRate: string): NetworkAgentState =>
  setSyslogRate(setFlowRate(fillSampleMonitor(started), flowRate), syslogRate)

test('a Yes needs its volume before discovery', () => {
  expect(startDiscoveryProblem(withVolumes('12,000', '3,000'))).toBeNull()
  expect(startDiscoveryProblem(withVolumes('', '3,000'))).toBe(NEED_FLOW_VOLUME)
  expect(startDiscoveryProblem(withVolumes('12,000', ''))).toBe(NEED_SYSLOG_VOLUME)
  // Flow comes first when neither has its number.
  expect(startDiscoveryProblem(withVolumes('', ''))).toBe(NEED_FLOW_VOLUME)
  // Anything but a whole number above 0 is no number, so it holds discovery back like a blank box.
  for (const bad of ['0', '-3', '12.5', '1e4', '12,00', 'lots']) {
    expect(startDiscoveryProblem(withVolumes(bad, '3,000'))).toBe(NEED_FLOW_VOLUME)
    expect(startDiscoveryProblem(withVolumes('12,000', bad))).toBe(NEED_SYSLOG_VOLUME)
  }

  // A No needs no number, so a volume left in the box after turning an answer off is not asked about.
  const flowOff = setFlow(withVolumes('', '3,000'), false)
  expect(startDiscoveryProblem(flowOff)).toBeNull()
  expect(startDiscoveryProblem(setSyslog(flowOff, false))).toBeNull()
  expect(startDiscoveryProblem(setSyslog(setFlow(withVolumes('x', 'y'), false), false))).toBeNull()
  // With one No, the other Yes still needs its own.
  expect(startDiscoveryProblem(setSyslog(withVolumes('12,000', ''), false))).toBeNull()
  expect(startDiscoveryProblem(setFlow(withVolumes('12,000', ''), false))).toBe(NEED_SYSLOG_VOLUME)
})

test('the volumes are asked for last: a target, red lines and a credential come first', () => {
  const yes = (s: NetworkAgentState) => setSyslog(setFlow(s, true), true)

  expect(startDiscoveryProblem(yes(typed('', [v2c])))).toBe(NEED_TARGET)
  expect(startDiscoveryProblem(yes(typed('10.10.5.20\nbanana', [v2c])))).toBe(FIX_LINES)
  expect(startDiscoveryProblem(yes(typed('10.10.5.20')))).toBe(NEED_CREDENTIAL)
  // Once those are settled the volume is what is left.
  expect(startDiscoveryProblem(yes(typed('10.10.5.20', [v2c])))).toBe(NEED_FLOW_VOLUME)
})

const NEED_NUMBER = 'Enter a whole number above 0.'

test('volumeProblem accepts whole numbers above 0', () => {
  // Digits, with commas as thousands separators if the customer likes, and spaces round them.
  for (const text of ['12000', '12,000', ' 3000 ', '1', '999,999', '1,234,567', '007']) {
    expect(volumeProblem(text)).toBeNull()
  }

  // Nothing, zero, a sign, a fraction, an exponent, commas in the wrong places, a unit and a number too
  // big to count on all get the same plain message.
  const refused = [
    '', '   ', '0', '00', '-3', '+3', '12.5', '1e4', '12,00', '1,2345', ',000', '12,', '12,,000', '1 000',
    '12k', 'twelve', '9'.repeat(20),
  ]
  for (const text of refused) expect(volumeProblem(text)).toBe(NEED_NUMBER)
})

test('parseVolume gives the number a volume stands for, and null for text that is not one', () => {
  expect(parseVolume('12000')).toBe(12000)
  expect(parseVolume('12,000')).toBe(12000)
  expect(parseVolume(' 3,000 ')).toBe(3000)
  expect(parseVolume('1,234,567')).toBe(1234567)
  expect(parseVolume('007')).toBe(7)

  for (const text of ['', '0', '-3', '12.5', '1e4', '12,00', '9'.repeat(20)]) {
    expect(parseVolume(text)).toBeNull()
  }
  // Whenever it gives a number, volumeProblem has nothing to say, and the other way round.
  for (const text of ['12,000', '5', '', '0', 'x', '1,0']) {
    expect(parseVolume(text) === null).toBe(volumeProblem(text) !== null)
  }
})

test('setTraps sets the answer and hands back the same state when it already holds it', () => {
  const off = initialState()
  expect(off.monitor.traps).toBe(false)
  expect(setTraps(off, false)).toBe(off)
  const on = setTraps(off, true)
  expect(on.monitor.traps).toBe(true)
  expect(setTraps(on, true)).toBe(on)
  expect(setTraps(on, false).monitor.traps).toBe(false)
})

// Step 2's clusters: what discovery scans of them, and what holds Start discovery back on them.

test('a cluster\'s ranges are scanned even with an empty main list', () => {
  const s = setClusterTargets(addCluster(initialState(), 'West'), 'west', '10.20.0.0/24')
  expect(monitorTargets(s).ipCount).toBe(256)
  expect(startDiscoveryProblem(s)).not.toBe(NEED_TARGET)
})

test('clusters\' problems come in order', () => {
  let s = addCredential(setTargetsText(initialState(), '10.10.0.0/16'), 'v2c')
  s = replaceCredential(s, { id: 'cred-1', version: 'v2c', community: 'c' })
  s = addCluster(s, 'West')
  expect(startDiscoveryProblem(s)).toBe('Give West its ranges, or remove it.')
  s = addCluster(setClusterTargets(s, 'west', '10.20.0.0/16'), 'North')
  s = setClusterTargets(s, 'north', '10.20.4.0/22')
  expect(startDiscoveryProblem(s)).toBe("Clusters can't overlap. Fix the cluster marked in Clusters.")
  s = setClusterCredentials(setClusterTargets(s, 'north', '10.21.0.0/16'), 'north', 'own')
  expect(startDiscoveryProblem(s)).toBe("Give North a complete credential, or use the setup's.")
})

test('a cluster\'s Never scan takes off only inside its own ranges, and the setup\'s everywhere', () => {
  let s = withCluster(setTargetsText(initialState(), '10.20.0.0/23'),
    testCluster('west', 'West', '10.30.0.0/24', { neverScanText: '10.30.0.0/25\n10.20.0.0/24' }))
  expect(monitorTargets(s).ipCount).toBe(512 + 256 - 128)
  s = setNeverScanText(s, '10.30.0.128/26')
  expect([monitorTargets(s).ipCount, monitorTargets(s).skipped]).toEqual([512 + 128 - 64, 128 + 64])
})

// The count step 2 shows and the scan discovery makes are one rule (scannedRuns): a cluster's Never scan is
// cut down to its own ranges in both, wherever its lines reach.
test('step 2\'s counts are the size of the scan the snapshot makes, clusters\' Never scan included', () => {
  // The main list's 10.20.0.0/23 and 10.30.0.0/23 (West's 10.30.0.0/24 is inside the second) and East's
  // 10.40.0.0/24: 1,280 addresses. West's Never scan takes off 128 + 1 of West's, and its 10.20.0.0/24
  // line, outside West's ranges, nothing. East's 10.30.0.128/26 line takes nothing off East.
  const west = testCluster('west', 'West', '10.30.0.0/24', {
    neverScanText: '10.30.0.0/25\n10.20.0.0/24\n10.30.0.255',
  })
  const east = testCluster('east', 'East', '10.40.0.0/24', { neverScanText: '10.30.0.128/26' })
  const ready = withCluster(withCluster(setTargetsText(initialState(), '10.20.0.0/23\n10.30.0.0/23'), west), east)
  const never = setNeverScanText(ready, '10.30.1.0/25\n10.40.0.0/28')
  for (const [s, ipCount] of [[ready, 1280 - 129], [never, 1280 - 129 - 128 - 16]] as const) {
    const t = monitorTargets(s)
    expect([t.ipCount, t.ipCount + t.skipped]).toEqual([ipCount, 1280])
    expect(t.ipCount).toBe(sizeOfRuns(scopeRuns(snapshotOfStep2(s))))
  }
})

test('a line that can\'t be read in a cluster\'s lists is a line to correct', () => {
  const s = withCluster(filledSample(startSetup(initialState())), testCluster('west', 'West', '10.30.0.0/24', { neverScanText: '10.30.0' }))
  expect(startDiscoveryProblem(s)).toBe('Fix the lines marked in red.')
})

test('clusters keeping more than the setup expects hold Start discovery back, after its own volumes', () => {
  const s = withCluster(filledSample(startSetup(initialState())),
    testCluster('dc', 'Data center', '10.10.0.0/20', { flow: true, flowRate: '13,000' }))
  expect(startDiscoveryProblem(s)).toBe('Clusters keep 13,000 flow records a second, more than the 12,000 expected in all.')
  expect(startDiscoveryProblem(setFlowRate(s, ''))).toBe('Enter the flow records you expect each second.')
  expect(startDiscoveryProblem(setFlowRate(s, '13,000'))).toBeNull()
})

test('a cluster whose ranges are all on a never-scan list holds Start discovery back, naming it', () => {
  const ready = filledSample(startSetup(initialState()))
  const west = (more = {}) => testCluster('west', 'West', '10.30.0.0/24', more)
  const held = 'Every address you listed for West is on the never-scan list.'
  // Its own Never scan, in one line or in several, with more than its ranges beside it.
  expect(startDiscoveryProblem(withCluster(ready, west({ neverScanText: '10.30.0.0/24' })))).toBe(held)
  expect(startDiscoveryProblem(withCluster(ready, west({ neverScanText: '10.30.0.0/25\n10.30.0.128/25' })))).toBe(held)
  expect(startDiscoveryProblem(withCluster(ready, west({ neverScanText: '10.30.0.0/16' })))).toBe(held)
  // The setup's Never scan reaches its ranges too.
  expect(startDiscoveryProblem(setNeverScanText(withCluster(ready, west()), '10.30.0.0/24'))).toBe(held)
  // One address left to scan lets it through, and so does a line that is outside its ranges.
  expect(startDiscoveryProblem(withCluster(ready, west({ neverScanText: '10.30.0.0/25\n10.30.0.129-10.30.0.255' })))).toBeNull()
  expect(startDiscoveryProblem(withCluster(ready, west({ neverScanText: '10.20.0.0/16' })))).toBeNull()
  // With the main list empty, or all never-scan too, it is still the cluster that is named: it is the
  // one to fix. The setup's own sentence is for a main list left with nothing while no cluster is.
  const alone = setTargetsText(setNeverScanText(ready, ''), '')
  expect(startDiscoveryProblem(withCluster(alone, west({ neverScanText: '10.30.0.0/24' })))).toBe(held)
  expect(startDiscoveryProblem(withCluster(setNeverScanText(ready, '10.0.0.0/8'), west({ neverScanText: '10.30.0.0/24' })))).toBe(held)
  // A cluster with no ranges is not one that has them all never-scanned, and a line to correct in its
  // ranges comes first.
  expect(startDiscoveryProblem(withCluster(ready, west({ targetsText: '' })))).toBe('Give West its ranges, or remove it.')
  expect(startDiscoveryProblem(withCluster(ready, west({ targetsText: '10.30.0', neverScanText: '10.30.0.0/24' })))).toBe(FIX_LINES)
  // The first cluster in the list that has nothing left is the one named.
  const two = withCluster(withCluster(ready, west({ neverScanText: '10.30.0.0/24' })),
    testCluster('north', 'North', '10.31.0.0/24', { neverScanText: '10.31.0.0/24' }))
  expect(startDiscoveryProblem(two)).toBe(held)
})

test('with nothing else to scan, the sentences about the setup\'s own lists still hold', () => {
  const ready = filledSample(startSetup(initialState()))
  // The main list is all never-scan and no cluster scans: the setup's own sentence.
  const noRanges = withCluster(setTargetsText(setNeverScanText(ready, '10.10.0.0/16'), '10.10.5.0/24'), testCluster('west', 'West', ''))
  expect(startDiscoveryProblem(noRanges)).toBe(ALL_NEVER_SCAN)
  // Nothing typed anywhere, a cluster with no ranges among it: still something to add first.
  expect(startDiscoveryProblem(withCluster(setTargetsText(ready, ''), testCluster('west', 'West', '')))).toBe(NEED_TARGET)
  // A line to correct in a cluster's ranges is a mistake to fix, not a missing range.
  expect(startDiscoveryProblem(withCluster(setTargetsText(ready, ''), testCluster('west', 'West', 'banana')))).toBe(FIX_LINES)
  // The main list swallowed by Never scan is fine while a cluster scans.
  const clustered = withCluster(setTargetsText(setNeverScanText(ready, '10.10.0.0/16'), '10.10.5.0/24'), testCluster('west', 'West', '10.30.0.0/24'))
  expect(startDiscoveryProblem(clustered)).toBeNull()
})

// The sample with its SNMPv3 user, cred-2, kept in the secret manager under this name, beside cred-1's
// complete community string.
const secretKept = (name = 'snmp/acme-retail-v3'): NetworkAgentState =>
  replaceCredential(fillSampleMonitor(started), { id: 'cred-2', version: 'v3', secretName: name })

test('a secret manager that needs a name holds discovery back, though the community string is complete', () => {
  expect(startDiscoveryProblem(secretKept())).toBeNull() // AWS needs neither
  const azure = setSecretManagerKind(secretKept(), 'azure')
  expect(startDiscoveryProblem(azure)).toBe("Enter the key vault's name.")
  expect(startDiscoveryProblem(setSecretVaultName(azure, 'acme-netops'))).toBeNull()
  const gcp = setSecretManagerKind(secretKept(), 'gcp')
  expect(startDiscoveryProblem(gcp)).toBe('Enter the project ID.')
  expect(startDiscoveryProblem(setSecretProjectId(gcp, 'acme-net-prod'))).toBeNull()
  // Nothing is kept there, so there is nothing to ask for.
  expect(startDiscoveryProblem(setSecretManagerKind(fillSampleMonitor(started), 'azure'))).toBeNull()
})

test('the manager is asked about after the credentials and before the volumes', () => {
  const azure = setSecretManagerKind(secretKept(), 'azure')
  // Volumes come after it: a Yes with no number still waits for the vault's name.
  expect(startDiscoveryProblem(setFlowRate(azure, ''))).toBe("Enter the key vault's name.")
  expect(startDiscoveryProblem(setFlowRate(setSecretVaultName(azure, 'acme-netops'), ''))).toBe(NEED_FLOW_VOLUME)
  // A credential comes before it: with no complete credential, that is what is said first.
  const unnamed = setSecretManagerKind(secretKept(' '), 'azure')
  const noneComplete = removeCredential(unnamed, 'cred-1')
  expect(startDiscoveryProblem(noneComplete)).toBe(NEED_CREDENTIAL)
  // And the lines and the clusters come before the credentials, as they did.
  expect(startDiscoveryProblem(setTargetsText(azure, ''))).toBe(NEED_TARGET)
})

// Any credential in step 2 that is unfinished, the setup's or a cluster's own, whatever stands beside it. It
// is not Start discovery's own check, which one complete credential satisfies: a save that dropped an
// unfinished one would leave devices with nothing to answer to. Its words say what to do with the credential
// and not what Start discovery says (NEED_CREDENTIAL, which is false beside a complete one), and count them.
const ONE_UNFINISHED = 'Finish or remove the unfinished SNMP credential.'
const TWO_UNFINISHED = 'Finish or remove the unfinished SNMP credentials.'

test('one unfinished credential in the setup\'s list is told to be finished or removed, beside a complete one too', () => {
  const ready = fillSampleMonitor(started)
  expect(unfinishedCredentialProblem(ready)).toBeNull()
  expect(unfinishedCredentialProblem(initialState())).toBeNull() // no credentials is not an unfinished one
  const withEmpty = addCredential(ready, 'v2c')
  expect(startDiscoveryProblem(withEmpty)).toBeNull() // one complete credential is enough there
  expect(unfinishedCredentialProblem(withEmpty)).toBe(ONE_UNFINISHED)
  const unnamed = replaceCredential(ready, { id: 'cred-2', version: 'v3', secretName: ' ' })
  expect(startDiscoveryProblem(unnamed)).toBeNull()
  expect(unfinishedCredentialProblem(unnamed)).toBe(ONE_UNFINISHED)
  expect(unfinishedCredentialProblem(replaceCredential(unnamed, { id: 'cred-2', version: 'v3', secretName: 'snmp/x' })))
    .toBeNull()
})

test('two unfinished credentials are told in the plural, whichever lists they are in', () => {
  const ready = fillSampleMonitor(started)
  const two = replaceCredential(addCredential(ready, 'v2c'), { id: 'cred-2', version: 'v3', secretName: '' })
  expect(unfinishedCredentialProblem(two)).toBe(TWO_UNFINISHED)
  // Only a complete credential is left once both are gone, and then none is unfinished.
  expect(unfinishedCredentialProblem(removeCredential(removeCredential(two, 'cred-2'), 'cred-3'))).toBeNull()
  // One in the setup's list and one in a cluster's own list count together.
  const base = withCluster(ready, testCluster('west', 'West', '10.30.0.0/24'))
  const mixed = setClusterCredentials(addClusterCredential(addCredential(base, 'v2c'), 'west', 'v2c'), 'west', 'own')
  expect(unfinishedCredentialProblem(mixed)).toBe(TWO_UNFINISHED)
})

test('a cluster\'s own unfinished credential is told the same way, and a list it is not using is not asked about', () => {
  const base = withCluster(fillSampleMonitor(started), testCluster('west', 'West', '10.30.0.0/24'))
  const own = setClusterCredentials(addClusterCredential(base, 'west', 'v2c'), 'west', 'own')
  expect(unfinishedCredentialProblem(own)).toBe(ONE_UNFINISHED)
  // The same list, while the cluster uses the setup's, is not in use.
  expect(unfinishedCredentialProblem(setClusterCredentials(own, 'west', 'setup'))).toBeNull()
})

test('addTargetAddress puts an address on its own line at the end of the main list', () => {
  const s = setTargetsText(initialState(), '10.0.0.0/24\n10.0.1.0/24\n')
  expect(addTargetAddress(s, '10.66.1.10').monitor.targetsText).toBe('10.0.0.0/24\n10.0.1.0/24\n10.66.1.10')
  expect(addTargetAddress(setTargetsText(s, ''), '10.66.1.10').monitor.targetsText).toBe('10.66.1.10')
})

test('addTargetAddress changes nothing for an address that is its own line or one that is no address', () => {
  const s = setTargetsText(initialState(), '10.66.1.0/24\n10.66.2.7\n10.66.3.5/32')
  expect(addTargetAddress(s, '10.66.2.7')).toBe(s)
  expect(addTargetAddress(s, '10.66.3.5')).toBe(s)
  expect(addTargetAddress(s, 'not an address')).toBe(s)
  expect(addTargetAddress(s, '10.66.2.0/24')).toBe(s)
})

test('addTargetAddress puts an address a range covers on a line of its own', () => {
  const s = setTargetsText(initialState(), '10.66.1.0/24\n10.66.2.7')
  expect(addTargetAddress(s, '10.66.1.10').monitor.targetsText).toBe('10.66.1.0/24\n10.66.2.7\n10.66.1.10')
})
