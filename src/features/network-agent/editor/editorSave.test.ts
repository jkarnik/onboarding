import { afterEach, expect, test } from 'vitest'
import type { Editor, Section } from './editorTestHarness'
import { RUCKUS, closeEditors, loadEditor, openEditor, openMessage, readOidData, settle } from './editorTestHarness'

afterEach(closeEditors)

// One OID in a saved selection: the page's record of it, as "Save to your account" posts it.
interface SavedOid {
  oid: string
  name?: string
  role?: string
  selected?: boolean
  tag?: string
  poll_time_sec?: number
  [key: string]: unknown
}
// What the page posts for the app to keep.
interface Saved {
  version: number
  device: string
  sys_object_id: string
  selected_oids: SavedOid[]
  extends: string[]
  static_tags: Array<{ tag: string; value: string }>
}

const RUCKUS_SYS_OBJECT_ID = '1.3.6.1.4.1.1991.1.3.68.2.3'
const IF_MIB_COUNTERS = ['ifInBroadcastPkts', 'ifInMulticastPkts', 'ifOutBroadcastPkts', 'ifOutMulticastPkts']

// A saved selection, with only the parts a test cares about filled in.
const savedSelection = (more: Partial<Saved> = {}): Saved => ({
  version: 1,
  device: RUCKUS.device.name,
  sys_object_id: RUCKUS_SYS_OBJECT_ID,
  selected_oids: [],
  extends: [],
  static_tags: [],
  ...more,
})

// The Ruckus data's own start: the OIDs it picks, and the base profiles it applies (in data order).
const deviceOids = (data: Section[]) =>
  data.flatMap((section) => section.oids).filter((oid) => oid.origin !== 'extends' && oid.origin !== 'extends_available')
const picked = (data: Section[]) => deviceOids(data).filter((oid) => oid.auto_selected === true)
const applied = (data: Section[]): string[] => [
  ...new Set(data.flatMap((section) => section.oids).filter((oid) => oid.origin === 'extends').map((oid) => String(oid.extends_profile))),
]

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Nothing on the page matches ${what}`)
  return value
}
// The record a save holds for a data OID that was picked as the data suggests.
const recordOf = (oid: Record<string, unknown>): SavedOid => ({ oid: String(oid.oid), role: String(oid.suggested_role), selected: true })
const text = (editor: Editor, selector: string) => editor.document.querySelector(selector)?.textContent
const field = (editor: Editor, id: string) => must(editor.document.getElementById(id), `#${id}`) as HTMLInputElement
const click = (editor: Editor, selector: string) => must(editor.document.querySelector<HTMLElement>(selector), selector).click()

function type(editor: Editor, input: HTMLInputElement, value: string): void {
  input.value = value
  input.dispatchEvent(new editor.window.Event('input'))
}

// Ticks the box beside a device OID in the tree (an applied profile's preview rows have none).
function tick(editor: Editor, name: string): void {
  const rows = [...editor.document.querySelectorAll('.oid-row')]
  const row = rows.find((candidate) => candidate.querySelector('.oid-name')?.textContent === name && candidate.querySelector('.oid-checkbox'))
  must(row?.querySelector<HTMLInputElement>('.oid-checkbox'), `a tick box for ${name}`).click()
}

// The selection panel's entry for a picked OID: its rename label box and its polling interval box.
function entry(editor: Editor, name: string): HTMLElement {
  const items = [...editor.document.querySelectorAll<HTMLElement>('.sel-item')]
  return must(items.find((item) => item.querySelector('.sel-item-info div')?.textContent === name), `${name} in the selection panel`)
}
const labelBox = (editor: Editor, name: string) => must(entry(editor, name).querySelector<HTMLInputElement>('input[type=text]'), `${name}'s label`)
const pollBox = (editor: Editor, name: string) => must(entry(editor, name).querySelector<HTMLInputElement>('input[type=number]'), `${name}'s polling`)

// Replaces the page's alert, which jsdom does not implement, and records what it said.
function catchAlerts(editor: Editor): string[] {
  const said: string[] = []
  editor.window.alert = (message?: unknown) => {
    said.push(String(message))
  }
  return said
}

