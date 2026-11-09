import { beforeEach, expect, test } from 'vitest'
import {
  NETWORK_AGENT_KEY, getState, initialState, resetNetworkAgent, updateState,
} from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import type { DraftProgress, DraftStage, NetworkAgentState } from '../types'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  advanceDrafts, draftStages, isMerged, mergeDraftPr, newDeviceTypes, newTypesLine, nextMergeable,
} from './drafts'
import { advanceInstall } from './install'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { saveCustomizedProfile } from './profileEditor'
import { ignoreScheduled, triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import { advance } from './simulation'
import { MONITORING_STARTED, customizedOf, decided } from './testStates'

beforeEach(() => localStorage.clear())

const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'
const LTE: DraftModelId = 'northlink-lte-200'
const PDU: DraftModelId = 'voltrix-pdu-24'
const LINKWAVE: DraftModelId = 'linkwave-ax3000'

// The models the first discovery finds. The Linkwave is found only by a scheduled discovery, after
// monitoring has started, so none of the sample's devices is one: it keeps waiting through the whole
// first discovery, and the tests of the first discovery leave it out of "every model".
const FIRST_MODELS = DRAFT_MODELS.filter((m) => m.foundBy === 'discovery')
// The stage of each model, in the order of DRAFT_MODELS, once the first discovery has run and its
// three models' drafts are done.
const FIRST_DONE: DraftStage[] = ['monitoring', 'monitoring', 'monitoring', 'waiting']

// A demo in setup with the presenter's sample in step 2: three /16 ranges and two complete
// credentials, so discovery can start.
const sampleReady = (): NetworkAgentState => fillSampleMonitor(startSetup(initialState()))
const startedSample = (): NetworkAgentState => startDiscovery(sampleReady())

// A scan of one address finds its one device on the 4th tick, so it starts one model alone.
const scanOf = (targetsText: string): NetworkAgentState =>
  startDiscovery(setTargetsText(sampleReady(), targetsText))

// The state after `n` ticks of the ticker, or of any other step.
function ticks(
  s: NetworkAgentState,
  n: number,
  step: (s: NetworkAgentState) => NetworkAgentState = advance,
): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = step(next)
  return next
}

const progress = (stage: DraftStage, ticksInStage = 0): DraftProgress => ({
  stage, ticksInStage, merged: false,
})

// The stage every model is at.
const stagesOf = (s: NetworkAgentState): DraftStage[] => DRAFT_MODELS.map((m) => s.drafts[m.id].stage)

test('every model starts out waiting', () => {
  expect(initialState().drafts).toEqual({
    [RUCKUS]: progress('waiting'),
    [LTE]: progress('waiting'),
    [PDU]: progress('waiting'),
    [LINKWAVE]: progress('waiting'),
  })
})

test('a tick changes nothing while discovery has found none of the devices', () => {
  const idle = initialState()
  expect(advanceDrafts(idle)).toBe(idle)

  const started = startedSample() // running, at tick 0
  expect(advanceDrafts(started)).toBe(started)
})

test('a model waits until discovery finds one of its devices, then starts its walk', () => {
  // 10.64.21.14 is a RUCKUS ICX 8200-48PF, found on the 4th tick of a scan of that one address.
  const scan = scanOf('10.64.21.14')

  expect(ticks(scan, 3).drafts).toEqual(initialState().drafts)
  const found = advance(ticks(scan, 3))
  expect(found.drafts[RUCKUS]).toEqual(progress('walk'))
  // Nothing of the other two models is in the scan, so they keep waiting, however long it takes.
  expect(found.drafts[LTE]).toEqual(progress('waiting'))
  expect(found.drafts[PDU]).toEqual(progress('waiting'))
  expect(ticks(found, 40).drafts[LTE]).toEqual(progress('waiting'))
})

test.each<[number, DraftProgress]>([
  [0, progress('walk')],
  [3, progress('walk', 3)], // the walk takes 4 ticks
  [4, progress('draft')],
  [7, progress('draft', 3)], // and the draft takes 4 more
  [8, progress('monitoring')],
  [60, progress('monitoring')], // monitoring is where it stays
])('%i ticks after its walk starts, a model is at %o', (n, expected) => {
  const walking = ticks(scanOf('10.64.21.14'), 4)
  expect(walking.drafts[RUCKUS]).toEqual(progress('walk')) // where the count starts from

  expect(ticks(walking, n).drafts[RUCKUS]).toEqual(expected)
})

