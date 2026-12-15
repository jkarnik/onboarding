import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { getState, initialState, updateState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import { SAMPLE_CREDENTIALS, SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { SCHEDULED_DEVICES, SCHEDULED_DEVICE_IDS, eventDevices } from '../data/scheduled'
import { reload } from '../testing'
import type { DiscoverySnapshot, DraftStage, NetworkAgentState, SetupStepKey } from '../types'
import type { SnmpCredential } from './credentials'
import {
  EXTRA_SCAN_TICKS, advanceDiscovery, advanceExtraScan, applyLiveMonitor, discoveryTicksFor,
  discardLiveMonitor, discoveryView, foundDevices, liveMonitorAction, profileNameOf, savedMonitor, skipDiscovery,
  snapshotDevices, snapshotOfStep2, standardNameOf, startDiscovery, trapsAnswerInForce,
} from './discovery'
import { answeredTo } from './deviceCredentials'
import { mergeDraftPr, newDeviceTypes } from './drafts'
import { markCopied, setInstallRegion } from './install'
import { excludeRows } from './excludeRows'
import { buildInventory } from './inventory'
import {
  addCredential, clusterNoCredential, moveCredential, removeCredential, replaceCredential, setFlow,
  setNeverScanText, setSyslog, setTargetsText, setTraps, startDiscoveryProblem,
} from './monitor'
import { startSetup } from './setup'
import { advance } from './simulation'
import * as targets from './targets'
import {
  changeCluster, decided, eventFound, filledSample, idsOf, liveOver, testCluster, withCluster,
} from './testStates'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

// A demo in setup with the presenter's sample in step 2: three /16 ranges (196,608 addresses), two
// complete credentials, and flow and syslog on.
const sampleReady = (): NetworkAgentState => filledSample(startSetup(initialState()))
const started = (): NetworkAgentState => startDiscovery(sampleReady())

// The state after `n` ticks of discovery.
function tick(s: NetworkAgentState, n: number): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = advanceDiscovery(next)
  return next
}

test.each<[number, number]>([
  [196608, 60], // the sample
  [65536, 20], // one /16, a third of it
  [98304, 30],
  [100000, 31], // 30.52 rounds up
  [90000, 27], // 27.47 rounds down
  [16384, 5], // just above the minimum
  [13107, 4],
  [0, 4], // never fewer than 4
  [256, 4],
  [393216, 120],
  [589824, 120], // never more than 120
  [16777216, 120],
])('%i addresses take %i ticks', (ipCount, ticks) => {
  expect(discoveryTicksFor(ipCount)).toBe(ticks)
})

test('starting needs a step 2 that passes: without one nothing changes', () => {
  const empty = startSetup(initialState())
  expect(startDiscovery(empty)).toBe(empty) // nothing to scan

  const noCredential = setTargetsText(empty, '10.64.0.0/16')
  expect(startDiscovery(noCredential)).toBe(noCredential)

  const unfinished = addCredential(noCredential, 'v2c') // a blank community string
  expect(startDiscovery(unfinished)).toBe(unfinished)

  const badLine = setTargetsText(sampleReady(), '10.64.0.0/16\nbanana')
  expect(startDiscovery(badLine)).toBe(badLine)
})

test('starting takes a snapshot of step 2 and starts the clock at 0', () => {
  const ready = sampleReady()
  const s = startDiscovery(ready)

  expect(s.discovery).toEqual({
    status: 'running',
    ticks: 0,
    snapshot: {
      targetsText: SAMPLE_TARGETS_TEXT,
      neverScanText: SAMPLE_NEVER_SCAN,
      credentialIds: ['cred-1', 'cred-2'],
      flow: true,
      syslog: true,
      traps: false,
      credentialsFingerprint: expect.stringMatching(/^[0-9a-f]{1,8}$/),
      flowRate: '12,000',
      syslogRate: '3,000',
      clusters: [],
      credentialMatches: { 'cred-1': 'acme-community', 'cred-2': 'nr-poller' },
      credentialFingerprints: {
        'cred-1': expect.stringMatching(/^[0-9a-f]{1,8}$/), 'cred-2': expect.stringMatching(/^[0-9a-f]{1,8}$/),
      },
    },
    extraScan: null,
  })
  // Nothing but the discovery slice changes, and the state it was given is not touched.
  expect({ ...s, discovery: ready.discovery }).toEqual(ready)
  expect(ready.discovery.status).toBe('idle')
})

test('the snapshot keeps only the complete credentials, in the order they are tried', () => {
  // Two more: cred-3 is an SNMPv3 user left blank, cred-4 a community string that gets filled in.
  const withMore = addCredential(addCredential(sampleReady(), 'v3'), 'v2c')
  const filled = replaceCredential(withMore, { id: 'cred-4', version: 'v2c', community: 'branch-ro' })
  expect(startDiscovery(filled).discovery.snapshot?.credentialIds).toEqual(['cred-1', 'cred-2', 'cred-4'])

  // The list order is the order they are tried in.
  const swapped = moveCredential(filled, 'cred-2', -1)
  expect(startDiscovery(swapped).discovery.snapshot?.credentialIds).toEqual(['cred-2', 'cred-1', 'cred-4'])
})

test('the snapshot keeps each cluster\'s number and answers, and only the ids of its complete own credentials', () => {
  const own = [{ id: 'data-center-cred-1', version: 'v2c' as const, community: '' },
    { id: 'data-center-cred-2', version: 'v2c' as const, community: 'dc-ro' }]
  const dc = testCluster('data-center', 'Data center', '10.10.0.0/20', { neverScanText: '10.10.9.0/24',
    credentials: 'own', ownCredentials: own, nextCredentialSeq: 3, flow: true, flowRate: '4,000' })
  const s = withCluster(withCluster(filledSample(startSetup(initialState())), dc), testCluster('lab', 'Lab', '10.10.30.0/24'))
  expect(snapshotOfStep2(s).clusters).toEqual([
    { id: 'data-center', seq: 1, targetsText: '10.10.0.0/20', neverScanText: '10.10.9.0/24',
      credentialIds: ['data-center-cred-2'], flow: true, flowRate: '4,000', syslog: false, syslogRate: '' },
    { id: 'lab', seq: 2, targetsText: '10.10.30.0/24', neverScanText: '', credentialIds: null,
      flow: false, flowRate: '', syslog: false, syslogRate: '' },
  ])
  expect(snapshotOfStep2(filledSample(startSetup(initialState()))).clusters).toEqual([])
})

test('the snapshot keeps the answers to the flow and syslog questions', () => {
  const noListeners = setFlow(setSyslog(sampleReady(), false), false)

  expect(startDiscovery(noListeners).discovery.snapshot).toMatchObject({ flow: false, syslog: false })
})

test('the sample takes 60 ticks, and then it is done', () => {
  const s0 = started()
  const s59 = tick(s0, 59)
  expect(s59.discovery).toMatchObject({ status: 'running', ticks: 59 })

  const s60 = advanceDiscovery(s59)
  expect(s60.discovery).toEqual({
    status: 'done', ticks: 60, snapshot: s0.discovery.snapshot, extraScan: null,
  })
  // Nothing is left to tick, so the state comes back as it is.
  expect(advanceDiscovery(s60)).toBe(s60)
  // A tick builds a new state and leaves the one it was given alone.
  expect(s0.discovery.ticks).toBe(0)
})

test('a tick of a discovery that is not running changes nothing', () => {
  const idle = startSetup(initialState())
  expect(advanceDiscovery(idle)).toBe(idle)
})

test('one /16 takes 20 ticks', () => {
  const s = startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/16'))

  expect(tick(s, 19).discovery.status).toBe('running')
  expect(tick(s, 20).discovery).toMatchObject({ status: 'done', ticks: 20 })
})

test('a very small scan still takes 4 ticks', () => {
  const s = startDiscovery(setTargetsText(sampleReady(), '10.64.0.5'))

  expect(tick(s, 3).discovery).toMatchObject({ status: 'running', ticks: 3 })
  expect(tick(s, 4).discovery).toMatchObject({ status: 'done', ticks: 4 })
})

test('skipping finishes a running discovery at once, as if every tick had run', () => {
  const s = tick(started(), 5)
  const skipped = skipDiscovery(s)

  expect(skipped.discovery).toEqual({
    status: 'done', ticks: 60, snapshot: s.discovery.snapshot, extraScan: null,
  })
  expect(skipped).toEqual(tick(started(), 60))
})

test('skipping does nothing before discovery starts or after it is done', () => {
  const idle = sampleReady()
  expect(skipDiscovery(idle)).toBe(idle)

  const done = skipDiscovery(started())
  expect(skipDiscovery(done)).toBe(done)
})

test('starting again with the same step 2 leaves a discovery that is under way alone', () => {
  const running = tick(started(), 12)
  expect(startDiscovery(running)).toBe(running)

  const done = skipDiscovery(running)
  expect(startDiscovery(done)).toBe(done)
})

// Step 2 holds its ranges and its never-scan list as sets of lines, so the same lines in another order,
// with a blank line at the end or with spaces round them are the same scan: pressing Start discovery
// after only that leaves the discovery that is under way or done as it is, and does not start over.
test.each([
  ['the ranges are put in another order', (s: NetworkAgentState) =>
    setTargetsText(s, '10.200.0.0/16\n10.10.0.0/16\n10.64.0.0/16')],
  ['a blank line is left at the end of the ranges', (s: NetworkAgentState) =>
    setTargetsText(s, `${SAMPLE_TARGETS_TEXT}\n`)],
  ['there are spaces and a blank line around the never-scan box\'s entry', (s: NetworkAgentState) =>
    setNeverScanText(s, `  ${SAMPLE_NEVER_SCAN}  \n`)],
])('starting again after only %s leaves the discovery alone', (_what, edit) => {
  const running = tick(started(), 12)

  for (const before of [running, skipDiscovery(running), savedAt(skipDiscovery(running), 'review')]) {
    const edited = edit(before)
    const again = startDiscovery(edited)

    expect(again).toBe(edited)
    expect(again.discovery).toBe(before.discovery)
    expect(again.currentStep).toBe(before.currentStep)
  }
})

test('starting again after step 2 has changed takes a new snapshot and starts over', () => {
  const running = tick(started(), 12)
  const edited = setTargetsText(running, '10.64.0.0/16')
  const restarted = startDiscovery(edited)

  expect(restarted.discovery).toMatchObject({
    status: 'running', ticks: 0, snapshot: { targetsText: '10.64.0.0/16' },
  })
  // A discovery that was done starts over too.
  const done = skipDiscovery(running)
  expect(startDiscovery(setTargetsText(done, '10.64.0.0/16')).discovery.status).toBe('running')
})

// The step setup has got to is saved apart from the discovery, so a test sets it with a spread.
const savedAt = (s: NetworkAgentState, currentStep: SetupStepKey): NetworkAgentState => ({
  ...s, currentStep,
})

// Steps 4 to 6 work from the results of the discovery that was run. When the scan changes and a new
// discovery starts, setup goes back to Discover so that what follows works from the new results. The
// drafts already built stay built.
test('a changed scan pressed from a later step goes back to Discover', () => {
  for (const step of ['exclude', 'review', 'go-live'] as const) {
    const later = savedAt(skipDiscovery(started()), step)
    const restarted = startDiscovery(setTargetsText(later, '10.64.0.0/16'))

    expect(restarted.currentStep).toBe('discover')
    expect(restarted.status).toBe('setup')
    expect(restarted.discovery).toMatchObject({
      status: 'running', ticks: 0, snapshot: { targetsText: '10.64.0.0/16' },
    })
    expect(restarted.drafts).toBe(later.drafts) // the same object: nothing built is lost
  }
})

test('an unchanged step 2 keeps the saved step', () => {
  const later = savedAt(skipDiscovery(started()), 'review')

  expect(startDiscovery(later)).toBe(later)
})

// The listeners take what arrives from the devices; they do not scan the network. A changed answer
// to the flow or syslog question is taken into the snapshot and the discovery goes on as it was.
test('a listener change keeps the discovery going', () => {
  const running = tick(started(), 30)
  const changed = startDiscovery(setSyslog(running, false))

  expect(changed.discovery.status).toBe('running')
  expect(changed.discovery.ticks).toBe(30)
  expect(changed.discovery.snapshot).toEqual({ ...running.discovery.snapshot, syslog: false })
  // Nothing step 3 shows depends on the listeners, so the screen is the same.
  expect(discoveryView(changed)).toEqual(discoveryView(running))
})

test('a listener change from a later step keeps the finished discovery and the saved step', () => {
  const later = savedAt(skipDiscovery(started()), 'review')
  const changed = startDiscovery(setFlow(later, false))

  expect(changed.currentStep).toBe('review')
  expect(changed.discovery).toEqual({
    status: 'done',
    ticks: later.discovery.ticks,
    snapshot: { ...later.discovery.snapshot, flow: false },
    extraScan: null,
  })
  expect(changed.drafts).toBe(later.drafts)
  expect(discoveryView(changed)).toEqual(discoveryView(later))
})

test('a credential change restarts', () => {
  const running = tick(started(), 30)
  const restarted = startDiscovery(moveCredential(running, 'cred-2', -1))

  expect(restarted.discovery).toMatchObject({
    status: 'running', ticks: 0, snapshot: { credentialIds: ['cred-2', 'cred-1'] },
  })
})

test('a change to the never-scan list restarts', () => {
  const running = tick(started(), 30)
  const restarted = startDiscovery(setNeverScanText(running, '10.64.0.0/24'))

  expect(restarted.discovery).toMatchObject({
    status: 'running', ticks: 0, snapshot: { neverScanText: '10.64.0.0/24' },
  })
})

test('a scan change and a listener change together restart with both new answers', () => {
  const running = tick(started(), 30)
  const edited = setSyslog(setTargetsText(running, '10.64.0.0/16'), false)

  expect(startDiscovery(edited).discovery).toMatchObject({
    status: 'running', ticks: 0, snapshot: { targetsText: '10.64.0.0/16', syslog: false },
  })
})

// Only a setup that is under way and has gone past Discover is taken back to it.
test.each<SetupStepKey>(['install', 'monitor', 'discover'])(
  'a changed scan pressed from %s leaves the saved step alone',
  (step) => {
    const saved = savedAt(skipDiscovery(started()), step)

    expect(startDiscovery(setTargetsText(saved, '10.64.0.0/16')).currentStep).toBe(step)
  },
)

test('a changed scan leaves the saved step alone unless setup is under way', () => {
  const done = savedAt(skipDiscovery(started()), 'go-live')

  for (const status of ['live', 'empty'] as const) {
    const restarted = startDiscovery(setTargetsText({ ...done, status }, '10.64.0.0/16'))

    expect(restarted.currentStep).toBe('go-live')
    expect(restarted.discovery).toMatchObject({ status: 'running', ticks: 0 })
  }
})

// What a snapshot covers is worked out once, the first time a tick needs it, and kept by the
// snapshot's two texts. After that a tick does not read the ranges again, so ticks cost the same
// however many devices are in the inventory.
test('a tick does not read the snapshot ranges again once they are worked out', () => {
  const afterFirst = tick(started(), 1)
  const other = startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/16'))
  const parse = vi.spyOn(targets, 'parseTargets')

  tick(afterFirst, 30)
  expect(parse).not.toHaveBeenCalled()

  // The spy does see the ranges being read: a snapshot with other texts is read once.
  tick(other, 1)
  expect(parse).toHaveBeenCalledTimes(2) // its targets, and its never-scan list
})

test('the ticker runs a tick of discovery along with the install step', () => {
  // The install step counts its wait from the press of Copy, once a region is picked.
  const s = markCopied(setInstallRegion(started(), 'US'))
  const one = advance(s)

  expect(one.install.waitTicks).toBe(1)
  expect(one.discovery.ticks).toBe(1)

  // 60 ticks of the ticker finish the sample's discovery.
  let later = one
  for (let i = 1; i < 60; i++) later = advance(later)
  expect(later.discovery).toMatchObject({ status: 'done', ticks: 60 })
})

// The view: every number and line the Discover screen shows, worked out from the snapshot and the
// tick. The sample's three /16 ranges hold the whole inventory, in inventory order, except
// 10.200.0.0/16, which holds no device. The sample's Never scan list is the lab's 10.10.30.0/24, whose
// 64 devices are never found, so the inventory's 10,214 devices make 10,150 found. The sample's
// exclusion rules take devices out of monitoring and not out of what is found, so the counts here are
// those of the 10,150 devices found, over the 196,352 addresses the scan reaches (196,608 less the lab's 256).
const SAMPLE_DEVICES = 10150
// What the whole inventory holds: the sample's devices and the lab's 64 that its Never scan list keeps
// from being found. A scan whose Never scan box is not the sample's (set to another range, or the ranges
// of a test of its own) finds the lab too.
const INVENTORY_DEVICES = 10214

test('the view is empty before discovery starts', () => {
  expect(discoveryView(sampleReady())).toEqual({
    fraction: 0,
    timeLeft: '',
    ipCount: 0,
    ipsScanned: 0,
    responding: 0,
    snmpReachable: 0,
    identified: 0,
    found: 0,
    separateNetworks: [],
    summary: '',
  })
})

test('the sample at the end: 10,150 devices found and 10,032 identified', () => {
  const view = discoveryView(tick(started(), 60))

  expect(view).toMatchObject({
    fraction: 1,
    timeLeft: 'Finished',
    found: SAMPLE_DEVICES,
    snmpReachable: SAMPLE_DEVICES,
    identified: 10032, // the 118 devices of the three models with no profile are not
    responding: 10692, // 542 more answer a ping than answer SNMP
    ipCount: 196352,
    ipsScanned: 196352,
    // `tick` makes the discovery's ticks and no more, so no draft has started yet.
    summary:
      'Discovery finished: 10,692 devices found · 10,150 answer SNMP · 542 answer ping only. 3 device models are getting profiles drafted automatically',
  })
  // Nothing arrives before go live, so step 3 counts no flow or syslog senders.
  expect(view).not.toHaveProperty('senders')
  expect(view.separateNetworks).toEqual([
    {
      text: '10.200.0.0/16',
      message:
        "10.200.0.0/16 didn't answer from nyc-netagent-01. It looks like a separate network. Install an agent inside it.",
    },
  ])
})

test('skipping to the end gives the same view as waiting for it', () => {
  expect(discoveryView(skipDiscovery(tick(started(), 5)))).toEqual(discoveryView(tick(started(), 60)))
})

// A scan of new ranges finds its devices only when it ends, though 10.10.24.0/24 holds the first
// devices of the inventory.
test('a scan of new ranges finds its 255 devices once it has ended', () => {
  const first = skipDiscovery(startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/16')))
  const added = applyLiveMonitor(setTargetsText(first, '10.64.0.0/16\n10.10.24.0/24'))

  expect(discoveryView(added).found).toBe(discoveryView(first).found) // none while it runs
  let ended = added
  for (let i = 0; i < EXTRA_SCAN_TICKS; i++) ended = advanceExtraScan(ended)

  expect(buildInventory().filter(({ ip }) => ip.startsWith('10.10.24.'))).toHaveLength(255)
  expect(discoveryView(ended).found).toBe(discoveryView(first).found + 255)
})

test('the sample at the start has scanned and found nothing yet', () => {
  expect(discoveryView(started())).toMatchObject({
    fraction: 0, found: 0, ipsScanned: 0, responding: 0, snmpReachable: 0, identified: 0,
    ipCount: 196352, // the sample's 196,608 addresses less the lab's 256, which are never scanned
  })
})

test('half way through the sample, half of everything is found', () => {
  const view = discoveryView(tick(started(), 30))
  // The first 5,075 devices found, in inventory order (the lab's are never found); some of them are of
  // the three unrecognized models.
  const found = buildInventory().filter(({ ip }) => !ip.startsWith('10.10.30.')).slice(0, 5075)
  const unrecognized = found.filter((device) => device.draftModelId !== null).length

  expect(unrecognized).toBe(70) // pins the inventory's order: 70 of the 118 come before the half way mark
  expect(view).toMatchObject({
    fraction: 0.5,
    found: 5075,
    ipsScanned: 98176,
    snmpReachable: 5075,
    responding: 5346, // 5,075 found and 271 more that answer a ping
    identified: 5075 - unrecognized,
    ipCount: 196352,
  })
})

test('the counts only grow, tick by tick, and stay whole numbers', () => {
  let s = started()
  let before = discoveryView(s)
  for (let i = 0; i < 60; i++) {
    s = advanceDiscovery(s)
    const view = discoveryView(s)
    expect(view.found).toBeGreaterThanOrEqual(before.found)
    expect(view.ipsScanned).toBeGreaterThanOrEqual(before.ipsScanned)
    expect(view.responding).toBeGreaterThanOrEqual(before.responding)
    expect(view.identified).toBeGreaterThanOrEqual(before.identified)
    expect(view.identified).toBeLessThanOrEqual(view.found)
    expect(Number.isInteger(view.ipsScanned) && Number.isInteger(view.responding)).toBe(true)
    before = view
  }
})

// The time left is the shown duration (90 minutes for the three /16 ranges, 196,608 addresses) less what
// the ticks have used, rounded to the minute, and "Less than a minute left" once under a minute. The
// sample's Never scan takes the lab's 256 addresses off, so its shown duration is a little under 90
// minutes (89.88): these check the rounding on the whole three ranges.
const wholeRanges = () => startDiscovery(setNeverScanText(sampleReady(), ''))
test.each<[number, string]>([
  [0, 'About 1 h 30 min left'],
  [12, 'About 1 h 12 min left'],
  [30, 'About 45 min left'],
  [45, 'About 23 min left'], // 22.5 minutes rounds up
  [58, 'About 3 min left'],
  [59, 'About 2 min left'], // 1.5 minutes
  [60, 'Finished'],
])('the three /16 ranges at tick %i say "%s"', (n, timeLeft) => {
  expect(discoveryView(tick(wholeRanges(), n)).timeLeft).toBe(timeLeft)
})

test('the sample, which never scans the lab, is shown as 89.88 minutes and rounds to the minute', () => {
  expect(discoveryView(started()).timeLeft).toBe('About 1 h 30 min left') // 89.88
  expect(discoveryView(tick(started(), 45)).timeLeft).toBe('About 22 min left') // 22.47
  expect(discoveryView(tick(started(), 59)).timeLeft).toBe('About 1 min left') // 1.50, just under
  expect(discoveryView(tick(started(), 60)).timeLeft).toBe('Finished')
})

test('a scan shown as exactly two hours says "About 2 h left"', () => {
  // A /14 is 262,144 addresses, which is 120 minutes.
  const s = startDiscovery(setTargetsText(sampleReady(), '10.0.0.0/14'))

  expect(discoveryView(s).timeLeft).toBe('About 2 h left')
  expect(discoveryView(tick(s, 40)).timeLeft).toBe('About 1 h left') // half of 80 ticks
})

test('a /16 on its own is shown as half an hour', () => {
  const s = startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/16'))

  expect(discoveryView(s).timeLeft).toBe('About 30 min left')
  expect(discoveryView(tick(s, 10)).timeLeft).toBe('About 15 min left') // 20 ticks in all
  expect(discoveryView(tick(s, 20)).timeLeft).toBe('Finished')
})

test('a very small scan is shown as a minute, and then as less than a minute', () => {
  // A /24 is 256 addresses and 4 ticks. The minute is the least the step 2 estimate shows too.
  const s = startDiscovery(setTargetsText(sampleReady(), '10.64.0.0/24'))

  expect(discoveryView(s).timeLeft).toBe('About 1 min left')
  expect(discoveryView(tick(s, 1)).timeLeft).toBe('Less than a minute left')
  expect(discoveryView(tick(s, 3)).timeLeft).toBe('Less than a minute left')
  expect(discoveryView(tick(s, 4)).timeLeft).toBe('Finished')
})

// A scan of one address finds one device, on the last tick.
const scanOf = (targetsText: string): NetworkAgentState =>
  startDiscovery(setTargetsText(sampleReady(), targetsText))

test.each<[string, string, string]>([
  ['10.10.24.1', 'Cisco ISR4451-X', 'Cisco ISR 4000 routers'],
  ['10.64.0.10', 'RUCKUS ICX 7150-48P', 'Ruckus ICX switches'],
  // The three models with no profile show that one is being built, not a profile name.
  ['10.64.21.14', 'RUCKUS ICX 8200-48PF', 'Building a profile automatically'],
  ['10.64.0.5', 'Northlink LTE-200', 'Building a profile automatically'],
  ['10.10.17.235', 'Voltrix PDU-24', 'Building a profile automatically'],
])('a device found at %s is a %s with the profile "%s"', (ip, vendorModel, profileName) => {
  const s = scanOf(ip)

  expect(foundDevices(tick(s, 3))).toEqual([])
  const found = foundDevices(tick(s, 4))
  expect(found).toHaveLength(1)
  expect(found[0].ip).toBe(ip)
  expect(`${found[0].vendor} ${found[0].model}`).toBe(vendorModel)
  expect(profileNameOf(found[0], s.drafts)).toBe(profileName)
})

// The profile name of the device found at this address, as profileNameOf gives it.
function profileNameAt(s: NetworkAgentState, ip: string): string {
  const device = foundDevices(s).find((d) => d.ip === ip)
  if (device === undefined) throw new Error(`no device found at ${ip}`)
  return profileNameOf(device, s.drafts)
}

// The profile name of each device found, by its address.
const profileNamesOf = (s: NetworkAgentState): Record<string, string> =>
  Object.fromEntries(foundDevices(s).map((device) => [device.ip, profileNameOf(device, s.drafts)]))

// The state with one model's draft at a stage. The stage is the only thing a device's profile name
// reads from the drafts.
const withStage = (s: NetworkAgentState, id: DraftModelId, stage: DraftStage): NetworkAgentState => ({
  ...s, drafts: { ...s.drafts, [id]: { ...s.drafts[id], stage } },
})

// A device of each model with no profile: its IP, the name its draft profile has, and its model.
const DRAFT_NAMES: Array<[string, string, DraftModelId]> = [
  ['10.64.21.14', 'RUCKUS ICX 8200-48PF (draft)', 'ruckus-icx-8200-48pf'],
  ['10.64.0.5', 'Northlink LTE-200 (draft)', 'northlink-lte-200'],
  ['10.10.17.235', 'Voltrix PDU-24 (draft)', 'voltrix-pdu-24'],
]

test.each(DRAFT_NAMES)(
  'the device at %s shows "%s" once the draft of its model is monitoring, and not before',
  (ip, draftName, id) => {
    const found = tick(scanOf(ip), 4)

    for (const stage of ['waiting', 'walk', 'draft'] as const) {
      expect(profileNameAt(withStage(found, id, stage), ip)).toBe('Building a profile automatically')
    }
    expect(profileNameAt(withStage(found, id, 'monitoring'), ip)).toBe(draftName)
  },
)

test('a draft that is monitoring renames only the devices of its model', () => {
  // The LTE router at 10.64.0.5 and the Ruckus switch at 10.64.21.14 are found in the same scan.
  const found = tick(scanOf('10.64.0.5\n10.64.21.14'), 4)
  expect(profileNamesOf(found)).toEqual({
    '10.64.0.5': 'Building a profile automatically',
    '10.64.21.14': 'Building a profile automatically',
  })

  expect(profileNamesOf(withStage(found, 'northlink-lte-200', 'monitoring'))).toEqual({
    '10.64.0.5': 'Northlink LTE-200 (draft)',
    '10.64.21.14': 'Building a profile automatically',
  })

  // A device with a standard profile keeps its profile name, whatever the drafts do.
  const standard = tick(scanOf('10.10.24.1'), 4)
  const allMonitoring = DRAFT_NAMES.reduce((s, [, , id]) => withStage(s, id, 'monitoring'), standard)
  expect(profileNameAt(allMonitoring, '10.10.24.1')).toBe('Cisco ISR 4000 routers')
})

// Once the pull request of a model's draft has merged, its profile is a standard one: the devices of
// the model show its name without "(draft)".
const STANDARD_NAMES: Array<[string, string, DraftModelId]> = [
  ['10.64.21.14', 'RUCKUS ICX 8200-48PF', 'ruckus-icx-8200-48pf'],
  ['10.64.0.5', 'Northlink LTE-200', 'northlink-lte-200'],
  ['10.10.17.235', 'Voltrix PDU-24', 'voltrix-pdu-24'],
]

test.each(STANDARD_NAMES)(
  'the device at %s shows "%s" once the pull request of its draft has merged',
  (ip, standardName, id) => {
    const monitoring = withStage(tick(scanOf(ip), 4), id, 'monitoring')

    expect(profileNameAt(monitoring, ip)).not.toBe(standardName) // the draft's name, with "(draft)"
    expect(profileNameAt(mergeDraftPr(monitoring, id), ip)).toBe(standardName)
  },
)

test('the standard name of a model is its vendor and model', () => {
  const standard = STANDARD_NAMES.map(([, , id]) => standardNameOf(id))

  expect(standard).toEqual(STANDARD_NAMES.map(([, name]) => name))
  for (const { id, vendor, model } of DRAFT_MODELS) {
    expect(standardNameOf(id)).toBe(`${vendor} ${model}`)
  }
})

test('the name of every draft is the standard name of its model and " (draft)"', () => {
  // Pins the catalog: a model whose draft name is not written that way fails here, so a draft that
  // merges never comes out under a name other than the one its model has everywhere else.
  expect(DRAFT_MODELS.length).toBeGreaterThan(0)
  for (const { id, draftName } of DRAFT_MODELS) {
    expect(`${standardNameOf(id)} (draft)`).toBe(draftName)
  }
})

test('a merge renames only the devices of the model whose pull request merged', () => {
  // The LTE router at 10.64.0.5 and the Ruckus switch at 10.64.21.14 are found in the same scan, and
  // both drafts are monitoring.
  const found = tick(scanOf('10.64.0.5\n10.64.21.14'), 4)
  const monitoring = (['northlink-lte-200', 'ruckus-icx-8200-48pf'] as const).reduce(
    (s, id) => withStage(s, id, 'monitoring'), found,
  )

  expect(profileNamesOf(monitoring)).toEqual({
    '10.64.0.5': 'Northlink LTE-200 (draft)',
    '10.64.21.14': 'RUCKUS ICX 8200-48PF (draft)',
  })
  expect(profileNamesOf(mergeDraftPr(monitoring, 'northlink-lte-200'))).toEqual({
    '10.64.0.5': 'Northlink LTE-200',
    '10.64.21.14': 'RUCKUS ICX 8200-48PF (draft)',
  })
})

test('a device whose draft is not monitoring is still building its profile, merged flag or not', () => {
  // Only a model that is monitoring can merge, but a saved state may carry the flag on an earlier stage.
  const found = tick(scanOf('10.64.21.14'), 4)
  const early: NetworkAgentState = {
    ...found,
    drafts: { ...found.drafts, 'ruckus-icx-8200-48pf': { stage: 'draft', ticksInStage: 1, merged: true } },
  }

  expect(profileNameAt(early, '10.64.21.14')).toBe('Building a profile automatically')
})

test('a merged flag saved at the draft stage is ignored, and counts once the draft is monitoring', () => {
  const found = tick(scanOf('10.64.21.14'), 4)
  const flagged = (stage: DraftStage): NetworkAgentState => ({
    ...found,
    drafts: { ...found.drafts, 'ruckus-icx-8200-48pf': { stage, ticksInStage: 0, merged: true } },
  })

  expect(profileNameAt(flagged('draft'), '10.64.21.14')).toBe('Building a profile automatically')
  expect(profileNameAt(flagged('monitoring'), '10.64.21.14')).toBe('RUCKUS ICX 8200-48PF')
})

const separateNetworkMessage = (text: string, machine = 'nyc-netagent-01') =>
  `${text} didn't answer from ${machine}. It looks like a separate network. Install an agent inside it.`

const endOf = (s: NetworkAgentState) => discoveryView(skipDiscovery(s))

test('the sample ends with 10.200.0.0/16 flagged as a separate network', () => {
  expect(endOf(started()).separateNetworks).toEqual([
    { text: '10.200.0.0/16', message: separateNetworkMessage('10.200.0.0/16') },
  ])
  expect(separateNetworkMessage('10.200.0.0/16')).toBe(
    "10.200.0.0/16 didn't answer from nyc-netagent-01. It looks like a separate network. Install an agent inside it.",
  )
})

// The note names the machine the scan runs from, which is the setup's own first machine, so the Lab's
// says lab-netagent-01. Both setups here scan the same ranges, so they share the scan that is kept
// (scopeOf in discovery.ts), and each note still names its own setup's machine, whichever is read first.
test("a separate network is flagged from the setup's own first machine", () => {
  const production = started()
  const lab: NetworkAgentState = { ...production, id: 'setup-2' }

  expect(endOf(lab).separateNetworks).toEqual([
    { text: '10.200.0.0/16', message: separateNetworkMessage('10.200.0.0/16', 'lab-netagent-01') },
  ])
  expect(endOf(lab).separateNetworks[0].message).toBe(
    "10.200.0.0/16 didn't answer from lab-netagent-01. It looks like a separate network. Install an agent inside it.",
  )
  expect(endOf(production).separateNetworks).toEqual([
    { text: '10.200.0.0/16', message: separateNetworkMessage('10.200.0.0/16') },
  ])
  expect(endOf(lab).separateNetworks[0].message).toContain('lab-netagent-01')
})

test('a separate network is flagged once a quarter of the scan is done', () => {
  expect(discoveryView(tick(started(), 14)).separateNetworks).toEqual([]) // 14 of 60 ticks
  expect(discoveryView(tick(started(), 15)).separateNetworks).toHaveLength(1) // 15 of 60 is a quarter
  expect(discoveryView(tick(started(), 16)).separateNetworks).toHaveLength(1)
})

test('without 10.200.0.0/16 among the targets nothing is flagged', () => {
  expect(endOf(scanOf('10.10.0.0/16\n10.64.0.0/16')).separateNetworks).toEqual([])
})

test('with only 10.64.0.0/16, only its 7,190 devices are found and nothing is flagged', () => {
  const view = endOf(scanOf('10.64.0.0/16'))

  expect(view).toMatchObject({
    found: 7190, // the stores' 6,950 and their 240 cameras
    identified: 7112, // not the 30 Northlink LTE-200 and the 48 RUCKUS ICX 8200-48PF in the stores
    snmpReachable: 7190,
    responding: 7440, // 7,190 found and 250 more that answer a ping, at the stores' free addresses
    ipCount: 65536,
    ipsScanned: 65536,
    separateNetworks: [],
  })
})

test('each target with no device is flagged once, by its text, in the order typed', () => {
  const s = scanOf('10.64.0.0/16\n10.200.0.0/16\n172.16.5.0/24\n10.200.0.0/16\n10.200.0.21')

  expect(endOf(s).separateNetworks).toEqual([
    { text: '10.200.0.0/16', message: separateNetworkMessage('10.200.0.0/16') },
    { text: '172.16.5.0/24', message: separateNetworkMessage('172.16.5.0/24') },
    { text: '10.200.0.21', message: separateNetworkMessage('10.200.0.21') },
  ])
})

// A range that only devices answering just ping are in is not a separate network: the machine reaches it.
// 10.10.2.224/27 holds two such devices (10.10.2.226 and 10.10.2.254) and none of the inventory's, so step 3
// calls out no range for a cluster over it, and the two devices are in step 4, in that cluster.
test('a cluster over a range where only ping answers is no separate network, and its devices are in step 4', () => {
  const racks = testCluster('lab-racks', 'Lab racks', '10.10.2.224/27')
  const done = skipDiscovery(startDiscovery(withCluster(sample(), racks)))

  expect(discoveryView(done).separateNetworks.map(({ text }) => text)).toEqual(['10.200.0.0/16'])
  expect(
    excludeRows(done, '', 'all').filter((row) => row.cluster === 'Lab racks').map(({ ip, kind }) => [ip, kind]),
  ).toEqual([['10.10.2.226', 'ping-responder'], ['10.10.2.254', 'ping-responder']])
})

test('a target that the never-scan list takes off whole is not scanned, so it is not flagged', () => {
  const sample = sampleReady()

  expect(endOf(startDiscovery(setNeverScanText(sample, '10.200.0.0/16'))).separateNetworks).toEqual([])
  // Half of it is still scanned and still does not answer.
  expect(endOf(startDiscovery(setNeverScanText(sample, '10.200.0.0/17'))).separateNetworks).toHaveLength(1)
})

// With the stores' /16 in the never-scan box, in place of the sample's lab, the 7,190 devices in that range
// (the stores' 6,950 and their 240 cameras) are out of scope: not found, not listed, not counted and
// not waiting for a draft profile. The lab is no longer on the list, so its 64 devices are found.
test('never-scan takes devices out of scope', () => {
  const sample = setNeverScanText(sampleReady(), '10.64.0.0/16')
  const done = skipDiscovery(startDiscovery(sample))
  const view = discoveryView(done)

  // 3,024: the HQ and the two data centres, 2,920, and the HQ's 38 printers, 2 cameras and lab of 64.
  expect(view.found).toBe(INVENTORY_DEVICES - 7190)
  expect(foundDevices(done).filter((device) => device.ip.startsWith('10.64.'))).toEqual([])
  // The drafts are all still waiting, so only the start of the banner is the same at every stage.
  expect(view.summary).toMatch(/^Discovery finished: 3,316 devices found · 3,024 answer SNMP · 292 answer ping only/)
  // Of the three models with no profile, only the data centre's 40 PDUs are left in scope.
  expect(view.identified).toBe(3024 - 40)
  expect(newDeviceTypes(done).map(({ id }) => id)).toEqual(['voltrix-pdu-24'])
})

// The drafts are built after the scan finds the devices, so the banner waits for them: it says the
// device models are getting profiles drafted until the draft of every model in the scan is monitoring.
const MODEL_IDS = DRAFT_NAMES.map(([, , id]) => id)

// The state with the drafts of these models monitoring, as they are once their pipelines have run.
const withMonitoring = (s: NetworkAgentState, ids: DraftModelId[]): NetworkAgentState =>
  ids.reduce((next, id) => withStage(next, id, 'monitoring'), s)

const allMonitoring = (s: NetworkAgentState): NetworkAgentState => withMonitoring(s, MODEL_IDS)

test('once discovery is done the summary gives the devices found and the device models', () => {
  expect(discoveryView(started()).summary).toBe('')
  expect(discoveryView(tick(started(), 59)).summary).toBe('')
  // Before it is done, drafts that are monitoring change nothing.
  expect(discoveryView(allMonitoring(tick(started(), 59))).summary).toBe('')
  expect(discoveryView(allMonitoring(skipDiscovery(started()))).summary).toBe(
    'Discovery finished: 10,692 devices found · 10,150 answer SNMP · 542 answer ping only. 3 device models got profiles drafted automatically',
  )
})

// The counts come from what the snapshot covers: the stores hold two of the three unrecognized
// models and the data centres one (the PDUs), and the HQ none.
test.each<[string, string, string]>([
  ['the stores', '10.64.0.0/16', 'Discovery finished: 7,440 devices found · 7,190 answer SNMP · 250 answer ping only. 2 device models got profiles drafted automatically'],
  // The sample's Never scan list keeps the lab's 64 devices (10.10.30.0/24) out of these.
  ['the HQ and data centres', '10.10.0.0/16', 'Discovery finished: 3,252 devices found · 2,960 answer SNMP · 292 answer ping only. 1 device model got a profile drafted automatically'],
  ['the HQ', '10.10.24.0/22', 'Discovery finished: 778 devices found · 680 answer SNMP · 98 answer ping only'],
  ['one device', '10.10.24.1', 'Discovery finished: 1 device found'],
  ['no device', '10.200.0.0/16', 'Discovery finished: 0 devices found'],
])('the summary for %s (%s) reads "%s" once the drafts are monitoring', (_name, targetsText, summary) => {
  expect(discoveryView(allMonitoring(skipDiscovery(scanOf(targetsText)))).summary).toBe(summary)
})

test('a scan that meets no new device type has nothing to wait for', () => {
  // The HQ holds none, and the drafts are all still waiting.
  expect(endOf(scanOf('10.10.24.0/22')).summary).toBe('Discovery finished: 778 devices found · 680 answer SNMP · 98 answer ping only')
})

test('says the models are getting profiles drafted until their drafts monitor', () => {
  const done = skipDiscovery(started())
  const summaryOf = (s: NetworkAgentState) => discoveryView(s).summary
  const getting = 'Discovery finished: 10,692 devices found · 10,150 answer SNMP · 542 answer ping only. 3 device models are getting profiles drafted automatically'

  expect(summaryOf(done)).toBe(getting) // right after the skip, all three drafts are waiting

  // Two of three monitoring is not enough, whichever draft is behind and at whatever stage.
  for (const behind of MODEL_IDS) {
    const twoReady = withMonitoring(done, MODEL_IDS.filter((id) => id !== behind))
    for (const stage of ['waiting', 'walk', 'draft'] as const) {
      expect(summaryOf(withStage(twoReady, behind, stage))).toBe(getting)
    }
  }

  expect(summaryOf(allMonitoring(done))).toBe(
    'Discovery finished: 10,692 devices found · 10,150 answer SNMP · 542 answer ping only. 3 device models got profiles drafted automatically',
  )
})

// Ticks of everything (`advance`) until `reached` holds. At most 200 of them, so a state that is
// never reached fails the test that wanted it and does not hang it.
function advanceUntil(s: NetworkAgentState, reached: (s: NetworkAgentState) => boolean): NetworkAgentState {
  let next = s
  for (let i = 0; i < 200 && !reached(next); i++) next = advance(next)
  return next
}

test('a short scan waits for its one model', () => {
  // The HQ and the data centres hold one model with no profile, the Voltrix PDU. The scan takes 20
  // ticks, and when it is done the PDU's draft has not yet reached monitoring.
  const pdu = 'voltrix-pdu-24'
  const finished = advanceUntil(scanOf('10.10.0.0/16'), (s) => s.discovery.status === 'done')

  expect(finished.discovery.ticks).toBe(20)
  expect(finished.drafts[pdu].stage).not.toBe('monitoring')
  expect(discoveryView(finished).summary).toBe(
    'Discovery finished: 3,252 devices found · 2,960 answer SNMP · 292 answer ping only. 1 device model is getting a profile drafted automatically',
  )

  // The line changes on the tick the draft reaches monitoring, not before.
  const lastTickBefore = advanceUntil(finished, (s) => advance(s).drafts[pdu].stage === 'monitoring')
  expect(lastTickBefore.drafts[pdu].stage).not.toBe('monitoring')
  expect(discoveryView(lastTickBefore).summary).toBe(
    'Discovery finished: 3,252 devices found · 2,960 answer SNMP · 292 answer ping only. 1 device model is getting a profile drafted automatically',
  )
  expect(discoveryView(advance(lastTickBefore)).summary).toBe(
    'Discovery finished: 3,252 devices found · 2,960 answer SNMP · 292 answer ping only. 1 device model got a profile drafted automatically',
  )
})

test("a model outside the scan doesn't hold the banner back", () => {
  // The stores hold the LTE routers and the Ruckus switches, and no PDU.
  const stores = skipDiscovery(scanOf('10.64.0.0/16'))
  const inScope: DraftModelId[] = ['northlink-lte-200', 'ruckus-icx-8200-48pf']
  const summaryOf = (s: NetworkAgentState) => discoveryView(s).summary

  // The two models in the scan are monitoring, and the PDU's draft is at any stage.
  for (const stage of ['waiting', 'walk', 'draft'] as const) {
    expect(summaryOf(withStage(withMonitoring(stores, inScope), 'voltrix-pdu-24', stage))).toBe(
      'Discovery finished: 7,440 devices found · 7,190 answer SNMP · 250 answer ping only. 2 device models got profiles drafted automatically',
    )
  }

  // And the PDU monitoring doesn't make up for the two that are not.
  expect(summaryOf(withMonitoring(stores, ['voltrix-pdu-24']))).toBe(
    'Discovery finished: 7,440 devices found · 7,190 answer SNMP · 250 answer ping only. 2 device models are getting profiles drafted automatically',
  )
})

test('a reload part of the way through keeps the tick, and discovery carries on from it', () => {
  updateState(startSetup)
  updateState(filledSample)
  updateState(startDiscovery)
  for (let i = 0; i < 30; i++) updateState(advance) // 30 ticks of the ticker
  const before = getState()

  const after = reload()

  expect(after).not.toBe(before) // read back from the saved string
  expect(after.discovery).toEqual(before.discovery)
  expect(after.discovery).toMatchObject({ status: 'running', ticks: 30 })
  expect(discoveryView(after)).toEqual(discoveryView(before))
  expect(discoveryView(after).timeLeft).toBe('About 45 min left')
  expect(tick(after, 29).discovery.status).toBe('running')
  expect(tick(after, 30).discovery.status).toBe('done')
})

test('a reload after discovery is done keeps it done', () => {
  updateState(startSetup)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)

  expect(reload().discovery).toMatchObject({ status: 'done', ticks: 60 })
  // A skip makes no tick of the drafts, so they are still waiting.
  expect(discoveryView(getState()).summary).toBe(
    'Discovery finished: 10,692 devices found · 10,150 answer SNMP · 542 answer ping only. 3 device models are getting profiles drafted automatically',
  )
})

test('editing step 2 after discovery has started does not change the view', () => {
  const s = tick(started(), 30)
  const before = discoveryView(s)

  let edited = setTargetsText(s, '172.16.0.0/16')
  edited = setNeverScanText(edited, '10.64.0.0/16')
  edited = setFlow(setSyslog(edited, false), false)
  const noCredentials = removeCredential(removeCredential(edited, 'cred-1'), 'cred-2')

  expect(edited.monitor).not.toEqual(s.monitor) // the edits did happen
  expect(discoveryView(edited)).toEqual(before)
  expect(discoveryView(noCredentials)).toEqual(before)
  // It goes on over the snapshot, not over what step 2 says now.
  expect(discoveryView(tick(edited, 30))).toEqual(endOf(started()))
  // Once it is done, step 2 is an edit waiting for Save, and a credential taken out of it is out of force
  // at once (the snapshot keeps no secret to hold it in force): nothing answers to those two any more, but
  // every device the discovery found stays found.
  expect(discoveryView(tick(noCredentials, 30)).found).toBe(endOf(started()).found)
})

test('only the progress is saved, not the devices found', () => {
  const saved = JSON.stringify(tick(started(), 30).discovery)

  expect(saved).not.toContain('NY-NYC-HQ01') // no hostnames
  expect(saved).not.toContain('Cisco') // no models
  expect(saved.length).toBeLessThan(500) // a few hundred characters, where the devices would be megabytes
})

test('foundDevices lists the devices found so far, in the order they were found', () => {
  const inventory = buildInventory()
  expect(foundDevices(sampleReady())).toEqual([])
  expect(foundDevices(started())).toEqual([])

  // The sample's Never scan list is the lab, so the devices found are the inventory's less the lab's 64.
  const notLab = inventory.filter(({ ip }) => !ip.startsWith('10.10.30.'))
  const half = foundDevices(tick(started(), 30))
  expect(half).toHaveLength(5075)
  expect(half[0]).toBe(notLab[0])
  expect(half[5074]).toBe(notLab[5074])
  expect(foundDevices(skipDiscovery(started()))).toHaveLength(SAMPLE_DEVICES)
  expect(foundDevices(skipDiscovery(started())).every((device, i) => device === notLab[i])).toBe(true)

  // With only the stores in scope, every device found is a store device, and all 7,190 of them are.
  const stores = foundDevices(skipDiscovery(scanOf('10.64.0.0/16')))
  expect(stores).toHaveLength(7190)
  expect(stores.every((device) => device.ip.startsWith('10.64.'))).toBe(true)
})

// The devices a scheduled discovery finds. Monitoring has started, the first discovery has run to its
// end over the sample's ranges and found the 10,150 devices outside its Never scan list (`liveOver()`), and the
// scheduled discovery has found its 14 new devices (`eventFound()`). Until the customer decides about
// one, it is only in the review list and not among the devices found.

test('devices the event found and nobody has decided about are not among the devices found', () => {
  const found = foundDevices(eventFound())
  const inventory = buildInventory()

  expect(found).toHaveLength(10150)
  expect(found.every((device, i) => device === inventory[i])).toBe(true)
})

test('an added device joins the devices found after those of discovery, in the order of the data', () => {
  const inventory = buildInventory()
  // Decided in the opposite order to the data: the order they were found in is the data's.
  const found = foundDevices(decided(eventFound(), { 'dev-9883': 'added', 'dev-9881': 'added' }))

  expect(found).toHaveLength(10152)
  expect(found.slice(0, 10150).every((device, i) => device === inventory[i])).toBe(true)
  expect(idsOf(found.slice(10150))).toEqual(['dev-9881', 'dev-9883'])
  expect(found[10150]).toBe(SCHEDULED_DEVICES[10]) // the device of the data, not a copy
})

// Ignoring excludes the device (see ignoreScheduled in scheduled.ts), and an excluded device is a device
// found: step 4 lists it as "Excluded by you". So an ignored device is among the devices found like an
// added one, in the order of the data, and only a device with no decision is left to the review list.
test('an ignored device joins the devices found like an added one, and one with no decision does not', () => {
  const found = foundDevices(decided(eventFound(), { 'dev-9872': 'ignored', 'dev-9871': 'added' }))

  expect(found).toHaveLength(10152)
  expect(idsOf(found.slice(10150))).toEqual(['dev-9871', 'dev-9872'])
  expect(found[10151]).toBe(SCHEDULED_DEVICES[1]) // the device of the data, not a copy
})

test('all 14 added make 10,228 devices found, the 14 last and in the order of the data', () => {
  const all = Object.fromEntries(SCHEDULED_DEVICE_IDS.map((id) => [id, 'added' as const]))
  const found = foundDevices(decided(eventFound(), all))

  expect(found).toHaveLength(10164)
  expect(idsOf(found.slice(10150))).toEqual(SCHEDULED_DEVICE_IDS)
})

// A decision is about a device the event has found, so one in a state where it has not happened, or
// where there is no discovery to have found it in, adds nothing.
test('a decision counts only once the event has found the devices, inside a discovery', () => {
  const notYet = decided(liveOver(), { 'dev-9871': 'added' })
  expect(foundDevices(notYet)).toHaveLength(10150)

  const idle = decided({ ...initialState(), scheduled: { ...initialState().scheduled, found: true } }, {
    'dev-9871': 'added',
  })
  expect(foundDevices(idle)).toEqual([])
})

// Discovery started again with other ranges is a new scan: the decisions are kept, and the devices that
// were decided about, added or ignored, are not lost or counted twice while it runs, nor when it is
// done. The 14 are found by the scheduled discovery, which re-scans what step 2 lists, so the ones the
// new ranges do not cover go out of the list, and come back with the range.
test('a restarted discovery keeps the decisions, and the devices decided about are neither lost nor doubled', () => {
  const s = decided(eventFound(), { 'dev-9871': 'added', 'dev-9872': 'ignored', 'dev-9883': 'added' })

  const restarted = startDiscovery(setTargetsText(s, '10.10.0.0/16\n10.64.0.0/16'))
  expect(restarted.discovery).toMatchObject({ status: 'running', ticks: 0 })
  expect(restarted.scheduled).toBe(s.scheduled)
  // The scan has found none yet. The ignored device is found too, as the customer's exclusion.
  expect(idsOf(foundDevices(restarted))).toEqual(['dev-9871', 'dev-9872', 'dev-9883'])

  const underway = tick(restarted, 10)
  const found = foundDevices(underway)
  expect(found.length).toBeGreaterThan(3)
  expect(found.length).toBeLessThan(10153)
  expect(idsOf(found.slice(-3))).toEqual(['dev-9871', 'dev-9872', 'dev-9883'])
  expect(new Set(idsOf(found)).size).toBe(found.length)

  const done = skipDiscovery(underway)
  expect(foundDevices(done)).toHaveLength(10153)
  expect(new Set(idsOf(foundDevices(done))).size).toBe(10153)
  expect(done.scheduled).toBe(s.scheduled)
  // The 11 devices nobody has decided about are still waiting in the list.
  const waiting = eventDevices(done).filter(({ id }) => done.scheduled.decisions[id] === undefined)
  expect(waiting).toHaveLength(11)
})

test('a discovery over ranges that do not hold the added devices leaves them out until the range returns', () => {
  const s = decided(eventFound(), { 'dev-9871': 'added', 'dev-9883': 'added' })

  const stores = skipDiscovery(startDiscovery(setTargetsText(s, '10.64.0.0/16')))
  expect(foundDevices(stores)).toHaveLength(7190) // the stores, and none of the 14 is among them
  expect(stores.scheduled).toBe(s.scheduled) // but what was decided is kept

  const back = skipDiscovery(startDiscovery(setTargetsText(stores, SAMPLE_TARGETS_TEXT)))
  expect(idsOf(foundDevices(back).slice(10150))).toEqual(['dev-9871', 'dev-9883'])
  expect(foundDevices(back)).toHaveLength(10152)
})

// The Discover screen is about the first discovery: its numbers do not change when the customer adds
// the devices a scheduled discovery found.
test('the Discover screen counts the devices of the first discovery only', () => {
  const added = decided(eventFound(), { 'dev-9871': 'added', 'dev-9883': 'added' })

  expect(discoveryView(added)).toEqual(discoveryView(liveOver()))
  expect(discoveryView(added).found).toBe(10150)
})

// The snapshot a discovery was started with.
function snapshotOf(s: NetworkAgentState): DiscoverySnapshot {
  if (s.discovery.snapshot === null) throw new Error('Start discovery took no snapshot')
  return s.discovery.snapshot
}

// What a discovery will find is fixed from the moment it starts: the devices in the scope of its
// snapshot. foundDevices lists the first so many of them as the discovery goes, and then the devices
// of a scheduled discovery that the customer has added.
test('snapshotDevices lists every device the discovery will find, before it has found any', () => {
  const running = started()
  const all = snapshotDevices(snapshotOf(running))

  expect(foundDevices(running)).toEqual([])
  expect(all).toHaveLength(SAMPLE_DEVICES)
  // The devices found at any point are the first of them, and at the end they are all of them.
  const half = foundDevices(tick(running, 30))
  expect(idsOf(all.slice(0, half.length))).toEqual(idsOf(half))
  expect(idsOf(all)).toEqual(idsOf(foundDevices(skipDiscovery(running))))
})

test('snapshotDevices keeps to the ranges of the snapshot, and leaves out its never-scan list', () => {
  const stores = scanOf('10.64.0.0/16')
  const quiet = startDiscovery(setNeverScanText(setTargetsText(sampleReady(), '10.64.0.0/16'), '10.64.1.0/24'))

  expect(snapshotDevices(snapshotOf(stores))).toHaveLength(7190)
  expect(snapshotDevices(snapshotOf(stores)).every((device) => device.ip.startsWith('10.64.'))).toBe(true)
  const withoutOne = snapshotDevices(snapshotOf(quiet))
  expect(withoutOne.length).toBeGreaterThan(0)
  expect(withoutOne.length).toBeLessThan(7190)
  expect(withoutOne.some((device) => device.ip.startsWith('10.64.1.'))).toBe(false)
})

test('snapshotDevices holds none of the devices a scheduled discovery found and the customer added', () => {
  const all = Object.fromEntries(SCHEDULED_DEVICE_IDS.map((id) => [id, 'added' as const]))
  const added = decided(eventFound(), all)

  expect(foundDevices(added)).toHaveLength(10164)
  expect(snapshotDevices(snapshotOf(added))).toHaveLength(10150)
})

// Discovery with each device's allowed credentials: a device is found only when one credential it is
// tried with answers, which is its cluster's own list when it sits in a cluster with one, else the
// setup's. A cluster's ranges are scanned with the main list's.
const sample = () => filledSample(startSetup(initialState()))
test('the sample finds its 10,150 devices, and not the lab\'s 64 that it never scans', () => {
  const found = snapshotDevices(snapshotOfStep2(sample()))
  expect(found).toHaveLength(10150)
  expect(found.some((device) => device.ip.startsWith('10.10.30.'))).toBe(false)
})
test('a device that accepts none of its credentials isn\'t found', () => {
  const s = sample()
  const v2cOnly = { ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[0]] } }
  const found = snapshotDevices(snapshotOfStep2(v2cOnly))
  expect(found.some((d) => d.hostname === 'NY-NYC-HQ01-RTR1')).toBe(false)
  expect(found.some((d) => d.hostname === 'TX-DAL-DC01-SW1')).toBe(false)
  expect(found.some((d) => d.ip.startsWith('10.64.'))).toBe(true)
})
const own: SnmpCredential = { id: 'data-center-cred-1', version: 'v3', user: 'dc-poller', authProtocol: 'SHA',
  authPassphrase: 'dc-auth-2026', privProtocol: 'AES', privPassphrase: 'dc-priv-2026' }