// Presses "Save to your account" and lets whatever the page posts arrive.
async function pressSave(editor: Editor): Promise<void> {
  click(editor, '#sel-footer .primary')
  await settle()
}

// Lists what the page does from now on that would download a file: a link clicked, or a file URL made.
function watchDownloads(editor: Editor): string[] {
  const downloads: string[] = []
  editor.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    downloads.push(`clicked a link${this.download ? ` to download ${this.download}` : ''}`)
  }
  editor.window.URL.createObjectURL = () => {
    downloads.push('made a file URL')
    return 'blob:none'
  }
  return downloads
}

const saves = (editor: Editor) => editor.messages.filter((message) => message.type === 'save')
function lastSaved(editor: Editor): Saved {
  const all = saves(editor)
  if (all.length === 0) throw new Error('The editor posted no save message')
  return all[all.length - 1].selection as Saved
}

test('saves the starting picks', async () => {
  const editor = await openEditor(RUCKUS)
  const data = readOidData(RUCKUS.dataFile)
  const button = must(editor.document.querySelector('#sel-footer .primary'), 'the save button')
  expect(button.textContent).toBe('Save to your account')
  const downloads = watchDownloads(editor)

  await pressSave(editor)

  expect(saves(editor)).toHaveLength(1)
  expect(saves(editor)[0]).toMatchObject({ source: 'snmp-profile-editor', type: 'save' })
  const selection = lastSaved(editor)
  // The file's save payload, less generated_at: the app keeps no clock.
  expect(Object.keys(selection).sort()).toEqual(['device', 'extends', 'selected_oids', 'static_tags', 'sys_object_id', 'version'])
  expect(selection).toMatchObject({ version: 1, device: 'RUCKUS ICX 8200-48PF', sys_object_id: RUCKUS_SYS_OBJECT_ID, static_tags: [] })
  expect(selection.selected_oids).toHaveLength(41)
  expect(selection.selected_oids.every((oid) => oid.selected === true)).toBe(true)
  expect(selection.selected_oids.map((oid) => oid.oid)).toEqual(picked(data).map((oid) => oid.oid))
  expect(selection.selected_oids.filter((oid) => oid.role === 'metric')).toHaveLength(23)
  expect(selection.extends).toHaveLength(6)
  expect(selection.extends).toEqual(applied(data))

  // The button flashes, nothing is downloaded, and the page does not act on its own message.
  expect(button.textContent).toBe('Saved')
  expect(downloads).toEqual([])
  expect(text(editor, '#sel-count')).toBe('41')
  expect(editor.errors).toEqual([])
})

test('names the device, and its sysObjectID when the detail has one', async () => {
  const device = { name: 'Ruckus ICX 7150-48P', detail: 'walk from sw-core-01 (10.0.0.5)' }
  const editor = await openEditor({ dataFile: RUCKUS.dataFile, device })

  await pressSave(editor)

  expect(lastSaved(editor)).toMatchObject({ device: 'Ruckus ICX 7150-48P', sys_object_id: '' })
  expect(editor.errors).toEqual([])
})

test('adds the IF-MIB counters', async () => {
  const editor = await openEditor(RUCKUS)
  IF_MIB_COUNTERS.forEach((name) => tick(editor, name))
  expect(text(editor, '#sel-count')).toBe('45')

  await pressSave(editor)

  const saved = lastSaved(editor).selected_oids
  expect(saved).toHaveLength(45)
  expect(saved.every((oid) => oid.selected === true)).toBe(true)
  // The four come after the 41 picks, in the order they were ticked, as metrics.
  expect(saved.slice(41).map((oid) => oid.name)).toEqual(IF_MIB_COUNTERS)
  expect(saved.slice(41).every((oid) => oid.role === 'metric')).toBe(true)
  expect(new Set(saved.map((oid) => oid.oid)).size).toBe(45)
  expect(editor.errors).toEqual([])
}, 20000) // each tick redraws the 1,396-row tree