test('a tick changes nothing for a model that is monitoring and a model that is still waiting', () => {
  const monitoring = ticks(scanOf('10.64.21.14'), 12)
  expect(monitoring.drafts[RUCKUS].stage).toBe('monitoring')

  expect(advanceDrafts(monitoring)).toBe(monitoring)
})

test('the ticks carry a model\'s merged flag through every stage unchanged', () => {
  const walking = ticks(scanOf('10.64.21.14'), 4)
  const merged: NetworkAgentState = {
    ...walking, drafts: { ...walking.drafts, [RUCKUS]: { ...walking.drafts[RUCKUS], merged: true } },
  }

  expect(advanceDrafts(merged).drafts[RUCKUS]).toEqual({ stage: 'walk', ticksInStage: 1, merged: true })
  const monitoring = ticks(merged, 8)
  expect(monitoring.drafts[RUCKUS]).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true })
  expect(advanceDrafts(monitoring)).toBe(monitoring)
})

// The copy of spec section 5 step 5, for the main demo model, as a line reads once it is running or
// done: a finished walk or draft adds what it found. A line that has not started says what will
// happen, in words of its own, and shows no pull request number.
const WALK = 'Pulling an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14…'
const DRAFT = 'Drafting a profile with the SNMP profile creation skill…'
const MONITORING = 'Monitoring now with the draft · PR #482 opened to the New Relic profile repo'
const NEXT_WALK = 'Pull an SNMP walk from a RUCKUS ICX 8200-48PF at 10.64.21.14'
const NEXT_DRAFT = 'Draft a profile with the SNMP profile creation skill'
const NEXT_MONITORING = 'Monitor with the draft and open a pull request to the New Relic profile repo'

test.each<[DraftStage, Array<{ label: string; status: string }>]>([
  ['waiting', [
    { label: NEXT_WALK, status: 'pending' },
    { label: NEXT_DRAFT, status: 'pending' },
    { label: NEXT_MONITORING, status: 'pending' },
  ]],
  ['walk', [
    { label: WALK, status: 'running' },
    { label: NEXT_DRAFT, status: 'pending' },
    { label: NEXT_MONITORING, status: 'pending' },
  ]],
  ['draft', [
    { label: `${WALK} 84 OIDs answered`, status: 'done' },
    { label: DRAFT, status: 'running' },
    { label: NEXT_MONITORING, status: 'pending' },
  ]],
  ['monitoring', [
    { label: `${WALK} 84 OIDs answered`, status: 'done' },
    { label: `${DRAFT} 41 OIDs picked`, status: 'done' },
    { label: MONITORING, status: 'done' },
  ]],
])('the three lines for the RUCKUS ICX 8200-48PF at the %s stage', (stage, lines) => {
  expect(draftStages(RUCKUS, progress(stage))).toEqual(lines)
})

test('the lines do not depend on the ticks in a stage', () => {
  expect(draftStages(RUCKUS, progress('walk', 3))).toEqual(draftStages(RUCKUS, progress('walk')))
  expect(draftStages(RUCKUS, progress('draft', 2))).toEqual(draftStages(RUCKUS, progress('draft')))
})

test('each model has its own vendor, model, host, counts and pull request in its lines', () => {
  expect(draftStages(LTE, progress('monitoring'))).toEqual([
    {
      label: 'Pulling an SNMP walk from a Northlink LTE-200 at 10.64.0.5… 62 OIDs answered',
      status: 'done',
    },
    { label: `${DRAFT} 27 OIDs picked`, status: 'done' },
    {
      label: 'Monitoring now with the draft · PR #483 opened to the New Relic profile repo',
      status: 'done',
    },
  ])
  expect(draftStages(PDU, progress('monitoring'))).toEqual([
    {
      label: 'Pulling an SNMP walk from a Voltrix PDU-24 at 10.10.17.235… 38 OIDs answered',
      status: 'done',
    },
    { label: `${DRAFT} 19 OIDs picked`, status: 'done' },
    {
      label: 'Monitoring now with the draft · PR #484 opened to the New Relic profile repo',
      status: 'done',
    },
  ])
  expect(draftStages(LINKWAVE, progress('monitoring'))).toEqual([
    {
      label: 'Pulling an SNMP walk from a Linkwave AX3000 at 10.10.40.12… 34 OIDs answered',
      status: 'done',
    },
    { label: `${DRAFT} 15 OIDs picked`, status: 'done' },
    {
      label: 'Monitoring now with the draft · PR #485 opened to the New Relic profile repo',
      status: 'done',
    },
  ])
})

