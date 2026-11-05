import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import type { CustomizedProfile, DraftStage, NetworkAgentState, PollingSeconds } from '../types'
import { deviceRows, effectiveMonitoring } from './deviceRows'
import { setMonitorMode, setPolling } from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { addExclusionRule, excludingRule, removeExclusionRule } from './exclusions'
import { connectAgentNow } from './install'
import type { Device } from './inventory'
import { fillSampleMonitor, setTargetsText } from './monitor'
import type { OidData } from './profileEditor'
import {
  editorTargetFor, resetToStandard, saveCustomizedProfile, selectionCounts, startSelectionOf,
} from './profileEditor'
import type { ProfileRow } from './profiles'
import { profileIdOf, profilePolling, profileRows, resetProfile, setProfilePolling } from './profiles'
import { startSetup } from './setup'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this test.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')

// The OID data the profile editor opens a profile with, read from its file under public/.
function dataOf(s: NetworkAgentState, profileId: string): OidData {
  const target = editorTargetFor(s, profileId)
  if (target === null) throw new Error(`${profileId} does not open in the editor`)
  return JSON.parse(readFileSync(resolve(ROOT, `public${target.dataFile}`), 'utf8'))
}

// A demo with the agent connected and the sample in step 2, and discovery run to the end so all
// 10,214 devices are found, 9,870 of them monitored.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(initialState())))))

const RUCKUS = 'ruckus-icx'
const LTE = 'northlink-lte-200'

const usesRuckus = (device: Readonly<Device>) => device.profileId === RUCKUS
const isLte = (device: Readonly<Device>) => device.draftModelId === LTE

// The different texts the Polling column has for the devices that `isIn` picks, and for the rest. The
// devices a rule removes are left out: they poll at no interval, and say so with a dash. Each device is
// paired with its row by the device's id, so the order of the rows does not matter.
function textsOf(s: NetworkAgentState, isIn: (device: Readonly<Device>) => boolean) {
  const textById = new Map(deviceRows(s, '', 'all').map((row) => [row.id, row.polling]))
  const inside = new Set<string>()
  const outside = new Set<string>()
  for (const device of foundDevices(s)) {
    if (excludingRule(s, device) !== null) continue
    const text = textById.get(device.id)
    if (text === undefined) throw new Error(`The table has no row for ${device.id}`)
    const group = isIn(device) ? inside : outside
    group.add(text)
  }
  return { inside: [...inside], outside: [...outside] }
}

// What the Polling column says for one device.
function pollingOf(s: NetworkAgentState, id: string): string | undefined {
  return deviceRows(s, '', 'all').find((row) => row.id === id)?.polling
}

test("sets a profile's interval", () => {
  const base = discovered()
  expect(foundDevices(base).filter(usesRuckus).length).toBeGreaterThan(0)
  // Nothing is set yet, so every device polls once a minute.
  expect(base.profiles.polling).toEqual({})
  expect(textsOf(base, usesRuckus)).toEqual({ inside: ['60 s'], outside: ['60 s'] })

  // Ruckus ICX switches to 120 s: its devices follow, and no other device does.
  const slower = setProfilePolling(base, RUCKUS, 120)
  expect(slower.profiles.polling).toEqual({ 'ruckus-icx': 120 })
  expect(profilePolling(slower, RUCKUS)).toBe(120)
  expect(profilePolling(slower, 'cisco-asa')).toBe(60)
  expect(textsOf(slower, usesRuckus)).toEqual({ inside: ['120 s'], outside: ['60 s'] })
  expect(base.profiles.polling).toEqual({}) // the state it was given is not changed

  // Back to 60 s takes the entry out, so nothing is saved for the profile, and the table is as it was.
  const back = setProfilePolling(slower, RUCKUS, 60)
  expect(back.profiles.polling).toEqual({})
  expect(textsOf(back, usesRuckus)).toEqual({ inside: ['60 s'], outside: ['60 s'] })
})

test('a device override still wins', () => {
  const base = discovered()
  const [mine, other] = foundDevices(base).filter(usesRuckus)
  // One Ruckus switch has 30 s of its own, and then the profile is set to 120 s.
  const s = setProfilePolling(setPolling(base, [mine.id], 30), RUCKUS, 120)

  expect(pollingOf(s, mine.id)).toBe('30 s · device')
  expect(pollingOf(s, other.id)).toBe('120 s')
  expect(effectiveMonitoring(s, mine)).toEqual({ mode: 'snmp', pollingSeconds: 30 })
  expect(effectiveMonitoring(s, other)).toEqual({ mode: 'snmp', pollingSeconds: 120 })

  // An interval of its own that equals the profile's is still its own, and so is 60 s.
  expect(pollingOf(setPolling(s, [mine.id], 120), mine.id)).toBe('120 s · device')
  expect(pollingOf(setPolling(s, [mine.id], 60), mine.id)).toBe('60 s · device')
  // Given back to its profile, the device polls at the profile's interval.
  expect(pollingOf(setPolling(s, [mine.id], null), mine.id)).toBe('120 s')
  // The override stays when the profile goes back to 60 s.
  expect(pollingOf(setProfilePolling(s, RUCKUS, 60), mine.id)).toBe('30 s · device')
})

