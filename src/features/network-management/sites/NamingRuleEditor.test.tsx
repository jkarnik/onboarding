import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { ACME_SITES } from '../../../sample/acmeRetail'
import { nmStore } from '../data/networkManagementStore'
import { DEFAULT_NAMING_PATTERN, DEFAULT_NAMING_RULE, siteNameFromHostname } from '../logic/siteNaming'
import type { NamingRule } from '../logic/siteNaming'
import { renameSite, setNamingRule } from '../logic/topology'
import { NamingRuleEditor } from './NamingRuleEditor'

beforeEach(() => localStorage.clear())

type User = ReturnType<typeof userEvent.setup>

const SPEC_SUMMARY = '121 sites named by the rule · 2 need a name'
const NOT_A_REGEX = "This isn't a valid regular expression."
const NEEDS_A_NAME = 'Needs a name'

const DEFAULT_PARTS: NamingRule = { mode: 'parts', from: 1, to: 3, separator: '-' }
const DEFAULT_REGEX: NamingRule = { mode: 'regex', pattern: DEFAULT_NAMING_PATTERN }

// The editor starts folded to one row, with a button that opens it and then reads "Done".
const editButton = () => screen.getByRole('button', { name: 'Edit naming rule' })
const doneButton = () => screen.getByRole('button', { name: 'Done' })

// Renders the editor and opens it, so the boxes and the preview are there to work with.
function renderOpen() {
  const view = render(<NamingRuleEditor />)
  fireEvent.click(editButton())
  return view
}

const fromBox = () => screen.getByLabelText('From part')
const toBox = () => screen.getByLabelText('To part')
const separatorBox = () => screen.getByLabelText('Separator')
// What the three boxes of the parts sentence hold, as text, in the order of the sentence.
const partsBoxValues = () => [fromBox(), toBox(), separatorBox()].map((box) => (box as HTMLInputElement).value)
// A message from the pattern field sits inside its label, so the label is matched by its start.
const patternField = () => screen.getByLabelText(/^Pattern/)
const modeRadio = (name: 'Hostname parts' | 'Regex pattern') => screen.getByRole('radio', { name })
const savedRule = (): NamingRule => nmStore.get().naming

// Replaces what is in a number box.
async function enterNumber(user: User, box: HTMLElement, text: string) {
  await user.clear(box)
  await user.type(box, text)
}

// Regex text goes in by pasting: user.type reads "[" and "{" as key syntax.
async function enterPattern(user: User, text: string) {
  await user.clear(patternField())
  await user.paste(text)
}

const previewTable = () => screen.getByRole('table', { name: 'Site name preview' })

// The preview as text: a [hostname, site name, devices] triple for each row below the header.
const previewRows = (): string[][] =>
  within(previewTable())
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''))

const previewNames = () => previewRows().map(([, name]) => name)

test('shows the default rule and the spec summary', () => {
  renderOpen()

  expect(screen.getByRole('heading', { level: 2, name: 'Site names' })).toBeInTheDocument()
  expect(modeRadio('Hostname parts')).toBeChecked()
  expect(modeRadio('Regex pattern')).not.toBeChecked()
  expect(screen.getByText("Name each site from its devices' hostnames: use parts")).toBeInTheDocument()
  expect(fromBox()).toHaveValue(1)
  expect(screen.getByText('to')).toBeInTheDocument()
  expect(toBox()).toHaveValue(3)
  expect(screen.getByText('split on')).toBeInTheDocument()
  expect(separatorBox()).toHaveValue('-')
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
  // Nothing has been edited, so the saved rule is still the default one.
  expect(savedRule()).toEqual(DEFAULT_PARTS)
})

