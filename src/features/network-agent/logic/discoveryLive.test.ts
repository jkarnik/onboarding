import { beforeEach, expect, test } from 'vitest'
import {
  NETWORK_AGENT_KEY, getState, initialState, resetNetworkAgent, updateState,
} from '../data/networkAgentStore'
import { SAMPLE_CREDENTIALS, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import {
  EXTRA_SCAN_TICKS, advanceDiscovery, advanceExtraScan, applyLiveMonitor, discoveryView, expectedVolumes,
  extraScanView, foundDevices, listenersInForce, liveMonitorAction, savedMonitor, skipDiscovery,
  snapshotOfStep2, snapshotTicks, startDiscovery,
} from './discovery'
import { addExclusionRule, removeExclusionRule, rulePreviews } from './exclusions'
import { STARTING_TICKS, collectorStatuses, startMonitoring } from './golive'
import { connectAgentNow, setInstallRegion } from './install'
import { placement } from './machines'
import {
  addCredential, fillSampleMonitor, moveCredential, removeCredential, replaceCredential,
  setExtraFlowListener, setFlow, setFlowRate, setNeverScanText, setSyslog, setSyslogRate,
  setTargetsText,
} from './monitor'
import { collectorPlan } from './plan'
import { startSetup } from './setup'
import { advance } from './simulation'
import { monitoredDevices } from './summary'
import { idsOf, joined, liveOver, running, savedAs, settle } from './testStates'

// Step 2 edited once the first discovery is done, whether monitoring has started or not (see "Live
// editing of step 2" in discovery.ts): what the edit is (nothing to save, a change to save, or a range to
// discover), what saving it does, and the scan of the added ranges. The tests that need a plan use the
// sample on three machines, every collector running. The ones about a range that holds devices use a demo
// that scans only some of the sample's ranges, because no device sits in 10.20.0.0/16 and 10.200.0.0/16.

beforeEach(() => localStorage.clear())

// The sample, live on three machines, every collector running.
const live = (): NetworkAgentState => running()

// Step 2 with a line added to the ranges.
const withRange = (s: NetworkAgentState, line: string): NetworkAgentState =>
  setTargetsText(s, `${s.monitor.targetsText}\n${line}`)

// The state after `n` ticks of the scan of added ranges alone.
function scanTicks(s: NetworkAgentState, n: number): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = advanceExtraScan(next)
  return next
}

test('adding a range scans only it: the devices found stay as they are, and no collector restarts', () => {
  const before = live()
  const edited = withRange(before, '10.20.0.0/16')
  expect(liveMonitorAction(edited)).toBe('discover')

  const applied = applyLiveMonitor(edited)
  // The discovery stays done, over the new snapshot. It does not start again, and it has made every
  // tick that snapshot needs (four /16 ranges take 80), so it loads back as it is.
  expect(applied.discovery).toMatchObject({
    status: 'done',
    ticks: 80,
    snapshot: { targetsText: `${SAMPLE_TARGETS_TEXT}\n10.20.0.0/16` },
    extraScan: { ranges: ['10.20.0.0/16'], ticks: 0 },
  })
  expect(extraScanView(applied)).toEqual({ ranges: ['10.20.0.0/16'], running: true, found: 0 })

  const found = idsOf(foundDevices(before))
  expect(found).toHaveLength(10214)
  let s = applied
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(extraScanView(s)?.running).toBe(true)
    expect(idsOf(foundDevices(s))).toEqual(found)
    expect(s.golive.collectors).toEqual(before.golive.collectors)
    s = advance(s)
  }

  // Six ticks, and then it has found nothing: no device sits in that range.
  expect(EXTRA_SCAN_TICKS).toBe(6)
  expect(extraScanView(s)).toEqual({ ranges: ['10.20.0.0/16'], running: false, found: 0 })
  expect(idsOf(foundDevices(s))).toEqual(found)
  // Nothing was stopped or started again: the plan is the same and every collector is running.
  expect(collectorPlan(s)).toEqual(collectorPlan(before))
  expect(s.golive.collectors).toEqual(before.golive.collectors)
  expect(new Set(Object.values(collectorStatuses(s)))).toEqual(new Set(['running']))
  // And the demo settles: a tick of a scan that is over changes nothing.
  expect(advance(s)).toBe(s)
})

test('the devices inside an added range are found when its scan ends, and not before', () => {
  // Scans the 10.10 range only (3,024 devices: the HQ and the data centers' 2,920, and the HQ's printers,
  // cameras and lab). The 10.64 range holds the other 7,190, the stores' 6,950 and their 240 cameras.
  const before = liveOver('10.10.0.0/16\n10.200.0.0/16')
  expect(foundDevices(before)).toHaveLength(3024)
  const first = idsOf(foundDevices(before))

  const edited = withRange(before, '10.64.0.0/16')
  expect(liveMonitorAction(edited)).toBe('discover')
  let s = applyLiveMonitor(edited)
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(idsOf(foundDevices(s))).toEqual(first)
    expect(extraScanView(s)).toEqual({ ranges: ['10.64.0.0/16'], running: true, found: 0 })
    s = advanceExtraScan(s)
  }

  expect(foundDevices(s)).toHaveLength(10214)
  // The HQ and the data centers keep their place at the front. The HQ's printers, cameras and lab are
  // last in the inventory, so they are found after the stores, and not in front of them.
  expect(idsOf(foundDevices(s)).slice(0, 2920)).toEqual(first.slice(0, 2920))
  expect(extraScanView(s)).toEqual({ ranges: ['10.64.0.0/16'], running: false, found: 7190 })
})

test('removing a range is saved at once: its devices stop being monitored and the plan re-sizes', () => {
  const before = live()
  expect(collectorPlan(before).collectors).toHaveLength(12)
  const edited = setTargetsText(before, '10.10.0.0/16\n10.200.0.0/16') // 10.64.0.0/16 is gone
  expect(liveMonitorAction(edited)).toBe('save')

  const after = applyLiveMonitor(edited)
  expect(after.discovery).toMatchObject({
    status: 'done',
    ticks: 40, // two /16 ranges take 40
    snapshot: { targetsText: '10.10.0.0/16\n10.200.0.0/16' },
    extraScan: null,
  })
  expect(extraScanView(after)).toBeNull()
  // No tick between: its 7,190 devices are gone from what is found, and the plan is for the 2,920 that
  // are monitored of the 3,024 found: the HQ's printers, cameras and lab are excluded.
  expect(foundDevices(after)).toHaveLength(3024)
  expect(foundDevices(after).some(({ ip }) => ip.startsWith('10.64.'))).toBe(false)
  expect(collectorPlan(after).devices).toBe(2920)
  expect(collectorPlan(after).collectors).toHaveLength(4)
})

test('a new never-scan entry is saved at once: the devices it covers stop being monitored', () => {
  const before = live()
  const edited = setNeverScanText(before, '10.64.60.0/24')
  expect(liveMonitorAction(edited)).toBe('save')

  const after = applyLiveMonitor(edited)
  expect(after.discovery.snapshot).toEqual({ ...before.discovery.snapshot, neverScanText: '10.64.60.0/24' })
  expect(after.discovery.extraScan).toBeNull()
  expect(foundDevices(after).length).toBeLessThan(foundDevices(before).length)
  expect(foundDevices(before).some(({ ip }) => ip.startsWith('10.64.60.'))).toBe(true)
  expect(foundDevices(after).some(({ ip }) => ip.startsWith('10.64.60.'))).toBe(false)
})