test("a draft's interval", () => {
  const base = discovered()
  expect(foundDevices(base).filter(isLte).length).toBeGreaterThan(0)
  // A device of a model with no profile has no profile id, and its draft model's id stands for it.
  const s = setProfilePolling(base, LTE, 300)

  expect(s.profiles.polling).toEqual({ 'northlink-lte-200': 300 })
  expect(profilePolling(s, LTE)).toBe(300)
  expect(textsOf(s, isLte)).toEqual({ inside: ['300 s'], outside: ['60 s'] })
  expect(textsOf(setProfilePolling(s, LTE, null), isLte)).toEqual({ inside: ['60 s'], outside: ['60 s'] })
})

test('names the profile of a device: its profile, else its draft model', () => {
  const found = foundDevices(discovered())
  const standard = found.find(usesRuckus)
  const draft = found.find(isLte)
  if (standard === undefined || draft === undefined) throw new Error('The sample has no such device')

  expect(profileIdOf(standard)).toBe('ruckus-icx')
  expect(profileIdOf(draft)).toBe('northlink-lte-200')
  // The profiles of the devices found are the 29 standard ones and the 3 draft models, 32 in all. The
  // cameras' is used only by devices the sample's rules exclude, so the table lists the other 31.
  expect(new Set(found.map(profileIdOf)).size).toBe(32)
})

test('a profile with no interval, or an id that is no profile, polls at 60 s', () => {
  const s = setProfilePolling(discovered(), RUCKUS, 120)

  expect(profilePolling(s, 'cisco-asa')).toBe(60)
  // An object answers to names of its own, which are no profile and must not be read as one.
  for (const id of ['nope', '', 'constructor', '__proto__', 'toString']) {
    expect(profilePolling(s, id)).toBe(60)
  }
})

test('60 s or null takes the interval out, and the others are kept', () => {
  const base = discovered()
  const two = setProfilePolling(setProfilePolling(base, RUCKUS, 120), 'cisco-asa', 300)
  expect(two.profiles.polling).toEqual({ 'ruckus-icx': 120, 'cisco-asa': 300 })

  expect(setProfilePolling(two, RUCKUS, 60).profiles.polling).toEqual({ 'cisco-asa': 300 })
  expect(setProfilePolling(two, RUCKUS, null).profiles.polling).toEqual({ 'cisco-asa': 300 })
  // Another interval replaces it. Nothing else in the state is touched.
  const faster = setProfilePolling(two, RUCKUS, 30)
  expect(faster.profiles.polling).toEqual({ 'ruckus-icx': 30, 'cisco-asa': 300 })
  expect(faster).toEqual({ ...two, profiles: { ...two.profiles, polling: faster.profiles.polling } })
  expect(faster.profiles.customized).toBe(two.profiles.customized)
})

test('gives back the same state when nothing changes', () => {
  const base = discovered()
  const slower = setProfilePolling(base, RUCKUS, 120)

  expect(setProfilePolling(base, RUCKUS, 60)).toBe(base)
  expect(setProfilePolling(base, RUCKUS, null)).toBe(base)
  expect(setProfilePolling(slower, RUCKUS, 120)).toBe(slower)
  // An id that is no profile could not be kept, and an interval that is no choice could not be
  // read back, so neither changes anything.
  for (const id of ['nope', '', 'constructor', '__proto__']) {
    expect(setProfilePolling(slower, id, 300)).toBe(slower)
  }
  expect(setProfilePolling(slower, RUCKUS, 45 as unknown as PollingSeconds)).toBe(slower)
  expect(setProfilePolling(slower, RUCKUS, Number.NaN as unknown as PollingSeconds)).toBe(slower)
})

test("saving a Customized profile or resetting it leaves the profile's interval alone", () => {
  const customized: CustomizedProfile = {
    selection: {
      version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
      static_tags: [],
    },
    metrics: 114,
    customMetrics: 4,
  }
  const slower = setProfilePolling(discovered(), RUCKUS, 120)

  const saved = saveCustomizedProfile(slower, RUCKUS, customized)
  expect(saved.profiles).toEqual({ customized: { 'ruckus-icx': customized }, polling: { 'ruckus-icx': 120 } })
  expect(resetToStandard(saved, RUCKUS).profiles).toEqual({ customized: {}, polling: { 'ruckus-icx': 120 } })
  // And the other way round: setting the interval keeps the Customized profile.
  expect(setProfilePolling(saved, RUCKUS, null).profiles).toEqual({
    customized: { 'ruckus-icx': customized }, polling: {},
  })
})

// The profiles table. The row of one profile, which a test needs to be in the table.
function rowOf(s: NetworkAgentState, id: string): ProfileRow {
  const row = profileRows(s).find((r) => r.id === id)
  if (row === undefined) throw new Error(`The table has no row for ${id}`)
  return row
}