test('reopens as saved', async () => {
  const first = await openEditor(RUCKUS)
  IF_MIB_COUNTERS.forEach((name) => tick(first, name))
  // A rename label and a polling interval on two of the new metrics, and an additional tag.
  type(first, labelBox(first, 'ifInBroadcastPkts'), 'in_bcast')
  type(first, pollBox(first, 'ifOutMulticastPkts'), '120')
  type(first, field(first, 'ct-tag'), 'site')
  type(first, field(first, 'ct-value'), 'dal')
  click(first, '#ct-add')
  await pressSave(first)
  const saved = lastSaved(first)
  expect(saved.selected_oids).toHaveLength(45)
  expect(saved.selected_oids.find((oid) => oid.name === 'ifInBroadcastPkts')).toMatchObject({ tag: 'in_bcast' })
  expect(saved.selected_oids.find((oid) => oid.name === 'ifOutMulticastPkts')).toMatchObject({ poll_time_sec: 120 })
  expect(saved.static_tags).toEqual([{ tag: 'site', value: 'dal' }])

  const second = await openEditor({ ...RUCKUS, selection: saved })

  expect(text(second, '#sel-count')).toBe('45')
  expect(labelBox(second, 'ifInBroadcastPkts').value).toBe('in_bcast')
  expect(pollBox(second, 'ifOutMulticastPkts').value).toBe('120')
  expect(text(second, '#ct-list')).toBe('site : dal×')
  expect(second.document.querySelectorAll('.avail-cb:checked')).toHaveLength(6)
  // Every picked OID is ticked in the tree.
  expect(second.document.querySelectorAll('.oid-checkbox:checked')).toHaveLength(45)
  await pressSave(second)
  expect(lastSaved(second)).toEqual(saved)
  expect(second.errors).toEqual([])
}, 20000)

// The tick box beside a base profile in the tree's EXTENDS list.
function profileBox(editor: Editor, profile: string): HTMLInputElement {
  // A header holds its tick box, a chevron, then a label that opens with the profile's name.
  const headers = [...editor.document.querySelectorAll<HTMLElement>('.group-header')]
  const header = headers.find((candidate) => candidate.lastElementChild?.textContent?.startsWith(`${profile} `))
  return must(header?.querySelector<HTMLInputElement>('.avail-cb'), `${profile}'s tick box`)
}

test('reopens with an available base profile added', async () => {
  const data = readOidData(RUCKUS.dataFile)
  const offered = data.flatMap((section) => section.oids).find((oid) => oid.origin === 'extends_available')
  const profile = String(must(offered, 'an OID of an available base profile').extends_profile)
  const first = await openEditor(RUCKUS)
  expect(profileBox(first, profile).checked).toBe(false)
  profileBox(first, profile).click()
  await pressSave(first)
  const saved = lastSaved(first)
  expect(saved.extends).toEqual([...applied(data), profile])

  const second = await openEditor({ ...RUCKUS, selection: saved })

  expect(second.document.querySelectorAll('.avail-cb:checked')).toHaveLength(7)
  expect(profileBox(second, profile).checked).toBe(true)
  await pressSave(second)
  expect(lastSaved(second)).toEqual(saved)
  expect(second.errors).toEqual([])
}, 20000)

test('starts from the saved selection, not the auto picks', async () => {
  const data = readOidData(RUCKUS.dataFile)
  // A picked metric, a picked tag, and a metric the data does not pick.
  const metric = must(picked(data).find((oid) => oid.suggested_role === 'metric'), 'a picked metric')
  const tag = must(picked(data).find((oid) => oid.suggested_role === 'metric_tag'), 'a picked tag')
  const other = must(deviceOids(data).find((oid) => oid.auto_selected !== true && oid.suggested_role === 'metric'), 'an unpicked metric')
  const records = [metric, tag, other].map(recordOf)
  const selection = savedSelection({ selected_oids: records, extends: applied(data).slice(0, 2) })

  const editor = await openEditor({ ...RUCKUS, selection })
  await pressSave(editor)

  expect(text(editor, '#sel-count')).toBe('3')
  expect(editor.document.querySelectorAll('.avail-cb:checked')).toHaveLength(2)
  expect(lastSaved(editor).selected_oids.map((oid) => oid.oid)).toEqual(records.map((record) => record.oid))
  expect(lastSaved(editor).extends).toEqual(applied(data).slice(0, 2))
  expect(editor.errors).toEqual([])
})