test.each([
  ['flow', setFlow],
  ['syslog', setSyslog],
] as const)('turning %s off is saved at once, and nothing is scanned', (kind, set) => {
  const before = live()
  const edited = set(before, false)
  expect(liveMonitorAction(edited)).toBe('save')

  const after = applyLiveMonitor(edited)
  expect(after.discovery.snapshot).toEqual({ ...before.discovery.snapshot, [kind]: false })
  expect(after.discovery.extraScan).toBeNull()
  // Only the discovery slice of the state changed, and the same devices are found.
  expect({ ...after, discovery: edited.discovery }).toEqual(edited)
  expect(foundDevices(after)).toEqual(foundDevices(before))

  // Turning it back on is a change to save too, and it is not a scan either.
  const back = set(after, true)
  expect(liveMonitorAction(back)).toBe('save')
  expect(applyLiveMonitor(back).discovery).toEqual(before.discovery)
})

test('with nothing changed there is nothing to save', () => {
  const before = live()

  expect(liveMonitorAction(before)).toBe('none')
  expect(applyLiveMonitor(before)).toBe(before)
})

test('blank lines and spaces round a line are not a change', () => {
  const before = live()
  const retyped = setTargetsText(before, '10.10.0.0/16\n\n  10.64.0.0/16  \n10.200.0.0/16\n\n')

  expect(liveMonitorAction(retyped)).toBe('none')
  expect(applyLiveMonitor(retyped)).toBe(retyped)
})

// Step 2 holds a set of lines, not a sequence: the same entries in another order, or one typed twice, are
// what is in force already, so there is nothing to save (and no version for the history to make).
test('the same ranges in another order, or a range typed twice, are not a change', () => {
  const before = live()
  const reordered = setTargetsText(before, '10.200.0.0/16\n10.10.0.0/16\n10.64.0.0/16')
  const twice = setTargetsText(before, `${SAMPLE_TARGETS_TEXT}\n  10.64.0.0/16`)

  for (const edited of [reordered, twice]) {
    expect(liveMonitorAction(edited)).toBe('none')
    expect(applyLiveMonitor(edited)).toBe(edited)
  }
  // A range that is not among them still is one.
  expect(liveMonitorAction(setTargetsText(before, '10.200.0.0/16\n10.10.0.0/16'))).toBe('save')
})

test('the same never-scan entries in another order, or one typed twice, are not a change', () => {
  const before = liveOver(SAMPLE_TARGETS_TEXT, '10.64.60.0/24\n10.10.5.0/24')
  const reordered = setNeverScanText(before, '10.10.5.0/24\n10.64.60.0/24')
  const twice = setNeverScanText(before, '10.64.60.0/24\n10.10.5.0/24\n10.64.60.0/24')

  for (const edited of [reordered, twice]) {
    expect(liveMonitorAction(edited)).toBe('none')
    expect(applyLiveMonitor(edited)).toBe(edited)
  }
  // An entry more is a change: it takes more away.
  expect(liveMonitorAction(setNeverScanText(before, `${before.monitor.neverScanText}\n10.20.0.0/24`)))
    .toBe('save')
})

test('a credential that is not finished is not a change', () => {
  const before = live()
  const blank = addCredential(before, 'v2c') // no community string yet, so it is not tried

  expect(liveMonitorAction(blank)).toBe('none')
  expect(applyLiveMonitor(blank)).toBe(blank)
})

// The same rules hold in setup once the first discovery is done, before monitoring has started: step 2's
// button applies the edit and never starts that discovery again, so steps 4 to 6 keep what it found.

// The sample in setup with the agent installed and its first discovery done over these ranges.
function discoveredOver(targetsText = SAMPLE_TARGETS_TEXT): NetworkAgentState {
  const ready = fillSampleMonitor(connectAgentNow(setInstallRegion(startSetup(initialState()), 'US')))
  return skipDiscovery(startDiscovery(setTargetsText(ready, targetsText)))
}

// 10.10.24.0/24 holds the first 255 devices of the inventory, and no device of 10.64.0.0/16.
const NEW_BLOCK = '10.10.24.0/24'

test('after discovery an added range is discovered on its own', () => {
  const before = discoveredOver('10.64.0.0/16')
  expect(before.status).toBe('setup')
  const found = foundDevices(before).length
  const edited = withRange(before, NEW_BLOCK)
  expect(liveMonitorAction(edited)).toBe('discover')

  const applied = applyLiveMonitor(edited)
  // The first discovery stays done, over the new snapshot and with every tick it needs, and only the new
  // range is scanned.
  expect(applied.status).toBe('setup')
  expect(applied.discovery).toMatchObject({
    status: 'done',
    snapshot: { targetsText: `10.64.0.0/16\n${NEW_BLOCK}` },
    extraScan: { ranges: [NEW_BLOCK], ticks: 0 },
  })
  const { snapshot } = applied.discovery
  expect(snapshot !== null && applied.discovery.ticks === snapshotTicks(snapshot)).toBe(true)
  expect(liveMonitorAction(applied)).toBe('none')
  // What was found stays found while the scan runs, and the new range's devices join on its last tick.
  const almost = scanTicks(applied, EXTRA_SCAN_TICKS - 1)
  expect(foundDevices(almost)).toHaveLength(found)
  expect(extraScanView(almost)).toEqual({ ranges: [NEW_BLOCK], running: true, found: 0 })
  const ended = advanceExtraScan(almost)
  expect(extraScanView(ended)).toEqual({ ranges: [NEW_BLOCK], running: false, found: 255 })
  expect(foundDevices(ended)).toHaveLength(found + 255)
  expect(advanceExtraScan(ended)).toBe(ended)
})

test("a removed range's devices drop out once applied", () => {
  const before = discoveredOver()
  expect([foundDevices(before).length, monitoredDevices(before)]).toEqual([10214, 9870])
  const edited = setTargetsText(before, '10.10.0.0/16\n10.200.0.0/16')
  expect(liveMonitorAction(edited)).toBe('save')
  // Until it is applied, nothing outside step 2 follows the edit.
  expect(foundDevices(edited)).toHaveLength(10214)

  const applied = applyLiveMonitor(edited)
  // The 7,190 devices of 10.64.0.0/16 are no longer found (240 of them cameras a rule excludes), and
  // nothing is scanned.
  expect([foundDevices(applied).length, monitoredDevices(applied)]).toEqual([3024, 2920])
  expect(foundDevices(applied).some(({ ip }) => ip.startsWith('10.64.'))).toBe(false)
  expect(applied.discovery).toMatchObject({ status: 'done', extraScan: null })
  expect(liveMonitorAction(applied)).toBe('none')
})