// A profile as the editor's save gives it. The counts are worked out when it is saved.
const customizedOf = (metrics: number, customMetrics: number): CustomizedProfile => ({
  selection: {
    version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics,
  customMetrics,
})

test('lists the 31 profiles in use', () => {
  const rows = profileRows(discovered())
  const standard = rows.slice(3)

  expect(rows).toHaveLength(31)
  expect(new Set(rows.map((row) => row.id)).size).toBe(31)
  // The three drafts come first, in the order of the catalog, with all the devices of their models.
  expect(rows.slice(0, 3).map((row) => [row.id, row.devices, row.source])).toEqual([
    ['ruckus-icx-8200-48pf', 48, 'draft'],
    ['northlink-lte-200', 30, 'draft'],
    ['voltrix-pdu-24', 40, 'draft'],
  ])
  // Then the 28 standard profiles, the one used by the most devices first.
  expect(standard.map((row) => row.source)).toEqual(Array(28).fill('standard'))
  expect(standard.slice(0, 3).map((row) => [row.id, row.devices])).toEqual([
    ['poly-vvx', 5030], ['ruckus-r-series', 720], ['servertech-pro2', 600],
  ])
  expect(standard[27]).toMatchObject({ id: 'cisco-isr-4000', devices: 4 })
  const inOrder = standard.every((row, i) => {
    const before = standard[i - 1]
    return before === undefined || before.devices > row.devices ||
      (before.devices === row.devices && before.name.localeCompare(row.name, 'en') < 0)
  })
  expect(inOrder).toBe(true)
  // Profiles with the same number of devices go by name, in the order a person reads it.
  const idsWith = (devices: number) => standard.filter((row) => row.devices === devices).map((row) => row.id)
  expect(idsWith(150)).toEqual(['arista-7280', 'juniper-qfx'])
  expect(idsWith(120)).toEqual(
    ['apc-rack-pdu', 'apc-smart-ups', 'cisco-isr-1100', 'fortinet-fortigate', 'zebra-zt'],
  )
  // Every device monitored is used by one profile. Nothing is ignored here, and the sample's rules
  // remove the last 344 of the 10,214 devices found.
  const monitored = deviceRows(discovered(), '', 'all').filter((row) => row.monitoring !== '—')
  expect(rows.reduce((sum, row) => sum + row.devices, 0)).toBe(monitored.length)
  expect(monitored).toHaveLength(foundDevices(discovered()).length - 344)
  expect(foundDevices(discovered())).toHaveLength(10214)
  expect(monitored).toHaveLength(9870)
})

// The ids of the devices found that use a profile and that no rule removes, in the order they were
// found. The sample's rules remove the lab's 8 Ruckus ICX switches, so those are not among them.
const idsOf = (s: NetworkAgentState, profileId: string): string[] =>
  foundDevices(s)
    .filter((device) => profileIdOf(device) === profileId && excludingRule(s, device) === null)
    .map((device) => device.id)

test('used by counts the devices monitored', () => {
  const base = discovered()
  const ids = (s: NetworkAgentState) => profileRows(s).map((row) => row.id)
  expect(rowOf(base, 'poly-vvx')).toMatchObject({ devices: 5030, source: 'standard' })

  // A MAC vendor rule for Polycom takes all 5,030 Poly VVX phones out of monitoring. Nothing uses the
  // profile and it is not the customer's own, so its row is gone, and the other rows are as they were.
  const ruled = addExclusionRule(base, 'mac-vendor', 'Polycom')
  expect(ids(ruled)).toEqual(ids(base).filter((id) => id !== 'poly-vvx'))
  expect(rowOf(ruled, RUCKUS)).toEqual(rowOf(base, RUCKUS))
  // With the rule taken away the phones are monitored again, and the table is as it was.
  expect(profileRows(removeExclusionRule(ruled, 'rule-4'))).toEqual(profileRows(base)) // after the sample's three

  // Ignoring 7 of the 192 Ruckus ICX switches leaves 185 monitored, and no other row changes.
  const ruckus = idsOf(base, RUCKUS)
  expect(ruckus).toHaveLength(192)
  const someIgnored = setMonitorMode(base, ruckus.slice(0, 7), 'ignored')
  expect(rowOf(someIgnored, RUCKUS)).toEqual({ ...rowOf(base, RUCKUS), devices: 185 })
  expect(rowOf(someIgnored, 'cisco-asa')).toEqual(rowOf(base, 'cisco-asa'))
  // A switch monitored with Ping only is still monitored.
  expect(rowOf(setMonitorMode(base, ruckus.slice(0, 7), 'ping'), RUCKUS).devices).toBe(192)

  // With all 192 ignored the profile is used by none. With no interval set it drops out of the table.
  expect(ids(setMonitorMode(base, ruckus, 'ignored'))).not.toContain(RUCKUS)
  // With an interval of 120 s it is the customer's own, and its row stays, with 0 and last of the table.
  const slowAndIgnored = setMonitorMode(setProfilePolling(base, RUCKUS, 120), ruckus, 'ignored')
  expect(rowOf(slowAndIgnored, RUCKUS)).toEqual({
    ...rowOf(base, RUCKUS), devices: 0, polling: 120, source: 'customized',
    sourceText: 'Customized · your account', reset: 'standard',
  })
  expect(ids(slowAndIgnored).slice(-1)).toEqual([RUCKUS])
  expect(profileRows(slowAndIgnored)).toHaveLength(31)
})

test('the counts add up to the devices the Devices table monitors', () => {
  const base = discovered()
  const total = (s: NetworkAgentState) => profileRows(s).reduce((sum, row) => sum + row.devices, 0)
  const monitored = (s: NetworkAgentState) =>
    deviceRows(s, '', 'all').filter((row) => row.monitoring !== '—').length

  // A range rule removes 232 devices, and 7 Ruckus switches are ignored besides.
  const ranged = addExclusionRule(base, 'range', '10.64.60.0/24')
  const s = setMonitorMode(ranged, idsOf(base, RUCKUS).slice(0, 7), 'ignored')
  expect(monitored(s)).toBeLessThanOrEqual(9870 - 232)
  expect(total(s)).toBe(monitored(s))

  // A phone that is ignored and also removed by a rule is left out once, not twice.
  const phones = setMonitorMode(base, idsOf(base, 'poly-vvx'), 'ignored')
  const both = addExclusionRule(phones, 'mac-vendor', 'Polycom')
  expect(total(both)).toBe(9870 - 5030)
  expect(monitored(both)).toBe(9870 - 5030)

  // The standard profiles stay in order of the devices monitored. With 4,500 of its 5,030 phones
  // ignored, Poly VVX has 530 left and comes after the profiles used by 720 and 600.
  const fewer = setMonitorMode(base, idsOf(base, 'poly-vvx').slice(0, 4500), 'ignored')
  const order = profileRows(fewer).map((row) => row.id)
  expect(rowOf(fewer, 'poly-vvx').devices).toBe(530)
  expect(order.slice(3, 5)).toEqual(['ruckus-r-series', 'servertech-pro2'])
  expect(order.indexOf('poly-vvx')).toBeGreaterThan(4)
})

test('the Ruckus ICX switches row', () => {
  const base = discovered()
  const standard: ProfileRow = {
    id: 'ruckus-icx', name: 'Ruckus ICX switches', devices: 192, model: 'ICX 7150-48P',
    metrics: 110, customMetrics: 0, polling: 60, source: 'standard', draftPr: null,
    sourceText: 'Standard', draftNote: null, action: 'customize', reset: null,
  }
  expect(rowOf(base, RUCKUS)).toEqual(standard)

  // An interval of 120 s makes it the customer's: its metrics are the standard profile's, none added.
  const slower = setProfilePolling(base, RUCKUS, 120)
  expect(rowOf(slower, RUCKUS)).toEqual({
    ...standard, polling: 120, source: 'customized', sourceText: 'Customized · your account',
    reset: 'standard',
  })
  expect(rowOf(slower, 'cisco-asa')).toMatchObject({ polling: 60, source: 'standard', reset: null })

  // Reset removes the interval, and the row is the standard one again.
  const back = resetProfile(slower, RUCKUS)
  expect(back.profiles.polling).toEqual({})
  expect(rowOf(back, RUCKUS)).toEqual(standard)
})

// The state with these models at a stage of their draft. A scan that is skipped to the end leaves
// every model waiting, so a test that needs a draft built or under way sets the stage itself. Only the
// stage is set: no ticks are done in it, and the pull request has not merged.
function atStage(s: NetworkAgentState, stage: DraftStage, ...ids: DraftModelId[]): NetworkAgentState {
  const drafts = { ...s.drafts }
  for (const id of ids) drafts[id] = { stage, ticksInStage: 0, merged: false }
  return { ...s, drafts }
}

// The drafts of these models are built: each model is monitoring, and its pull request is open.
const built = (s: NetworkAgentState, ...ids: DraftModelId[]) => atStage(s, 'monitoring', ...ids)

// The three draft models, in the order of the catalog.
const MODELS: DraftModelId[] = DRAFT_MODELS.map(({ id }) => id)

test('a draft row before its draft is built', () => {
  const base = discovered()
  const [ruckus, lte] = DRAFT_MODELS
  const building: ProfileRow = {
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF (draft)', devices: 48, model: 'ICX 8200-48PF',
    metrics: ruckus.metrics, customMetrics: 0, polling: 60, source: 'draft', draftPr: null,
    sourceText: 'Draft · being built', draftNote: null, action: null, reset: null,
  }

  // Until the model is monitoring there is no pull request and nothing to open, at any stage before it.
  for (const stage of ['waiting', 'walk', 'draft'] as const) {
    expect(rowOf(atStage(base, stage, ruckus.id), ruckus.id), stage).toEqual(building)
  }
  // At monitoring the pull request is open and the draft opens in the editor.
  expect(rowOf(built(base, ruckus.id), ruckus.id)).toEqual({
    ...building, draftPr: 482, sourceText: 'Draft · PR #482 open · your account', action: 'view-draft',
  })
  // Each model's row follows its own stage.
  const mixed = atStage(built(base, ruckus.id), 'walk', lte.id)
  expect(rowOf(mixed, ruckus.id)).toMatchObject({ draftPr: 482, action: 'view-draft' })
  expect(rowOf(mixed, lte.id)).toMatchObject({
    sourceText: 'Draft · being built', draftPr: null, draftNote: null, action: null,
  })
})

test('a Customized draft before its draft is built names no pull request', () => {
  const base = discovered()
  const [ruckus, lte] = DRAFT_MODELS
  const edited = saveCustomizedProfile(
    atStage(base, 'draft', ruckus.id), ruckus.id, customizedOf(ruckus.metrics + 3, 3),
  )

  // It is the customer's own and can be reset to the draft, but there is no pull request to name yet.
  expect(rowOf(edited, ruckus.id)).toEqual({
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF (draft)', devices: 48, model: 'ICX 8200-48PF',
    metrics: ruckus.metrics + 3, customMetrics: 3, polling: 60, source: 'customized', draftPr: null,
    sourceText: 'Customized · your account', draftNote: null, action: null, reset: 'draft',
  })
  // An interval alone makes it the customer's own, and it names no pull request either.
  expect(rowOf(setProfilePolling(atStage(base, 'walk', lte.id), lte.id, 300), lte.id)).toMatchObject({
    source: 'customized', draftPr: null, draftNote: null, action: null, reset: 'draft',
  })
  // Once the model is monitoring the note and the button are there.
  expect(rowOf(built(edited, ruckus.id), ruckus.id)).toMatchObject({
    source: 'customized', draftPr: 482, draftNote: 'Draft · PR #482 open', action: 'view-draft',
  })
})

test("rows that can't open in the editor have no action", () => {
  const s = built(discovered(), ...MODELS)
  const rows = profileRows(s)
  const closed = rows.filter((row) => editorTargetFor(s, row.id) === null)

  // The editor opens the Ruckus ICX switches and the three drafts, so 27 of the 31 rows are not its.
  expect(rows).toHaveLength(31)
  expect(closed).toHaveLength(27)
  expect(closed.every((row) => row.action === null)).toBe(true)
  // The four that open have a button: View draft for each draft, and Customize for the standard one.
  expect(rows.filter((row) => row.action !== null).map((row) => [row.id, row.action])).toEqual([
    ['ruckus-icx-8200-48pf', 'view-draft'], ['northlink-lte-200', 'view-draft'],
    ['voltrix-pdu-24', 'view-draft'], ['ruckus-icx', 'customize'],
  ])
  // A profile of the others that the customer has changed has none either.
  expect(rowOf(setProfilePolling(s, 'cisco-asa', 300), 'cisco-asa')).toMatchObject({
    source: 'customized', action: null,
  })
  // Before the drafts are built, only the standard profile has a button.
  const early = profileRows(discovered())
  expect(early.filter((row) => row.action !== null).map((row) => row.id)).toEqual(['ruckus-icx'])
})

test('a draft row', () => {
  const s = built(discovered(), ...MODELS)
  const [ruckus, lte, pdu] = DRAFT_MODELS

  // The metrics are the draft's own, with none counted as custom.
  expect(rowOf(s, ruckus.id)).toEqual({
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF (draft)', devices: 48, model: 'ICX 8200-48PF',
    metrics: ruckus.metrics, customMetrics: 0, polling: 60, source: 'draft', draftPr: 482,
    sourceText: 'Draft · PR #482 open · your account', draftNote: null, action: 'view-draft', reset: null,
  })
  // Each draft has its own pull request.
  expect(rowOf(s, lte.id)).toMatchObject({
    name: 'Northlink LTE-200 (draft)', model: 'LTE-200', metrics: lte.metrics, draftPr: 483,
    sourceText: 'Draft · PR #483 open · your account', action: 'view-draft',
  })
  expect(rowOf(s, pdu.id)).toMatchObject({
    name: 'Voltrix PDU-24 (draft)', model: 'PDU-24', metrics: pdu.metrics, draftPr: 484,
    sourceText: 'Draft · PR #484 open · your account', action: 'view-draft',
  })
})

test('a Customized profile', () => {
  const base = discovered()
  const saved = saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4))

  // The four IF-MIB counters: 114 metrics, 4 of them custom. The row holds both as numbers.
  expect(rowOf(saved, RUCKUS)).toEqual({
    id: 'ruckus-icx', name: 'Ruckus ICX switches', devices: 192, model: 'ICX 7150-48P',
    metrics: 114, customMetrics: 4, polling: 60, source: 'customized', draftPr: null,
    sourceText: 'Customized · your account', draftNote: null, action: 'customize', reset: 'standard',
  })
  expect(profileRows(saved)).toHaveLength(31)
  // The interval is the profile's own, and kept beside the saved profile.
  expect(rowOf(setProfilePolling(saved, RUCKUS, 300), RUCKUS)).toMatchObject({
    polling: 300, metrics: 114, customMetrics: 4, source: 'customized',
  })

  // Reset removes the saved profile: it is Standard with 110 again, and opens from the data's start.
  const reset = resetProfile(saved, RUCKUS)
  expect(rowOf(reset, RUCKUS)).toEqual(rowOf(base, RUCKUS))
  expect(rowOf(reset, RUCKUS)).toMatchObject({ metrics: 110, customMetrics: 0, sourceText: 'Standard' })
  expect(editorTargetFor(reset, RUCKUS)?.selection).toBeNull()
})

