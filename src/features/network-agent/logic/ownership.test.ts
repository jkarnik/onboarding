import { expect, test } from 'vitest'
import { initialAccount, initialState } from '../data/initialState'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { excludeDevices, removeExclusionRule } from './exclusions'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { monitoredElsewhere, rangeOverlaps } from './ownership'
import { setDefault } from './polling'
import { completeStep, SETUP_STEPS, startSetup, stepIndex } from './setup'
import { idsOf, liveOver, withoutRules } from './testStates'

const PRODUCTION = 'Acme Retail – Production'
const LAB = 'Acme Retail – Lab'

// Production as the presenter's sample leaves it: live over the three /16 ranges, with the lab's
// 10.10.30.0/24 among its exclusion rules, so it monitors 9,870 of the 10,214 devices it finds.
const production = (): NetworkAgentState => liveOver()

// The lab: live over 10.10.30.0/24 with no rule, so it monitors the 64 devices Production excludes.
const lab = (): NetworkAgentState => ({
  ...withoutRules(liveOver('10.10.30.0/24')), id: 'setup-2', name: LAB,
})

// A setup that has typed its ranges in step 2 and nothing more: no discovery, so no device found.
const typed = (id: string, name: string, ranges: string): NetworkAgentState => ({
  ...setTargetsText(startSetup(initialState()), ranges), id, name,
})

// A setup that has not gone live: the sample filled in, its discovery run to the end over these ranges,
// and the steps before `step` finished, so it stands at step 3 (Discover) or step 4 (Exclude devices).
const beforeGoLive = (ranges: string, step: 'discover' | 'exclude'): NetworkAgentState => {
  const filled = setTargetsText(fillSampleMonitor(startSetup(initialState())), ranges)
  return SETUP_STEPS.slice(0, stepIndex(step)).reduce(
    (acc, { key }) => completeStep(acc, key), skipDiscovery(startDiscovery(filled)),
  )
}

// An account of these setups, in this order, with nothing else in it.
const accountOf = (...setups: NetworkAgentState[]): NetworkAgentAccount => ({
  setups, pickedId: setups[0].id, nextSetupSeq: setups.length + 1, localProfiles: {},
})

const sorted = (ids: Iterable<string>): string[] => [...ids].sort()

test('devices the other setup monitors, with its name', () => {
  const a = accountOf(production(), lab())
  const labIds = idsOf(foundDevices(a.setups[1]))
  expect(labIds).toHaveLength(64)

  // Production sees the lab's 64 devices as the lab's, whatever its own rules say about them.
  const seenByProduction = monitoredElsewhere(a, 'setup-1')
  expect(sorted(seenByProduction.keys())).toEqual(sorted(labIds))
  expect(new Set(seenByProduction.values())).toEqual(new Set([LAB]))

  // The lab sees the 9,870 devices Production monitors as Production's.
  const seenByLab = monitoredElsewhere(a, 'setup-2')
  expect(seenByLab.size).toBe(9870)
  expect(seenByLab.get('dev-1')).toBe(PRODUCTION)
  expect(new Set(seenByLab.values())).toEqual(new Set([PRODUCTION]))
})

test('a device the other setup excludes is free', () => {
  const labIds = idsOf(foundDevices(lab()))

  // Production excludes the lab's devices by its range rule, so none of them is Production's.
  const byRule = monitoredElsewhere(accountOf(production(), lab()), 'setup-2')
  expect(labIds.some((id) => byRule.has(id))).toBe(false)

  // A device the customer excluded in Production is free too.
  const excluded = accountOf(excludeDevices(production(), ['dev-1']), lab())
  const byYou = monitoredElsewhere(excluded, 'setup-2')
  expect(byYou.has('dev-1')).toBe(false)
  expect(byYou.size).toBe(9869)

  // Without the rule Production monitors the lab's devices, and they are no longer free.
  const ruleless = accountOf(removeExclusionRule(production(), 'rule-3'), lab())
  const noRule = monitoredElsewhere(ruleless, 'setup-2')
  expect(labIds.every((id) => noRule.get(id) === PRODUCTION)).toBe(true)
})