// The exclusion rules are not among the answers step 2 applies: a rule added or taken away applies at
// once, in step 2 as in step 4, and leaves nothing for the button to do.
test('a changed rule needs no apply: the count it excludes follows at once', () => {
  const before = discoveredOver()
  const ruled = addExclusionRule(before, 'range', '10.64.60.0/24')
  expect(liveMonitorAction(ruled)).toBe('none')
  expect(ruled.discovery).toBe(before.discovery)
  const added = rulePreviews(ruled).find(({ rule }) => rule.value === '10.64.60.0/24')
  expect(added?.removes).toBeGreaterThan(0)
  expect(monitoredDevices(ruled)).toBe(9870 - (added?.removes ?? 0))
  // Taking a sample rule away gives its 38 printers back at once too.
  const unruled = removeExclusionRule(before, 'rule-1')
  expect(liveMonitorAction(unruled)).toBe('none')
  expect(monitoredDevices(unruled)).toBe(9870 + 38)
})

test('a volume or flow answer is a save, not a discovery', () => {
  const before = discoveredOver()
  const edits: Array<(s: NetworkAgentState) => NetworkAgentState> = [
    (s) => setFlowRate(s, '15,000'),
    (s) => setSyslogRate(s, '4,500'),
    (s) => setFlow(s, false),
    (s) => setSyslog(s, false),
  ]
  for (const edit of edits) {
    const edited = edit(before)
    expect(liveMonitorAction(edited)).toBe('save')
    const applied = applyLiveMonitor(edited)
    // Only the snapshot takes the answer: the discovery is as it was, and nothing is scanned.
    expect(applied.discovery).toEqual({ ...before.discovery, snapshot: snapshotOfStep2(edited) })
    expect(liveMonitorAction(applied)).toBe('none')
  }
  // Until it is applied the saved answers are in force, so the plan is sized as before.
  const faster = setFlowRate(before, '15,000')
  expect(expectedVolumes(faster)).toEqual({ flow: 12000, syslog: 3000 })
  expect(expectedVolumes(applyLiveMonitor(faster))).toEqual({ flow: 15000, syslog: 3000 })
  expect(listenersInForce(setSyslog(before, false))).toMatchObject({ syslog: true })
  expect(listenersInForce(applyLiveMonitor(setSyslog(before, false)))).toMatchObject({ syslog: false })
})

test('before the first discovery is done, Start discovery still restarts it on a changed scan', () => {
  const ready = fillSampleMonitor(connectAgentNow(setInstallRegion(startSetup(initialState()), 'US')))
  let running = startDiscovery(ready)
  for (let i = 0; i < 10; i++) running = advanceDiscovery(running)
  expect(running.discovery).toMatchObject({ status: 'running', ticks: 10 })
  const edited = withRange(running, '10.20.0.0/16')

  // While it runs there is nothing to apply or drop, and step 2's own answers are the ones in force.
  expect(liveMonitorAction(edited)).toBe('none')
  expect(applyLiveMonitor(edited)).toBe(edited)
  expect(savedMonitor(edited)).toBeNull()
  expect(listenersInForce(setSyslog(running, false))).toMatchObject({ syslog: false })
  // Pressing Start discovery begins it again over the new ranges, and nothing is found until it runs.
  const again = startDiscovery(edited)
  expect(again.discovery).toMatchObject({ status: 'running', ticks: 0, extraScan: null })
  expect(again.discovery.snapshot?.targetsText).toBe(`${SAMPLE_TARGETS_TEXT}\n10.20.0.0/16`)
  expect(foundDevices(again)).toHaveLength(0)
  // A change that scans nothing new keeps it where it was, with the new answer.
  const flowOff = startDiscovery(setFlow(running, false))
  expect(flowOff.discovery).toMatchObject({ status: 'running', ticks: 10, snapshot: { flow: false } })
})

// Step 2 has to pass what it passes before the first discovery (startDiscoveryProblem), so a change
// that does not is not offered, whatever else was changed, and applying it does nothing.
test.each([
  ['a line that is not an address', `${SAMPLE_TARGETS_TEXT}\nbanana`, ''],
  ['no range at all', '', ''],
  ['every range on the never-scan list', SAMPLE_TARGETS_TEXT, SAMPLE_TARGETS_TEXT],
])('step 2 with %s cannot be saved', (_name, targetsText, neverScanText) => {
  const before = live()
  const broken = setNeverScanText(setTargetsText(before, targetsText), neverScanText)

  expect(liveMonitorAction(broken)).toBe('none')
  expect(applyLiveMonitor(broken)).toBe(broken)
})

test('an address inside a range that is already scanned brings nothing new to discover', () => {
  const before = live()
  const edited = withRange(before, '10.10.5.5')
  expect(liveMonitorAction(edited)).toBe('save') // the list changed, but no address is new

  const after = applyLiveMonitor(edited)
  expect(after.discovery.extraScan).toBeNull()
  expect(idsOf(foundDevices(after))).toEqual(idsOf(foundDevices(before)))
})

test('widening a range scans only what it gains, and nothing that was found is held back', () => {
  // The 10.64 range is first scanned as a /20, which holds some of its devices, then made the whole /16.
  const before = liveOver('10.10.0.0/16\n10.64.0.0/20\n10.200.0.0/16')
  const known = idsOf(foundDevices(before))
  expect(known.length).toBeGreaterThan(3024)
  expect(known.length).toBeLessThan(10214)
  const edited = setTargetsText(before, '10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16')
  expect(liveMonitorAction(edited)).toBe('discover')

  const gained = '10.64.16.0-10.64.255.255'
  let s = applyLiveMonitor(edited)
  expect(s.discovery.extraScan).toEqual({ ranges: [gained], ticks: 0 })
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(idsOf(foundDevices(s))).toEqual(known) // nothing that was found is held back
    s = advanceExtraScan(s)
  }
  // The gained devices are held back until the end, so the line read, and then they join.
  expect(foundDevices(s)).toHaveLength(10214)
  expect(extraScanView(s)).toEqual({ ranges: [gained], running: false, found: 10214 - known.length })
})

test('a range taken out and put back is discovered again, and its devices return when that ends', () => {
  const removed = applyLiveMonitor(setTargetsText(live(), '10.10.0.0/16\n10.200.0.0/16'))
  expect(foundDevices(removed)).toHaveLength(3024)
  const putBack = setTargetsText(removed, SAMPLE_TARGETS_TEXT)
  expect(liveMonitorAction(putBack)).toBe('discover')

  const applied = applyLiveMonitor(putBack)
  expect(foundDevices(applied)).toHaveLength(3024)
  expect(extraScanView(applied)).toEqual({ ranges: ['10.64.0.0/16'], running: true, found: 0 })
  const done = scanTicks(applied, EXTRA_SCAN_TICKS)
  expect(foundDevices(done)).toHaveLength(10214)
  expect(extraScanView(done)).toEqual({ ranges: ['10.64.0.0/16'], running: false, found: 7190 })
})

test('a range added while a scan runs is scanned with the first, both from the start', () => {
  const first = scanTicks(applyLiveMonitor(withRange(live(), '10.20.0.0/16')), 3)
  expect(first.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 3 })

  const second = applyLiveMonitor(withRange(first, '10.30.0.0/16'))
  expect(second.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16', '10.30.0.0/16'], ticks: 0 })
  expect(extraScanView(second)).toMatchObject({ running: true, found: 0 })
})