test('a Customized draft', () => {
  const base = built(discovered(), ...MODELS)
  const [ruckus, lte] = DRAFT_MODELS
  const saved = saveCustomizedProfile(base, ruckus.id, customizedOf(ruckus.metrics + 3, 3))

  // The draft is built and its pull request is still open, so it is named under the source.
  expect(rowOf(saved, ruckus.id)).toEqual({
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF (draft)', devices: 48, model: 'ICX 8200-48PF',
    metrics: ruckus.metrics + 3, customMetrics: 3, polling: 60, source: 'customized', draftPr: 482,
    sourceText: 'Customized · your account', draftNote: 'Draft · PR #482 open', action: 'view-draft',
    reset: 'draft',
  })
  // Reset gives the draft back: its own metrics and the source of a draft.
  expect(rowOf(resetProfile(saved, ruckus.id), ruckus.id)).toEqual(rowOf(base, ruckus.id))

  // An interval alone makes a draft the customer's too, with the draft's metrics and none custom.
  const slower = setProfilePolling(base, lte.id, 300)
  expect(rowOf(slower, lte.id)).toMatchObject({
    metrics: lte.metrics, customMetrics: 0, polling: 300, source: 'customized',
    sourceText: 'Customized · your account', draftNote: 'Draft · PR #483 open', reset: 'draft',
  })
  expect(rowOf(resetProfile(slower, lte.id), lte.id)).toEqual(rowOf(base, lte.id))
  // The other drafts are as they were.
  expect(rowOf(slower, ruckus.id)).toEqual(rowOf(base, ruckus.id))
})