test('a cluster\'s devices are found with its own list, and only with it', () => {
  const dc = (credential: SnmpCredential) => withCluster(sample(), testCluster('data-center', 'Data center',
    '10.10.0.0/20\n10.10.16.0/21', { credentials: 'own', ownCredentials: [credential], nextCredentialSeq: 2 }))
  expect(snapshotDevices(snapshotOfStep2(dc(own))).filter((d) => d.ip.startsWith('10.10.1')).length).toBeGreaterThan(0)
  expect(snapshotDevices(snapshotOfStep2(dc({ ...own, user: 'someone-else' }))).some((d) => d.hostname === 'TX-DAL-DC01-SW1')).toBe(false)
})
test('editing a cluster after discovery calls for another scan', () => {
  // West's ranges are outside the sample's main list, so widening them adds addresses never scanned.
  const done = skipDiscovery(startDiscovery(withCluster(sample(), testCluster('west', 'West', '10.220.0.0/22'))))
  expect(liveMonitorAction(changeCluster(done, 'west', { targetsText: '10.220.0.0/21' }))).toBe('discover')
  expect(liveMonitorAction(changeCluster(done, 'west', { credentials: 'own', ownCredentials: [own] }))).toBe('save')
})
test('widening a cluster inside the main list\'s ranges is a save: nothing new is scanned, nothing found is held back', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), testCluster('west', 'West', '10.64.0.0/22'))))
  const widened = changeCluster(done, 'west', { targetsText: '10.64.0.0/21' })
  expect(liveMonitorAction(widened)).toBe('save')
  const saved = applyLiveMonitor(widened)
  expect(saved.discovery.extraScan).toBeNull()
  expect(foundDevices(saved)).toHaveLength(SAMPLE_DEVICES)
})