test('a walk that has not started names the model\'s own vendor, model and host', () => {
  expect(draftStages(LTE, progress('waiting'))[0]).toEqual({
    label: 'Pull an SNMP walk from a Northlink LTE-200 at 10.64.0.5',
    status: 'pending',
  })
})

test('the monitoring line is pending, with no pull request number, until the model is monitoring', () => {
  const stages: DraftStage[] = ['waiting', 'walk', 'draft', 'monitoring']
  for (const { id, pr } of DRAFT_MODELS) {
    for (const stage of stages) {
      const lines = draftStages(id, progress(stage))
      const numbered = lines.map((line) => line.label.includes(`PR #${pr}`))
      expect(numbered).toEqual([false, false, stage === 'monitoring'])
      expect(lines[2].status).toBe(stage === 'monitoring' ? 'done' : 'pending') // it never runs
    }
  }
})

test('skipping discovery starts the three walks on the next tick, and not the Linkwave\'s', () => {
  const skipped = skipDiscovery(startedSample())
  expect(skipped.discovery.status).toBe('done')
  expect(skipped.drafts).toEqual(initialState().drafts) // the skip itself moves no model

  expect(advance(skipped).drafts).toEqual({
    [RUCKUS]: progress('walk'), [LTE]: progress('walk'), [PDU]: progress('walk'),
    [LINKWAVE]: progress('waiting'), // no device of it is in the inventory
  })
})

test('skipping discovery while models are under way lets them carry on and starts the others', () => {
  // Part of the way through the sample, discovery has found two of the three models.
  const partway = ticks(startedSample(), 20)
  const underway = FIRST_MODELS.filter((m) => partway.drafts[m.id].stage !== 'waiting')
  const waiting = FIRST_MODELS.filter((m) => partway.drafts[m.id].stage === 'waiting')
  expect(underway).toHaveLength(2)
  expect(waiting).toHaveLength(1)

  const next = advance(skipDiscovery(partway))
  const carriedOn = advanceDrafts(partway) // the tick the models would have had without the skip
  for (const { id } of underway) expect(next.drafts[id]).toEqual(carriedOn.drafts[id])
  for (const { id } of waiting) expect(next.drafts[id]).toEqual(progress('walk'))
})

// The order the stages come in, to tell a model that has gone back a stage from one that has not.
const STAGE_ORDER: DraftStage[] = ['waiting', 'walk', 'draft', 'monitoring']

test('restarting discovery keeps the drafts', () => {
  // Run the sample until a draft is monitoring.
  let s = startedSample()
  for (let i = 0; i < 60 && !stagesOf(s).includes('monitoring'); i++) s = advance(s)
  expect(stagesOf(s)).toContain('monitoring')

  // Other ranges start discovery over; the profiles built or being built are not touched.
  const restarted = startDiscovery(setTargetsText(s, '10.64.0.0/16'))
  expect(restarted.discovery).toMatchObject({ status: 'running', ticks: 0 })
  expect(restarted.drafts).toBe(s.drafts)

  // The new discovery runs to its end, and no model goes back a stage on any tick of it.
  let next = restarted
  for (let i = 0; i < 40; i++) {
    const before = stagesOf(next)
    next = advance(next)
    stagesOf(next).forEach((stage, m) => {
      expect(STAGE_ORDER.indexOf(stage)).toBeGreaterThanOrEqual(STAGE_ORDER.indexOf(before[m]))
    })
  }
  expect(next.discovery.status).toBe('done')
  expect(stagesOf(next)).toContain('monitoring')
})

test('over the sample each model starts when its first device is found, and all end up monitoring', () => {
  let s = startedSample()
  const startedOn = new Set<number>()
  for (let tick = 1; tick <= 60; tick++) {
    const before = stagesOf(s)
    s = advance(s)
    DRAFT_MODELS.forEach(({ id }, i) => {
      const found = foundDevices(s).some((device) => device.draftModelId === id)
      expect(s.drafts[id].stage === 'waiting').toBe(!found)
      if (before[i] === 'waiting' && found) startedOn.add(tick)
    })
  }

  expect(startedOn.size).toBe(3) // each model started on a tick of its own
  expect(stagesOf(s)).toEqual(FIRST_DONE)
})