test('previews the first five sites and the two that need a name', () => {
  renderOpen()

  const headers = within(previewTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(['Example hostname', 'Site name', 'Devices'])
  expect(previewRows()).toEqual([
    ['NY-NYC-HQ01-RTR1', 'NY-NYC-HQ01', '652'], // 640 Network Agent and 12 Cisco Meraki
    ['TX-DAL-DC01-FW2', 'TX-DAL-DC01', '1,420'],
    ['NJ-SEC-DC02-SW14', 'NJ-SEC-DC02', '860'],
    ['TX-DAL-STR405-SW1', 'TX-DAL-STR405', '58'],
    ['GA-ATL-STR233-SW1', 'GA-ATL-STR233', '58'],
    ['kiosk7', NEEDS_A_NAME, '58'],
    ['lab_switch_02', NEEDS_A_NAME, '58'],
  ])
})

test('changing parts updates names live', async () => {
  const user = userEvent.setup()
  renderOpen()

  // Parts 1 to 2 keep the first two parts: TX-DAL-DC01-FW2 is the site TX-DAL.
  await enterNumber(user, toBox(), '2')
  expect(previewNames()).toEqual(['NY-NYC', 'TX-DAL', 'NJ-SEC', 'TX-DAL', 'GA-ATL', NEEDS_A_NAME, NEEDS_A_NAME])
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 2, separator: '-' })
  // The same 121 hostnames still have a name, so the summary holds.
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()

  // No hostname has five parts, so the rule names nothing and the summary follows.
  await enterNumber(user, toBox(), '5')
  expect(previewNames()).toEqual(Array(7).fill(NEEDS_A_NAME))
  expect(screen.getByText('0 sites named by the rule · 123 need a name')).toBeInTheDocument()
  expect(screen.queryByText(SPEC_SUMMARY)).not.toBeInTheDocument()
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 5, separator: '-' })
})

test('an invalid regex shows an error and keeps the saved rule', async () => {
  const user = userEvent.setup()
  renderOpen()
  await user.click(modeRadio('Regex pattern'))
  expect(savedRule()).toEqual(DEFAULT_REGEX)

  await enterPattern(user, '^(')
  expect(screen.getByText(NOT_A_REGEX)).toBeInTheDocument()
  // The saved rule keeps naming the sites. The preview shows it, paused until the pattern works.
  expect(savedRule()).toEqual(DEFAULT_REGEX)
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
  expect(screen.getByText(/^Paused/)).toBeInTheDocument()
  expect(previewRows()[0]).toEqual(['NY-NYC-HQ01-RTR1', 'NY-NYC-HQ01', '652'])

  // A pattern that works is saved at once, and the error and the pause go.
  await enterPattern(user, '^([A-Z]{2}-[A-Z]{3})')
  expect(screen.queryByText(NOT_A_REGEX)).not.toBeInTheDocument()
  expect(screen.queryByText(/^Paused/)).not.toBeInTheDocument()
  expect(savedRule()).toEqual({ mode: 'regex', pattern: '^([A-Z]{2}-[A-Z]{3})' })
  expect(previewRows()[0]).toEqual(['NY-NYC-HQ01-RTR1', 'NY-NYC', '652'])
})

test('switching to regex keeps 121 named', async () => {
  const user = userEvent.setup()
  renderOpen()
  const namesBefore = previewNames()

  await user.click(modeRadio('Regex pattern'))

  expect(modeRadio('Regex pattern')).toBeChecked()
  expect(patternField()).toHaveValue(DEFAULT_NAMING_PATTERN)
  expect(screen.queryByLabelText('From part')).not.toBeInTheDocument()
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
  expect(previewNames()).toEqual(namesBefore)
  expect(savedRule()).toEqual(DEFAULT_REGEX)
})

test('a parts rule with a problem shows a message and is not saved', async () => {
  const user = userEvent.setup()
  renderOpen()

  // Parts run in order, from the lower number to the higher one.
  await enterNumber(user, fromBox(), '4')
  expect(screen.getByText('Pick parts in order, like 1 to 3.')).toBeInTheDocument()
  expect(savedRule()).toEqual(DEFAULT_PARTS)
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
  expect(screen.getByText(/^Paused/)).toBeInTheDocument()

  await enterNumber(user, fromBox(), '1')
  expect(screen.queryByText('Pick parts in order, like 1 to 3.')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Paused/)).not.toBeInTheDocument()

  // Hostnames need a separator to be split on.
  await user.clear(separatorBox())
  expect(screen.getByText('Enter a separator.')).toBeInTheDocument()
  expect(savedRule()).toEqual(DEFAULT_PARTS)

  // Split on an underscore, only lab_switch_02 has three parts.
  await user.type(separatorBox(), '_')
  expect(screen.queryByText('Enter a separator.')).not.toBeInTheDocument()
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 3, separator: '_' })
  expect(screen.getByText('1 site named by the rule · 122 need a name')).toBeInTheDocument()
  expect(previewNames()).toEqual([...Array(6).fill(NEEDS_A_NAME), 'lab_switch_02'])
})

