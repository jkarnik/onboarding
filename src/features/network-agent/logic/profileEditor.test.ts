import { afterEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeSelection } from '../data/normalizeProfiles'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import { closeEditors, openEditor, settle } from '../editor/editorTestHarness'
import type { CustomizedProfile, NetworkAgentState, SavedSelection } from '../types'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { connectInRegion, filledSample } from './testStates'
import type { OidData } from './profileEditor'
import {
  LOCAL_SUFFIX, backLabelFor, backPathFrom, editorPath, editorTargetFor, isProfileId, loadingLine,
  resetToStandard, saveCustomizedProfile, selectionCounts, startSelectionOf,
} from './profileEditor'
import { startSetup } from './setup'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this test.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const readData = (file: string): OidData =>
  JSON.parse(readFileSync(resolve(ROOT, 'public/profile-editor/oid-data', file), 'utf8'))

// A demo with the agent connected, the presenter's sample in step 2 and discovery run to the end,
// so every device is found.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(filledSample(connectInRegion(startSetup(initialState())))))

// A saved selection with only the parts a test cares about filled in.
const selectionOf = (more: Partial<SavedSelection> = {}): SavedSelection => ({
  version: 1,
  device: 'RUCKUS ICX 7150-48P',
  sys_object_id: '',
  selected_oids: [],
  extends: [],
  static_tags: [],
  ...more,
})
const customizedOf = (more: Partial<CustomizedProfile> = {}): CustomizedProfile => ({
  selection: selectionOf({ extends: ['_general/if-mib.yml'] }),
  metrics: 110,
  customMetrics: 0,
  ...more,
})

afterEach(closeEditors)

const RUCKUS_FILE = '/profile-editor/oid-data/ruckus-icx-8200-48pf.json'

