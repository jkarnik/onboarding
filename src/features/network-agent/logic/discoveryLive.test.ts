import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import {
  EXTRA_SCAN_TICKS, advanceExtraScan, applyLiveMonitor, extraScanView, foundDevices, liveMonitorAction,
  skipDiscovery, startDiscovery,
} from './discovery'
import { STARTING_TICKS, collectorStatuses } from './golive'
import {
  addCredential, fillSampleMonitor, moveCredential, removeCredential, replaceCredential, setFlow,
  setNeverScanText, setSyslog, setTargetsText,
} from './monitor'
import { collectorPlan } from './plan'
import { startSetup } from './setup'
import { advance } from './simulation'
import { idsOf, joined, liveOver, running, settle } from './testStates'

// Step 2 edited after monitoring has started (see "Live editing of step 2" in discovery.ts): what the
// edit is (nothing to save, a change to save, or a range to discover), what saving it does, and the
// scan of the added ranges. The tests that need a plan use the sample on three machines, every
// collector running. The ones about a range that holds devices use a demo that scans only some of the
// sample's ranges, because no device sits in 10.20.0.0/16 and 10.200.0.0/16.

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
  // The discovery stays done, over the new snapshot. It does not start again.
  expect(applied.discovery).toMatchObject({
    status: 'done',
    ticks: 60,
    snapshot: { targetsText: `${SAMPLE_TARGETS_TEXT}\n10.20.0.0/16` },
    extraScan: { ranges: ['10.20.0.0/16'], ticks: 0 },
  })
  expect(extraScanView(applied)).toEqual({ ranges: ['10.20.0.0/16'], running: true, found: 0 })

  const found = idsOf(foundDevices(before))
  expect(found).toHaveLength(9870)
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
  // Scans the 10.10 range only (2,920 devices). The 10.64 range holds the other 6,950.
  const before = liveOver('10.10.0.0/16\n10.200.0.0/16')
  expect(foundDevices(before)).toHaveLength(2920)
  const first = idsOf(foundDevices(before))

  const edited = withRange(before, '10.64.0.0/16')
  expect(liveMonitorAction(edited)).toBe('discover')
  let s = applyLiveMonitor(edited)
  for (let tick = 0; tick < EXTRA_SCAN_TICKS; tick++) {
    expect(idsOf(foundDevices(s))).toEqual(first)
    expect(extraScanView(s)).toEqual({ ranges: ['10.64.0.0/16'], running: true, found: 0 })
    s = advanceExtraScan(s)
  }

  expect(foundDevices(s)).toHaveLength(9870)
  expect(idsOf(foundDevices(s)).slice(0, 2920)).toEqual(first)
  expect(extraScanView(s)).toEqual({ ranges: ['10.64.0.0/16'], running: false, found: 6950 })
})

test('removing a range is saved at once: its devices stop being monitored and the plan re-sizes', () => {
  const before = live()
  expect(collectorPlan(before).collectors).toHaveLength(12)
  const edited = setTargetsText(before, '10.10.0.0/16\n10.200.0.0/16') // 10.64.0.0/16 is gone
  expect(liveMonitorAction(edited)).toBe('save')

  const after = applyLiveMonitor(edited)
  expect(after.discovery).toMatchObject({
    status: 'done',
    ticks: 60,
    snapshot: { targetsText: '10.10.0.0/16\n10.200.0.0/16' },
    extraScan: null,
  })
  expect(extraScanView(after)).toBeNull()
  // No tick between: its 6,950 devices are gone from what is found, and the plan is for the 2,920.
  expect(foundDevices(after)).toHaveLength(2920)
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
  // Nothing but the snapshot's answer changed: the same devices, the same plan, the same collectors.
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

test('a credential that is not finished is not a change', () => {
  const before = live()
  const blank = addCredential(before, 'v2c') // no community string yet, so it is not tried

  expect(liveMonitorAction(blank)).toBe('none')
  expect(applyLiveMonitor(blank)).toBe(blank)
})

test('before monitoring starts nothing is live, and startDiscovery works as it always did', () => {
  const ready = fillSampleMonitor(startSetup(initialState()))
  const discovered = skipDiscovery(startDiscovery(ready))
  expect(discovered.status).toBe('setup')
  expect(foundDevices(discovered)).toHaveLength(9870)
  const edited = withRange(discovered, '10.20.0.0/16')

  expect(liveMonitorAction(edited)).toBe('none')
  expect(applyLiveMonitor(edited)).toBe(edited)
  // Pressing Start discovery again begins a whole new discovery, and nothing is found until it runs.
  const again = startDiscovery(edited)
  expect(again.discovery).toMatchObject({ status: 'running', ticks: 0, extraScan: null })
  expect(again.discovery.snapshot?.targetsText).toBe(`${SAMPLE_TARGETS_TEXT}\n10.20.0.0/16`)
  expect(foundDevices(again)).toHaveLength(0)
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

test('widening a range scans only the addresses it gains, and nothing that was found leaves', () => {
  const before = live()
  // The 10.10.0.0/16 line becomes 10.10.0.0/15, which also holds 10.11.0.0/16.
  const edited = setTargetsText(before, '10.10.0.0/15\n10.64.0.0/16\n10.200.0.0/16')
  expect(liveMonitorAction(edited)).toBe('discover')

  const applied = applyLiveMonitor(edited)
  expect(applied.discovery.extraScan).toEqual({ ranges: ['10.11.0.0-10.11.255.255'], ticks: 0 })
  expect(idsOf(foundDevices(applied))).toEqual(idsOf(foundDevices(before)))
  expect(extraScanView(scanTicks(applied, EXTRA_SCAN_TICKS))).toEqual({
    ranges: ['10.11.0.0-10.11.255.255'], running: false, found: 0,
  })
})

test('a range taken out and put back is discovered again, and its devices return when that ends', () => {
  const removed = applyLiveMonitor(setTargetsText(live(), '10.10.0.0/16\n10.200.0.0/16'))
  expect(foundDevices(removed)).toHaveLength(2920)
  const putBack = setTargetsText(removed, SAMPLE_TARGETS_TEXT)
  expect(liveMonitorAction(putBack)).toBe('discover')

  const applied = applyLiveMonitor(putBack)
  expect(foundDevices(applied)).toHaveLength(2920)
  expect(extraScanView(applied)).toEqual({ ranges: ['10.64.0.0/16'], running: true, found: 0 })
  const done = scanTicks(applied, EXTRA_SCAN_TICKS)
  expect(foundDevices(done)).toHaveLength(9870)
  expect(extraScanView(done)).toEqual({ ranges: ['10.64.0.0/16'], running: false, found: 6950 })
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