test('drops saved OIDs the data lacks', async () => {
  const data = readOidData(RUCKUS.dataFile)
  const [one, two] = picked(data)
  const insideAProfile = must(data.flatMap((section) => section.oids).find((oid) => oid.origin === 'extends'), 'an applied profile OID')
  const selection = savedSelection({
    selected_oids: [
      recordOf(one),
      { oid: '1.3.6.1.4.1.99999.1.1.0', name: 'gone', role: 'metric', selected: true },
      recordOf(insideAProfile),
      recordOf(two),
    ],
    extends: [...applied(data), '_general/not-in-this-data.yml'],
  })

  const editor = await openEditor({ ...RUCKUS, selection })
  await pressSave(editor)

  expect(text(editor, '#sel-count')).toBe('2')
  const saved = lastSaved(editor)
  expect(saved.selected_oids.map((oid) => oid.oid)).toEqual([String(one.oid), String(two.oid)])
  expect(saved.extends).toEqual(applied(data))
  expect(editor.errors).toEqual([])
})

test('refuses an invalid tag', async () => {
  const editor = await openEditor(RUCKUS)
  const alerts = catchAlerts(editor)
  const metric = must(picked(readOidData(RUCKUS.dataFile)).find((oid) => oid.suggested_role === 'metric'), 'a picked metric')
  const name = String(metric.name)
  const label = labelBox(editor, name)

  type(editor, label, '9 lives')
  await pressSave(editor)

  expect(label.classList.contains('invalid')).toBe(true)
  expect(alerts).toEqual(['Fix invalid tag values (highlighted in red) before saving.'])
  expect(saves(editor)).toEqual([])
  expect(editor.document.getElementById('sel-footer')?.textContent).not.toContain('Saved')

  // Once the value is fixed the same save goes through.
  type(editor, label, 'lives')
  await pressSave(editor)
  expect(alerts).toHaveLength(1)
  expect(saves(editor)).toHaveLength(1)
  expect(lastSaved(editor).selected_oids.find((oid) => oid.name === name)).toMatchObject({ tag: 'lives' })
  expect(editor.errors).toEqual([])
})

test('refuses an empty selection, and Clear All goes back to the applied profiles', async () => {
  const data = readOidData(RUCKUS.dataFile)
  const editor = await openEditor({ ...RUCKUS, selection: savedSelection() })
  const alerts = catchAlerts(editor)
  expect(text(editor, '#sel-count')).toBe('0')
  expect(editor.document.querySelectorAll('.avail-cb:checked')).toHaveLength(0)

  await pressSave(editor)
  expect(alerts).toEqual(['Nothing selected.'])
  expect(saves(editor)).toEqual([])

  click(editor, '#sel-footer button')
  expect(editor.document.querySelectorAll('.avail-cb:checked')).toHaveLength(6)
  await pressSave(editor)
  expect(lastSaved(editor)).toMatchObject({ selected_oids: [], extends: applied(data), static_tags: [] })
  expect(alerts).toHaveLength(1)
  expect(editor.errors).toEqual([])
})

test('keeps only the saved extras the page itself would take', async () => {
  const data = readOidData(RUCKUS.dataFile)
  const [one, two, three] = picked(data).filter((oid) => oid.suggested_role === 'metric')
  const record = (oid: Record<string, unknown>, more: Record<string, unknown>) => ({ oid: String(oid.oid), role: 'metric', selected: true, ...more })
  const selection = savedSelection({
    selected_oids: [
      record(one, { tag: '9 lives', poll_time_sec: -5 }),
      record(two, { tag: 'fine_label', poll_time_sec: 1.5 }),
      record(three, { tag: 7, poll_time_sec: '30' }),
    ],
    static_tags: [
      { tag: 'site', value: 'dal' },
      { tag: '1site', value: 'dal' },
      { tag: 'site', value: 'a:b' },
      { tag: 'site' },
    ] as Saved['static_tags'],
  })

  const editor = await openEditor({ ...RUCKUS, selection })
  await pressSave(editor)

  const saved = lastSaved(editor)
  expect(saved.static_tags).toEqual([{ tag: 'site', value: 'dal' }])
  expect(saved.selected_oids.map((oid) => [oid.tag, oid.poll_time_sec])).toEqual([[undefined, undefined], ['fine_label', undefined], [undefined, undefined]])
  expect(editor.errors).toEqual([])
})