// The pull requests of these drafts merge. A model has to be monitoring for that, which a state that
// skipped to the end of discovery has not got to, so each one is built first.
function merged(s: NetworkAgentState, ...ids: DraftModelId[]): NetworkAgentState {
  return ids.reduce((state, id) => mergeDraftPr(built(state, id), id), s)
}

test('a merged draft\'s row is a standard profile\'s: its standard name, no pull request, Customize', () => {
  const base = built(discovered(), ...MODELS)
  const [ruckus, lte, pdu] = DRAFT_MODELS
  const s = merged(base, ruckus.id)

  expect(rowOf(s, ruckus.id)).toEqual({
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF', devices: 48, model: 'ICX 8200-48PF',
    metrics: ruckus.metrics, customMetrics: 0, polling: 60, source: 'standard', draftPr: null,
    sourceText: 'Standard', draftNote: null, action: 'customize', reset: null,
  })
  // Before the merge the same row was a draft, with View draft.
  expect(rowOf(base, ruckus.id)).toMatchObject({ source: 'draft', draftPr: 482, action: 'view-draft' })
  // The table has the same rows in the same order: a merge changes the row and does not move it.
  expect(profileRows(s)).toHaveLength(31)
  expect(profileRows(s).map((row) => row.id)).toEqual(profileRows(base).map((row) => row.id))
  // The other two drafts are as they were, until their pull requests merge.
  expect(rowOf(s, lte.id)).toEqual(rowOf(base, lte.id))
  expect(rowOf(s, pdu.id)).toEqual(rowOf(base, pdu.id))
  expect(rowOf(merged(s, lte.id, pdu.id), pdu.id)).toMatchObject({
    name: 'Voltrix PDU-24', draftPr: null, sourceText: 'Standard', action: 'customize',
  })
})