test('newDeviceTypes lists the models found so far, in the order of the catalog', () => {
  expect(newDeviceTypes(initialState())).toEqual([])
  expect(newDeviceTypes(startedSample())).toEqual([])

  // Discovery meets the PDUs and the LTE routers before the Ruckus switches, and the list is still
  // in the order of DRAFT_MODELS.
  const partway = ticks(startedSample(), 20, advanceDiscovery)
  expect(newDeviceTypes(partway).map((m) => m.id)).toEqual([LTE, PDU])

  // The stores alone hold the Ruckus switches and the LTE routers, and no PDU.
  const stores = skipDiscovery(scanOf('10.64.0.0/16'))
  expect(newDeviceTypes(stores).map((m) => m.id)).toEqual([RUCKUS, LTE])

  const all = newDeviceTypes(skipDiscovery(startedSample()))
  expect(all).toHaveLength(3)
  all.forEach((model, i) => expect(model).toBe(DRAFT_MODELS[i]))
})

// The line that takes the place of step 3's panel of new device types: how many of the models found so far
// have no profile, and where their profiles will be. Nothing is said while no such model is found.
const ONE_MODEL = "1 device model has no profile. A profile is being drafted for it; you'll find it in step 5."
const TWO_MODELS =
  "2 device models have no profile. Profiles are being drafted for them; you'll find them in step 5."
const THREE_MODELS =
  "3 device models have no profile. Profiles are being drafted for them; you'll find them in step 5."

test('newTypesLine says nothing until a model with no profile is found', () => {
  expect(newTypesLine(initialState())).toBeNull()
  expect(newTypesLine(startedSample())).toBeNull()
  // The sample's first such device is found on the 15th tick.
  expect(newTypesLine(ticks(startedSample(), 14, advanceDiscovery))).toBeNull()
  // A scan of the HQ alone meets none, however it ends.
  expect(newTypesLine(skipDiscovery(scanOf('10.10.24.0/22')))).toBeNull()
})

test('newTypesLine counts the models found so far, one model in the singular', () => {
  // The first model is found on the 15th tick, the second on the 18th and the third on the 41st.
  expect(newTypesLine(ticks(startedSample(), 15, advanceDiscovery))).toBe(ONE_MODEL)
  expect(newTypesLine(ticks(startedSample(), 17, advanceDiscovery))).toBe(ONE_MODEL)
  expect(newTypesLine(ticks(startedSample(), 18, advanceDiscovery))).toBe(TWO_MODELS)
  expect(newTypesLine(ticks(startedSample(), 40, advanceDiscovery))).toBe(TWO_MODELS)
  expect(newTypesLine(ticks(startedSample(), 41, advanceDiscovery))).toBe(THREE_MODELS)
  expect(newTypesLine(skipDiscovery(startedSample()))).toBe(THREE_MODELS)
})

test('newTypesLine counts only the models of the ranges scanned', () => {
  // The stores hold the Ruckus switches and the LTE routers, and the data centres the PDUs.
  expect(newTypesLine(skipDiscovery(scanOf('10.64.0.0/16')))).toBe(TWO_MODELS)
  expect(newTypesLine(skipDiscovery(scanOf('10.10.0.0/16')))).toBe(ONE_MODEL)
})

// The line says the profiles are being drafted, and the banner of a finished discovery says they got drafted
// once the draft of every model in the scan is monitoring (summaryLine, discovery.ts). The line goes with the
// banner's change of words, so that the two never disagree.
const withMonitoring = (s: NetworkAgentState, ids: DraftModelId[]): NetworkAgentState => ({
  ...s,
  drafts: { ...s.drafts, ...Object.fromEntries(ids.map((id) => [id, progress('monitoring')])) },
})

test('newTypesLine goes once the finished discovery has every draft monitoring', () => {
  const done = skipDiscovery(startedSample())
  expect(newTypesLine(done)).toBe(THREE_MODELS) // all three drafts are waiting

  // Two of the three monitoring is not enough, whichever draft is behind.
  for (const behind of [RUCKUS, LTE, PDU]) {
    const twoReady = withMonitoring(done, [RUCKUS, LTE, PDU].filter((id) => id !== behind))
    expect(newTypesLine(twoReady)).toBe(THREE_MODELS)
  }
  expect(newTypesLine(withMonitoring(done, [RUCKUS, LTE, PDU]))).toBeNull()
})

test('newTypesLine stays while the discovery runs, whatever its drafts are at', () => {
  // The banner is not there yet, so a draft that is monitoring already changes nothing.
  const running = withMonitoring(ticks(startedSample(), 59, advanceDiscovery), [RUCKUS, LTE, PDU])

  expect(running.discovery.status).toBe('running')
  expect(newTypesLine(running)).toBe(THREE_MODELS)
})