test('a change saved during a scan leaves it running, and one saved after it ended clears its result', () => {
  const scanning = scanTicks(applyLiveMonitor(withRange(live(), '10.20.0.0/16')), 2)
  const flowOff = applyLiveMonitor(setFlow(scanning, false))
  expect(flowOff.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 2 })

  const finished = scanTicks(flowOff, EXTRA_SCAN_TICKS)
  expect(extraScanView(finished)).toMatchObject({ running: false })
  const syslogOff = applyLiveMonitor(setSyslog(finished, false))
  expect(syslogOff.discovery.extraScan).toBeNull()
  expect(extraScanView(syslogOff)).toBeNull()
})

test('the credentials that are tried, and their order, are part of what is saved', () => {
  const before = live()
  const ids = before.discovery.snapshot?.credentialIds ?? []
  expect(ids).toEqual(['cred-1', 'cred-2'])

  const lastOnly = removeCredential(before, 'cred-1')
  expect(liveMonitorAction(lastOnly)).toBe('save')
  expect(applyLiveMonitor(lastOnly).discovery.snapshot?.credentialIds).toEqual(['cred-2'])
  const swapped = moveCredential(before, 'cred-2', -1)
  expect(liveMonitorAction(swapped)).toBe('save')
  expect(applyLiveMonitor(swapped).discovery.snapshot?.credentialIds).toEqual(['cred-2', 'cred-1'])
  const added = addCredential(before, 'v2c')
  const third = replaceCredential(added, { id: 'cred-3', version: 'v2c', community: 'x' })
  expect(liveMonitorAction(third)).toBe('save')
  expect(applyLiveMonitor(third).discovery.snapshot?.credentialIds).toEqual([
    'cred-1', 'cred-2', 'cred-3',
  ])
})

test('the scan of added ranges counts 6 ticks and then stops, and with no scan nothing ticks', () => {
  const none = live()
  expect(advanceExtraScan(none)).toBe(none)

  const started = applyLiveMonitor(withRange(none, '10.20.0.0/16'))
  const five = scanTicks(started, EXTRA_SCAN_TICKS - 1)
  expect(five.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 5 })
  expect(extraScanView(five)?.running).toBe(true)

  const six = advanceExtraScan(five)
  expect(six.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 6 })
  expect(extraScanView(six)?.running).toBe(false)
  expect(advanceExtraScan(six)).toBe(six) // the result stays, for the summary to tell
  // A tick builds a new state and leaves the one it was given alone.
  expect(started.discovery.extraScan?.ticks).toBe(0)
})

test('a model met only in an added range starts its profile on the tick that ends the scan', () => {
  // The 10.64 range holds the only devices of the Northlink and RUCKUS models.
  const before = settle(liveOver('10.10.0.0/16\n10.200.0.0/16'))
  expect(before.drafts['northlink-lte-200'].stage).toBe('waiting')
  expect(before.drafts['ruckus-icx-8200-48pf'].stage).toBe('waiting')

  let s = applyLiveMonitor(withRange(before, '10.64.0.0/16'))
  for (let tick = 1; tick < EXTRA_SCAN_TICKS; tick++) {
    s = advance(s)
    expect(s.drafts['northlink-lte-200'].stage).toBe('waiting')
  }
  s = advance(s) // the sixth tick finds the devices, and the drafts come after it in the same tick
  expect(extraScanView(s)?.running).toBe(false)
  expect(s.drafts['northlink-lte-200'].stage).toBe('walk')
  expect(s.drafts['ruckus-icx-8200-48pf'].stage).toBe('walk')
})

test('collectors that poll only devices found before keep running when an added range joins', () => {
  // Three machines and the 10.10 range: four collectors, all running.
  const before = settle(joined(liveOver('10.10.0.0/16\n10.200.0.0/16'), 3))
  const keys = Object.keys(before.golive.collectors)
  expect(keys).toHaveLength(4)
  expect(new Set(Object.values(collectorStatuses(before)))).toEqual(new Set(['running']))

  let s = applyLiveMonitor(withRange(before, '10.64.0.0/16'))
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) s = advance(s)

  // Three of the four poll what they polled, on the machines they ran on: they were never stopped.
  const kept = keys.filter((key) => key in s.golive.collectors)
  expect(kept).toHaveLength(3)
  expect(kept.every((key) => s.golive.collectors[key] === STARTING_TICKS)).toBe(true)
  // The fourth takes in a block of the new range, so it is another collector, and eight more start.
  expect(Object.keys(s.golive.collectors)).toHaveLength(12)
  expect(Object.values(collectorStatuses(s)).filter((status) => status === 'starting')).toHaveLength(9)
  // Everything comes up, and the demo settles.
  expect(new Set(Object.values(collectorStatuses(settle(s))))).toEqual(new Set(['running']))
})