// A made-up switch: a metric and a tag that are both unlocked and picked (so their roles can be
// swapped; the Ruckus data locks every OID), one OID left alone, and one applied base profile.
const SMALL: Section[] = [
  {
    mib: 'SWAP-MIB',
    group: 'swapScalars',
    table: null,
    oids: [
      { name: 'swapLevel', oid: '1.3.6.1.4.1.99.2.1', suggested_role: 'metric', locked: false, confirmed: null, auto_selected: true },
      { name: 'swapName', oid: '1.3.6.1.4.1.99.2.2', suggested_role: 'metric_tag', locked: false, confirmed: null, auto_selected: true },
      { name: 'swapSpare', oid: '1.3.6.1.4.1.99.2.3', suggested_role: 'metric', locked: true, confirmed: null },
    ],
  },
  {
    mib: 'IF-MIB',
    group: 'ifTable',
    table: '1.3.6.1.2.1.2.2',
    oids: [
      { name: 'ifInOctets', oid: '1.3.6.1.2.1.2.2.1.10', suggested_role: 'metric', locked: true, confirmed: null, origin: 'extends', extends_profile: 'swap-base.yml' },
    ],
  },
]

// The selection panel's METRICS and TAGS lists, and the Convert button each OID offers.
const panel = (editor: Editor) =>
  [...editor.document.querySelectorAll('.sel-section')].map((section) => ({
    list: section.querySelector('.sel-section-header')?.textContent?.split(' ')[0],
    oids: [...section.querySelectorAll('.sel-item')].map((item) => [
      item.querySelector('.sel-item-info div')?.textContent,
      item.querySelector('.move-btn')?.textContent,
    ]),
  }))

test('keeps the roles it was saved with', async () => {
  const device = { name: 'Swap switch', detail: 'walk from swap-sw-01 (10.0.0.8)' }
  const first = await loadEditor()
  first.send(openMessage({ oidData: SMALL, device }))
  expect(panel(first)).toEqual([
    { list: 'METRICS', oids: [['swapLevel', 'Convert OID to Tag']] },
    { list: 'TAGS', oids: [['swapName', 'Convert OID to Metric']] },
  ])
  // Swap them: the metric becomes a tag and the tag a metric.
  for (const name of ['swapLevel', 'swapName']) {
    must(entry(first, name).querySelector<HTMLElement>('.move-btn'), `${name}'s Convert button`).click()
  }
  await pressSave(first)
  const saved = lastSaved(first)
  expect(saved.selected_oids.map((oid) => [oid.name, oid.role])).toEqual([['swapLevel', 'metric_tag'], ['swapName', 'metric']])

  const second = await loadEditor()
  second.send(openMessage({ oidData: SMALL, device, selection: saved }))

  expect(panel(second)).toEqual([
    { list: 'METRICS', oids: [['swapName', 'Convert OID to Tag']] },
    { list: 'TAGS', oids: [['swapLevel', 'Convert OID to Metric']] },
  ])
  await pressSave(second)
  expect(lastSaved(second)).toEqual(saved)
  expect(second.errors).toEqual([])
})

test('starts as the file did when the selection is no use', async () => {
  const editor = await loadEditor()
  const device = { name: 'Small switch', detail: 'walk from small-sw-01 (10.0.0.7)' }
  const open = (selection: unknown) => editor.send(openMessage({ oidData: SMALL, device, selection }))
  // A real selection of the one OID the file would not pick, so a page left as it was shows 1.
  const real = savedSelection({ selected_oids: [{ oid: '1.3.6.1.4.1.99.2.3', role: 'metric', selected: true }] })

  for (const selection of ['nope', [], { selected_oids: 'all' }]) {
    open(real)
    expect(text(editor, '#sel-count')).toBe('1')
    open(selection)
    // The file's own start: its two picks and the applied base profile.
    expect(text(editor, '#sel-count'), JSON.stringify(selection)).toBe('2')
    expect(editor.document.querySelectorAll('.avail-cb:checked')).toHaveLength(1)
  }
  expect(editor.errors).toEqual([])
})