test('a merged flag saved at the draft stage leaves the row a draft\'s', () => {
  // Only a model that is monitoring can merge, but a saved state may carry the flag on an earlier stage.
  const base = discovered()
  const [ruckus] = DRAFT_MODELS
  const early: NetworkAgentState = {
    ...base,
    drafts: { ...base.drafts, [ruckus.id]: { stage: 'draft', ticksInStage: 1, merged: true } },
  }

  // The model has not got to monitoring, so its row is a draft that is being built, as the row of a
  // model that is waiting is. Its flag changes nothing.
  expect(rowOf(early, ruckus.id)).toMatchObject({
    name: 'RUCKUS ICX 8200-48PF (draft)', source: 'draft', sourceText: 'Draft · being built',
    draftPr: null, action: null,
  })
  expect(rowOf(early, ruckus.id)).toEqual(rowOf(base, ruckus.id))
})

test('a Customized copy of a draft stays Customized when its pull request merges', () => {
  const base = built(discovered(), ...MODELS)
  const [ruckus, lte] = DRAFT_MODELS
  const saved = saveCustomizedProfile(base, ruckus.id, customizedOf(ruckus.metrics + 3, 3))
  expect(rowOf(saved, ruckus.id)).toMatchObject({ draftNote: 'Draft · PR #482 open', reset: 'draft' })

  const s = merged(saved, ruckus.id)

  // Still the customer's own, with the metrics they added, and with the standard name. The draft note
  // goes with the pull request, and a reset gives back the standard profile.
  expect(rowOf(s, ruckus.id)).toEqual({
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF', devices: 48, model: 'ICX 8200-48PF',
    metrics: ruckus.metrics + 3, customMetrics: 3, polling: 60, source: 'customized', draftPr: null,
    sourceText: 'Customized · your account', draftNote: null, action: 'customize', reset: 'standard',
  })
  expect(s.profiles.customized).toBe(saved.profiles.customized) // the saved copy is not touched
  expect(rowOf(resetProfile(s, ruckus.id), ruckus.id)).toEqual(rowOf(merged(base, ruckus.id), ruckus.id))

  // An interval alone makes a draft the customer's own too, and a merge leaves it so.
  expect(rowOf(merged(setProfilePolling(base, lte.id, 300), lte.id), lte.id)).toMatchObject({
    name: 'Northlink LTE-200', polling: 300, metrics: lte.metrics, customMetrics: 0, source: 'customized',
    sourceText: 'Customized · your account', draftPr: null, draftNote: null, reset: 'standard',
  })
})

