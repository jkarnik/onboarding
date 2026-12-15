import { expect, test } from 'vitest'
import { initialAccount, initialState } from '../data/initialState'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor, skipDiscovery, snapshotOfStep2, startDiscovery } from './discovery'
import { setNeverScanText, setTargetsText } from './monitor'
import { rangeOverlaps } from './ownership'
import { completeStep, SETUP_STEPS, startSetup, stepIndex } from './setup'
import {
  accountOf, filledSample, liveOver, sampleReady, testCluster, withCluster, withoutRules,
} from './testStates'

const LAB = 'Acme Retail – Lab'

// Production as the presenter's sample leaves it: live over the three /16 ranges, with the lab's
// 10.10.30.0/24 on its Never scan list, so it finds 10,150 of the 10,214 devices and monitors 9,870.
const production = (): NetworkAgentState => liveOver()

// The lab: live over 10.10.30.0/24 with no rule, so it monitors the 64 devices Production never scans.
const lab = (): NetworkAgentState => ({
  ...withoutRules(liveOver('10.10.30.0/24')), id: 'setup-2', name: LAB,
})

// A setup that has typed its ranges in step 2 and nothing more: no discovery, so no device found.
const typed = (id: string, name: string, ranges: string): NetworkAgentState => ({
  ...setTargetsText(startSetup(initialState()), ranges), id, name,
})

// A setup that has not gone live: the sample filled in, its discovery run to the end over these ranges,
// and the steps before `step` finished, so it stands at step 3 (Discover) or step 4 (Exclude devices).
// The sample's Never scan (the lab) is taken off, as the Lab's own fill has none, so the ranges are scanned.
const beforeGoLive = (ranges: string, step: 'discover' | 'exclude'): NetworkAgentState => {
  const filled = setNeverScanText(setTargetsText(filledSample(startSetup(initialState())), ranges), '')
  return SETUP_STEPS.slice(0, stepIndex(step)).reduce(
    (acc, { key }) => completeStep(acc, key), skipDiscovery(startDiscovery(filled)),
  )
}

test('overlapping ranges, both ways', () => {
  const a = accountOf(production(), lab())

  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps Acme Retail – Lab",
  ])
  expect(rangeOverlaps(a, 'setup-2')).toEqual([
    "10.10.30.0/24 overlaps Acme Retail – Production",
  ])
})

test('ranges overlap when they share an address, whatever their kind', () => {
  const overlaps = (mine: string, theirs: string): string[] => {
    const a = accountOf(typed('setup-1', 'A', mine), typed('setup-2', 'B', theirs))
    return rangeOverlaps(a, 'setup-1')
  }

  // Next to each other is not overlapping, but one address in common is.
  expect(overlaps('10.10.0.0/24', '10.10.1.0/24')).toEqual([])
  expect(overlaps('10.10.0.0/24', '10.10.0.255')).toEqual([
    "10.10.0.0/24 overlaps B",
  ])
  expect(overlaps('10.10.1.1-10.10.1.200', '10.10.1.50')).toEqual([
    "10.10.1.1-10.10.1.200 overlaps B",
  ])
  expect(overlaps('10.10.1.1 – 10.10.1.20', '10.10.1.20-10.10.2.0')).toEqual([
    "10.10.1.1 – 10.10.1.20 overlaps B",
  ])
  expect(overlaps('10.64.0.0/16', '10.10.0.0/16')).toEqual([])
})

test('every overlap is listed once, my ranges first, then the other setups in order', () => {
  const a = accountOf(
    typed('setup-1', 'A', '10.10.0.0/16\nnot a range\n10.10.0.0/16\n10.20.0.0/16'),
    typed('setup-2', 'B', '10.20.5.0/24\n10.10.30.0/24\n10.10.31.0/24'),
    typed('setup-3', 'C', '10.20.0.0/24'),
  )

  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps B",
    "10.20.0.0/16 overlaps B",
    "10.20.0.0/16 overlaps C",
  ])
})

test('a line that is not a range overlaps nothing', () => {
  const a = accountOf(typed('setup-1', 'A', '10.10.0.0/16'), typed('setup-2', 'B', 'x'))

  expect(rangeOverlaps(a, 'setup-1')).toEqual([])
  expect(rangeOverlaps(a, 'setup-2')).toEqual([])
})

// A live setup whose step 2 holds an edit of its ranges that is not applied yet: another setup
// reads the ranges in force (the ones the discovery's snapshot keeps), so the edit counts once it
// is applied and not before.
test("another setup's edit of its ranges counts once it is applied, not before", () => {
  // The lab is live over 10.10.30.0/24, and its step 2 now says 10.99.0.0/24.
  const edited = setTargetsText(lab(), '10.99.0.0/24')
  const a = accountOf(production(), edited)

  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps Acme Retail – Lab",
  ])

  // Applied, the lab no longer covers 10.10.30.0/24: no flag.
  const applied = accountOf(production(), applyLiveMonitor(edited))
  expect(rangeOverlaps(applied, 'setup-1')).toEqual([])
})