test("opens the Ruckus profile from the file's start", () => {
  const s = discovered()
  const first = foundDevices(s).find((device) => device.profileId === 'ruckus-icx')
  if (first === undefined) throw new Error('Discovery found no Ruckus ICX switch')

  // The standard profile for the 7150, on the data of the 8200 draft, from the file's own start.
  expect(editorTargetFor(s, 'ruckus-icx')).toEqual({
    profileId: 'ruckus-icx',
    name: 'Ruckus ICX switches',
    dataFile: RUCKUS_FILE,
    // A walk is not of a model, so it has no sysObjectID of its own to send.
    device: { name: 'RUCKUS ICX 7150-48P', detail: `walk from ${first.hostname} (${first.ip})`, sysObjectId: '' },
    selection: null,
    // It is no draft, so no pull request has merged for it.
    merged: false,
  })
  expect(first.hostname).toMatch(/^[A-Z0-9-]+$/)
  expect(first.ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
})

test('walks from a Ruckus switch of the inventory before discovery has found one', () => {
  const target = editorTargetFor(initialState(), 'ruckus-icx')

  expect(target?.device.name).toBe('RUCKUS ICX 7150-48P')
  expect(target?.device.detail).toMatch(/^walk from [A-Z0-9-]+ \(\d+\.\d+\.\d+\.\d+\)$/)
  expect(target?.device.sysObjectId).toBe('')
})

// Every standard profile opens in the editor, on the one OID list there is (the Ruckus walk's), under its own
// name and with the device line of its own model.
test('every standard profile opens on the same OID data, under its own name', () => {
  const s = discovered()
  expect(STANDARD_PROFILES).toHaveLength(29)
  for (const profile of STANDARD_PROFILES) {
    const target = editorTargetFor(s, profile.id)
    expect(target, profile.id).not.toBeNull()
    expect(target).toMatchObject({
      profileId: profile.id,
      name: profile.name,
      dataFile: RUCKUS_FILE,
      selection: null,
      merged: false,
    })
    expect(target?.device.name).toBe(`${profile.vendor} ${profile.model}`)
    expect(target?.device.sysObjectId).toBe('')
    expect(target?.device.detail).toMatch(/^walk from [A-Za-z0-9_-]+ \(\d+\.\d+\.\d+\.\d+\)$/)
  }
})

test('a standard profile other than Ruckus keeps its own copy: saved, reopened under its Local name and reset', () => {
  const saved = customizedOf()
  const s = saveCustomizedProfile(discovered(), 'cisco-isr-4000', saved)

  expect(editorTargetFor(s, 'cisco-isr-4000')?.selection).toEqual(saved.selection)
  expect(editorTargetFor(s, 'cisco-isr-4000')?.name).toBe('Cisco ISR 4000 routers (Acme)')
  // Another profile on the same data is not touched by it.
  expect(editorTargetFor(s, 'juniper-mx')?.selection).toBeNull()
  expect(editorTargetFor(s, 'ruckus-icx')?.selection).toBeNull()
  expect(editorTargetFor(resetToStandard(s, 'cisco-isr-4000'), 'cisco-isr-4000')?.name).toBe('Cisco ISR 4000 routers')
})

test('reopens a Customized profile', () => {
  const saved = customizedOf()
  const s = saveCustomizedProfile(discovered(), 'ruckus-icx', saved)

  expect(editorTargetFor(s, 'ruckus-icx')?.selection).toEqual(saved.selection)
  // Only that profile reopens from it: the draft on the same data file keeps its own start.
  expect(editorTargetFor(s, 'ruckus-icx-8200-48pf')?.selection).toBeNull()
  expect(editorTargetFor(s, 'northlink-lte-200')?.selection).toBeNull()
})

test("opens a customized standard profile as the customer's Local profile, under its Local name", () => {
  const s = saveCustomizedProfile(discovered(), 'ruckus-icx', customizedOf())

  // Until the customer has a copy of it, the editor opens the standard profile under its own name.
  expect(LOCAL_SUFFIX).toBe(' (Acme)')
  expect(editorTargetFor(discovered(), 'ruckus-icx')?.name).toBe('Ruckus ICX switches')
  expect(editorTargetFor(s, 'ruckus-icx')?.name).toBe('Ruckus ICX switches (Acme)')
  // The Local name is that of a copy of a standard profile. A draft keeps its own names.
  const draft = saveCustomizedProfile(s, 'northlink-lte-200', customizedOf())
  expect(editorTargetFor(draft, 'northlink-lte-200')?.name).toBe('Northlink LTE-200 (draft)')
  // With the copy reset, the profile is the standard one again.
  expect(editorTargetFor(resetToStandard(s, 'ruckus-icx'), 'ruckus-icx')?.name).toBe('Ruckus ICX switches')
})

test('opens each draft with its sysObjectID', () => {
  expect(DRAFT_MODELS).toHaveLength(4)
  for (const model of DRAFT_MODELS) {
    expect(editorTargetFor(initialState(), model.id)).toEqual({
      profileId: model.id,
      name: model.draftName,
      dataFile: `/profile-editor/oid-data/${model.id}.json`,
      device: {
        name: `${model.vendor} ${model.model}`,
        detail: `sysObjectID: ${model.sysObjectId}`,
        sysObjectId: model.sysObjectId,
      },
      selection: null,
      // None of the drafts has merged in a new demo.
      merged: false,
    })
  }
  expect(editorTargetFor(initialState(), 'northlink-lte-200')?.device).toEqual({
    name: 'Northlink LTE-200',
    detail: 'sysObjectID: 1.3.6.1.4.1.65001.1.200',
    sysObjectId: '1.3.6.1.4.1.65001.1.200',
  })
  expect(editorTargetFor(initialState(), 'linkwave-ax3000')?.device).toEqual({
    name: 'Linkwave AX3000',
    detail: 'sysObjectID: 1.3.6.1.4.1.65003.1.3000',
    sysObjectId: '1.3.6.1.4.1.65003.1.3000',
  })
})

test("reopens a draft's Customized copy, and no other draft's", () => {
  const saved = customizedOf({ selection: selectionOf({ device: 'Voltrix PDU-24', sys_object_id: '1.3.6.1.4.1.65002.2.24' }) })
  const s = saveCustomizedProfile(initialState(), 'voltrix-pdu-24', saved)

  expect(editorTargetFor(s, 'voltrix-pdu-24')?.selection).toEqual(saved.selection)
  expect(editorTargetFor(s, 'northlink-lte-200')?.selection).toBeNull()
  // The draft itself is untouched by the copy.
  expect(s.drafts).toEqual(initialState().drafts)
})

// A state in which this model's draft is built: the model is monitoring, so its pull request is open.
function built(id: DraftModelId): NetworkAgentState {
  const s = initialState()
  return { ...s, drafts: { ...s.drafts, [id]: { stage: 'monitoring', ticksInStage: 0, merged: false } } }
}
// The same, and the pull request has merged.
const merged = (id: DraftModelId): NetworkAgentState => mergeDraftPr(built(id), id)

test('a merged draft opens as a standard profile', () => {
  const [ruckus] = DRAFT_MODELS
  const draft = editorTargetFor(built(ruckus.id), ruckus.id)
  const standard = editorTargetFor(merged(ruckus.id), ruckus.id)
  if (draft === null || standard === null) throw new Error('The Ruckus draft has no target')

  // While its pull request is open it is a draft, and the frame says it is opening one.
  expect(draft.name).toBe('RUCKUS ICX 8200-48PF (draft)')
  expect(loadingLine(draft)).toBe('Opening the draft…')
  // Once the pull request has merged it is a standard profile: it has the standard name, and the
  // frame says it is opening a profile.
  expect(standard.name).toBe('RUCKUS ICX 8200-48PF')
  expect(loadingLine(standard)).toBe('Opening the profile…')
  // It opens on the same data and the same device line as it did as a draft.
  expect(standard.dataFile).toBe(draft.dataFile)
  expect(standard.device).toEqual(draft.device)
  expect(standard.selection).toBeNull()
})

test("a merged draft's copy is the Local profile of the Standard one unless the draft was changed before the merge", () => {
  const [ruckus] = DRAFT_MODELS
  const copy = customizedOf()

  // Saved after the merge, the copy customizes the Standard profile, which the editor titles as it
  // does any other: with the Local name.
  const after = saveCustomizedProfile(merged(ruckus.id), ruckus.id, copy)
  expect(editorTargetFor(after, ruckus.id)?.name).toBe(`RUCKUS ICX 8200-48PF${LOCAL_SUFFIX}`)
  // Saved before it, the copy is the draft changed, and the draft stays the customer's own Local
  // profile: it loses its "(draft)" with the merge, and has no Local name.
  const before = saveCustomizedProfile(built(ruckus.id), ruckus.id, copy)
  expect(editorTargetFor(before, ruckus.id)?.name).toBe('RUCKUS ICX 8200-48PF (draft)')
  expect(editorTargetFor(mergeDraftPr(before, ruckus.id), ruckus.id)?.name).toBe('RUCKUS ICX 8200-48PF')
  // Giving the copy up makes it the Standard profile's again.
  expect(editorTargetFor(resetToStandard(after, ruckus.id), ruckus.id)?.name).toBe('RUCKUS ICX 8200-48PF')
})

test('a draft is named for its model only once its own pull request has merged', () => {
  // The models the first discovery finds; the scheduled one has no device until its event.
  const found = DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery')
  expect(found).toHaveLength(3)
  for (const { id, vendor, model, draftName } of found) {
    expect(editorTargetFor(built(id), id)?.name, id).toBe(draftName)
    expect(editorTargetFor(merged(id), id)?.name, id).toBe(`${vendor} ${model}`)
    // The merge of another model's pull request does not change this one.
    for (const other of DRAFT_MODELS.filter((candidate) => candidate.id !== id)) {
      const target = editorTargetFor(merged(other.id), id)
      if (target === null) throw new Error(`${id} has no target`)
      expect(target.name, `${id} after ${other.id} merged`).toBe(draftName)
      expect(loadingLine(target), `${id} after ${other.id} merged`).toBe('Opening the draft…')
    }
  }
  // The standard Ruckus profile is no draft's, and a merge does not rename it.
  expect(editorTargetFor(merged('ruckus-icx-8200-48pf'), 'ruckus-icx')?.name).toBe('Ruckus ICX switches')
})

test('a merged flag saved at an earlier stage is not a merge, so the draft opens as a draft', () => {
  const s = initialState()
  const early: NetworkAgentState = {
    ...s,
    drafts: { ...s.drafts, 'ruckus-icx-8200-48pf': { stage: 'draft', ticksInStage: 1, merged: true } },
  }
  const target = editorTargetFor(early, 'ruckus-icx-8200-48pf')
  if (target === null) throw new Error('The Ruckus draft has no target')

  expect(target.name).toBe('RUCKUS ICX 8200-48PF (draft)')
  expect(loadingLine(target)).toBe('Opening the draft…')
})

test('has no target for an id that is no profile', () => {
  const s = discovered()
  // Not for an id nothing has, including the names every object has.
  for (const id of ['', 'nope', 'constructor', '__proto__', 'toString', 'RUCKUS-ICX']) {
    expect(editorTargetFor(s, id)).toBeNull()
  }
})

test('saves a Customized profile and resets it to the standard one', () => {
  const s0 = discovered()
  const saved = customizedOf()
  const s1 = saveCustomizedProfile(s0, 'ruckus-icx', saved)

  expect(s1.profiles.customized).toEqual({ 'ruckus-icx': saved })
  // The state it was given is not changed, and nothing else in the new one is.
  expect(s0.profiles.customized).toEqual({})
  expect(s1.discovery).toBe(s0.discovery)
  expect(s1.review).toBe(s0.review)

  // A second profile joins the first; saving the first again replaces it.
  const other = customizedOf({ metrics: 40, customMetrics: 2 })
  const s2 = saveCustomizedProfile(s1, 'northlink-lte-200', other)
  const changed = customizedOf({ metrics: 111, customMetrics: 1 })
  const s3 = saveCustomizedProfile(s2, 'ruckus-icx', changed)
  expect(s3.profiles.customized).toEqual({ 'ruckus-icx': changed, 'northlink-lte-200': other })

  // Resetting removes that one profile and leaves the others.
  const s4 = resetToStandard(s3, 'ruckus-icx')
  expect(s4.profiles.customized).toEqual({ 'northlink-lte-200': other })
  expect(s3.profiles.customized['ruckus-icx']).toEqual(changed)
})

test('passes over an id that is not a profile, which could not be kept', () => {
  const s = discovered()

  for (const id of ['banana', '', 'constructor', '__proto__', 'toString']) {
    expect(saveCustomizedProfile(s, id, customizedOf())).toBe(s)
  }
  expect(isProfileId('ruckus-icx')).toBe(true)
  expect(isProfileId('voltrix-pdu-24')).toBe(true)
  expect(isProfileId('cisco-asa')).toBe(true) // a profile, though one the editor does not open yet
  expect(isProfileId('banana')).toBe(false)
  // All 28 standard profiles and 3 drafts.
  expect([...STANDARD_PROFILES, ...DRAFT_MODELS].every(({ id }) => isProfileId(id))).toBe(true)
})

test('save and reset return the same state when nothing changes', () => {
  const s0 = discovered()
  const saved = customizedOf()
  const s1 = saveCustomizedProfile(s0, 'ruckus-icx', saved)

  // The same profile again, or an equal copy of it, is no change.
  expect(saveCustomizedProfile(s1, 'ruckus-icx', saved)).toBe(s1)
  expect(saveCustomizedProfile(s1, 'ruckus-icx', JSON.parse(JSON.stringify(saved)))).toBe(s1)
  // A change anywhere in it is one.
  expect(saveCustomizedProfile(s1, 'ruckus-icx', { ...saved, customMetrics: 1 })).not.toBe(s1)
  const moved = { ...saved, selection: { ...saved.selection, extends: [] } }
  expect(saveCustomizedProfile(s1, 'ruckus-icx', moved)).not.toBe(s1)

  // Nothing to reset when the profile has no Customized copy, and not after the reset either.
  expect(resetToStandard(s0, 'ruckus-icx')).toBe(s0)
  expect(resetToStandard(s1, 'northlink-lte-200')).toBe(s1)
  const s2 = resetToStandard(s1, 'ruckus-icx')
  expect(s2).not.toBe(s1)
  expect(resetToStandard(s2, 'ruckus-icx')).toBe(s2)
  // A name every object has is not a profile that was saved.
  expect(resetToStandard(s1, 'constructor')).toBe(s1)
})

type DataOid = Record<string, unknown>
const allOids = (data: OidData): DataOid[] => data.flatMap((section) => section.oids)
const deviceOids = (data: OidData) =>
  allOids(data).filter((oid) => oid.origin !== 'extends' && oid.origin !== 'extends_available')
// The record a save holds for an OID picked with the role the data suggests.
const recordOf = (oid: DataOid) => ({ oid: oid.oid, name: oid.name, role: oid.suggested_role, selected: true })
const profilesOf = (data: OidData, origin: string): string[] => [
  ...new Set(allOids(data).filter((oid) => oid.origin === origin).map((oid) => String(oid.extends_profile))),
]
// How many metrics a base profile holds in the data.
const metricsOf = (data: OidData, profile: string): number =>
  allOids(data).filter((oid) => oid.extends_profile === profile && oid.suggested_role === 'metric').length
const IF_MIB_COUNTERS = ['ifInBroadcastPkts', 'ifInMulticastPkts', 'ifOutBroadcastPkts', 'ifOutMulticastPkts']

test("counts the Ruckus data's own start as 110 metrics, none added by hand", () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const start = startSelectionOf(data)

  // The 23 metrics among the 41 picks, and the 87 of the six applied profiles. The 18 tags among the
  // picks, and the 13 tags of the profiles, are not metrics.
  expect(start.selected_oids).toHaveLength(41)
  expect(start.extends).toHaveLength(6)
  expect(selectionCounts(data, start)).toEqual({ metrics: 110, customMetrics: 0 })
})