// A reload: what the store saved is read again, as the store does when the page opens. Resetting
// first drops the copy the store keeps in memory, so the next read is a real load of the string.
function reloaded(s: NetworkAgentState): NetworkAgentState {
  updateState(() => s)
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

// A saved live edit leaves the discovery done with every tick its new snapshot needs, which is what
// loading a done discovery makes of it, so a reload gives the same state back. The extra flow listener
// turned on is not among the edits: a load keeps it off, so it could not come back as it was.
test.each<[string, (s: NetworkAgentState) => NetworkAgentState]>([
  ['a range added', (s) => withRange(s, '10.20.0.0/16')],
  ['a range taken out', (s) => setTargetsText(s, '10.10.0.0/16\n10.200.0.0/16')],
  ['an entry put on the never-scan list', (s) => setNeverScanText(s, '10.64.60.0/24')],
  ['flow turned off', (s) => setFlow(s, false)],
  [
    'a credential changed in place',
    (s) => replaceCredential(s, { id: 'cred-1', version: 'v2c', community: 'changed' }),
  ],
])('%s: the saved edit has made every tick and loads back as it is', (_name, edit) => {
  const applied = applyLiveMonitor(edit(live()))
  const { snapshot } = applied.discovery
  if (snapshot === null) throw new Error('the discovery lost its snapshot')

  expect(applied.discovery.status).toBe('done')
  expect(applied.discovery.ticks).toBe(snapshotTicks(snapshot))
  expect(reloaded(applied)).toEqual(applied)
})

// Before go live the scan is saved with the discovery as it is once live, so a reload half way through
// finds it where it was, and the app's tick takes it on to its end.
test('a scan of new ranges before go live carries on after a reload', () => {
  const applied = applyLiveMonitor(withRange(discoveredOver('10.64.0.0/16'), NEW_BLOCK))
  const midway = scanTicks(applied, 3)
  const loaded = reloaded(midway)

  expect(loaded.status).toBe('setup')
  expect(loaded.discovery.extraScan).toEqual({ ranges: [NEW_BLOCK], ticks: 3 })
  expect(loaded).toEqual(midway)
  expect(advance(loaded).discovery.extraScan).toEqual({ ranges: [NEW_BLOCK], ticks: 4 })
  let next = loaded
  for (let i = 3; i < EXTRA_SCAN_TICKS; i++) next = advance(next)
  expect(extraScanView(next)).toEqual({ ranges: [NEW_BLOCK], running: false, found: 255 })
})

test('a credential edited in place is a change to save, and so is putting it back', () => {
  const before = live()
  const edited = replaceCredential(before, { id: 'cred-1', version: 'v2c', community: 'a-new-community' })
  expect(liveMonitorAction(edited)).toBe('save')

  const after = applyLiveMonitor(edited)
  const { snapshot } = after.discovery
  expect(snapshot?.credentialIds).toEqual(['cred-1', 'cred-2']) // the same credentials, in the same order
  expect(snapshot?.credentialsFingerprint).not.toBe(before.discovery.snapshot?.credentialsFingerprint)
  expect(after.discovery.extraScan).toBeNull() // there is nothing to scan
  expect(liveMonitorAction(after)).toBe('none')

  const back = replaceCredential(after, SAMPLE_CREDENTIALS[0])
  expect(liveMonitorAction(back)).toBe('save')
  expect(applyLiveMonitor(back).discovery.snapshot).toEqual(before.discovery.snapshot)
})

test('an SNMPv3 passphrase edited in place is a change to save too', () => {
  const v3 = SAMPLE_CREDENTIALS[1]
  if (v3.version !== 'v3') throw new Error('the second sample credential is SNMPv3')
  const edited = replaceCredential(live(), { ...v3, privPassphrase: 'a-different-passphrase' })

  expect(liveMonitorAction(edited)).toBe('save')
})

test('a credential built again with the same contents is not a change', () => {
  const first = SAMPLE_CREDENTIALS[0]
  if (first.version !== 'v2c') throw new Error('the first sample credential is v2c')
  // The same community string with its keys in another order: replaceCredential takes it as new.
  const rebuilt = replaceCredential(live(), { community: first.community, version: 'v2c', id: first.id })

  expect(liveMonitorAction(rebuilt)).toBe('none')
})

test('the extra flow listener is a change to save, and turning flow off turns it off too', () => {
  const before = live()
  const on = setExtraFlowListener(before, true)
  expect(liveMonitorAction(on)).toBe('save')

  const after = applyLiveMonitor(on)
  expect(after.discovery.snapshot).toMatchObject({ flow: true, extraFlowListener: true })
  expect(after.discovery.extraScan).toBeNull()
  expect(liveMonitorAction(setExtraFlowListener(after, false))).toBe('save')
  const flowOff = applyLiveMonitor(setFlow(after, false))
  expect(flowOff.discovery.snapshot).toMatchObject({ flow: false, extraFlowListener: false })
})

test('a snapshot made before these were kept compares as unchanged in credentials and the listener', () => {
  const before = live()
  const kept = before.discovery.snapshot
  if (kept === null) throw new Error('a live demo has a snapshot')
  const old = {
    targetsText: kept.targetsText,
    neverScanText: kept.neverScanText,
    credentialIds: kept.credentialIds,
    flow: kept.flow,
    syslog: kept.syslog,
  }
  const oldSave = { ...before, discovery: { ...before.discovery, snapshot: old } }
  expect(liveMonitorAction(oldSave)).toBe('none')

  // Whatever the old snapshot cannot tell apart is not offered as a change, and what it can still is.
  const edited = replaceCredential(oldSave, { id: 'cred-1', version: 'v2c', community: 'changed' })
  expect(liveMonitorAction(setExtraFlowListener(edited, true))).toBe('none')
  expect(liveMonitorAction(setFlow(edited, false))).toBe('save')
  // The save that follows another change writes the whole of step 2, so later edits count.
  const saved = applyLiveMonitor(setFlow(edited, false))
  expect(saved.discovery.snapshot?.credentialsFingerprint).toEqual(expect.any(String))
  expect(liveMonitorAction(replaceCredential(saved, SAMPLE_CREDENTIALS[0]))).toBe('save')
})

test('in setup, pressing Start discovery again takes in a credential or listener edit', () => {
  const ready = fillSampleMonitor(connectAgentNow(setInstallRegion(startSetup(initialState()), 'US')))
  const discovered = skipDiscovery(startDiscovery(ready))
  const edited = setExtraFlowListener(
    replaceCredential(discovered, { id: 'cred-1', version: 'v2c', community: 'fixed-a-typo' }),
    true,
  )
  const again = startDiscovery(edited)

  expect(again.discovery.status).toBe('done') // the discovery is not started again
  expect(again.discovery.ticks).toBe(discovered.discovery.ticks)
  expect(again.discovery.snapshot).toMatchObject({ extraFlowListener: true })
  expect(again.discovery.snapshot?.credentialsFingerprint).not.toBe(
    discovered.discovery.snapshot?.credentialsFingerprint,
  )
  expect(startDiscovery(again)).toBe(again) // and pressed again with nothing new it changes nothing
  // So monitoring starts from step 2 as it is, and the live step 2 has nothing to save.
  const started = startMonitoring(again)
  expect(started.status).toBe('live')
  expect(liveMonitorAction(started)).toBe('none')
})

// The expected volumes are step 2's answers like flow and syslog: a changed one is saved at once, it
// scans nothing, and the plan is sized by the saved one.
test('a changed volume is a change to save once live, and nothing is scanned', () => {
  const before = live()
  const edited = setFlowRate(before, '20,000')
  expect(liveMonitorAction(edited)).toBe('save')

  const after = applyLiveMonitor(edited)
  expect(after.discovery.snapshot).toEqual({ ...before.discovery.snapshot, flowRate: '20,000' })
  expect(after.discovery.extraScan).toBeNull()
  // Only the discovery slice of the state changed, and the same devices are found.
  expect({ ...after, discovery: edited.discovery }).toEqual(edited)
  expect(foundDevices(after)).toEqual(foundDevices(before))
  expect(liveMonitorAction(after)).toBe('none')

  // Syslog is the same, and putting a volume back is a change to save too.
  const syslog = applyLiveMonitor(setSyslogRate(before, '4,500'))
  expect(syslog.discovery.snapshot).toEqual({ ...before.discovery.snapshot, syslogRate: '4,500' })
  const back = setFlowRate(after, '12,000')
  expect(liveMonitorAction(back)).toBe('save')
  expect(applyLiveMonitor(back).discovery).toEqual(before.discovery)
})

test('the same number typed another way is no change, and nor is a volume left under a No', () => {
  const before = live()
  expect(liveMonitorAction(setFlowRate(before, '12000'))).toBe('none')
  expect(liveMonitorAction(setSyslogRate(before, ' 3,000 '))).toBe('none')
  // Text that is not a number can't be saved, so there is nothing to save.
  const broken = setFlowRate(before, '12.5')
  expect(liveMonitorAction(broken)).toBe('none')
  expect(applyLiveMonitor(broken)).toBe(broken)

  // Flow saved as No: the number left in its box matters to nothing until the answer is Yes again.
  const flowOff = applyLiveMonitor(setFlow(before, false))
  expect(liveMonitorAction(setFlowRate(flowOff, '20,000'))).toBe('none')
  expect(liveMonitorAction(setFlow(setFlowRate(flowOff, '20,000'), true))).toBe('save')
  // Syslog saved as No is the same.
  const syslogOff = applyLiveMonitor(setSyslog(before, false))
  expect(liveMonitorAction(setSyslogRate(syslogOff, '4,500'))).toBe('none')
  expect(liveMonitorAction(setSyslog(setSyslogRate(syslogOff, '4,500'), true))).toBe('save')
})

test('a snapshot made before the volumes were kept compares as unchanged in them', () => {
  const before = live()
  const kept = before.discovery.snapshot
  if (kept === null) throw new Error('a live demo has a snapshot')
  const { flowRate: _flow, syslogRate: _syslog, ...old } = kept
  const oldSave = { ...before, discovery: { ...before.discovery, snapshot: old } }
  expect(liveMonitorAction(oldSave)).toBe('none')

  // It can't tell what the volumes were, so another one is not offered as a change, and the plan is
  // sized by step 2's own.
  const edited = setFlowRate(oldSave, '20,000')
  expect(liveMonitorAction(edited)).toBe('none')
  expect(expectedVolumes(edited)).toEqual({ flow: 20000, syslog: 3000 })
  // What it can tell apart still is a change, and that save writes the volumes along with it.
  const saved = applyLiveMonitor(setSyslog(edited, false))
  expect(saved.discovery.snapshot).toMatchObject({ syslog: false, flowRate: '20,000', syslogRate: '3,000' })
  expect(liveMonitorAction(setFlowRate(saved, '25,000'))).toBe('save')
})

test("expectedVolumes is step 2's before go live and the saved one after", () => {
  const ready = fillSampleMonitor(startSetup(initialState()))
  expect(expectedVolumes(ready)).toEqual({ flow: 12000, syslog: 3000 })
  // Nothing is saved yet, so a volume counts as soon as it is typed.
  expect(expectedVolumes(setFlowRate(ready, '20,000'))).toEqual({ flow: 20000, syslog: 3000 })
  // A kind that is off has no volume, and neither has a Yes with no number to read yet.
  expect(expectedVolumes(setFlow(ready, false))).toEqual({ flow: null, syslog: 3000 })
  expect(expectedVolumes(setSyslog(ready, false))).toEqual({ flow: 12000, syslog: null })
  expect(expectedVolumes(setSyslogRate(setFlowRate(ready, ''), '3.5'))).toEqual({ flow: null, syslog: null })

  // Once live the saved volumes count, and an edit waits for its save.
  const before = live()
  expect(expectedVolumes(before)).toEqual({ flow: 12000, syslog: 3000 })
  const edited = setSyslogRate(setFlowRate(before, '20,000'), '4,500')
  expect(expectedVolumes(edited)).toEqual({ flow: 12000, syslog: 3000 })
  expect(expectedVolumes(applyLiveMonitor(edited))).toEqual({ flow: 20000, syslog: 4500 })

  // A saved No has no volume, though the number stays in the box for when the answer is Yes again.
  const flowOff = applyLiveMonitor(setFlow(before, false))
  expect(flowOff.monitor.flowRate).toBe('12,000')
  expect(expectedVolumes(flowOff)).toEqual({ flow: null, syslog: 3000 })
})

test('savedAs carries the volumes into the snapshot and the baseline, as it does flow and syslog', () => {
  const saved = savedAs(liveOver(), { flowRate: '20,000', syslogRate: '4,500' })
  const { snapshot } = saved.discovery
  expect(snapshot).toMatchObject({ flowRate: '20,000', syslogRate: '4,500' })
  expect(saved.golive.baseline).toBe(snapshot)
  expect(expectedVolumes(saved)).toEqual({ flow: 20000, syslog: 4500 })
  // Saved as if step 2 had said so before monitoring started, so there is no edit left to save.
  expect(liveMonitorAction(saved)).toBe('none')
  // Volumes left out of the change stay what the demo had.
  expect(savedAs(liveOver(), { flow: false }).discovery.snapshot).toMatchObject({
    flowRate: '12,000', syslogRate: '3,000',
  })
})

test('savedAs saves a demo that has not started too, and leaves its baseline as it was', () => {
  const ready = fillSampleMonitor(connectAgentNow(setInstallRegion(startSetup(initialState()), 'US')))
  const done = skipDiscovery(startDiscovery(ready))
  const saved = savedAs(done, { flowRate: '20,000' })
  expect(saved.golive.baseline).toBeNull()
  expect(saved.discovery.snapshot).toMatchObject({ flowRate: '20,000', syslogRate: '3,000' })
  expect(expectedVolumes(saved)).toEqual({ flow: 20000, syslog: 3000 })
  expect(liveMonitorAction(saved)).toBe('none')
  // A Yes with no number is saved as well, which step 2's button refuses: it hands the state back.
  expect(expectedVolumes(savedAs(done, { flowRate: '' }))).toEqual({ flow: null, syslog: 3000 })
  const unreadable = setFlowRate(done, '')
  expect(applyLiveMonitor(unreadable)).toBe(unreadable)
})

test('in setup, pressing Start discovery again takes in a volume edit, and so does Start monitoring', () => {
  const ready = fillSampleMonitor(connectAgentNow(setInstallRegion(startSetup(initialState()), 'US')))
  const discovered = skipDiscovery(startDiscovery(ready))
  const edited = setSyslogRate(setFlowRate(discovered, '20,000'), '4,500')

  const again = startDiscovery(edited)
  expect(again.discovery.status).toBe('done') // the discovery is not started again
  expect(again.discovery.ticks).toBe(discovered.discovery.ticks)
  expect(again.discovery.snapshot).toMatchObject({ flowRate: '20,000', syslogRate: '4,500' })
  expect(startDiscovery(again)).toBe(again)
  // Monitoring starts from step 2 as it is, and the live step 2 has nothing to save.
  const started = startMonitoring(again)
  expect(liveMonitorAction(started)).toBe('none')
  expect(expectedVolumes(started)).toEqual({ flow: 20000, syslog: 4500 })

  // Start monitoring takes the edit in by itself too, as it does a listener answer.
  const direct = startMonitoring(edited)
  expect(direct.discovery.snapshot).toMatchObject({ flowRate: '20,000', syslogRate: '4,500' })
  expect(liveMonitorAction(direct)).toBe('none')
})

test('the Discover screen counts what is found, so it leaves out the devices of a scan under way', () => {
  const before = liveOver('10.10.0.0/16\n10.200.0.0/16') // 3,024 devices; the PDU model is met here
  let s = applyLiveMonitor(withRange(before, '10.64.0.0/16')) // 7,190 more, with two more new models
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    const view = discoveryView(s)
    expect(view.found).toBe(foundDevices(s).length)
    expect(view.found).toBe(3024)
    expect(view.snmpReachable).toBe(3024)
    expect(view.identified + view.unrecognized).toBe(3024)
    expect(view.unrecognized).toBe(40)
    expect(view.summary).toContain('Discovery finished: 3,024 devices found. 1 device model')
    s = advanceExtraScan(s)
  }

  const view = discoveryView(s)
  expect(view.found).toBe(10214)
  expect(view.found).toBe(foundDevices(s).length)
  expect(view.unrecognized).toBe(118) // 40 PDUs, 30 LTE routers and 48 switches have no profile
  expect(view.summary).toContain('Discovery finished: 10,214 devices found. 3 device models')
})

