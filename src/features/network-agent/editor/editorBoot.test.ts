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
  const type = (id: string, value: string) => {
    const field = editor.document.getElementById(id) as HTMLInputElement
    field.value = value
    field.dispatchEvent(new editor.window.Event('input'))
  }

  // Use the page: pick one more OID, drop an applied profile, filter, add a tag, collapse the tree.
  click(editor, '.oid-checkbox:not(:checked)')
  click(editor, '.avail-cb:checked')
  type('search', 'if')
  click(editor, '#chk-confirmed')
  type('ct-tag', 'site')
  type('ct-value', 'lab')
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