test('counts the four IF-MIB counters as 4 more metrics, all added by hand', () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const counters = deviceOids(data).filter((oid) => IF_MIB_COUNTERS.includes(String(oid.name)))
  const start = startSelectionOf(data)
  const selection = { ...start, selected_oids: [...start.selected_oids, ...counters.map(recordOf)] }

  expect(counters).toHaveLength(4)
  expect(selectionCounts(data, selection)).toEqual({ metrics: 114, customMetrics: 4 })
})

// The real editor, opened on the Ruckus data as the app opens it, saves with the four IF-MIB counters
// ticked. What it posts must pass the app's check as it is, and count as the Decisions say. Loading
// the real editor takes 1 to 3 s, and more when the machine is busy, so this test gets 20 s and not
// Vitest's 5.
test('counts what the real editor saves', async () => {
  const dataFile = 'ruckus-icx-8200-48pf.json'
  const device = { name: 'RUCKUS ICX 7150-48P', detail: 'walk from NY-NYC-HQ01-SW1 (10.64.1.2)' }
  const editor = await openEditor({ dataFile, device })
  for (const name of IF_MIB_COUNTERS) {
    const rows = [...editor.document.querySelectorAll('.oid-row')]
    const row = rows.find((r) => r.querySelector('.oid-name')?.textContent === name && r.querySelector('.oid-checkbox'))
    row?.querySelector<HTMLInputElement>('.oid-checkbox')?.click()
  }
  editor.document.querySelector<HTMLElement>('#sel-footer .primary')?.click()
  await settle()
  const posted = editor.messages.filter((message) => message.type === 'save')

  expect(posted).toHaveLength(1)
  const saved = normalizeSelection(posted[0].selection)
  expect(saved).toEqual(posted[0].selection)
  expect(saved?.selected_oids).toHaveLength(45)
  expect(saved?.sys_object_id).toBe('') // a walk, not a sysObjectID
  if (saved === null) throw new Error('The editor saved a selection the app cannot keep')
  expect(selectionCounts(readData(dataFile), saved)).toEqual({ metrics: 114, customMetrics: 4 })
}, 20_000)

