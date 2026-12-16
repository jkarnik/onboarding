import { afterEach, expect, test } from 'vitest'
import type { Editor, Section } from './editorTestHarness'
import { RUCKUS, closeEditors, loadEditor, openEditor, openMessage, readOidData, settle } from './editorTestHarness'

afterEach(closeEditors)

// The Ruckus data as a run with no walk leaves it: no OID has a `confirmed` answer.
const withoutWalk = (sections: Section[]): Section[] =>
  sections.map((section) => ({
    ...section,
    oids: section.oids.map((oid) => ({ ...oid, confirmed: null })),
  }))

// Whether the person looking would see this part of the page.
const isShown = (editor: Editor, id: string): boolean =>
  editor.window.getComputedStyle(editor.document.getElementById(id) as Element).display !== 'none'

test('says it is ready', async () => {
  const editor = await loadEditor()

  expect(editor.messages).toEqual([{ source: 'snmp-profile-editor', type: 'ready' }])
  expect(editor.errors).toEqual([])
})

test('opens the Ruckus data as the file did', async () => {
  const editor = await openEditor(RUCKUS)
  const { document } = editor
  const text = (selector: string) => document.querySelector(selector)?.textContent
  const count = (selector: string) => document.querySelectorAll(selector).length

  expect(text('h1')).toBe('SNMP profile editor')
  expect(document.title).toBe('SNMP profile editor — RUCKUS ICX 8200-48PF')
  expect(text('.device')).toBe('RUCKUS ICX 8200-48PF · sysObjectID: 1.3.6.1.4.1.1991.1.3.68.2.3')
  expect(text('#sel-count')).toBe('41')
  expect(document.documentElement.outerHTML).not.toMatch(/kentik|ktranslate/i)

  // The start the file always made: the walk's answers, the 41 picks, the applied base profiles.
  expect(isShown(editor, 'dot-legend')).toBe(true)
  expect(isShown(editor, 'filter-confirmed')).toBe(true)
  expect(count('.oid-row .confirmed-dot:not(.none)')).toBe(84)
  expect([...document.querySelectorAll('.sel-section-count')].map((n) => n.textContent)).toEqual(['23', '18'])
  expect(count('.avail-cb')).toBe(11)
  expect(count('.avail-cb:checked')).toBe(6)
  expect(editor.errors).toEqual([])
})

test('hides walk dots without a walk', async () => {
  const editor = await loadEditor()
  const oidData = withoutWalk(readOidData(RUCKUS.dataFile))

  editor.send(openMessage({ oidData, device: RUCKUS.device }))

  expect(isShown(editor, 'dot-legend')).toBe(false)
  expect(isShown(editor, 'dot-legend-sep')).toBe(false)
  expect(isShown(editor, 'filter-confirmed')).toBe(false)
  expect(editor.document.querySelectorAll('.oid-row .confirmed-dot')).toHaveLength(0)
  expect(editor.document.getElementById('sel-count')?.textContent).toBe('41')
  expect(editor.errors).toEqual([])
})

test('ignores other messages', async () => {
  const editor = await loadEditor()
  const open = openMessage({ oidData: readOidData(RUCKUS.dataFile), device: RUCKUS.device })
  const before = editor.document.documentElement.outerHTML
  const others: Array<[string, () => void]> = [
    ['another source', () => editor.send({ ...open, source: 'someone-else' })],
    ['its own source', () => editor.send({ ...open, source: 'snmp-profile-editor' })],
    ['its own ready coming back', () => editor.send({ source: 'snmp-profile-editor', type: 'ready' })],
    ['another type', () => editor.send({ ...open, type: 'close' })],
    ['another origin', () => editor.send(open, 'http://evil.example')],
    ['an origin it cannot confirm', () => editor.window.postMessage(open, '*')],
    ['no data', () => editor.send({ ...open, oidData: 'none' })],
    ['a section without OIDs', () => editor.send({ ...open, oidData: [{ mib: 'X' }] })],
    ['plain text', () => editor.send('open')],
    ['nothing', () => editor.send(null)],
  ]

  for (const [what, post] of others) {
    post()
    await settle()
    expect(editor.document.documentElement.outerHTML, what).toBe(before)
  }

  // None of that got in the way of the real message.
  editor.send(open)
  expect(editor.document.getElementById('sel-count')?.textContent).toBe('41')
  expect(editor.errors).toEqual([])
})