test('overlapping ranges, both ways', () => {
  const a = accountOf(production(), lab())

  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps Acme Retail – Lab's 10.10.30.0/24",
  ])
  expect(rangeOverlaps(a, 'setup-2')).toEqual([
    "10.10.30.0/24 overlaps Acme Retail – Production's 10.10.0.0/16",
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
    "10.10.0.0/24 overlaps B's 10.10.0.255",
  ])
  expect(overlaps('10.10.1.1-10.10.1.200', '10.10.1.50')).toEqual([
    "10.10.1.1-10.10.1.200 overlaps B's 10.10.1.50",
  ])
  expect(overlaps('10.10.1.1 – 10.10.1.20', '10.10.1.20-10.10.2.0')).toEqual([
    "10.10.1.1 – 10.10.1.20 overlaps B's 10.10.1.20-10.10.2.0",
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
    "10.10.0.0/16 overlaps B's 10.10.30.0/24",
    "10.10.0.0/16 overlaps B's 10.10.31.0/24",
    "10.20.0.0/16 overlaps B's 10.20.5.0/24",
    "10.20.0.0/16 overlaps C's 10.20.0.0/24",
  ])
})

test('a line that is not a range overlaps nothing', () => {
  const a = accountOf(typed('setup-1', 'A', '10.10.0.0/16'), typed('setup-2', 'B', 'x'))

  expect(rangeOverlaps(a, 'setup-1')).toEqual([])
  expect(rangeOverlaps(a, 'setup-2')).toEqual([])
})

// A live setup whose step 2 holds an edit of its ranges that is not applied yet: another setup
// reads the answers in force (the ranges the discovery's snapshot keeps, and the devices it has
// found), so the edit counts once it is applied and not before.
test("another setup's edit of its ranges counts once it is applied, not before", () => {
  // The lab is live over 10.10.30.0/24, and its step 2 now says 10.99.0.0/24.
  const edited = setTargetsText(lab(), '10.99.0.0/24')
  const labIds = idsOf(foundDevices(edited))
  const a = accountOf(production(), edited)

  expect(labIds).toHaveLength(64)
  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps Acme Retail – Lab's 10.10.30.0/24",
  ])
  expect(sorted(monitoredElsewhere(a, 'setup-1').keys())).toEqual(sorted(labIds))

  // Applied, the lab no longer covers 10.10.30.0/24: no flag, and its devices are no longer its.
  const applied = accountOf(production(), applyLiveMonitor(edited))
  expect(rangeOverlaps(applied, 'setup-1')).toEqual([])
  expect(monitoredElsewhere(applied, 'setup-1').size).toBe(0)
})

test("a range another setup typed and has not applied is not flagged yet", () => {
  // The lab is live over 10.99.0.0/24, and its step 2 now says 10.10.30.0/24.
  const saved = { ...withoutRules(liveOver('10.99.0.0/24')), id: 'setup-2', name: LAB }
  const edited = setTargetsText(saved, '10.10.30.0/24')
  const a = accountOf(production(), edited)

  expect(rangeOverlaps(a, 'setup-1')).toEqual([])
  expect(monitoredElsewhere(a, 'setup-1').size).toBe(0)

  // Applied, the range is in force. Its devices are found when the scan of the new range ends.
  const applied = accountOf(production(), applyLiveMonitor(edited))
  expect(rangeOverlaps(applied, 'setup-1')).toEqual([
    "10.10.0.0/16 overlaps Acme Retail – Lab's 10.10.30.0/24",
  ])
})

test("a setup's own flag follows what is typed in its ranges box", () => {
  // Production is live and its step 2 holds an edit that is not applied: the box says 10.99.0.0/24
  // and 10.10.30.0/24, and no longer the three /16 ranges that are in force.
  const a = accountOf(setTargetsText(production(), '10.99.0.0/24\n10.10.30.0/24'), lab())

  expect(rangeOverlaps(a, 'setup-1')).toEqual([
    "10.10.30.0/24 overlaps Acme Retail – Lab's 10.10.30.0/24",
  ])
  // The lab reads Production's ranges in force, and not the edit.
  expect(rangeOverlaps(a, 'setup-2')).toEqual([
    "10.10.30.0/24 overlaps Acme Retail – Production's 10.10.0.0/16",
  ])
})