// The real editor, opened on the LTE data, with one of its picked tags converted to a metric.
test('counts a tag converted in the real editor as a metric the customer added', async () => {
  const dataFile = 'northlink-lte-200.json'
  const editor = await openEditor({
    dataFile,
    device: { name: 'Northlink LTE-200', detail: 'sysObjectID: 1.3.6.1.4.1.65001.1.200' },
  })
  const items = [...editor.document.querySelectorAll('#selected-list .sel-item')]
  const band = items.find((item) => item.querySelector('.sel-item-info div')?.textContent === 'nlModemBand')
  band?.querySelector<HTMLElement>('.move-btn')?.click()
  editor.document.querySelector<HTMLElement>('#sel-footer .primary')?.click()
  await settle()
  const saved = normalizeSelection(editor.messages.find((message) => message.type === 'save')?.selection)

  if (saved === null) throw new Error('The editor saved a selection the app cannot keep')
  expect(saved.selected_oids).toHaveLength(27)
  expect(saved.sys_object_id).toBe('1.3.6.1.4.1.65001.1.200')
  expect(selectionCounts(readData(dataFile), saved)).toEqual({ metrics: 36, customMetrics: 1 })
})

test('counts the metrics of the base profiles in extends, and of no others', () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const start = startSelectionOf(data)
  const [available] = profilesOf(data, 'extends_available')

  // Taking the applied profiles out takes their metrics out, and adds none by hand.
  expect(selectionCounts(data, { ...start, extends: [] })).toEqual({ metrics: 23, customMetrics: 0 })
  expect(metricsOf(data, available)).toBeGreaterThan(0)
  // A profile the customer adds counts with its metrics, and one the data does not have counts for none.
  expect(selectionCounts(data, { ...start, extends: [...start.extends, available] }).metrics)
    .toBe(110 + metricsOf(data, available))
  expect(selectionCounts(data, { ...start, extends: [...start.extends, 'nope.yml'] }))
    .toEqual({ metrics: 110, customMetrics: 0 })
})