test('keeps what was typed in each mode when switching back and forth', async () => {
  const user = userEvent.setup()
  renderOpen()

  await enterNumber(user, toBox(), '2')
  await user.click(modeRadio('Regex pattern'))
  await enterPattern(user, '^([A-Z]{2})')

  await user.click(modeRadio('Hostname parts'))
  expect(toBox()).toHaveValue(2)
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 2, separator: '-' })

  await user.click(modeRadio('Regex pattern'))
  expect(patternField()).toHaveValue('^([A-Z]{2})')
  expect(savedRule()).toEqual({ mode: 'regex', pattern: '^([A-Z]{2})' })
})

test('opens with the rule that is saved', () => {
  nmStore.update((s) => setNamingRule(s, { mode: 'parts', from: 2, to: 3, separator: '_' }))
  const parts = renderOpen()
  expect(modeRadio('Hostname parts')).toBeChecked()
  expect([fromBox(), toBox(), separatorBox()].map((box) => (box as HTMLInputElement).value)).toEqual(['2', '3', '_'])
  parts.unmount()

  nmStore.update((s) => setNamingRule(s, { mode: 'regex', pattern: '^([A-Z]{2})' }))
  renderOpen()
  expect(modeRadio('Regex pattern')).toBeChecked()
  expect(patternField()).toHaveValue('^([A-Z]{2})')
})

// The two sample sites no rule can name, and the id of the HQ, which the rule does name.
const UNNAMED_SITES = ACME_SITES.filter(
  (site) => siteNameFromHostname(DEFAULT_NAMING_RULE, site.hostnameExample) === null,
)
const HQ_ID = ACME_SITES[0].id

// The customer names a site, as the sites list does it. A blank name takes the rename away.
const rename = (id: string, name: string) => act(() => nmStore.update((s) => renameSite(s, id, name)))

test('naming both sites that needed a name counts them as renamed', () => {
  render(<NamingRuleEditor />)
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()

  // A renamed site has a name of its own, so it no longer needs one.
  rename(UNNAMED_SITES[0].id, 'Kiosk store')
  expect(screen.getByText('121 sites named by the rule · 1 needs a name · 1 renamed')).toBeInTheDocument()
  rename(UNNAMED_SITES[1].id, 'Lab store')
  expect(screen.getByText('121 sites named by the rule · 0 need a name · 2 renamed')).toBeInTheDocument()
  expect(screen.queryByText(SPEC_SUMMARY)).not.toBeInTheDocument()
})

test("renaming a site the rule names takes it out of the rule's count", () => {
  render(<NamingRuleEditor />)

  rename(HQ_ID, 'Headquarters')
  expect(screen.getByText('120 sites named by the rule · 2 need a name · 1 renamed')).toBeInTheDocument()

  // A blank name takes the rename away, and the rule names the site again.
  rename(HQ_ID, '')
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
})

test('a renamed site stays out of both counts when the rule changes', async () => {
  const user = userEvent.setup()
  rename(HQ_ID, 'Headquarters')
  rename(UNNAMED_SITES[0].id, 'Kiosk store')
  renderOpen()
  expect(screen.getByText('120 sites named by the rule · 1 needs a name · 2 renamed')).toBeInTheDocument()

  // No hostname has five parts, so the rule names none of the 121 sites that are not renamed.
  await enterNumber(user, toBox(), '5')
  expect(screen.getByText('0 sites named by the rule · 121 need a name · 2 renamed')).toBeInTheDocument()
})

// The preview row of an example hostname, to look inside.
const previewRow = (hostname: string) =>
  within(within(previewTable()).getByText(hostname).closest('tr') as HTMLElement)