test('saves the sysObjectID the open message gave, and forgets it on the next open', async () => {
  const editor = await loadEditor()
  const name = RUCKUS.device.name
  const words = `sysObjectID: ${RUCKUS_SYS_OBJECT_ID}`
  // [what the message says, its device, the device name and sysObjectID a save then holds]
  const cases: Array<[string, unknown, string, string]> = [
    ['its own field, whatever the detail says', { name, detail: 'a core switch · 48 ports', sysObjectId: RUCKUS_SYS_OBJECT_ID }, name, RUCKUS_SYS_OBJECT_ID],
    ['its own field over a detail that names another', { name, detail: 'sysObjectID: 1.3.6.1.4.1.9.1.1', sysObjectId: RUCKUS_SYS_OBJECT_ID }, name, RUCKUS_SYS_OBJECT_ID],
    ['a field that is no OID, so the detail', { name, detail: words, sysObjectId: 'not an oid' }, name, RUCKUS_SYS_OBJECT_ID],
    ['the detail alone', { name, detail: words }, name, RUCKUS_SYS_OBJECT_ID],
    ['a detail with no OID, and a field that is no string', { name, detail: 'walk from sw-01 (10.0.0.1)', sysObjectId: 7 }, name, ''],
    ['no device', undefined, '', ''],
  ]

  for (const [what, device, savedName, savedOid] of cases) {
    editor.send({ ...openMessage({ oidData: SMALL, device: RUCKUS.device }), device })
    await pressSave(editor)
    expect(lastSaved(editor), what).toMatchObject({ device: savedName, sys_object_id: savedOid })
  }
  expect(saves(editor)).toHaveLength(cases.length)
  expect(editor.errors).toEqual([])
})

// The Ruckus OIDs that a base profile also lists. The tree shows each twice: a device row with a
// tick box, and the profile's read-only preview row, which has none.
function alsoInAProfile(data: Section[]) {
  const listed = data.flatMap((section) => section.oids).filter((oid) => oid.origin === 'extends' || oid.origin === 'extends_available')
  const inProfiles = new Set(listed.map((oid) => oid.oid))
  return deviceOids(data).filter((oid) => inProfiles.has(oid.oid))
}

// Whether each row the tree has for one OID has a tick box.
const rowBoxes = (editor: Editor, oid: string) =>
  [...editor.document.querySelectorAll<HTMLElement>('.oid-row')]
    .filter((row) => row.dataset.oid === oid)
    .map((row) => row.querySelector('.oid-checkbox') !== null)

test('removing a pick that a base profile also lists leaves the editor working', async () => {
  const data = readOidData(RUCKUS.dataFile)
  const shared = must(alsoInAProfile(data)[0], 'a device OID that a base profile also lists')
  const name = String(shared.name)
  const editor = await openEditor(RUCKUS)
  expect(rowBoxes(editor, String(shared.oid)).sort()).toEqual([false, true])
  tick(editor, name)
  expect(text(editor, '#sel-count')).toBe('42')

  must(entry(editor, name).querySelector<HTMLElement>('.sel-remove'), `${name}'s remove button`).click()

  // The pick leaves the panel, its count, the tree and a save, and the page has no error to show.
  expect(editor.errors).toEqual([])
  expect(text(editor, '#sel-count')).toBe('41')
  const listed = panel(editor).flatMap((section) => section.oids.map(([entryName]) => entryName))
  expect(listed).not.toContain(name)
  expect(editor.document.querySelectorAll('.oid-checkbox:checked')).toHaveLength(41)
  await pressSave(editor)
  expect(lastSaved(editor).selected_oids.map((saved) => saved.oid)).toEqual(picked(data).map((pick) => pick.oid))
  expect(editor.errors).toEqual([])
}, 20000) // the tick and the removal each redraw the 1,396-row tree