// Until Save, what the last discovery found is what a device answers to: a credential edited in place
// (its community string, say) is a change waiting for Save, and it moves nothing. The snapshot keeps the
// fingerprint of the credentials and which devices each one answers, never the secrets.
const discoveredWith = (...clusters: ReturnType<typeof testCluster>[]) =>
  skipDiscovery(startDiscovery(clusters.reduce((s, c) => withCluster(s, c), sample())))
const rotated = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, monitor: { ...s.monitor, credentials: s.monitor.credentials.map(
    (c) => (c.id === 'cred-1' ? { ...c, community: 'rotated-ro-2027' } : c)) },
})
const firstStore = (s: NetworkAgentState) =>
  snapshotDevices(s.discovery.snapshot!).find((d) => d.ip.startsWith('10.64.'))!
test('a community string edited after the first discovery waits for Save and moves no device', () => {
  const done = discoveredWith()
  const store = firstStore(done)
  const edited = rotated(done)
  expect(answeredTo(store, done)).toMatchObject({ credentialId: 'cred-1', position: 1, cluster: null })
  expect(answeredTo(store, edited)).toEqual(answeredTo(store, done))
  expect(liveMonitorAction(edited)).toBe('save')
  expect(snapshotDevices(edited.discovery.snapshot!)).toHaveLength(SAMPLE_DEVICES)
  expect(foundDevices(edited)).toHaveLength(SAMPLE_DEVICES)
  // Saving it takes the edit into the discovery: nothing answers to the new string, so its devices go.
  const saved = applyLiveMonitor(edited)
  expect(answeredTo(store, saved)).toBeNull()
  expect(snapshotDevices(saved.discovery.snapshot!).some((d) => d.ip.startsWith('10.64.'))).toBe(false)
})
test('the snapshot keeps no secret: not a community string, not a passphrase', () => {
  const saved = JSON.stringify(snapshotOfStep2(withCluster(sample(), testCluster('data-center', 'Data center',
    '10.10.0.0/20', { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 }))))
  for (const secret of ['acme-ro-7Rq2', 'Acme-auth-2026', 'Acme-priv-2026', 'dc-auth-2026', 'dc-priv-2026']) {
    expect(saved).not.toContain(secret)
  }
})
test('the same holds for a cluster\'s own credential edited in place', () => {
  const dc = testCluster('data-center', 'Data center', '10.10.0.0/20', { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 })
  const done = discoveredWith(dc)
  const rtr = snapshotDevices(done.discovery.snapshot!).find((d) => d.hostname === 'TX-DAL-DC01-SW1')!
  const edited = changeCluster(done, 'data-center', { ownCredentials: [{ ...own, user: 'someone-else' }] })
  expect(answeredTo(rtr, done)).toMatchObject({ credentialId: 'data-center-cred-1' })
  expect(answeredTo(rtr, edited)).toMatchObject({ credentialId: 'data-center-cred-1' })
  expect(liveMonitorAction(edited)).toBe('save')
  expect(answeredTo(rtr, applyLiveMonitor(edited))).toBeNull()
})
test('the fingerprint covers the credentials a cluster keeps of its own, and only those', () => {
  const fingerprint = (s: NetworkAgentState) => snapshotOfStep2(s).credentialsFingerprint
  const dc = (more: Partial<ReturnType<typeof testCluster>>) =>
    withCluster(sample(), testCluster('data-center', 'Data center', '10.10.0.0/20', more))
  const ownList = { credentials: 'own' as const, ownCredentials: [own], nextCredentialSeq: 2 }
  // A cluster on the setup's credentials, or one holding credentials it doesn't use, adds nothing.
  expect(fingerprint(dc({}))).toBe(fingerprint(sample()))
  expect(fingerprint(dc({ ownCredentials: [own], nextCredentialSeq: 2 }))).toBe(fingerprint(sample()))
  expect(fingerprint(dc(ownList))).not.toBe(fingerprint(sample()))
  expect(fingerprint(dc({ ...ownList, ownCredentials: [{ ...own, authPassphrase: 'rotated-auth-2027' }] })))
    .not.toBe(fingerprint(dc(ownList)))
})

