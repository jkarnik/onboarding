import { afterEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeSelection } from '../data/normalizeProfiles'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import { closeEditors, openEditor, settle } from '../editor/editorTestHarness'
import type { CustomizedProfile, NetworkAgentState, SavedSelection } from '../types'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { connectAgentNow } from './install'
import { fillSampleMonitor } from './monitor'
import type { OidData } from './profileEditor'
import {
  backPathFrom, editorTargetFor, isProfileId, loadingLine, resetToStandard, saveCustomizedProfile,
  selectionCounts,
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
  skipDiscovery(startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(initialState())))))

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
    device: { name: 'RUCKUS ICX 7150-48P', detail: `walk from ${first.hostname} (${first.ip})` },
    selection: null,
  })
  expect(first.hostname).toMatch(/^[A-Z0-9-]+$/)
  expect(first.ip).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
})

test('walks from a Ruckus switch of the inventory before discovery has found one', () => {
  const target = editorTargetFor(initialState(), 'ruckus-icx')

  expect(target?.device.name).toBe('RUCKUS ICX 7150-48P')
  expect(target?.device.detail).toMatch(/^walk from [A-Z0-9-]+ \(\d+\.\d+\.\d+\.\d+\)$/)
})

test('reopens a Customized profile', () => {
  const saved = customizedOf()
  const s = saveCustomizedProfile(discovered(), 'ruckus-icx', saved)

  expect(editorTargetFor(s, 'ruckus-icx')?.selection).toEqual(saved.selection)
  // Only that profile reopens from it: the draft on the same data file keeps its own start.
  expect(editorTargetFor(s, 'ruckus-icx-8200-48pf')?.selection).toBeNull()
  expect(editorTargetFor(s, 'northlink-lte-200')?.selection).toBeNull()
})

test('opens each draft with its sysObjectID', () => {
  expect(DRAFT_MODELS).toHaveLength(3)
  for (const model of DRAFT_MODELS) {
    expect(editorTargetFor(initialState(), model.id)).toEqual({
      profileId: model.id,
      name: model.draftName,
      dataFile: `/profile-editor/oid-data/${model.id}.json`,
      device: { name: `${model.vendor} ${model.model}`, detail: `sysObjectID: ${model.sysObjectId}` },
      selection: null,
    })
  }
  expect(editorTargetFor(initialState(), 'northlink-lte-200')?.device).toEqual({
    name: 'Northlink LTE-200',
    detail: 'sysObjectID: 1.3.6.1.4.1.65001.1.200',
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

test('has no target for other profiles', () => {
  const s = discovered()
  const others = STANDARD_PROFILES.filter((profile) => profile.id !== 'ruckus-icx')

  expect(others).toHaveLength(STANDARD_PROFILES.length - 1)
  for (const profile of others) expect(editorTargetFor(s, profile.id)).toBeNull()
  // Nor for an id nothing has, including the names every object has.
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
// The Ruckus data's own start: the 41 OIDs it picks and the six base profiles it applies.
const startOf = (data: OidData): SavedSelection =>
  selectionOf({
    selected_oids: deviceOids(data).filter((oid) => oid.auto_selected === true).map(recordOf),
    extends: profilesOf(data, 'extends'),
  })
const IF_MIB_COUNTERS = ['ifInBroadcastPkts', 'ifInMulticastPkts', 'ifOutBroadcastPkts', 'ifOutMulticastPkts']

test("counts the Ruckus data's own start as 110 metrics, none added by hand", () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const start = startOf(data)

  // The 23 metrics among the 41 picks, and the 87 of the six applied profiles. The 18 tags among the
  // picks, and the 13 tags of the profiles, are not metrics.
  expect(start.selected_oids).toHaveLength(41)
  expect(start.extends).toHaveLength(6)
  expect(selectionCounts(data, start)).toEqual({ metrics: 110, customMetrics: 0 })
})

test('counts the four IF-MIB counters as 4 more metrics, all added by hand', () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const counters = deviceOids(data).filter((oid) => IF_MIB_COUNTERS.includes(String(oid.name)))
  const start = startOf(data)
  const selection = { ...start, selected_oids: [...start.selected_oids, ...counters.map(recordOf)] }

  expect(counters).toHaveLength(4)
  expect(selectionCounts(data, selection)).toEqual({ metrics: 114, customMetrics: 4 })
})

// The real editor, opened on the Ruckus data as the app opens it, saves with the four IF-MIB counters
// ticked. What it posts must pass the app's check as it is, and count as the Decisions say.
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
})

test('counts the metrics of the base profiles in extends, and of no others', () => {
  const data = readData('ruckus-icx-8200-48pf.json')
  const start = startOf(data)
  const metricsOf = (profile: string) =>
    allOids(data).filter((oid) => oid.extends_profile === profile && oid.suggested_role === 'metric').length
  const [available] = profilesOf(data, 'extends_available')

  expect(selectionCounts(data, { ...start, extends: [] })).toEqual({ metrics: 23, customMetrics: 0 })
  expect(metricsOf(available)).toBeGreaterThan(0)
  // A profile the customer adds counts with its metrics, and one the data does not have counts for none.
  expect(selectionCounts(data, { ...start, extends: [...start.extends, available] }).metrics)
    .toBe(110 + metricsOf(available))
  expect(selectionCounts(data, { ...start, extends: [...start.extends, 'nope.yml'] }).metrics).toBe(110)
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
  // The query is part of the address, so a tab reopens.
  expect(backPathFrom('/network-agent/setup/review?tab=profiles')).toBe('/network-agent/setup/review?tab=profiles')
  expect(backPathFrom('/network-agent/devices')).toBe('/network-agent/devices')
  // Anything that is not an address inside the Network Agent is not followed.
  for (const outside of ['/', '/network-agent', '/other', 'network-agent/devices', '//network-agent/x',
    'https://example.com/network-agent/', 'javascript:alert(1)', ' /network-agent/devices']) {
    expect(backPathFrom(outside)).toBe(profiles)
  }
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