// A base profile the customer ticks from the ones the data offers is added by hand, with all its metrics.
test('counts the metrics of an available base profile in both counts, as added by hand', () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const start = startSelectionOf(data)
  const counters = deviceOids(data).filter((oid) => IF_MIB_COUNTERS.includes(String(oid.name)))
  const available = profilesOf(data, 'extends_available')
  const withCounters = (selection: SavedSelection) =>
    ({ ...selection, selected_oids: [...selection.selected_oids, ...counters.map(recordOf)] })

  // The five profiles the data offers and does not apply hold 9, 2, 14, 8 and 6 metrics.
  expect(available.map((profile) => metricsOf(data, profile)).sort((a, b) => a - b)).toEqual([2, 6, 8, 9, 14])
  for (const profile of available) {
    const added = metricsOf(data, profile)
    const selection = { ...start, extends: [...start.extends, profile] }

    expect(selectionCounts(data, selection)).toEqual({ metrics: 110 + added, customMetrics: added })
    // With the four counters of the demo as well.
    expect(selectionCounts(data, withCounters(selection)))
      .toEqual({ metrics: 114 + added, customMetrics: 4 + added })
  }
  // All five at once: 39 more metrics.
  expect(selectionCounts(data, { ...start, extends: [...start.extends, ...available] }))
    .toEqual({ metrics: 149, customMetrics: 39 })
})

// The LTE data picks its three unlocked OIDs as tags. Converting one to a metric adds a metric that
// the data did not pick as one, which is the customer's.
test('counts a picked tag the customer converts to a metric as added by hand', () => {
  const data = readData('northlink-lte-200.json')
  const start = startSelectionOf(data)
  const tags = deviceOids(data).filter((oid) => oid.locked !== true)
  const convert = (selection: SavedSelection, names: string[]): SavedSelection => ({
    ...selection,
    selected_oids: selection.selected_oids.map((record) =>
      names.includes(String(record.name)) ? { ...record, role: 'metric' } : record),
  })

  // The three are picked tags, and the start is 21 metrics of the data and 14 of the base profiles.
  expect(tags.map((oid) => [oid.suggested_role, oid.auto_selected])).toEqual(Array(3).fill(['metric_tag', true]))
  expect(selectionCounts(data, start)).toEqual({ metrics: 35, customMetrics: 0 })
  expect(selectionCounts(data, convert(start, [String(tags[0].name)]))).toEqual({ metrics: 36, customMetrics: 1 })
  expect(selectionCounts(data, convert(start, tags.map((oid) => String(oid.name)))))
    .toEqual({ metrics: 38, customMetrics: 3 })
})