// The ranges the Discover screen calls out as separate networks, as typed, in the order it lists them.
const calledOut = (s: NetworkAgentState): string[] =>
  discoveryView(s).separateNetworks.map(({ text }) => text)

// A scan of added ranges has found and concluded nothing until it ends, so until then the screen's counts and
// callouts are the first discovery's: that one covered two /16 ranges, 131,072 addresses, and nothing
// answers in 10.200.0.0/16, which the screen calls out.
test.each([
  ['an empty range', '10.11.0.0/16', ['10.200.0.0/16', '10.11.0.0/16']],
  ['a range with devices', '10.64.0.0/16', ['10.200.0.0/16']],
])('the Discover screen holds back %s until its scan has ended', (_, range, ended) => {
  const before = liveOver('10.10.0.0/16\n10.200.0.0/16')
  expect(discoveryView(before)).toMatchObject({ ipCount: 131072, ipsScanned: 131072 })
  expect(calledOut(before)).toEqual(['10.200.0.0/16'])

  let s = applyLiveMonitor(withRange(before, range))
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(discoveryView(s)).toMatchObject({ ipCount: 131072, ipsScanned: 131072 })
    expect(calledOut(s)).toEqual(['10.200.0.0/16'])
    s = advanceExtraScan(s)
  }

  // On the tick that ends it the range's 65,536 addresses are scanned, and an empty one is called out.
  expect(discoveryView(s)).toMatchObject({ ipCount: 196608, ipsScanned: 196608 })
  expect(calledOut(s)).toEqual(ended)
})