// Each complete credential has a fingerprint of its own, by the key its match has, so the history can
// tell which list was edited in place: the setup's apart from a cluster's own.
test('the snapshot keeps a fingerprint of each complete credential, the setup\'s and each cluster\'s own', () => {
  const prints = (s: NetworkAgentState) => snapshotOfStep2(s).credentialFingerprints
  const ownList = { credentials: 'own' as const, ownCredentials: [own], nextCredentialSeq: 2 }
  const dc = (more: Partial<ReturnType<typeof testCluster>>) =>
    withCluster(sample(), testCluster('data-center', 'Data center', '10.10.0.0/20', more))

  expect(Object.keys(prints(sample()) ?? {})).toEqual(['cred-1', 'cred-2'])
  expect(Object.keys(prints(dc(ownList)) ?? {})).toEqual(['cred-1', 'cred-2', 'data-center:data-center-cred-1'])
  // A cluster on the setup's list, or one holding credentials it doesn't use, keeps none.
  expect(prints(dc({}))).toEqual(prints(sample()))
  expect(prints(dc({ ownCredentials: [own], nextCredentialSeq: 2 }))).toEqual(prints(sample()))
  // One credential edited in place moves its own fingerprint only.
  const rotated = prints(dc({ ...ownList, ownCredentials: [{ ...own, authPassphrase: 'rotated-auth-2027' }] }))
  const before = prints(dc(ownList))
  expect(rotated?.['data-center:data-center-cred-1']).not.toBe(before?.['data-center:data-center-cred-1'])
  expect(rotated?.['cred-1']).toBe(before?.['cred-1'])
  expect(rotated?.['cred-2']).toBe(before?.['cred-2'])
})