test('newTypesLine waits only for the models of the scan, as the banner does', () => {
  // The stores hold the Ruckus switches and the LTE routers and no PDU, so the PDU's draft is not waited for.
  const stores = skipDiscovery(scanOf('10.64.0.0/16'))

  expect(newTypesLine(withMonitoring(stores, [LTE]))).toBe(TWO_MODELS)
  expect(newTypesLine(withMonitoring(stores, [RUCKUS, LTE]))).toBeNull()
  expect(newTypesLine(withMonitoring(stores, [PDU]))).toBe(TWO_MODELS)
})

test('the ticker runs the drafts after discovery, in the same tick that finds a device', () => {
  const s = ticks(scanOf('10.64.21.14'), 3)

  expect(advance(s)).toEqual(advanceDrafts(advanceDiscovery(advanceInstall(s))))
  expect(advance(s).drafts[RUCKUS]).toEqual(progress('walk'))
  expect(s.drafts[RUCKUS]).toEqual(progress('waiting')) // the state it was given is left as it was
})

// A reload: what the store saved is read again, as the store does when the page opens. Resetting
// first drops the copy the store keeps in memory, so the next read is a real load of the string.
function reload(): NetworkAgentState {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

test('a reload keeps the stage each model is at, and the pipeline carries on from there', () => {
  updateState(startSetup)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  for (let i = 0; i < 20; i++) updateState(advance) // 20 ticks of the ticker
  const before = getState()
  // At this point each model is at a stage of its own, so each one is checked.
  expect(new Set(stagesOf(before)).size).toBe(3)

  const after = reload()

  expect(after).not.toBe(before) // read back from the saved string
  expect(after.drafts).toEqual(before.drafts)
  expect(ticks(after, 5).drafts).toEqual(ticks(before, 5).drafts)
})

test('only the progress of each model is saved', () => {
  updateState(startSetup)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  for (let i = 0; i < 20; i++) updateState(advance)

  const saved = JSON.parse(localStorage.getItem(NETWORK_AGENT_KEY) ?? '{}').setups[0]

  expect(Object.keys(saved.drafts).sort()).toEqual([LINKWAVE, LTE, RUCKUS, PDU]) // in alphabetical order
  for (const progressOfModel of Object.values<object>(saved.drafts)) {
    expect(Object.keys(progressOfModel).sort()).toEqual(['merged', 'stage', 'ticksInStage'])
  }
  expect(JSON.stringify(saved.drafts)).not.toContain('OIDs') // no copy
})

// Merging a draft's pull request, which the Demo menu simulates. A model's pull request is open from
// the moment it is monitoring, so that is the earliest it can merge.
const withProgress = (s: NetworkAgentState, id: DraftModelId, p: DraftProgress): NetworkAgentState => ({
  ...s, drafts: { ...s.drafts, [id]: p },
})

test('isMerged is true only for a model that is monitoring with its merged flag set', () => {
  expect(isMerged({ ...progress('monitoring'), merged: true })).toBe(true)
  expect(isMerged(progress('monitoring'))).toBe(false)
  // A flag saved at an earlier stage is not a merge: the pull request is not open yet.
  for (const stage of ['waiting', 'walk', 'draft'] as const) {
    expect(isMerged({ ...progress(stage), merged: true })).toBe(false)
    expect(isMerged(progress(stage))).toBe(false)
  }
})

test('merges a monitoring draft', () => {
  const monitoring = ticks(scanOf('10.64.21.14'), 12)
  expect(monitoring.drafts[RUCKUS]).toEqual(progress('monitoring'))

  const merged = mergeDraftPr(monitoring, RUCKUS)

  expect(merged.drafts[RUCKUS]).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true })
  // Nothing else changes: the other two models are the very objects they were, and so is every other
  // part of the state. The state it was given is left as it was.
  expect(merged.drafts[LTE]).toBe(monitoring.drafts[LTE])
  expect(merged.drafts[PDU]).toBe(monitoring.drafts[PDU])
  expect({ ...merged, drafts: monitoring.drafts }).toEqual(monitoring)
  expect(monitoring.drafts[RUCKUS].merged).toBe(false)
  // A model that has merged stays where it is, however many ticks come.
  expect(advanceDrafts(merged)).toBe(merged)
})