test('the preview shows a renamed site by its saved name, with a muted Renamed note', () => {
  rename(HQ_ID, 'Headquarters')
  rename(UNNAMED_SITES[0].id, 'Kiosk store')
  renderOpen()

  // The saved name stands in for whatever the rule would give: a name, or "Needs a name".
  const hq = previewRow('NY-NYC-HQ01-RTR1')
  expect(hq.getByText('Headquarters')).toBeInTheDocument()
  expect(hq.queryByText('NY-NYC-HQ01')).not.toBeInTheDocument()
  expect(hq.getByText('Renamed')).toHaveStyle({ color: 'var(--muted)' })
  const kiosk = previewRow('kiosk7')
  expect(kiosk.getByText('Kiosk store')).toBeInTheDocument()
  expect(kiosk.queryByText(NEEDS_A_NAME)).not.toBeInTheDocument()
  expect(kiosk.getByText('Renamed')).toHaveStyle({ color: 'var(--muted)' })

  // The site nobody has named still asks for a name, and no other row carries the note.
  expect(previewRow('lab_switch_02').getByText(NEEDS_A_NAME)).toBeInTheDocument()
  expect(within(previewTable()).getAllByText('Renamed')).toHaveLength(2)
  expect(previewRows()[0][2]).toBe('652') // the devices don't change
})

test('the preview stops asking for names once both sites have one, as the summary does', () => {
  rename(UNNAMED_SITES[0].id, 'Kiosk store')
  rename(UNNAMED_SITES[1].id, 'Lab store')
  renderOpen()

  expect(screen.getByText('121 sites named by the rule · 0 need a name · 2 renamed')).toBeInTheDocument()
  expect(within(previewTable()).queryByText(NEEDS_A_NAME)).not.toBeInTheDocument()
  expect(previewRow('kiosk7').getByText('Kiosk store')).toBeInTheDocument()
  expect(previewRow('lab_switch_02').getByText('Lab store')).toBeInTheDocument()
})

test('the preview follows renames as they are made and cleared', async () => {
  const user = userEvent.setup()
  renderOpen()
  expect(previewRows()[5]).toEqual(['kiosk7', NEEDS_A_NAME, '58'])

  rename(UNNAMED_SITES[0].id, 'Kiosk store')
  expect(previewRow('kiosk7').getByText('Kiosk store')).toBeInTheDocument()

  // A renamed site keeps its name when the rule changes; the sites that are not renamed follow it.
  rename(HQ_ID, 'Headquarters')
  await enterNumber(user, toBox(), '2')
  expect(previewRow('NY-NYC-HQ01-RTR1').getByText('Headquarters')).toBeInTheDocument()
  expect(previewRow('TX-DAL-DC01-FW2').getByText('TX-DAL')).toBeInTheDocument()

  // A blank name takes a rename away, and the site goes back to what the rule gives.
  rename(UNNAMED_SITES[0].id, '')
  expect(previewRows()[5]).toEqual(['kiosk7', NEEDS_A_NAME, '58'])
  expect(within(previewTable()).getAllByText('Renamed')).toHaveLength(1)
})

test('starts folded to one row: the heading, the summary and an Edit naming rule button', () => {
  render(<NamingRuleEditor />)

  const heading = screen.getByRole('heading', { level: 2, name: 'Site names' })
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
  expect(editButton()).toHaveAttribute('aria-expanded', 'false')
  // The three share one row.
  expect(screen.getByText(SPEC_SUMMARY).parentElement).toBe(heading.parentElement)
  expect(editButton().parentElement).toBe(heading.parentElement)
  // Nothing of the editor itself shows: no method choice, no boxes, no preview.
  expect(screen.queryByRole('radiogroup', { name: 'Naming method' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('From part')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Done' })).not.toBeInTheDocument()
})

test('Edit naming rule opens the editor and the button reads Done, which folds it again', async () => {
  const user = userEvent.setup()
  render(<NamingRuleEditor />)

  await user.click(editButton())
  expect(doneButton()).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('button', { name: 'Edit naming rule' })).not.toBeInTheDocument()
  expect(screen.getByRole('radiogroup', { name: 'Naming method' })).toBeInTheDocument()
  expect(fromBox()).toHaveValue(1)
  expect(previewTable()).toBeInTheDocument()
  // The summary stays in the one row above the editor, and is not repeated below it.
  expect(screen.getAllByText(SPEC_SUMMARY)).toHaveLength(1)

  await user.click(doneButton())
  expect(editButton()).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByLabelText('From part')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
})

test('the summary follows the rule while the editor is open and after Done, and the boxes keep their values', async () => {
  const user = userEvent.setup()
  render(<NamingRuleEditor />)
  await user.click(editButton())
  await enterNumber(user, toBox(), '5')
  expect(screen.getByText('0 sites named by the rule · 123 need a name')).toBeInTheDocument()

  await user.click(doneButton())
  expect(screen.getByText('0 sites named by the rule · 123 need a name')).toBeInTheDocument()
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 5, separator: '-' })

  await user.click(editButton())
  expect(toBox()).toHaveValue(5)
})