test('a range widened to cover more is called out only once the scan of what it gained has ended', () => {
  // 10.200.0.0/16, which nothing answers in, becomes the /15: the scan is of 10.201.0.0/16, and the /15 is
  // only half scanned until it ends, so it is not said not to answer yet.
  const before = liveOver('10.10.0.0/16\n10.200.0.0/16')
  let s = applyLiveMonitor(setTargetsText(before, '10.10.0.0/16\n10.200.0.0/15'))
  expect(s.discovery.extraScan).toEqual({ ranges: ['10.201.0.0-10.201.255.255'], ticks: 0 })
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(discoveryView(s)).toMatchObject({ ipCount: 131072, ipsScanned: 131072 })
    expect(calledOut(s)).toEqual([])
    s = advanceExtraScan(s)
  }

  expect(discoveryView(s)).toMatchObject({ ipCount: 196608, ipsScanned: 196608 })
  expect(calledOut(s)).toEqual(['10.200.0.0/15'])
})

test('a range partly taken out while it is scanned holds back only the addresses still scanned', () => {
  // The sample's three /16 ranges are 196,608 addresses. 10.20.0.0/16 is added, and its lower half is
  // taken out while it is scanned: the scan's 32,768 addresses left are held back, and the rest are
  // the first discovery's.
  const scanning = scanTicks(applyLiveMonitor(withRange(live(), '10.20.0.0/16')), 2)
  const saved = applyLiveMonitor(setNeverScanText(scanning, '10.20.0.0/17'))
  expect(saved.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 2 })
  expect(discoveryView(saved)).toMatchObject({ ipCount: 196608, ipsScanned: 196608 })

  const ended = scanTicks(saved, EXTRA_SCAN_TICKS - 2)
  expect(discoveryView(ended)).toMatchObject({ ipCount: 229376, ipsScanned: 229376 })
})

test('a change saved during a scan drops the scan ranges that it no longer scans', () => {
  const both = withRange(withRange(live(), '10.20.0.0/16'), '10.30.0.0/16')
  const scanning = scanTicks(applyLiveMonitor(both), 2)
  expect(scanning.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16', '10.30.0.0/16'], ticks: 2 })

  // One range is taken out, and syslog turned off in the same save: the other goes on from where it was.
  const oneGone = setTargetsText(scanning, `${SAMPLE_TARGETS_TEXT}\n10.30.0.0/16`)
  const saved = applyLiveMonitor(setSyslog(oneGone, false))
  expect(saved.discovery.extraScan).toEqual({ ranges: ['10.30.0.0/16'], ticks: 2 })
  expect(extraScanView(saved)).toEqual({ ranges: ['10.30.0.0/16'], running: true, found: 0 })

  // The last is taken out, so there is nothing left to scan, and no result to tell.
  const noneLeft = applyLiveMonitor(setTargetsText(saved, SAMPLE_TARGETS_TEXT))
  expect(noneLeft.discovery.extraScan).toBeNull()
  expect(extraScanView(noneLeft)).toBeNull()
})

test('a range added in the save that takes out the range being scanned replaces it', () => {
  const scanning = scanTicks(applyLiveMonitor(withRange(live(), '10.20.0.0/16')), 4)
  const swapped = setTargetsText(scanning, `${SAMPLE_TARGETS_TEXT}\n10.30.0.0/16`)
  expect(liveMonitorAction(swapped)).toBe('discover')

  expect(applyLiveMonitor(swapped).discovery.extraScan).toEqual({ ranges: ['10.30.0.0/16'], ticks: 0 })
})

test('taking out the range being scanned drops the scan, and its devices are not found at all', () => {
  const before = liveOver('10.10.0.0/16\n10.200.0.0/16')
  const scanning = scanTicks(applyLiveMonitor(withRange(before, '10.64.0.0/16')), 2)
  expect(foundDevices(scanning)).toHaveLength(3024) // held back while the scan runs

  const gone = applyLiveMonitor(setTargetsText(scanning, '10.10.0.0/16\n10.200.0.0/16'))
  expect(gone.discovery.extraScan).toBeNull()
  expect(foundDevices(gone)).toHaveLength(3024)
  expect(discoveryView(gone).found).toBe(3024)
})

test('an entry taken off the never-scan list is discovered, and its devices join at the end', () => {
  // 10.64.60.0/24 is never scanned, so its devices are not found.
  const before = liveOver(SAMPLE_TARGETS_TEXT, '10.64.60.0/24')
  const known = idsOf(foundDevices(before))
  expect(known.length).toBeLessThan(10214)
  const edited = setNeverScanText(before, '')
  expect(liveMonitorAction(edited)).toBe('discover')

  let s = applyLiveMonitor(edited)
  expect(s.discovery.snapshot?.neverScanText).toBe('')
  expect(s.discovery.extraScan).toEqual({ ranges: ['10.64.60.0/24'], ticks: 0 })
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(idsOf(foundDevices(s))).toEqual(known) // until the scan ends, their devices are not found
    expect(extraScanView(s)).toEqual({ ranges: ['10.64.60.0/24'], running: true, found: 0 })
    s = advanceExtraScan(s)
  }
  expect(foundDevices(s)).toHaveLength(10214)
  expect(extraScanView(s)).toEqual({
    ranges: ['10.64.60.0/24'], running: false, found: 10214 - known.length,
  })
})