// While the first discovery runs, a cluster's ranges and the list of its own credentials are what it
// scans (a change restarts it), and a credential edited in place is not (it goes on, as the setup's does).
test('while discovery runs, a cluster\'s ranges or credential list restart it, an edit in place does not', () => {
  const dc = testCluster('data-center', 'Data center', '10.10.0.0/20', { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 })
  const running = tick(startDiscovery(withCluster(sample(), dc)), 30)
  const restarted = (s: NetworkAgentState) => startDiscovery(s).discovery
  expect(restarted(changeCluster(running, 'data-center', { targetsText: '10.10.0.0/19' }))).toMatchObject({ status: 'running', ticks: 0 })
  expect(restarted(changeCluster(running, 'data-center', { credentials: 'setup' }))).toMatchObject({ status: 'running', ticks: 0 })
  expect(restarted(changeCluster(running, 'data-center', { targetsText: '10.10.0.0/20\n' }))).toBe(running.discovery)
  const rotatedOwn = restarted(changeCluster(running, 'data-center', { ownCredentials: [{ ...own, authPassphrase: 'rotated-auth-2027' }] }))
  expect(rotatedOwn).toMatchObject({ status: 'running', ticks: 30 })
  expect(rotatedOwn.snapshot?.credentialsFingerprint).not.toBe(running.discovery.snapshot?.credentialsFingerprint)
})
test('a cluster is matched by its id: one added or removed is a change to save, or to scan when it brings ranges', () => {
  const done = discoveredWith(testCluster('west', 'West', '10.64.0.0/22'))
  // Its ranges are inside the main list's, already scanned. Another cluster's are not.
  expect(liveMonitorAction(withCluster(done, testCluster('east', 'East', '10.64.8.0/22')))).toBe('save')
  expect(liveMonitorAction(withCluster(done, testCluster('dr', 'DR site', '10.220.0.0/22')))).toBe('discover')
  expect(liveMonitorAction({ ...done, monitor: { ...done.monitor, clusters: [] } })).toBe('save')
  // Another name for the same cluster is no change, as the snapshot keeps no name.
  expect(liveMonitorAction(changeCluster(done, 'west', { name: 'Western stores' }))).toBe('none')
})
test('a cluster\'s ranges are scanned with the main list\'s: its addresses count, and a range nothing answers in is called out', () => {
  const view = discoveryView(discoveredWith(testCluster('dr', 'DR site', '10.220.0.0/22')))
  expect(view.ipCount).toBe(196352 + 1024) // the sample's 196,608 less the lab's 256, which are never scanned
  expect(view.found).toBe(SAMPLE_DEVICES)
  expect(view.separateNetworks.map(({ text }) => text)).toEqual(['10.200.0.0/16', '10.220.0.0/22'])
  // A cluster's range inside the main list's counts once.
  expect(discoveryView(discoveredWith(testCluster('west', 'West', '10.64.0.0/22'))).ipCount).toBe(196352)
})
test('a snapshot saved before it kept which devices a credential answers finds every device in its ranges', () => {
  const s = sample()
  const v2cOnly = snapshotOfStep2({ ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[0]] } })
  const before = { ...v2cOnly, credentialMatches: undefined }
  expect(snapshotDevices(before)).toHaveLength(SAMPLE_DEVICES)
  expect(snapshotDevices(v2cOnly).length).toBeLessThan(SAMPLE_DEVICES)
})