// Custom is what the selection collects as a metric and the start of the data does not.
test('counts as added by hand the metrics the selection collects and the start does not', () => {
  const data: OidData = [
    { mib: 'M', group: 'g', oids: [
      { name: 'a', oid: '1.1', suggested_role: 'metric', auto_selected: true }, // picked metric
      { name: 'b', oid: '1.2', suggested_role: 'metric' },
      { name: 'c', oid: '1.3', suggested_role: 'metric_tag', auto_selected: true }, // picked tag
      { name: 'd', oid: '1.4', suggested_role: 'metric_tag' },
      { name: 'p', oid: '2.1', suggested_role: 'metric', origin: 'extends', extends_profile: 'p.yml' },
      { name: 'q', oid: '3.1', suggested_role: 'metric', origin: 'extends_available', extends_profile: 'q.yml' },
      { name: 'r', oid: '3.2', suggested_role: 'metric', origin: 'extends_available', extends_profile: 'q.yml' },
    ] },
  ]
  const start = startSelectionOf(data)
  // What the start picks is a as a metric and c as a tag. A selection picks (oid, role) pairs.
  const picked: Array<[string, string]> = [['1.1', 'metric'], ['1.3', 'metric_tag']]
  const picks = (...pairs: Array<[string, string]>) =>
    ({ selected_oids: pairs.map(([oid, role]) => ({ oid, role, selected: true })) })
  const cases: Array<[string, Partial<SavedSelection>, number, number]> = [
    // [what the customer did, the selection, the metrics it collects, the ones the customer added]
    ['nothing: the start is a and p', {}, 2, 0],
    ['added a metric the data left out', picks(...picked, ['1.2', 'metric']), 3, 1],
    ['made a tag the data left out a metric', picks(...picked, ['1.4', 'metric']), 3, 1],
    ['made the tag the data picked a metric', picks(['1.1', 'metric'], ['1.3', 'metric']), 3, 1],
    ['added the offered base profile: both its metrics', { extends: ['p.yml', 'q.yml'] }, 4, 2],
    ['swapped the applied base profile for the offered one', { extends: ['q.yml'] }, 3, 2],
    ['took the picked metric out', picks(['1.3', 'metric_tag']), 1, 0],
    ['made the picked metric a tag', picks(['1.1', 'metric_tag'], ['1.3', 'metric_tag']), 1, 0],
    ['took the applied base profile out', { extends: [] }, 1, 0],
    [
      'all of the additions at once',
      {
        ...picks(['1.1', 'metric'], ['1.2', 'metric'], ['1.3', 'metric'], ['1.4', 'metric']),
        extends: ['p.yml', 'q.yml'],
      },
      7,
      5,
    ],
  ]

  expect(start.selected_oids.map(({ oid, role }) => [oid, role])).toEqual(picked)
  for (const [what, more, metrics, customMetrics] of cases) {
    expect(selectionCounts(data, { ...start, ...more }), what).toEqual({ metrics, customMetrics })
  }
})

test('counts a pick by the role the selection gives it, once, and only when the data has it', () => {
  const data: OidData = [
    { mib: 'M', group: 'g', oids: [
      { name: 'a', oid: '1.1', suggested_role: 'metric', auto_selected: true },
      { name: 'b', oid: '1.2', suggested_role: 'metric' },
      { name: 'c', oid: '1.3', suggested_role: 'metric_tag' },
      { name: 'd', oid: '1.4', suggested_role: 'metric_tag', auto_selected: true },
      { name: 'p', oid: '2.1', suggested_role: 'metric', origin: 'extends', extends_profile: 'p.yml' },
      { name: 'q', oid: '2.2', suggested_role: 'metric_tag', origin: 'extends', extends_profile: 'p.yml' },
    ] },
  ]
  const selection = selectionOf({
    extends: ['p.yml'],
    selected_oids: [
      { oid: '1.1', role: 'metric' }, // picked by the data
      { oid: '1.2', role: 'metric' }, // added
      { oid: '1.2', role: 'metric' }, // the same one again: counts once
      { oid: '1.3', role: 'metric' }, // a tag the customer converted to a metric: added
      { oid: '1.4', role: 'metric_tag' }, // a tag: no metric
      { oid: '2.1', role: 'metric' }, // a base profile's OID counts through extends, not as a pick
      { oid: '9.9', role: 'metric' }, // the data lacks it
      { role: 'metric' }, // no OID at all
    ],
  })

  // a, b and c, and p.yml's one metric. b and c were added by hand.
  expect(selectionCounts(data, selection)).toEqual({ metrics: 4, customMetrics: 2 })
})