test('Done throws away an invalid draft, so no error waits behind the fold', async () => {
  const user = userEvent.setup()
  renderOpen()
  await user.click(modeRadio('Regex pattern'))
  await enterPattern(user, '^(')
  expect(screen.getByText(NOT_A_REGEX)).toBeInTheDocument()

  // The editor folds, and the sites keep the names the saved rule gives.
  await user.click(doneButton())
  expect(editButton()).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText(SPEC_SUMMARY)).toBeInTheDocument()
  expect(savedRule()).toEqual(DEFAULT_REGEX)

  // Reopened, the editor shows the saved rule, with no error and no pause.
  await user.click(editButton())
  expect(modeRadio('Regex pattern')).toBeChecked()
  expect(patternField()).toHaveValue(DEFAULT_NAMING_PATTERN)
  expect(screen.queryByText(NOT_A_REGEX)).not.toBeInTheDocument()
  expect(screen.queryByText(/^Paused/)).not.toBeInTheDocument()
})

test('Done throws away a parts draft with a problem too, back to the rule that is saved', async () => {
  const user = userEvent.setup()
  renderOpen()
  // A rule that works is saved as it is typed. Then two boxes go wrong, and the draft can't be saved.
  await enterNumber(user, toBox(), '2')
  await enterNumber(user, fromBox(), '4')
  await user.clear(separatorBox())
  expect(screen.getByText('Pick parts in order, like 1 to 3.')).toBeInTheDocument()
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 2, separator: '-' })

  await user.click(doneButton())
  expect(savedRule()).toEqual({ mode: 'parts', from: 1, to: 2, separator: '-' })

  // All three boxes are back at the saved rule, not at the default and not at what was typed.
  await user.click(editButton())
  expect(partsBoxValues()).toEqual(['1', '2', '-'])
  expect(screen.queryByText('Pick parts in order, like 1 to 3.')).not.toBeInTheDocument()
  expect(screen.queryByText('Enter a separator.')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Paused/)).not.toBeInTheDocument()
})

test('after Done on a draft of the other mode, both modes can still be picked', async () => {
  const user = userEvent.setup()
  renderOpen()
  // Switching to regex saves a regex rule and parks the parts draft, problem and all. Switching back
  // brings that draft back while the saved rule is still the regex one.
  await enterNumber(user, fromBox(), '4')
  await user.click(modeRadio('Regex pattern'))
  await user.click(modeRadio('Hostname parts'))
  expect(screen.getByText('Pick parts in order, like 1 to 3.')).toBeInTheDocument()
  expect(savedRule()).toEqual(DEFAULT_REGEX)

  await user.click(doneButton())
  await user.click(editButton())
  expect(modeRadio('Regex pattern')).toBeChecked()
  expect(patternField()).toHaveValue(DEFAULT_NAMING_PATTERN)
  expect(screen.queryByText('Pick parts in order, like 1 to 3.')).not.toBeInTheDocument()

  // The other mode still opens, with a rule that works rather than the draft that was thrown away.
  await user.click(modeRadio('Hostname parts'))
  expect(modeRadio('Hostname parts')).toBeChecked()
  expect(partsBoxValues()).toEqual(['1', '3', '-'])
  expect(screen.queryByText('Pick parts in order, like 1 to 3.')).not.toBeInTheDocument()
  expect(savedRule()).toEqual(DEFAULT_PARTS)
})

test('the number boxes use the dark color scheme, so their spinners match the page', () => {
  renderOpen()
  expect(fromBox().style.colorScheme).toBe('dark')
  expect(toBox().style.colorScheme).toBe('dark')
})