// Removing acts at once after the first discovery: a credential, a cluster or a cluster's own credential
// that step 2 drops is out of force, since the snapshot keeps no secret to hold it in force or to bring it
// back with Discard changes. Its devices go back through their allowed list (answeredTo), and the devices
// found stay found: one that answers none is only pinged, with the alert of credentialAlerts.ts (spec §5).
// What is added, or moved, waits for Save.
const dcCluster = () => testCluster('data-center', 'Data center', '10.10.0.0/20',
  { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 })
const hostnames = (s: NetworkAgentState) => foundDevices(s).map((d) => d.hostname)
const v2cOnly = (s: NetworkAgentState): NetworkAgentState =>
  ({ ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[0]] } })
test('a credential removed after the first discovery stops answering to its devices at once, and they stay found', () => {
  const done = discoveredWith()
  const store = firstStore(done)
  const removed = { ...done, monitor: { ...done.monitor, credentials: done.monitor.credentials.filter((c) => c.id !== 'cred-1') } }
  expect(answeredTo(store, done)).toMatchObject({ credentialId: 'cred-1' })
  expect(answeredTo(store, removed)).toBeNull()
  // The stores and the head office's phones answered only to the community; the data centers and the
  // head office's routers answer to the user that is left. All of them are still found.
  expect(foundDevices(done)).toHaveLength(SAMPLE_DEVICES)
  expect(foundDevices(removed).map((d) => d.id)).toEqual(foundDevices(done).map((d) => d.id))
  expect(foundDevices(removed).some((d) => d.ip.startsWith('10.64.'))).toBe(true)
  expect(hostnames(removed)).toEqual(expect.arrayContaining(['TX-DAL-DC01-SW1', 'NY-NYC-HQ01-RTR1']))
  expect(discoveryView(removed).found).toBe(SAMPLE_DEVICES)
  // The snapshot is still the last discovery's. Before go live, saving makes the list the discovery's
  // own, which only the devices that answer to the user find.
  expect(snapshotDevices(removed.discovery.snapshot!)).toHaveLength(SAMPLE_DEVICES)
  expect(foundDevices(applyLiveMonitor(removed)).length).toBeLessThan(SAMPLE_DEVICES)
  expect(applyLiveMonitor(removed).discovery.snapshot!.foundWith).toBeUndefined()
  const discarded = discardLiveMonitor(removed)
  expect(discarded.monitor.credentials.map((c) => c.id)).toEqual(['cred-2'])
  expect(foundDevices(discarded)).toHaveLength(SAMPLE_DEVICES)
})
// After go live the devices the baseline found stay found, saved or not (spec §5: "None works: SNMP
// polling of the device stops, though ping still says whether it's online"): a removed credential and
// one edited in place and saved leave every device found, and each goes through the list it now has.
test('after go live a credential removed or replaced and saved leaves every device found', () => {
  const live = liveOver()
  const ids = idsOf(foundDevices(live))
  const phone = foundDevices(live).find((d) => d.hostname.includes('HQ01') && answeredTo(d, live)?.credentialId === 'cred-1')!
  expect(ids).toHaveLength(10150)

  const removed = removeCredential(live, 'cred-1')
  const replaced = replaceCredential(live, { id: 'cred-1', version: 'v2c', community: 'a-new-community' })
  expect(idsOf(foundDevices(removed))).toEqual(ids)
  for (const edited of [removed, replaced]) {
    const saved = applyLiveMonitor(edited)
    expect(liveMonitorAction(edited)).toBe('save')
    expect(idsOf(foundDevices(saved))).toEqual(ids)
    expect(discoveryView(saved).found).toBe(10150)
    // The snapshot keeps the credential it no longer lists for the setup's list, so the devices that
    // accepted it are still in its own scope, and are tried with the list it has.
    expect(saved.discovery.snapshot!.foundWith).toEqual(['|acme-community'])
    expect(snapshotDevices(saved.discovery.snapshot!)).toHaveLength(10150)
    expect(answeredTo(phone, saved)).toBeNull()
  }
  // A range the snapshot no longer scans takes its devices with it, the baseline's included.
  const narrowed = applyLiveMonitor(setTargetsText(removed, '10.10.0.0/16'))
  expect(foundDevices(narrowed).length).toBeLessThan(10150)
  expect(foundDevices(narrowed).every((d) => d.ip.startsWith('10.10.'))).toBe(true)
})
test('a credential added after the first discovery waits for Save: it finds nothing before', () => {
  const done = discoveredWith()
  const onlyCommunity = skipDiscovery(startDiscovery(v2cOnly(sample())))
  const before = foundDevices(onlyCommunity)
  expect(before.length).toBeLessThan(SAMPLE_DEVICES)
  const added = { ...onlyCommunity, monitor: { ...onlyCommunity.monitor, credentials: [...onlyCommunity.monitor.credentials, SAMPLE_CREDENTIALS[1]] } }
  expect(foundDevices(added).map((d) => d.id)).toEqual(before.map((d) => d.id))
  expect(foundDevices(applyLiveMonitor(added))).toHaveLength(foundDevices(done).length)
})
test('a cluster removed after the first discovery gives its devices back to the setup\'s list at once, and they stay found', () => {
  // The setup's list is a community, which no device of a data center answers to.
  const done = skipDiscovery(startDiscovery(withCluster(v2cOnly(sample()), dcCluster())))
  const sw = snapshotDevices(done.discovery.snapshot!).find((d) => d.hostname === 'TX-DAL-DC01-SW1')!
  const removed = { ...done, monitor: { ...done.monitor, clusters: [] } }
  expect(answeredTo(sw, done)).toMatchObject({ credentialId: 'data-center-cred-1' })
  expect(hostnames(done)).toContain('TX-DAL-DC01-SW1')
  expect(answeredTo(sw, removed)).toBeNull()
  expect(hostnames(removed)).toContain('TX-DAL-DC01-SW1')
  expect(discardLiveMonitor(removed).monitor.clusters).toEqual([])
  expect(hostnames(discardLiveMonitor(removed))).toContain('TX-DAL-DC01-SW1')
  // With the sample's own list in force the same devices go on answering, to the user of the setup's list.
  const sampleDone = discoveredWith(dcCluster())
  expect(answeredTo(sw, { ...sampleDone, monitor: { ...sampleDone.monitor, clusters: [] } }))
    .toEqual({ credentialId: 'cred-2', position: 2, cluster: null })
})
test('a cluster\'s own credential removed after the first discovery stops answering at once, and its devices stay found', () => {
  const done = discoveredWith(dcCluster())
  const sw = snapshotDevices(done.discovery.snapshot!).find((d) => d.hostname === 'TX-DAL-DC01-SW1')!
  const removed = changeCluster(done, 'data-center', { ownCredentials: [], nextCredentialSeq: 2 })
  expect(hostnames(done)).toContain('TX-DAL-DC01-SW1')
  expect(answeredTo(sw, removed)).toBeNull()
  expect(hostnames(removed)).toContain('TX-DAL-DC01-SW1')
  // Step 2 can't be saved with a cluster that has its own list and no complete credential in it
  // (clusterNoCredential): nothing to save until the cluster takes the setup's list or a new credential.
  expect(startDiscoveryProblem(removed)).toBe(clusterNoCredential('Data center'))
  expect(liveMonitorAction(removed)).toBe('none')
  expect(liveMonitorAction(changeCluster(removed, 'data-center', { credentials: 'setup' }))).toBe('save')
  expect(discardLiveMonitor(removed).monitor.clusters[0].ownCredentials).toEqual([])
})