// A locked metric that no walk has answered for.
const tinyOid = (name: string, oid: string, more: Record<string, unknown> = {}) => ({
  name,
  oid,
  suggested_role: 'metric',
  locked: true,
  confirmed: null,
  ...more,
})

// A made-up switch: one OID picked, one left alone, one applied base profile, and no walk.
const TINY: Section[] = [
  {
    mib: 'TINY-MIB',
    group: 'tinyScalars',
    table: null,
    oids: [
      tinyOid('tinyUptime', '1.3.6.1.4.1.99.1.1', { auto_selected: true }),
      tinyOid('tinyLabel', '1.3.6.1.4.1.99.1.2', { suggested_role: 'metric_tag' }),
    ],
  },
  {
    mib: 'IF-MIB',
    group: 'ifTable',
    table: '1.3.6.1.2.1.2.2',
    oids: [tinyOid('ifInOctets', '1.3.6.1.2.1.2.2.1.10', { origin: 'extends', extends_profile: 'tiny-base.yml' })],
  },
]
const TINY_DEVICE = { name: 'Tiny switch', detail: 'walk from tiny-sw-01 (10.0.0.9)' }

// What a person sees on the page, in a form a failed comparison can still print.
function seen(editor: Editor) {
  const { document } = editor
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
  const text = (selector: string) => document.querySelector(selector)?.textContent
  const field = (id: string) => document.getElementById(id) as HTMLInputElement
  return {
    title: document.title,
    device: text('.device'),
    selectedCount: text('#sel-count'),
    visibleCount: text('#visible-count'),
    rows: all('.oid-row').length,
    ticked: all('.oid-checkbox:checked').length,
    profiles: all('.avail-cb').length,
    profilesTicked: all('.avail-cb:checked').length,
    headers: all('.tree-section-header, .group-header, .sub-header').map((header) => header.textContent),
    selectedList: text('#selected-list'),
    tags: text('#ct-list'),
    tagBoxes: [field('ct-tag').value, field('ct-value').value],
    tagBoxesInvalid: [field('ct-tag').classList.contains('invalid'), field('ct-value').classList.contains('invalid')],
    tagError: text('#ct-error'),
    addTagDisabled: (document.getElementById('ct-add') as HTMLButtonElement).disabled,
    search: field('search').value,
    confirmedOnly: field('chk-confirmed').checked,
    hideDeprecated: field('chk-hide-deprecated').checked,
    expandButton: text('#toggle-expand-btn'),
    walkControls: ['dot-legend', 'dot-legend-sep', 'filter-confirmed'].map((id) => isShown(editor, id)),
  }
}

// Clicks the first thing on the page that matches.
function click(editor: Editor, selector: string): void {
  const target = editor.document.querySelector<HTMLElement>(selector)
  if (!target) throw new Error(`Nothing on the page matches ${selector}`)
  target.click()
}

// Types into one of the page's text boxes, as a person would.
function type(editor: Editor, id: string, value: string): void {
  const box = editor.document.getElementById(id) as HTMLInputElement
  box.value = value
  box.dispatchEvent(new editor.window.Event('input'))
}

test('a second open replaces the first', async () => {
  const editor = await openEditor(RUCKUS)
  const first = seen(editor)

  editor.send(openMessage({ oidData: TINY, device: TINY_DEVICE }))
  expect(seen(editor)).toMatchObject({
    title: 'SNMP profile editor — Tiny switch',
    device: 'Tiny switch · walk from tiny-sw-01 (10.0.0.9)',
    selectedCount: '1',
    rows: 3,
    profiles: 1,
    profilesTicked: 1,
    walkControls: [false, false, false],
  })

  // Clear All goes back to this data's applied profile, and to none of the earlier data's: what
  // would be saved says so.
  click(editor, '#sel-footer button')
  expect(seen(editor)).toMatchObject({ selectedCount: '0', profilesTicked: 1 })
  click(editor, '#sel-footer .primary')
  await settle()
  const saves = editor.messages.filter((message) => message.type === 'save')
  expect(saves.map((message) => message.selection)).toMatchObject([
    { device: 'Tiny switch', selected_oids: [], extends: ['tiny-base.yml'] },
  ])

  editor.send(openMessage({ oidData: readOidData(RUCKUS.dataFile), device: RUCKUS.device }))
  expect(seen(editor)).toEqual(first)
  expect(editor.errors).toEqual([])
})