test('takes the role the data suggests for a record whose role is neither metric nor metric_tag', () => {
  const data: OidData = [
    { mib: 'M', group: 'g', oids: [
      { name: 'a', oid: '1.1', suggested_role: 'metric' },
      { name: 'b', oid: '1.2', suggested_role: 'metric_tag' },
      { name: 'c', oid: '1.3' }, // no suggested role: the editor takes it as a metric
    ] },
  ]
  const selection = selectionOf({
    selected_oids: [{ oid: '1.1', role: 'weird' }, { oid: '1.2' }, { oid: '1.3', role: null }],
  })

  expect(selectionCounts(data, selection)).toEqual({ metrics: 2, customMetrics: 2 })
})

test('takes the last record of an OID, as the editor does when it opens a selection', () => {
  const data: OidData = [
    { mib: 'M', group: 'g', oids: [
      { name: 'a', oid: '1.1', suggested_role: 'metric' },
      { name: 'b', oid: '1.2', suggested_role: 'metric_tag' },
    ] },
  ]
  const asMetric = (oid: string) => ({ oid, role: 'metric' })
  const asTag = (oid: string) => ({ oid, role: 'metric_tag' })

  expect(selectionCounts(data, selectionOf({ selected_oids: [asMetric('1.1'), asTag('1.1')] })).metrics).toBe(0)
  expect(selectionCounts(data, selectionOf({ selected_oids: [asTag('1.2'), asMetric('1.2')] })).metrics).toBe(1)
})

test('the way back is the page it was asked for inside the Network Agent, else Profiles', () => {
  const profiles = '/network-agent/profiles'

  expect(backPathFrom(null)).toBe(profiles)
  expect(backPathFrom('')).toBe(profiles)
  expect(backPathFrom('/network-agent/profiles')).toBe(profiles)
  // Step 5 is the other page the editor is opened from.
  expect(backPathFrom('/network-agent/setup/review')).toBe('/network-agent/setup/review')
  // The rest of the query is part of the address.
  expect(backPathFrom('/network-agent/setup/review?from=summary')).toBe('/network-agent/setup/review?from=summary')
  expect(backPathFrom('/network-agent/devices')).toBe('/network-agent/devices')
  // Anything that is not an address inside the Network Agent is not followed.
  for (const outside of ['/', '/network-agent', '/other', 'network-agent/devices', '//network-agent/x',
    'https://example.com/network-agent/', 'javascript:alert(1)', ' /network-agent/devices']) {
    expect(backPathFrom(outside)).toBe(profiles)
  }
})

// Step 5 and the Profiles page lost their tabs, and no link makes a `?tab=` now. An editor opened from
// an address that still carries one, a bookmark or an entry of the history, leads back to the same
// page without it, whichever page that was.
test('an old address with ?tab= leads back to its page without the tab', () => {
  const step5 = '/network-agent/setup/review'
  const profiles = '/network-agent/profiles'

  expect(backPathFrom(`${step5}?tab=profiles`)).toBe(step5)
  expect(backPathFrom(`${step5}?tab=devices`)).toBe(step5)
  expect(backPathFrom(`${profiles}?tab=profiles`)).toBe(profiles)
  // The rest of the query and the hash stay.
  expect(backPathFrom(`${step5}?x=1&tab=profiles&y=2`)).toBe(`${step5}?x=1&y=2`)
  expect(backPathFrom(`${profiles}?tab=profiles#top`)).toBe(`${profiles}#top`)
  // A word that only contains the name is not a tab.
  expect(backPathFrom(`${profiles}?subtab=1&tabs=2`)).toBe(`${profiles}?subtab=1&tabs=2`)
})

// A `..` segment climbs out of /network-agent/ to a page of the app that is not the Network Agent's.
// The browser takes `%2e%2e`, `.%2e` and `%2e.` in any case for it, a backslash for a slash, and
// forgets tabs and line breaks, so the address is read the way the browser reads it.
test('the way back is never a climb out of the Network Agent with a dot segment', () => {
  const profiles = '/network-agent/profiles'
  const climbs = [
    '/network-agent/../integrations',
    '/network-agent/profiles/../../integrations',
    '/network-agent/profiles/..',
    '/network-agent/%2e%2e/integrations',
    '/network-agent/%2E%2E/integrations',
    '/network-agent/.%2e/integrations',
    '/network-agent/%2e./integrations',
    '/network-agent/%252e%252e/integrations', // coded twice
    '/network-agent/..\\integrations',
    '/network-agent/%2e%2e%5cintegrations',
    '/network-agent/..%2fintegrations',
    '/network-agent/.\t./integrations',
    '/network-agent/%2e%2e?tab=profiles',
    '/network-agent/%2e%2e#top',
  ]
  // A code that is not one cannot be read, so the address is not followed.
  const unreadable = ['/network-agent/%zz', '/network-agent/100%', '/network-agent/%e0%a4%a']

  for (const address of [...climbs, ...unreadable]) expect(backPathFrom(address), address).toBe(profiles)
  // Dots that make no dot segment, and a query or hash that mentions them, are fine.
  for (const fine of ['/network-agent/devices/a..b', '/network-agent/.hidden', '/network-agent/v1.2/devices',
    '/network-agent/devices?next=../x', '/network-agent/devices?q=%2e%2e#a/../b', '/network-agent/devices/%41']) {
    expect(backPathFrom(fine), fine).toBe(fine)
  }
})