// Going back to step 2 after discovery, before go live, saves an edit with the same button as once
// live (applyLiveMonitor), so the edit waits to be applied there too: the others read the ranges
// the discovery was run over and the devices it found, as they do for a live setup.
test('a setup that is not live yet counts by its saved ranges until an edit is applied', () => {
  for (const step of ['discover', 'exclude'] as const) {
    // The lab's discovery is done over 10.10.30.0/24, and its step 2 now says 10.99.0.0/24.
    const saved = { ...withoutRules(beforeGoLive('10.10.30.0/24', step)), id: 'setup-2', name: LAB }
    const edited = setTargetsText(saved, '10.99.0.0/24')
    const labIds = idsOf(foundDevices(edited))
    const a = accountOf(production(), edited)

    expect(edited).toMatchObject({ status: 'setup', currentStep: step })
    expect(labIds).toHaveLength(64)
    expect(rangeOverlaps(a, 'setup-1')).toEqual([
      "10.10.0.0/16 overlaps Acme Retail – Lab's 10.10.30.0/24",
    ])
    expect(sorted(monitoredElsewhere(a, 'setup-1').keys())).toEqual(sorted(labIds))

    // Applied, the lab no longer covers 10.10.30.0/24: no flag, and its devices are no longer its.
    const applied = accountOf(production(), applyLiveMonitor(edited))
    expect(rangeOverlaps(applied, 'setup-1')).toEqual([])
    expect(monitoredElsewhere(applied, 'setup-1').size).toBe(0)
  }
})

test('one setup: nothing', () => {
  for (const a of [initialAccount(), accountOf(production())]) {
    expect(monitoredElsewhere(a, 'setup-1').size).toBe(0)
    expect(rangeOverlaps(a, 'setup-1')).toEqual([])
  }
})

test('an id that no setup has: nothing', () => {
  const a = accountOf(production(), lab())

  expect(monitoredElsewhere(a, 'setup-9').size).toBe(0)
  expect(rangeOverlaps(a, 'setup-9')).toEqual([])
})

test('a device two setups would both monitor stays with the one added first', () => {
  // Without its lab rule Production monitors the lab's devices as well as the lab does.
  const a = accountOf(removeExclusionRule(production(), 'rule-3'), lab())
  const labIds = idsOf(foundDevices(a.setups[1]))

  const seenByProduction = monitoredElsewhere(a, 'setup-1')
  expect(labIds.some((id) => seenByProduction.has(id))).toBe(false)
  expect(seenByProduction.size).toBe(0)

  const seenByLab = monitoredElsewhere(a, 'setup-2')
  expect(labIds.every((id) => seenByLab.get(id) === PRODUCTION)).toBe(true)
  expect(seenByLab.size).toBe(9870 + 64)
})

test('a device is named for the first setup that monitors it', () => {
  const third = { ...lab(), id: 'setup-3', name: 'Acme Retail – Setup 3' }
  const a = accountOf(production(), lab(), third)
  const labIds = idsOf(foundDevices(third))

  // Production excludes the lab's devices, so the lab (added before the third) is the first.
  expect(labIds.every((id) => monitoredElsewhere(a, 'setup-1').get(id) === LAB)).toBe(true)
  expect(labIds.every((id) => monitoredElsewhere(a, 'setup-3').get(id) === LAB)).toBe(true)
  expect(labIds.some((id) => monitoredElsewhere(a, 'setup-2').has(id))).toBe(false)
  expect(monitoredElsewhere(a, 'setup-2').size).toBe(9870)
})

test('a setup that has found no device yet monitors none', () => {
  const a = accountOf(production(), typed('setup-2', LAB, '10.10.30.0/24'))

  expect(monitoredElsewhere(a, 'setup-1').size).toBe(0)
  // Its range is typed, though, and that is what step 2 flags.
  expect(rangeOverlaps(a, 'setup-1')).toHaveLength(1)
})

test('a device that is only pinged is still monitored', () => {
  const pinged = setDefault(production(), 'snmp', { on: false, seconds: 60 })

  expect(monitoredElsewhere(accountOf(pinged, lab()), 'setup-2').size).toBe(9870)
})

test('an account is worked out once, and a changed account on its own', () => {
  const a = accountOf(production(), lab())
  const first = monitoredElsewhere(a, 'setup-2')
  expect(monitoredElsewhere(a, 'setup-2')).toBe(first)

  const b = { ...a, setups: [excludeDevices(a.setups[0], ['dev-1']), a.setups[1]] }
  expect(monitoredElsewhere(b, 'setup-2')).not.toBe(first)
  expect(monitoredElsewhere(b, 'setup-2').has('dev-1')).toBe(false)
  expect(monitoredElsewhere(a, 'setup-2').has('dev-1')).toBe(true)
})