test("a merge leaves the customer's copy of the draft and records that they had changed it", () => {
  const monitoring = ticks(scanOf('10.64.21.14'), 12)
  const changed = saveCustomizedProfile(monitoring, RUCKUS, customizedOf(113, 3))

  const merged = mergeDraftPr(changed, RUCKUS)

  // The pull request has merged and the copy is where it was. A draft they had changed stays their
  // Local profile, and the merge is where that is recorded: a copy saved later is another thing.
  expect(isMerged(merged.drafts[RUCKUS])).toBe(true)
  expect(merged.drafts[RUCKUS]).toEqual({ stage: 'monitoring', ticksInStage: 0, merged: true, changedAtMerge: true })
  expect(merged.profiles).toBe(changed.profiles)
  expect(merged.profiles.customized[RUCKUS]).toEqual(customizedOf(113, 3))
  // The record is of that one model, and the ticks that follow carry it.
  expect(merged.drafts[LTE]).toBe(changed.drafts[LTE])
  expect(advanceDrafts(merged)).toBe(merged)
})

test('a draft with no copy at its merge records nothing, so a copy saved after it is a customization', () => {
  const monitoring = ticks(scanOf('10.64.21.14'), 12)

  const merged = mergeDraftPr(monitoring, RUCKUS)
  const customized = saveCustomizedProfile(merged, RUCKUS, customizedOf(113, 3))

  // Nothing was there to keep, so the model's progress is just merged, as it always was. Saving a copy
  // afterwards leaves the drafts alone, and the rows read the order of the two from them.
  expect('changedAtMerge' in merged.drafts[RUCKUS]).toBe(false)
  expect(customized.drafts).toBe(merged.drafts)
})

test('a merge changes nothing for a model that is waiting, walking, drafting or already merged', () => {
  const s = ticks(scanOf('10.64.21.14'), 12) // the Ruckus switch is monitoring, the others wait

  expect(mergeDraftPr(s, LTE)).toBe(s) // still waiting for a device
  const idle = initialState()
  expect(mergeDraftPr(idle, PDU)).toBe(idle)
  for (const stage of ['walk', 'draft'] as const) {
    const underway = withProgress(s, RUCKUS, progress(stage, 1))
    expect(mergeDraftPr(underway, RUCKUS)).toBe(underway) // its pull request is not open yet
  }
  const merged = mergeDraftPr(s, RUCKUS)
  expect(mergeDraftPr(merged, RUCKUS)).toBe(merged)
})

test('nextMergeable is the first model that is monitoring and has not merged, in the catalog order', () => {
  expect(nextMergeable(initialState())).toBeNull()
  expect(nextMergeable(startedSample())).toBeNull()
  expect(nextMergeable(ticks(scanOf('10.64.21.14'), 11))).toBeNull() // the draft is not done yet

  // The PDU alone is monitoring, then the LTE router too: the LTE router comes first in the catalog.
  // The sample scan has run to its end, so it has found a device of every model.
  const scanned = skipDiscovery(startedSample())
  const pduOnly = withProgress(scanned, PDU, progress('monitoring'))
  expect(nextMergeable(pduOnly)).toBe(PDU)
  const lteAndPdu = withProgress(pduOnly, LTE, progress('monitoring'))
  expect(nextMergeable(lteAndPdu)).toBe(LTE)
  // A model that has merged is skipped, and so the next one is offered.
  expect(nextMergeable(mergeDraftPr(lteAndPdu, LTE))).toBe(PDU)
})

test('the Demo merges only models the current scan found', () => {
  // The full sample scan has run to its end, and then long enough for every draft to be monitoring.
  const full = ticks(skipDiscovery(startedSample()), 9)
  expect(stagesOf(full)).toEqual(FIRST_DONE)

  // A narrower re-scan of 10.10.0.0/16 has run to its end. It leaves the drafts as they were, but the
  // devices it found are of one new model only, so step 5 shows one card.
  const rescan = skipDiscovery(startDiscovery(setTargetsText(full, '10.10.0.0/16')))
  expect(rescan.discovery.status).toBe('done')
  expect(rescan.drafts).toBe(full.drafts)
  expect(newDeviceTypes(rescan).map((m) => m.id)).toEqual([PDU])

  // The Demo offers that model, and then nothing is left to merge, although the other two are still
  // monitoring and unmerged: this scan found no device of them, so they have no card to show a merge.
  expect(nextMergeable(rescan)).toBe(PDU)
  const merged = mergeDraftPr(rescan, PDU)
  expect(isMerged(merged.drafts[PDU])).toBe(true)
  expect(nextMergeable(merged)).toBeNull()
  for (const id of [RUCKUS, LTE]) {
    expect(merged.drafts[id].stage).toBe('monitoring')
    expect(isMerged(merged.drafts[id])).toBe(false)
  }
})