test('making the never-scan list shorter discovers only the addresses it gives back', () => {
  const before = liveOver(SAMPLE_TARGETS_TEXT, '10.64.60.0/24')
  const edited = setNeverScanText(before, '10.64.60.0/25') // the upper half is scanned again
  expect(liveMonitorAction(edited)).toBe('discover')

  const applied = applyLiveMonitor(edited)
  expect(applied.discovery.extraScan).toEqual({ ranges: ['10.64.60.128-10.64.60.255'], ticks: 0 })
  expect(idsOf(foundDevices(applied))).toEqual(idsOf(foundDevices(before)))
  const done = scanTicks(applied, EXTRA_SCAN_TICKS)
  expect(foundDevices(done).length).toBeGreaterThan(foundDevices(before).length)
})

test('a never-scan list that stays or only grows adds nothing to scan', () => {
  const before = liveOver(SAMPLE_TARGETS_TEXT, '10.64.60.0/24')
  // A reordered or retyped list that holds the same entries is not a change at all.
  expect(liveMonitorAction(setNeverScanText(before, '\n  10.64.60.0/24  \n'))).toBe('none')
  // A second entry only takes more away.
  expect(liveMonitorAction(setNeverScanText(before, '10.64.60.0/24\n10.10.5.0/24'))).toBe('save')
  // An entry outside every range is taken off, and nothing was ever excluded by it.
  const outside = liveOver(SAMPLE_TARGETS_TEXT, '172.16.0.0/16')
  expect(liveMonitorAction(setNeverScanText(outside, ''))).toBe('save')
})

// Where the collectors run across a live edit of step 2 (machines.ts, shareOut). The edit may change
// how many collectors each machine is meant to take, but a collector whose ranges it leaves alone is
// not restarted: it stays on its machine, under its key, and its ticks go on.

// The ranges in a collector key (collectorKeys.ts) without its machine: `10.10.0.0/21@nyc-netagent-01`
// gives `10.10.0.0/21`.
const rangesOf = (key: string): string => key.slice(0, key.indexOf('@'))

// The keys that `before` saved whose ranges the plan of `after` still has: the collectors the edit
// left alone.
function keysKept(before: NetworkAgentState, after: NetworkAgentState): string[] {
  const planned = new Set(
    collectorPlan(after).collectors.map(({ ranges }) => ranges.map(({ cidr }) => cidr).join(',')),
  )
  return Object.keys(before.golive.collectors).filter((key) => planned.has(rangesOf(key)))
}

// Ticks the edited state until nothing changes. On every state on the way the kept keys are still
// saved with all their ticks: no collector moved to another machine or started again.
function settleKeeping(before: NetworkAgentState, edited: NetworkAgentState): NetworkAgentState {
  const kept = keysKept(before, settle(edited))
  let now = edited
  for (let tick = 0; tick < 500; tick++) {
    for (const key of kept) expect(now.golive.collectors[key], key).toBe(STARTING_TICKS)
    const next = advance(now)
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}

// How many collectors each machine that has joined runs, in the order the machines joined.
const shape = (s: NetworkAgentState): number[] =>
  placement(s).machines.filter(({ joined: has }) => has).map(({ collectorIds }) => collectorIds.length)

// The keys a state has saved, in a fixed order.
const keysOf = (s: NetworkAgentState): string[] => Object.keys(s.golive.collectors).sort()

test.each([
  ['flow', setFlow],
  ['syslog', setSyslog],
] as const)('turning %s off, and on again, restarts no collector', (_kind, set) => {
  const before = live()
  expect(shape(before)).toEqual([3, 5, 4])

  // With a listener off the first machine has room for a fourth. It does not take Collector 4 from the
  // second machine, which runs it: all twelve stay where they are.
  const off = settleKeeping(before, applyLiveMonitor(set(before, false)))
  expect(keysKept(before, off)).toHaveLength(12)
  expect(keysOf(off)).toEqual(keysOf(before))
  expect(shape(off)).toEqual([3, 5, 4])

  // And with it back on, nothing moves either.
  const on = settleKeeping(off, applyLiveMonitor(set(off, true)))
  expect(keysOf(on)).toEqual(keysOf(before))
  expect(shape(on)).toEqual([3, 5, 4])
})

test('taking a range out moves no collector whose ranges are unchanged', () => {
  const before = live()
  const edited = applyLiveMonitor(setTargetsText(before, '10.10.0.0/16\n10.200.0.0/16'))

  // Twelve collectors become four. Three of the old ones poll the same ranges and stay on the first
  // machine, which holds them; the fourth took in a block of the range that is gone, so it is another
  // collector, and it takes the second machine, which is the earliest that is below its share.
  const after = settleKeeping(before, edited)
  expect(keysKept(before, after)).toEqual([
    '10.10.0.0/21@nyc-netagent-01', '10.10.8.0/21@nyc-netagent-01', '10.10.16.0/21@nyc-netagent-01',
  ])
  expect(keysOf(after)).toEqual([
    '10.10.0.0/21@nyc-netagent-01', '10.10.16.0/21@nyc-netagent-01',
    '10.10.24.0/22@nyc-netagent-02', '10.10.8.0/21@nyc-netagent-01',
  ])
})

test('adding a range that holds devices restarts only the collectors whose ranges change', () => {
  // Three machines and the 10.10 range: four collectors, all running.
  const before = settle(joined(liveOver('10.10.0.0/16\n10.200.0.0/16'), 3))
  expect(keysOf(before)).toHaveLength(4)

  // The scan ends on the sixth tick and the plan grows to twelve. Three collectors poll the ranges
  // they polled and keep their machines; the fourth takes in a block of the new range, so it is
  // another collector, and the nine others start.
  const after = settleKeeping(before, applyLiveMonitor(withRange(before, '10.64.0.0/16')))
  expect(keysKept(before, after)).toHaveLength(3)
  expect(keysOf(after)).toHaveLength(12)
  expect(shape(after)).toEqual([3, 5, 4])
})

test('after a live edit is applied, the next tick shares the collectors the same way', () => {
  // The edits that shift how many collectors each machine takes, on one, two and three machines (the
  // plan needs three, so with fewer some collectors wait), the sample's twelve and the 10.10 range's four.
  const ranges = [SAMPLE_TARGETS_TEXT, '10.10.0.0/16\n10.200.0.0/16']
  for (const targets of ranges) {
    for (const machines of [1, 2, 3, 4]) {
      const base = settle(joined(liveOver(targets), machines))
      for (const edit of [
        (s: NetworkAgentState) => setFlow(s, false),
        (s: NetworkAgentState) => setSyslog(s, false),
        (s: NetworkAgentState) => setExtraFlowListener(s, true),
        (s: NetworkAgentState) => setTargetsText(s, '10.10.0.0/16\n10.200.0.0/16'),
      ]) {
        const edited = applyLiveMonitor(edit(base))
        // The tick saves the keys of the placement, and then the placement is the same one, as it is
        // when the collectors have come up.
        const one = advance(edited)
        expect(placement(one).machineOf).toEqual(placement(edited).machineOf)
        expect(placement(one).machines).toEqual(placement(edited).machines)
        expect(placement(settle(one)).machines).toEqual(placement(edited).machines)
      }
    }
  }
})