test("a range another setup typed and has not applied is not flagged yet", () => {
  // The lab is live over 10.99.0.0/24, and its step 2 now says 10.10.30.0/24.
  const saved = { ...withoutRules(liveOver('10.99.0.0/24')), id: 'setup-2', name: LAB }
  const edited = setTargetsText(saved, '10.10.30.0/24')
  const a = accountOf(production(), edited)

  expect(rangeOverlaps(a, 'setup-1')).toEqual([])

  // Applied, the range is in force.
  const applied = accountOf(production(), applyLiveMonitor(edited))
  expect(rangeOverlaps(applied, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps Acme Retail – Lab",
  ])
})

test("a setup's own flag follows what is typed in its ranges box", () => {
  // Production is live and its step 2 holds an edit that is not applied: the box says 10.99.0.0/24
  // and 10.10.30.0/24, and no longer the three /16 ranges that are in force.
  const a = accountOf(setTargetsText(production(), '10.99.0.0/24\n10.10.30.0/24'), lab())

  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.30.0/24 overlaps Acme Retail – Lab",
  ])
  // The lab reads Production's ranges in force, and not the edit.
  expect(rangeOverlaps(a, 'setup-2')).toEqual([
    "10.10.30.0/24 overlaps Acme Retail – Production",
  ])
})

// Going back to step 2 after discovery, before go live, saves an edit with the same button as once
// live (applyLiveMonitor), so the edit waits to be applied there too: the others read the ranges
// the discovery was run over, as they do for a live setup.
test('a setup that is not live yet counts by its saved ranges until an edit is applied', () => {
  for (const step of ['discover', 'exclude'] as const) {
    // The lab's discovery is done over 10.10.30.0/24, and its step 2 now says 10.99.0.0/24.
    const saved = { ...withoutRules(beforeGoLive('10.10.30.0/24', step)), id: 'setup-2', name: LAB }
    const edited = setTargetsText(saved, '10.99.0.0/24')
    const a = accountOf(production(), edited)

    expect(edited).toMatchObject({ status: 'setup', currentStep: step })
    expect(rangeOverlaps(a, 'setup-1')).toEqual([
      "10.10.0.0/16 overlaps Acme Retail – Lab",
    ])

    // Applied, the lab no longer covers 10.10.30.0/24: no flag.
    const applied = accountOf(production(), applyLiveMonitor(edited))
    expect(rangeOverlaps(applied, 'setup-1')).toEqual([])
  }
})

test('one setup: nothing', () => {
  for (const a of [initialAccount(), accountOf(production())]) {
    expect(rangeOverlaps(a, 'setup-1')).toEqual([])
  }
})

test('an id that no setup has: nothing', () => {
  const a = accountOf(production(), lab())

  expect(rangeOverlaps(a, 'setup-9')).toEqual([])
})

test('a setup that has found no device yet still has its typed range flagged', () => {
  const a = accountOf(production(), typed('setup-2', LAB, '10.10.30.0/24'))

  // Step 2 flags what is typed, found devices or not.
  expect(rangeOverlaps(a, 'setup-1')).toHaveLength(1)
})

test('clusters\' ranges count on both sides of the check', () => {
  const production = withCluster(liveOver('10.10.0.0/16'), testCluster('west', 'West stores', '10.110.0.0/16'))
  const lab = { ...liveOver('10.110.4.0/22'), id: 'setup-2', name: 'Acme Retail – Lab' }
  expect(rangeOverlaps(accountOf(production, lab), production.id)).toEqual(["West stores' 10.110.0.0/16 overlaps Acme Retail – Lab"])
  const other = withCluster({ ...sampleReady(), id: 'setup-3', name: 'Setup 3' }, testCluster('dc', 'DC', '10.10.8.0/24'))
  const withOther = { ...other, monitor: { ...other.monitor, targetsText: '10.200.0.0/16' } }
  expect(rangeOverlaps(accountOf(production, withOther), production.id)).toEqual(['10.10.0.0/16 overlaps Setup 3'])
})

test('another setup\'s cluster counts once its snapshot keeps it, and not while it is only typed', () => {
  const production = liveOver('10.10.0.0/16')
  const pending = withCluster({ ...liveOver('10.200.0.0/16'), id: 'setup-2', name: LAB }, testCluster('dc', 'DC', '10.10.8.0/24'))
  expect(rangeOverlaps(accountOf(production, pending), production.id)).toEqual([])
  const kept = { ...pending, discovery: { ...pending.discovery, snapshot: snapshotOfStep2(pending) } }
  expect(rangeOverlaps(accountOf(production, kept), production.id)).toEqual([`10.10.0.0/16 overlaps ${LAB}`])
})