test('merging the next model again and again takes the three models in order, then none is left', () => {
  let s = ticks(startedSample(), 60)
  expect(stagesOf(s)).toEqual(FIRST_DONE)

  // A merge that changed nothing would leave the same model next for ever, so the loop has a cap and
  // the test fails when it reaches it, instead of never ending.
  const MOST_MERGES = 200
  const order: DraftModelId[] = []
  for (let id = nextMergeable(s); id !== null; id = nextMergeable(s)) {
    if (order.length >= MOST_MERGES) {
      throw new Error(`A model is still left to merge after ${MOST_MERGES} merges`)
    }
    order.push(id)
    s = mergeDraftPr(s, id)
  }

  expect(order).toEqual([RUCKUS, LTE, PDU])
  expect(nextMergeable(s)).toBeNull()
  expect(FIRST_MODELS.map((m) => s.drafts[m.id].merged)).toEqual([true, true, true])
  expect(s.drafts[LINKWAVE]).toEqual(progress('waiting')) // it was never found, so it was never offered
})

// A merged draft's lines: the third says the pull request merged and the profile is a standard one
// now, and the two above it are as they were.
const mergedProgress = (stage: DraftStage): DraftProgress => ({ ...progress(stage), merged: true })

test('a merged draft\'s lines end with the pull request merged and a standard profile', () => {
  expect(draftStages(RUCKUS, mergedProgress('monitoring'))).toEqual([
    { label: `${WALK} 84 OIDs answered`, status: 'done' },
    { label: `${DRAFT} 41 OIDs picked`, status: 'done' },
    { label: 'PR #482 merged · now a standard profile', status: 'done' },
  ])

  // Each model names its own pull request.
  for (const { id, pr } of DRAFT_MODELS) {
    const open = draftStages(id, progress('monitoring'))
    const lines = draftStages(id, mergedProgress('monitoring'))
    expect(lines.slice(0, 2)).toEqual(open.slice(0, 2))
    expect(lines[2]).toEqual({ label: `PR #${pr} merged · now a standard profile`, status: 'done' })
  }
})

test('the lines of a model that is not monitoring do not depend on its merged flag', () => {
  // Only a model that is monitoring can merge, so a saved state with the flag set earlier is not
  // taken for a merge: its pull request has not been opened.
  for (const stage of ['waiting', 'walk', 'draft'] as const) {
    expect(draftStages(RUCKUS, mergedProgress(stage))).toEqual(draftStages(RUCKUS, progress(stage)))
  }
})

test('a merged flag saved at the draft stage leaves the third line pending, not merged', () => {
  expect(draftStages(RUCKUS, mergedProgress('draft'))[2]).toEqual({
    label: 'Monitor with the draft and open a pull request to the New Relic profile repo',
    status: 'pending',
  })
  // The same flag counts once the model is monitoring, which is when its pull request is open.
  expect(draftStages(RUCKUS, mergedProgress('monitoring'))[2].label).toContain('merged')
})

test('merging a model changes the third line of that model alone', () => {
  const s = ticks(startedSample(), 60)
  const after = mergeDraftPr(s, LTE)
  const thirdLines = (state: NetworkAgentState) =>
    FIRST_MODELS.map(({ id }) => draftStages(id, state.drafts[id])[2].label)

  expect(thirdLines(s)).toEqual([
    'Monitoring now with the draft · PR #482 opened to the New Relic profile repo',
    'Monitoring now with the draft · PR #483 opened to the New Relic profile repo',
    'Monitoring now with the draft · PR #484 opened to the New Relic profile repo',
  ])
  expect(thirdLines(after)).toEqual([
    'Monitoring now with the draft · PR #482 opened to the New Relic profile repo',
    'PR #483 merged · now a standard profile',
    'Monitoring now with the draft · PR #484 opened to the New Relic profile repo',
  ])
})

// The scheduled discovery. Monitoring has started (MONITORING_STARTED), the first discovery has run to
// its end and its three models' drafts are monitoring. The trigger then makes the scheduled discovery
// find its 14 new devices, which the pipeline sees whether or not the customer adds them.
const liveDone = (): NetworkAgentState => ({ ...ticks(startedSample(), 60), ...MONITORING_STARTED })
const eventStarted = (): NetworkAgentState => triggerScheduledDiscovery(liveDone())