test('the back link names the page it leads back to', () => {
  // Review and customize is named, with the query of the address or without one.
  expect(backLabelFor('/network-agent/setup/review')).toBe('Back to Review and customize')
  expect(backLabelFor('/network-agent/setup/review?from=summary')).toBe('Back to Review and customize')
  // Profiles, with its tab or without, and every other page of the Network Agent, are "profiles".
  for (const path of ['/network-agent/profiles', '/network-agent/profiles?tab=profiles', '/network-agent/devices',
    '/network-agent/setup/install', '/network-agent/setup/exclude',
    '/network-agent/setup/go-live', '/network-agent', '']) {
    expect(backLabelFor(path), path).toBe('Back to profiles')
  }
})

test('the back link names Discover and a drafted profile, which the editor can be opened from', () => {
  // Step 3, with the query of the address or without one.
  expect(backLabelFor('/network-agent/setup/discover')).toBe('Back to Discover')
  expect(backLabelFor('/network-agent/setup/discover?model=ruckus-icx-8200-48pf')).toBe('Back to Discover')
  // A drafted profile's screen, with its own way back in the query or without one.
  for (const path of ['/network-agent/profiles/ruckus-icx-8200-48pf/draft',
    '/network-agent/profiles/ruckus-icx-8200-48pf/draft?back=%2Fnetwork-agent%2Fprofiles',
    '/network-agent/profiles/ruckus-icx-8200-48pf/draft#top']) {
    expect(backLabelFor(path), path).toBe('Back to drafted profile')
  }
  // The editor's own address and a draft's name that only starts the word are not the screen's.
  for (const path of ['/network-agent/profiles/ruckus-icx-8200-48pf/edit', '/network-agent/profiles/draft',
    '/network-agent/profiles/x/drafts', '/network-agent/profiles//draft', '/network-agent/profiles/a/b/draft']) {
    expect(backLabelFor(path), path).toBe('Back to profiles')
  }
})

test('the editor address of a profile carries the page it leads back to, coded', () => {
  expect(editorPath('ruckus-icx', '/network-agent/setup/review?from=summary'))
    .toBe('/network-agent/profiles/ruckus-icx/edit?back=%2Fnetwork-agent%2Fsetup%2Freview%3Ffrom%3Dsummary')
  // What it is given back is the page it was asked to lead back to.
  const back = '/network-agent/profiles/northlink-lte-200/draft?back=%2Fnetwork-agent%2Fprofiles'
  const query = editorPath('northlink-lte-200', back).split('?back=')[1]
  expect(backPathFrom(decodeURIComponent(query))).toBe(back)
})

test('the back link is named for the address the page will follow, not the one it was asked for', () => {
  const labelFor = (back: string | null) => backLabelFor(backPathFrom(back))

  expect(labelFor('/network-agent/setup/review')).toBe('Back to Review and customize')
  expect(labelFor('/network-agent/setup/review?tab=profiles')).toBe('Back to Review and customize')
  expect(labelFor('/network-agent/profiles?tab=profiles')).toBe('Back to profiles')
  // No address, one outside the Network Agent and one that climbs out of it all lead to Profiles.
  expect(labelFor(null)).toBe('Back to profiles')
  expect(labelFor('https://example.com/network-agent/setup/review')).toBe('Back to profiles')
  expect(labelFor('/network-agent/setup/review/../../integrations')).toBe('Back to profiles')
})

test('says what the frame is waiting for', () => {
  const s = discovered()
  const standard = editorTargetFor(s, 'ruckus-icx')
  const draft = editorTargetFor(s, 'northlink-lte-200')
  if (standard === null || draft === null) throw new Error('The profiles have no target')

  expect(loadingLine(standard)).toBe(`Pulling an SNMP ${standard.device.detail}…`)
  expect(loadingLine(standard)).toMatch(/^Pulling an SNMP walk from [A-Z0-9-]+ \(\d+\.\d+\.\d+\.\d+\)…$/)
  expect(loadingLine(draft)).toBe('Opening the draft…')
})