test('a second open starts from a clean page', async () => {
  const editor = await openEditor(RUCKUS)
  const first = seen(editor)

  // Use the page: pick one more OID, drop an applied profile, filter, add a tag, collapse the tree.
  click(editor, '.oid-checkbox:not(:checked)')
  click(editor, '.avail-cb:checked')
  type(editor, 'search', 'if')
  click(editor, '#chk-confirmed')
  type(editor, 'ct-tag', 'site')
  type(editor, 'ct-value', 'lab')
  click(editor, '#ct-add')
  click(editor, '#toggle-expand-btn')
  expect(seen(editor)).toMatchObject({
    selectedCount: '42',
    profilesTicked: 5,
    search: 'if',
    confirmedOnly: true,
    tags: 'site : lab×',
    expandButton: 'Expand All',
  })

  editor.send(openMessage({ oidData: readOidData(RUCKUS.dataFile), device: RUCKUS.device }))
  expect(seen(editor)).toEqual(first)
  expect(editor.errors).toEqual([])
})

// What the filters leave of the tree: the page's count line, the rows hidden, and the deprecated rows still showing.
function filtered(editor: Editor) {
  const rows = [...editor.document.querySelectorAll<HTMLElement>('.oid-row')]
  const isHidden = (row: HTMLElement) => row.classList.contains('hidden')
  return {
    count: editor.document.getElementById('visible-count')?.textContent,
    hidden: rows.filter(isHidden).length,
    deprecatedShowing: rows.filter((row) => row.dataset.deprecated === '1' && !isHidden(row)).length,
  }
}

test('keeps "Hide deprecated" on after a click redraws the tree', async () => {
  const rows = readOidData(RUCKUS.dataFile).flatMap((section) => section.oids)
  const deprecated = rows.filter((oid) => oid.deprecated === true).length
  expect(deprecated).toBeGreaterThan(0)
  const editor = await openEditor(RUCKUS)
  // Hide deprecated starts on: the deprecated rows are hidden, and the count leaves them out.
  const start = { count: `${rows.length - deprecated} shown`, hidden: deprecated, deprecatedShowing: 0 }
  expect(filtered(editor)).toEqual(start)

  // Each of these clicks redraws the whole tree.
  const redraws: Array<[string, string]> = [
    ['ticking an OID', '.oid-row:not(.hidden) .oid-checkbox:not(:checked)'],
    ['removing a pick in the selection panel', '.sel-remove'],
    ['dropping an applied profile', '.avail-cb:checked'],
    ['Clear All', '#sel-footer button'],
  ]
  for (const [what, selector] of redraws) {
    click(editor, selector)
    expect(filtered(editor), what).toEqual(start)
  }
  expect(editor.errors).toEqual([])
}, 20000) // each click redraws the 1,396-row tree

test('"select all visible" skips the rows the filters hide, after a redraw too', async () => {
  const data = readOidData(RUCKUS.dataFile)
  const group = data.filter((section) => section.mib === 'IF-MIB').flatMap((section) => section.oids)
  const showing = group.filter((oid) => oid.deprecated !== true).length
  expect(showing).toBeLessThan(group.length)
  const editor = await openEditor(RUCKUS)

  // One tick (it redraws the tree), then the IF-MIB box: the 41 picks, and the IF-MIB rows that show.
  click(editor, '.oid-row[data-name="ifinbroadcastpkts"] .oid-checkbox')
  click(editor, '.grp-cb[title="Select all visible in IF-MIB"]')

  expect(seen(editor).selectedCount).toBe(String(41 + showing))
  expect(editor.errors).toEqual([])
}, 20000)

test('keeps the search and "Confirmed in snmpwalk only" after a click redraws the tree', async () => {
  const rows = readOidData(RUCKUS.dataFile).flatMap((section) => section.oids)
  const matching = rows.filter(
    (oid) => oid.confirmed === true && oid.deprecated !== true && String(oid.name).toLowerCase().includes('ifin'),
  ).length
  expect(matching).toBeGreaterThan(1)
  const editor = await openEditor(RUCKUS)

  type(editor, 'search', 'ifin')
  click(editor, '#chk-confirmed')
  const narrowed = { count: `${matching} shown`, hidden: rows.length - matching, deprecatedShowing: 0 }
  expect(filtered(editor)).toEqual(narrowed)

  click(editor, '.oid-row:not(.hidden) .oid-checkbox:not(:checked)')
  expect(filtered(editor)).toEqual(narrowed)
  expect(seen(editor)).toMatchObject({ search: 'ifin', confirmedOnly: true, hideDeprecated: true })
  expect(editor.errors).toEqual([])
}, 20000)