test('keeps a Customized profile with no device found', () => {
  // A scan of 10.10.0.0/16 alone finds 3,024 devices, 2,920 of them monitored, of 20 profiles. It finds
  // no Ruckus ICX switch that is monitored (the lab's 8 are excluded), no Poly phone, and no device of
  // the Ruckus 8200 and the LTE draft models, but the Voltrix PDUs.
  const sample = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
  const scan = skipDiscovery(startDiscovery(setTargetsText(sample, '10.10.0.0/16')))
  // An earlier scan built the LTE draft, and a narrower scan leaves it built.
  const narrow = built(scan, LTE)
  const ids = (s: NetworkAgentState) => profileRows(s).map((row) => row.id)

  expect(foundDevices(narrow)).toHaveLength(3024)
  expect(profileRows(narrow)).toHaveLength(20)
  expect(ids(narrow)).toContain('voltrix-pdu-24')
  for (const id of [RUCKUS, 'poly-vvx', LTE, 'ruckus-icx-8200-48pf']) expect(ids(narrow)).not.toContain(id)

  // A profile and a draft the customer changed, and a profile with only an interval set.
  const ruckusChanged = saveCustomizedProfile(narrow, RUCKUS, customizedOf(114, 4))
  const s = setProfilePolling(saveCustomizedProfile(ruckusChanged, LTE, customizedOf(40, 5)), 'poly-vvx', 120)
  const rows = profileRows(s)

  // Each is listed with no device. The draft stays among the drafts, in the catalog's order, and the
  // two standard profiles come after the others, by name.
  expect(rows).toHaveLength(23)
  expect(rows.slice(0, 2).map((row) => [row.id, row.devices])).toEqual([[LTE, 0], ['voltrix-pdu-24', 40]])
  expect(rows.slice(-2).map((row) => [row.id, row.devices, row.source])).toEqual([
    ['poly-vvx', 0, 'customized'], [RUCKUS, 0, 'customized'],
  ])
  expect(rowOf(s, RUCKUS)).toMatchObject({
    devices: 0, model: 'ICX 7150-48P', metrics: 114, customMetrics: 4, action: 'customize', reset: 'standard',
  })
  expect(rowOf(s, LTE)).toMatchObject({
    devices: 0, metrics: 40, customMetrics: 5, draftNote: 'Draft · PR #483 open', reset: 'draft',
  })
  // Once reset they are not Customized, and with no device found there is nothing to list.
  expect(ids(resetProfile(resetProfile(resetProfile(s, RUCKUS), LTE), 'poly-vvx'))).toEqual(ids(narrow))
})

test('a merged draft with no device found is listed only while it is the customer\'s own', () => {
  // The same scan of 10.10.0.0/16 alone: the Voltrix PDUs are found and the Northlink LTE routers not.
  const sample = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
  const narrow = skipDiscovery(startDiscovery(setTargetsText(sample, '10.10.0.0/16')))
  const ids = (s: NetworkAgentState) => profileRows(s).map((row) => row.id)
  const [, lte] = DRAFT_MODELS

  expect(ids(merged(narrow, lte.id))).not.toContain(lte.id)
  const changed = merged(saveCustomizedProfile(narrow, lte.id, customizedOf(40, 5)), lte.id)
  expect(rowOf(changed, lte.id)).toMatchObject({
    name: 'Northlink LTE-200', devices: 0, source: 'customized', draftNote: null, reset: 'standard',
  })
  expect(ids(resetProfile(changed, lte.id))).not.toContain(lte.id)
})

test('lists what discovery has found so far', () => {
  expect(profileRows(initialState())).toEqual([])

  let s = startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(initialState()))))
  expect(profileRows(s)).toEqual([])
  for (let tick = 0; tick < 12; tick++) s = advanceDiscovery(s)
  const rows = profileRows(s)

  // Part of the devices are found, and so only some of the profiles are listed.
  expect(foundDevices(s).length).toBeGreaterThan(0)
  expect(foundDevices(s).length).toBeLessThan(10214)
  expect(rows.length).toBeGreaterThan(0)
  expect(rows.length).toBeLessThan(31)
  expect(rows.every((row) => row.devices > 0)).toBe(true)
  expect(rows.reduce((sum, row) => sum + row.devices, 0)).toBe(foundDevices(s).length)
})

test('works the rows out once for a state', () => {
  const s = discovered()
  const rows = profileRows(s)

  expect(profileRows(s)).toBe(rows)
  // A new state has rows of its own, and the old state keeps its.
  const next = setProfilePolling(s, RUCKUS, 120)
  expect(profileRows(next)).not.toBe(rows)
  expect(profileRows(s)).toBe(rows)
  expect(rowOf(s, RUCKUS).polling).toBe(60)
})