test('the Linkwave keeps waiting after the first discovery until the event happens', () => {
  const live = liveDone()
  expect(live.drafts[LINKWAVE]).toEqual(progress('waiting'))
  expect(advanceDrafts(live)).toBe(live)
  expect(ticks(live, 30).drafts[LINKWAVE]).toEqual(progress('waiting'))
})

test.each<[number, DraftProgress]>([
  [0, progress('waiting')], // the trigger itself moves no model
  [1, progress('walk')], // the first tick after it starts the walk
  [4, progress('walk', 3)], // the walk takes 4 ticks
  [5, progress('draft')],
  [8, progress('draft', 3)], // and the draft takes 4 more
  [9, progress('monitoring')],
  [40, progress('monitoring')], // monitoring is where it stays
])('%i ticks after the event the Linkwave draft is at %o though no Linkwave device is added', (n, expected) => {
  const s = eventStarted()
  expect(foundDevices(s).some((device) => device.draftModelId === LINKWAVE)).toBe(false)

  expect(ticks(s, n).drafts[LINKWAVE]).toEqual(expected)
})

test('the other three models are left as they were by the event', () => {
  const before = liveDone()
  const after = ticks(triggerScheduledDiscovery(before), 12)

  for (const { id } of FIRST_MODELS) expect(after.drafts[id]).toBe(before.drafts[id])
  expect(stagesOf(after)).toEqual(['monitoring', 'monitoring', 'monitoring', 'monitoring'])
})

// The draft is built while the customer decides, but step 5 shows a model's card only for a device that
// is found, and a device the customer has not added, or has ignored, is not found.
test('a Linkwave router is a new device type to step 5 only once the customer has added it', () => {
  const finished = ticks(eventStarted(), 12)
  expect(finished.drafts[LINKWAVE].stage).toBe('monitoring')
  const typesOf = (s: NetworkAgentState) => newDeviceTypes(s).map((model) => model.id)

  expect(typesOf(finished)).toEqual([RUCKUS, LTE, PDU]) // found, but not added: no card yet
  expect(typesOf(decided(finished, { 'dev-9884': 'added' }))).toEqual([RUCKUS, LTE, PDU, LINKWAVE])
  // A switch or an access point already has a profile, so adding one makes no new type.
  expect(typesOf(decided(finished, { 'dev-9871': 'added', 'dev-9880': 'added' }))).toEqual([RUCKUS, LTE, PDU])
})

// Ignoring excludes the routers (see ignoreScheduled), so they are found, and still, while the ignore
// stands, they make no new type. The state is built by the reducer, which excludes them, and not laid in.
test('ignoring both Linkwave routers leaves their draft to finish, with no card for it', () => {
  const ignored = ignoreScheduled(eventStarted(), ['dev-9883', 'dev-9884'])
  const finished = ticks(ignored, 12)

  expect(finished.drafts[LINKWAVE]).toEqual(progress('monitoring'))
  expect(newDeviceTypes(finished).map((model) => model.id)).toEqual([RUCKUS, LTE, PDU])
})

test('the Demo offers the Linkwave draft to merge only once a Linkwave router is added', () => {
  let s = ticks(eventStarted(), 12)
  for (const id of [RUCKUS, LTE, PDU]) s = mergeDraftPr(s, id)

  expect(nextMergeable(s)).toBeNull() // its pull request is open, but no router is found to show a merge
  expect(nextMergeable(decided(s, { 'dev-9884': 'added' }))).toBe(LINKWAVE)
})

// What the event finds depends on the ranges the discovery scanned, so a scan that does not cover the
// routers' range leaves their draft waiting, and one that covers it alone starts the draft.
test.each(['10.64.0.0/16', '10.10.16.0/21'])(
  'a discovery over %s, which holds no Linkwave router, leaves their draft waiting after the event',
  (targets) => {
    const scanned = { ...skipDiscovery(scanOf(targets)), ...MONITORING_STARTED }

    expect(ticks(triggerScheduledDiscovery(scanned), 30).drafts[LINKWAVE]).toEqual(progress('waiting'))
  },
)

test('a discovery over the routers\' range alone starts their draft with the event', () => {
  const scanned = { ...skipDiscovery(scanOf('10.10.40.0/24')), ...MONITORING_STARTED }
  const s = triggerScheduledDiscovery(scanned)

  expect(foundDevices(s)).toEqual([]) // the inventory has nothing there, and nothing is added
  expect(advance(s).drafts[LINKWAVE]).toEqual(progress('walk'))
})