// A cluster's Never scan skips addresses of its own ranges only, where the setup's skips them wherever they
// are. A cluster's flow and syslog scan nothing: they are answers, taken in or saved.
const dataCenter = (more: Partial<ReturnType<typeof testCluster>> = {}) =>
  testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', more)
const found = (s: NetworkAgentState) => snapshotDevices(snapshotOfStep2(s))
test('discovery skips a cluster\'s Never scan, only inside its own ranges, and the setup\'s everywhere', () => {
  const ups = (s: NetworkAgentState) => found(s).filter((d) => d.hostname.startsWith('TX-DAL-DC01-UPS')).length
  expect(found(withCluster(sample(), dataCenter()))).toHaveLength(SAMPLE_DEVICES)
  const skipped = withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.8.110\n10.64.1.0/24' }))
  expect([found(skipped).length, ups(skipped)]).toEqual([SAMPLE_DEVICES - 50, ups(sample()) - 50])
  // The setup's own list is the lab alone in the sample, so this one takes it off and the lab is found.
  expect(found(setNeverScanText(withCluster(sample(), dataCenter()), '10.10.8.61-10.10.8.110')))
    .toHaveLength(INVENTORY_DEVICES - 50)
})
test('after the first discovery, a cluster\'s Never scan taken off is scanned, and added is saved', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.8.110' }))))
  expect(liveMonitorAction(changeCluster(done, 'data-center', { neverScanText: '' }))).toBe('discover')
  expect(liveMonitorAction(changeCluster(done, 'data-center', { neverScanText: '10.10.8.0/24' }))).toBe('save')
})
test('a cluster\'s flow and syslog are changes to save, never a scan', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter())))
  expect(liveMonitorAction(changeCluster(done, 'data-center', { flow: true, flowRate: '4,000' }))).toBe('save')
  expect(liveMonitorAction(changeCluster(done, 'data-center', { flowRate: '4,000' }))).toBe('none')
})
test('while the first discovery runs, a cluster\'s flow answer is taken in and a changed Never scan starts it over', () => {
  // Pressing Start discovery again is how the answers come in (08a took takeUnscannedAnswers out with the
  // go-live start that called it).
  const started = startDiscovery(withCluster(sample(), dataCenter()))
  const running = advanceDiscovery(advanceDiscovery(started))
  expect(running.discovery.ticks).toBe(2)
  const taken = startDiscovery(changeCluster(running, 'data-center', { flow: true, flowRate: '4,000' }))
  expect(taken.discovery.snapshot?.clusters?.[0]).toMatchObject({ flow: true, flowRate: '4,000' })
  expect(taken.discovery.ticks).toBe(2) // the same discovery goes on
  const rescan = startDiscovery(changeCluster(running, 'data-center', { neverScanText: '10.10.8.0/24' }))
  expect(rescan.discovery.snapshot?.clusters?.[0]).toMatchObject({ neverScanText: '10.10.8.0/24' })
  expect(rescan.discovery.ticks).toBe(0) // a new discovery
})
test('a Never scan entry taken off a cluster is scanned by itself, named by the entry, and only inside the cluster', () => {
  // The entry reaches past the cluster's ranges, into the main list's, which scanned those addresses already.
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.9.110' }))))
  const widerEntry = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.32.110' }))))
  expect(applyLiveMonitor(changeCluster(done, 'data-center', { neverScanText: '' })).discovery.extraScan?.ranges)
    .toEqual(['10.10.8.61-10.10.9.110'])
  expect(applyLiveMonitor(changeCluster(widerEntry, 'data-center', { neverScanText: '' })).discovery.extraScan?.ranges)
    .toEqual(['10.10.8.61-10.10.23.255'])
})
test('a cluster\'s Never scan lines in another order, or a line twice, change nothing', () => {
  const lines = '10.10.8.61-10.10.8.110\n10.10.9.0/24'
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter({ neverScanText: lines }))))
  const reordered = changeCluster(done, 'data-center', { neverScanText: ' 10.10.9.0/24\n\n10.10.8.61-10.10.8.110\n10.10.9.0/24' })
  expect(liveMonitorAction(reordered)).toBe('none')
  expect(startDiscovery(reordered).discovery).toBe(reordered.discovery)
})
test('a cluster\'s Never scan takes addresses off the count, and a cluster removed gives them back to the main list', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter({ neverScanText: '10.10.8.61-10.10.8.110' }))))
  expect(discoveryView(done).ipCount).toBe(196352 - 50)
  const without = { ...done, monitor: { ...done.monitor, clusters: [] } }
  expect(liveMonitorAction(without)).toBe('discover')
  const scanning = applyLiveMonitor(without)
  expect(foundDevices(scanning)).toHaveLength(SAMPLE_DEVICES - 50)
  const ended = Array.from({ length: EXTRA_SCAN_TICKS }).reduce<NetworkAgentState>(advanceExtraScan, scanning)
  expect(foundDevices(ended)).toHaveLength(SAMPLE_DEVICES)
})
test('a cluster\'s flow and syslog answers, saved, move nothing found and scan nothing', () => {
  const done = skipDiscovery(startDiscovery(withCluster(sample(), dataCenter())))
  const saved = applyLiveMonitor(changeCluster(done, 'data-center', { flow: true, flowRate: '4,000', syslog: true, syslogRate: '900' }))
  expect(saved.discovery.extraScan).toBeNull()
  expect(saved.discovery.snapshot?.clusters?.[0]).toMatchObject({ flow: true, flowRate: '4,000', syslog: true, syslogRate: '900' })
  expect(foundDevices(saved)).toHaveLength(SAMPLE_DEVICES)
  expect(liveMonitorAction(saved)).toBe('none')
})