test('resets a profile: its saved selection and its interval go, the others stay', () => {
  const base = discovered()
  const both = setProfilePolling(saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4)), RUCKUS, 120)
  const other = setProfilePolling(saveCustomizedProfile(both, LTE, customizedOf(40, 5)), 'cisco-asa', 300)
  const onlySelection = saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4))
  const onlyInterval = setProfilePolling(base, RUCKUS, 30)
  const nothing = { customized: {}, polling: {} }

  // Both go together, and so does either one of them when it is the only one.
  expect(resetProfile(both, RUCKUS).profiles).toEqual(nothing)
  expect(resetProfile(onlySelection, RUCKUS).profiles).toEqual(nothing)
  expect(resetProfile(onlyInterval, RUCKUS).profiles).toEqual(nothing)
  // The profiles that are not reset keep what they had.
  expect(resetProfile(other, RUCKUS).profiles).toEqual({
    customized: { [LTE]: customizedOf(40, 5) }, polling: { 'cisco-asa': 300 },
  })
  expect(resetProfile(other, 'cisco-asa').profiles.polling).toEqual({ 'ruckus-icx': 120 })
  expect(other.profiles.customized[RUCKUS]).toBeDefined() // the state it was given is not changed
  expect(profilePolling(other, RUCKUS)).toBe(120)
})

test('reset gives back the same state when there is nothing to reset', () => {
  const base = discovered()
  const s = setProfilePolling(saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4)), 'cisco-asa', 300)

  expect(resetProfile(base, RUCKUS)).toBe(base)
  expect(resetProfile(s, LTE)).toBe(s)
  expect(resetProfile(s, 'poly-vvx')).toBe(s)
  // Nor is a name that is no profile's, including those every object has.
  for (const id of ['', 'nope', 'constructor', '__proto__', 'toString']) expect(resetProfile(s, id)).toBe(s)
  // After a reset there is nothing left to reset.
  const reset = resetProfile(s, RUCKUS)
  expect(resetProfile(reset, RUCKUS)).toBe(reset)
})

// What a profile ships with is what its data file starts with: the metrics of the OIDs the data
// picks, and of the base profiles it applies. The counts in the catalog are checked against the files
// the editor opens them with, so a change to a file shows up here.
test('draft metric counts match their data', () => {
  const s = discovered()

  for (const model of DRAFT_MODELS) {
    const data = dataOf(s, model.id)
    const start = startSelectionOf(data)
    const { metrics, customMetrics } = selectionCounts(data, start)

    expect(customMetrics, `${model.id}: metrics its start has added by hand`).toBe(0)
    expect(start.selected_oids, `${model.id}: OIDs its start picks`).toHaveLength(model.oidsPicked)
    expect(
      model.metrics,
      `DRAFT_MODELS says ${model.id} collects ${model.metrics} metrics, but its data file starts with ${metrics}`,
    ).toBe(metrics)
  }
})

test('the Ruckus ICX switches count is the start of the data they open on', () => {
  const data = dataOf(discovered(), RUCKUS)
  const start = startSelectionOf(data)
  const { metrics } = selectionCounts(data, start)
  const says = STANDARD_PROFILES.find(({ id }) => id === RUCKUS)?.metrics

  // The 23 metrics among the 41 picks and the 87 of the six applied base profiles.
  expect(start.selected_oids).toHaveLength(41)
  expect(start.extends).toHaveLength(6)
  expect(says, `Ruckus ICX switches say ${says} metrics, but their data file starts with ${metrics}`).toBe(metrics)
  expect(metrics).toBe(110)
})

test("a data file's start: the OIDs it picks and the base profiles it applies", () => {
  const data: OidData = [
    { mib: 'M', group: 'g', oids: [
      { name: 'a', oid: '1.1', suggested_role: 'metric', auto_selected: true },
      { name: 'b', oid: '1.2', suggested_role: 'metric' }, // not picked
      { name: 'c', oid: '1.3', suggested_role: 'metric_tag', auto_selected: true },
      { name: 'd', oid: '1.4', auto_selected: true }, // no role: the editor takes it as a metric
      { name: 'e', oid: '1.1', suggested_role: 'metric', auto_selected: true }, // again: picked once
      { name: 'f', suggested_role: 'metric', auto_selected: true }, // no OID to pick
      // A base profile's OID is in through extends, and is not a pick even if the data flags it.
      { name: 'p', oid: '2.1', suggested_role: 'metric', origin: 'extends', extends_profile: 'p.yml',
        auto_selected: true },
      { name: 'q', oid: '2.2', origin: 'extends' }, // applied from a profile with no name
      { name: 'r', oid: '3.1', suggested_role: 'metric', origin: 'extends_available',
        extends_profile: 'r.yml' }, // available, not applied
    ] },
  ]
  const start = startSelectionOf(data)

  // The OIDs picked, in the order the data lists them, and only the base profiles that are applied.
  expect(start.selected_oids.map(({ oid, role }) => [oid, role])).toEqual([
    ['1.1', 'metric'], ['1.3', 'metric_tag'], ['1.4', 'metric'],
  ])
  expect(start.extends).toEqual(['p.yml', '(unknown)'])
  expect(start).toMatchObject({ version: 1, device: '', sys_object_id: '', static_tags: [] })
  // The metrics are a, d, p and q, none added by hand.
  expect(selectionCounts(data, start)).toEqual({ metrics: 4, customMetrics: 0 })
  expect(startSelectionOf([])).toEqual({
    version: 1, device: '', sys_object_id: '', selected_oids: [], extends: [], static_tags: [],
  })
})