test('a second open puts "Hide deprecated" back on and clears the tag boxes and their error', async () => {
  const editor = await openEditor(RUCKUS)
  const first = seen(editor)
  const everyRow = `${readOidData(RUCKUS.dataFile).flatMap((section) => section.oids).length} shown`
  const typed: Array<[string, string, string, RegExp | null]> = [
    ['a tag the rule refuses', '9lives', 'dal', /^Tag:/],
    ['a value the rule refuses', 'site', 'a:b', /^Value:/],
    ['a good pair, not yet added', 'site', 'dal', null],
  ]

  for (const [what, tag, value, error] of typed) {
    click(editor, '#chk-hide-deprecated')
    type(editor, 'ct-tag', tag)
    type(editor, 'ct-value', value)
    expect(seen(editor), what).toMatchObject({
      hideDeprecated: false,
      visibleCount: everyRow,
      tagBoxes: [tag, value],
      tagError: error ? expect.stringMatching(error) : '',
      addTagDisabled: error !== null,
    })

    editor.send(openMessage({ oidData: readOidData(RUCKUS.dataFile), device: RUCKUS.device }))
    expect(seen(editor), what).toEqual(first)
  }
  expect(first).toMatchObject({ hideDeprecated: true, tagBoxes: ['', ''], tagBoxesInvalid: [false, false], tagError: '', addTagDisabled: true })
  expect(editor.errors).toEqual([])
}, 20000)

test('a second open without device details drops the earlier ones', async () => {
  const editor = await openEditor(RUCKUS)
  const devices: Array<[string, unknown, string, string]> = [
    ['no device', undefined, 'SNMP profile editor', ''],
    ['a null device', null, 'SNMP profile editor', ''],
    ['an empty device', {}, 'SNMP profile editor', ''],
    ['a name only', { name: 'Only a name' }, 'SNMP profile editor — Only a name', 'Only a name'],
    ['a detail only', { detail: 'walk from sw-01 (10.0.0.1)' }, 'SNMP profile editor', 'walk from sw-01 (10.0.0.1)'],
  ]

  for (const [what, device, title, line] of devices) {
    editor.send(openMessage({ oidData: TINY, device: TINY_DEVICE }))
    expect(seen(editor).device, what).toBe('Tiny switch · walk from tiny-sw-01 (10.0.0.9)')
    editor.send({ ...openMessage({ oidData: TINY, device: TINY_DEVICE }), device })
    expect(seen(editor), what).toMatchObject({ title, device: line })
  }
  expect(editor.errors).toEqual([])
})

// The METRICS count of the selection list, which is the metrics the profile collects: what the profile
// ships with at the start (the table's count in step 5), plus the ones added and less the ones taken out.
// Every standard profile opens the Ruckus walk, whose own start is 110 metrics (23 picked and 87 of its six
// base profiles), so the count is the profile's own and not the data's.
const metricsHeading = (editor: Editor): string =>
  [...editor.document.querySelectorAll('#selected-list .sel-section-header')]
    .find((header) => header.textContent?.startsWith('METRICS'))?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

test('the METRICS count at the start is the count the profile ships with, 22 for the Poly phones and 110 for Ruckus', async () => {
  const poly = await openEditor({ ...RUCKUS, shippedMetrics: 22 })
  expect(metricsHeading(poly)).toBe('METRICS 22')

  const ruckus = await openEditor({ ...RUCKUS, shippedMetrics: 110 })
  expect(metricsHeading(ruckus)).toBe('METRICS 110')
})

test('the METRICS count moves by one for each metric ticked or taken out', async () => {
  const editor = await openEditor({ ...RUCKUS, shippedMetrics: 22 })
  const tick = (name: string) => {
    const rows = [...editor.document.querySelectorAll('.oid-row')]
    const row = rows.find((r) => r.querySelector('.oid-name')?.textContent === name && r.querySelector('.oid-checkbox'))
    row?.querySelector<HTMLInputElement>('.oid-checkbox')?.click()
  }

  tick('ifInBroadcastPkts')
  tick('ifInMulticastPkts')
  expect(metricsHeading(editor)).toBe('METRICS 24')

  // Taking a picked metric out of the list takes one off.
  editor.document.querySelector<HTMLElement>('#selected-list .sel-remove')?.click()
  expect(metricsHeading(editor)).toBe('METRICS 23')
})

test('with no shipped count in the open message the METRICS count is the length of its list', async () => {
  const editor = await openEditor(RUCKUS)

  expect(metricsHeading(editor)).toBe('METRICS 23')
})