// An SNMPv3 credential kept in a secret manager: the snapshot keeps its place and what it matches, never
// the secret's content (New Relic holds none), and the fingerprint tells where it is kept.
const kept = (s: NetworkAgentState, secretName = 'snmp/acme-retail-v3'): NetworkAgentState =>
  ({ ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[0], { id: 'cred-2', version: 'v3', secretName }] } })
const withManager = (s: NetworkAgentState, secretManager: Partial<NetworkAgentState['monitor']['secretManager']>) =>
  ({ ...s, monitor: { ...s.monitor, secretManager: { ...s.monitor.secretManager, ...secretManager } } })

test('a snapshot keeps a credential in a secret manager as the sample\'s user, so its devices go on answering', () => {
  const snapshot = snapshotOfStep2(kept(sample()))
  expect(snapshot.credentialIds).toEqual(['cred-1', 'cred-2'])
  expect(snapshot.credentialMatches).toEqual({ 'cred-1': 'acme-community', 'cred-2': 'nr-poller' })
  expect(snapshotDevices(snapshot)).toHaveLength(SAMPLE_DEVICES)
  expect(snapshotOfStep2(kept(sample(), ' ')).credentialMatches).toEqual({ 'cred-1': 'acme-community' })
})

test('step 2\'s fingerprint changes when a credential moves into a secret manager, is renamed or the manager changes', () => {
  const fingerprint = (s: NetworkAgentState) => snapshotOfStep2(s).credentialsFingerprint
  const [before, inAws] = [sample(), kept(sample())]
  expect(fingerprint(inAws)).not.toBe(fingerprint(before))
  expect(fingerprint(kept(sample(), 'snmp/acme-retail-v4'))).not.toBe(fingerprint(inAws))
  // Only the manager's own fields count while a credential is kept there: its kind, then the one name it reads.
  const inAzure = withManager(inAws, { kind: 'azure', vaultName: 'acme-netops' })
  expect(fingerprint(inAzure)).not.toBe(fingerprint(inAws))
  expect(fingerprint(withManager(inAzure, { vaultName: 'acme-other' }))).not.toBe(fingerprint(inAzure))
  expect(fingerprint(withManager(inAzure, { projectId: 'acme-net-prod' }))).toBe(fingerprint(inAzure))
  expect(fingerprint(withManager(inAws, { kind: 'gcp', projectId: 'acme-net-prod' }))).not.toBe(fingerprint(inAws))
})

test('step 2\'s fingerprint reads the vault\'s name and the project\'s ID trimmed, as the commands do', () => {
  const fingerprint = (s: NetworkAgentState) => snapshotOfStep2(s).credentialsFingerprint
  const inAzure = withManager(kept(sample()), { kind: 'azure', vaultName: 'acme-netops' })
  expect(fingerprint(withManager(inAzure, { vaultName: ' acme-netops  ' }))).toBe(fingerprint(inAzure))
  expect(fingerprint(withManager(inAzure, { vaultName: 'acme-other ' }))).not.toBe(fingerprint(inAzure))
  const inGcp = withManager(kept(sample()), { kind: 'gcp', projectId: 'acme-net-prod' })
  expect(fingerprint(withManager(inGcp, { projectId: '\tacme-net-prod ' }))).toBe(fingerprint(inGcp))
  expect(fingerprint(withManager(inGcp, { projectId: 'acme-net-test' }))).not.toBe(fingerprint(inGcp))
})

test('step 2\'s fingerprint reads a secret\'s name trimmed, so a space typed at its end changes nothing', () => {
  const fingerprint = (s: NetworkAgentState) => snapshotOfStep2(s).credentialsFingerprint
  const inAws = kept(sample())
  expect(fingerprint(kept(sample(), 'snmp/acme-retail-v3 '))).toBe(fingerprint(inAws))
  expect(fingerprint(kept(sample(), '  snmp/acme-retail-v3'))).toBe(fingerprint(inAws))
  expect(fingerprint(kept(sample(), 'snmp/acme-retail-v3b'))).not.toBe(fingerprint(inAws))
})

test('step 2\'s fingerprint ignores the manager while nothing is kept there, as a save from before it has it', () => {
  const fingerprint = (s: NetworkAgentState) => snapshotOfStep2(s).credentialsFingerprint
  const before = sample()
  expect(fingerprint(withManager(before, { kind: 'azure', vaultName: 'acme-netops' }))).toBe(fingerprint(before))
  // A secret with no name yet is not complete, so it doesn't bring the manager in either.
  expect(fingerprint(withManager(kept(before, ''), { kind: 'gcp', projectId: 'acme-net-prod' })))
    .toBe(fingerprint(withManager(kept(before, ''), { kind: 'aws' })))
  expect(fingerprint(before)).toMatch(/^[0-9a-f]{1,8}$/)
})

test('a secret kept in a cluster\'s own list brings the manager into the fingerprint too', () => {
  const fingerprint = (s: NetworkAgentState) => snapshotOfStep2(s).credentialsFingerprint
  const secret: SnmpCredential = { id: 'data-center-cred-1', version: 'v3', secretName: 'snmp/dc' }
  const dc = (more: Partial<ReturnType<typeof testCluster>>) =>
    withCluster(sample(), testCluster('data-center', 'Data center', '10.10.0.0/20', more))
  const inOwn = dc({ credentials: 'own', ownCredentials: [secret], nextCredentialSeq: 2 })
  expect(snapshotOfStep2(inOwn).credentialMatches).toMatchObject({ 'data-center:data-center-cred-1': 'nr-poller' })
  expect(fingerprint(withManager(inOwn, { kind: 'gcp', projectId: 'acme-net-prod' }))).not.toBe(fingerprint(inOwn))
})

// Step 2's traps answer is kept in the snapshot, and once the first discovery is done it is a step 2
// answer like flow and syslog: in force when saved, and put back by Discard. The answer is in force as
// typed until then. The discovery here is done and shared, as no test changes a state in place.
const trapsDone = skipDiscovery(startDiscovery(sample()))
const withoutTraps = (s: NetworkAgentState): NetworkAgentState => {
  const { traps: _traps, ...snapshot } = snapshotOf(s)
  return { ...s, discovery: { ...s.discovery, snapshot } }
}
test('the snapshot keeps step 2\'s traps answer', () => {
  expect(snapshotOfStep2(sample()).traps).toBe(false)
  expect(snapshotOfStep2(setTraps(sample(), true)).traps).toBe(true)
})
test('before the first discovery is done the traps answer in force is step 2\'s, and after it the saved one', () => {
  const running = setTraps(started(), true)
  expect([trapsAnswerInForce(running), savedMonitor(running)]).toEqual([true, null])
  const draft = setTraps(trapsDone, true)
  expect([trapsAnswerInForce(draft), savedMonitor(draft)?.traps, draft.monitor.traps]).toEqual([false, false, true])
  expect(trapsAnswerInForce(applyLiveMonitor(draft))).toBe(true)
})
test('a traps answer changed after the first discovery is one change to save, and scans and finds nothing', () => {
  const draft = setTraps(trapsDone, true)
  expect(liveMonitorAction(draft)).toBe('save')
  const saved = applyLiveMonitor(draft)
  expect(snapshotOf(saved).traps).toBe(true)
  expect([saved.discovery.extraScan, saved.discovery.status]).toEqual([null, 'done'])
  expect(foundDevices(saved)).toHaveLength(foundDevices(trapsDone).length)
  expect(liveMonitorAction(saved)).toBe('none')
  expect(liveMonitorAction(setTraps(saved, false))).toBe('save')
})
test('Discard puts a traps answer back to the saved one, beside the other answers', () => {
  const draft = setFlow(setTraps(trapsDone, true), !trapsDone.monitor.flow)
  const discarded = discardLiveMonitor(draft)
  expect([discarded.monitor.traps, discarded.monitor.flow]).toEqual([false, trapsDone.monitor.flow])
  expect(discardLiveMonitor(setTraps(trapsDone, false))).toBe(trapsDone)
})
test('a snapshot saved before the traps answer was kept compares as unchanged, and step 2\'s answer is the one in force', () => {
  const older = withoutTraps(setTraps(trapsDone, true))
  expect([liveMonitorAction(older), trapsAnswerInForce(older)]).toEqual(['none', true])
  expect(applyLiveMonitor(older)).toBe(older)
  expect(snapshotOf(applyLiveMonitor(setFlow(older, !older.monitor.flow))).traps).toBe(true)
})
test('Start discovery pressed again while it runs takes a new traps answer and goes on as it was', () => {
  const running = tick(started(), 5)
  const again = startDiscovery(setTraps(running, true))
  expect([again.discovery.status, again.discovery.ticks, snapshotOf(again).traps]).toEqual(['running', 5, true])
})
