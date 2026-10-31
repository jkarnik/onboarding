import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SAMPLE_REGEX_PATTERN, SAMPLE_RULES, TYPE_CODES } from '../data/sampleData'
import type { RegexRule } from '../types'
import { RegexRuleForm } from './RegexRuleForm'
import { RulePreviewTable } from './RulePreviewTable'

type User = ReturnType<typeof userEvent.setup>

// The sample regex rule, with the guard that fails loudly if the samples ever change order.
const [firstSample] = SAMPLE_RULES
if (firstSample.kind !== 'regex') throw new Error('SAMPLE_RULES[0] should be the regex rule')
const sampleRule: RegexRule = firstSample

// A message from the pattern field sits inside its label, so the label is matched by its start.
const patternField = () => screen.getByLabelText(/^Pattern \(regex\)/)

// The preview's summary for the sample pattern over all sources: the three devices it leaves out
// are named, in the order the table lists them.
const SAMPLE_SUMMARY = 'Matches 13 of 16 devices · No match: printer-3f-east, lab-switch-old, Mist-AP-guest-12'

// Regex text goes in by pasting: user.type reads "[" and "{" as key syntax.
async function enterPattern(user: User, text: string) {
  await user.click(patternField())
  await user.paste(text)
}

async function addValue(user: User, tag: string, code: string, value: string) {
  await user.selectOptions(screen.getByLabelText('Tag'), tag)
  await user.type(screen.getByLabelText('Code'), code)
  await user.type(screen.getByLabelText('Value'), value)
  await user.click(screen.getByRole('button', { name: 'Add value' }))
}

const renderForm = (initial?: RegexRule) => {
  const onSave = vi.fn()
  const onCancel = vi.fn()
  render(<RegexRuleForm initial={initial} onSave={onSave} onCancel={onCancel} />)
  return { onSave, onCancel }
}

test('previews matches and non-matches as you type', async () => {
  const user = userEvent.setup()
  renderForm()
  expect(screen.getByText('Enter a pattern to preview matches.')).toBeInTheDocument()

  await enterPattern(user, SAMPLE_REGEX_PATTERN)

  expect(screen.getByText(SAMPLE_SUMMARY)).toBeInTheDocument()
  expect(screen.getAllByText('No match')).toHaveLength(3)
  // TX-DAL-STR405-SW1 and TX-DAL-STR405-UPS1 share a site; without mappings the codes stay as they are.
  expect(screen.getAllByText('site: STR405')).toHaveLength(2)
  expect(screen.getAllByText('type: SW')).toHaveLength(2)
  expect(screen.queryByText('type: Switch')).not.toBeInTheDocument()
})

test("explains why a pattern can't be saved", async () => {
  const user = userEvent.setup()
  renderForm()
  await user.type(screen.getByLabelText('Rule name'), 'Site tags')
  const save = screen.getByRole('button', { name: 'Save rule' })
  expect(save).toBeDisabled()
  expect(screen.queryByText('Enter a pattern.')).not.toBeInTheDocument()

  await enterPattern(user, '(')
  expect(screen.getByText("This isn't a valid regular expression.")).toBeInTheDocument()
  expect(screen.getByText('Fix the pattern to see matches.')).toBeInTheDocument()
  expect(save).toBeDisabled()

  await user.clear(patternField())
  await enterPattern(user, '^TX-')
  expect(screen.getByText('Add a named group, like (?<site>…), to create tags.')).toBeInTheDocument()
  expect(save).toBeDisabled()

  await user.clear(patternField())
  await enterPattern(user, '^(?<site>[A-Z]+\\d+)$')
  expect(screen.queryByText("This isn't a valid regular expression.")).not.toBeInTheDocument()
  expect(screen.queryByText('Add a named group, like (?<site>…), to create tags.')).not.toBeInTheDocument()
  expect(save).toBeEnabled()
})

test('maps short codes to readable values', async () => {
  const user = userEvent.setup()
  renderForm()
  await enterPattern(user, SAMPLE_REGEX_PATTERN)

  await addValue(user, 'type', 'SW', 'Switch')

  expect(screen.getByText('type · SW → Switch')).toBeInTheDocument()
  expect(screen.getAllByText('type: Switch')).toHaveLength(2)
  expect(screen.queryByText('type: SW')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Code')).toHaveValue('')
  expect(screen.getByLabelText('Value')).toHaveValue('')
})

test('stores a code in uppercase, so it matches the hostname however it is written', async () => {
  const user = userEvent.setup()
  renderForm()
  await enterPattern(user, SAMPLE_REGEX_PATTERN)

  await addValue(user, 'type', '  sw ', ' Switch ')

  expect(screen.getByText('type · SW → Switch')).toBeInTheDocument()
})

test('replaces the value of a code that is already mapped', async () => {
  const user = userEvent.setup()
  renderForm()
  await enterPattern(user, SAMPLE_REGEX_PATTERN)
  await addValue(user, 'type', 'SW', 'Switch')

  await addValue(user, 'type', 'SW', 'Access switch')

  expect(screen.getAllByText(/^type · SW → /)).toHaveLength(1)
  expect(screen.getByText('type · SW → Access switch')).toBeInTheDocument()
  expect(screen.getAllByText('type: Access switch')).toHaveLength(2)
})

test('removes a readable value again', async () => {
  const user = userEvent.setup()
  renderForm(sampleRule)
  expect(screen.getByText('type · SW → Switch')).toBeInTheDocument()
  expect(screen.getAllByText('type: Switch')).toHaveLength(3) // SW1, SW14 and MS1

  await user.click(screen.getByRole('button', { name: 'Remove type SW' }))

  expect(screen.queryByText('type · SW → Switch')).not.toBeInTheDocument()
  expect(screen.getByText('type · MS → Switch')).toBeInTheDocument()
  expect(screen.getAllByText('type: SW')).toHaveLength(2)
  expect(screen.getAllByText('type: Switch')).toHaveLength(1)
})

test("offers the pattern's tags, and only once the pattern has some", async () => {
  const user = userEvent.setup()
  renderForm()
  expect(screen.queryByRole('button', { name: 'Add value' })).not.toBeInTheDocument()
  expect(screen.getByText('Add a named group to the pattern to map its codes.')).toBeInTheDocument()

  await enterPattern(user, SAMPLE_REGEX_PATTERN)

  const options = within(screen.getByLabelText('Tag')).getAllByRole('option')
  expect(options.map((option) => option.textContent)).toEqual(['state', 'city', 'site', 'type'])
})

test('needs a code and a value before it adds one', async () => {
  const user = userEvent.setup()
  renderForm()
  await enterPattern(user, SAMPLE_REGEX_PATTERN)
  const add = screen.getByRole('button', { name: 'Add value' })
  expect(add).toBeDisabled()

  await user.type(screen.getByLabelText('Code'), 'SW')
  expect(add).toBeDisabled()
  await user.type(screen.getByLabelText('Value'), '   ')
  expect(add).toBeDisabled()
  await user.clear(screen.getByLabelText('Value'))
  await user.type(screen.getByLabelText('Value'), 'Switch')
  expect(add).toBeEnabled()
})

test('starts from the rule it is given', () => {
  renderForm(sampleRule)

  expect(screen.getByLabelText('Rule name')).toHaveValue(sampleRule.name)
  expect(screen.getByLabelText('Apply to devices from')).toHaveDisplayValue('All sources')
  expect(patternField()).toHaveValue(SAMPLE_REGEX_PATTERN)
  expect(screen.getByText('type · SW → Switch')).toBeInTheDocument()
  expect(screen.getByText('type · PH → IP phone')).toBeInTheDocument()
  expect(screen.getByText(SAMPLE_SUMMARY)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save rule' })).toBeEnabled()
})

test('limits the preview to the chosen source', async () => {
  const user = userEvent.setup()
  renderForm(sampleRule)

  await user.selectOptions(screen.getByLabelText('Apply to devices from'), 'juniper-mist')

  expect(screen.getByText('Matches 2 of 3 devices · No match: Mist-AP-guest-12')).toBeInTheDocument()
  expect(screen.getAllByRole('row')).toHaveLength(1 + 3) // the header and three Juniper Mist devices
})

test('needs a name before it can be saved', async () => {
  const user = userEvent.setup()
  renderForm()
  await enterPattern(user, SAMPLE_REGEX_PATTERN)
  const save = screen.getByRole('button', { name: 'Save rule' })
  expect(save).toBeDisabled()

  await user.type(screen.getByLabelText('Rule name'), '   ')
  expect(save).toBeDisabled()

  await user.type(screen.getByLabelText('Rule name'), 'Site tags')
  expect(save).toBeEnabled()
})

test('saves the rule as typed, with no id', async () => {
  const user = userEvent.setup()
  const { onSave, onCancel } = renderForm()
  await user.type(screen.getByLabelText('Rule name'), '  Meraki sites  ')
  await user.selectOptions(screen.getByLabelText('Apply to devices from'), 'cisco-meraki')
  await enterPattern(user, SAMPLE_REGEX_PATTERN)
  await addValue(user, 'type', 'ms', 'Switch')

  await user.click(screen.getByRole('button', { name: 'Save rule' }))

  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave.mock.calls[0][0]).toStrictEqual({
    kind: 'regex',
    name: 'Meraki sites',
    source: 'cisco-meraki',
    pattern: SAMPLE_REGEX_PATTERN,
    valueMaps: { type: { MS: 'Switch' } },
  })
  expect(onCancel).not.toHaveBeenCalled()
})

test('cancels without saving', async () => {
  const user = userEvent.setup()
  const { onSave, onCancel } = renderForm(sampleRule)

  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(onCancel).toHaveBeenCalledTimes(1)
  expect(onSave).not.toHaveBeenCalled()
})

test('links to the regex hints in a new tab', () => {
  renderForm()
  const link = screen.getByRole('link', { name: 'Regex tagging hints ↗' })
  expect(link).toHaveAttribute('href', '/regex-hints.html')
  expect(link).toHaveAttribute('target', '_blank')
  expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
})

test('edits copies, so the rule it was given and the shared sample codes stay as they were', async () => {
  const user = userEvent.setup()
  const samples = JSON.stringify(SAMPLE_RULES)
  const typeCodes = JSON.stringify(TYPE_CODES)
  const { onSave } = renderForm(sampleRule)

  await addValue(user, 'type', 'ZZ', 'Zed')
  await user.click(screen.getByRole('button', { name: 'Remove type SW' }))
  await user.click(screen.getByRole('button', { name: 'Save rule' }))

  expect(JSON.stringify(SAMPLE_RULES)).toBe(samples)
  expect(JSON.stringify(TYPE_CODES)).toBe(typeCodes)
  const saved: Omit<RegexRule, 'id'> = onSave.mock.calls[0][0]
  expect(saved).not.toBe(sampleRule)
  expect(saved.valueMaps.type).not.toBe(TYPE_CODES)
  const withoutSw = Object.entries(TYPE_CODES).filter(([code]) => code !== 'SW')
  expect(saved.valueMaps.type).toStrictEqual({ ...Object.fromEntries(withoutSw), ZZ: 'Zed' })
})

test('saves a new rule object even when nothing was changed', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm(sampleRule)

  await user.click(screen.getByRole('button', { name: 'Save rule' }))

  const saved: Omit<RegexRule, 'id'> = onSave.mock.calls[0][0]
  expect(saved).toStrictEqual({
    kind: 'regex',
    name: sampleRule.name,
    source: sampleRule.source,
    pattern: sampleRule.pattern,
    valueMaps: sampleRule.valueMaps,
  })
  expect(saved).not.toBe(sampleRule)
  expect(saved.valueMaps).not.toBe(sampleRule.valueMaps)
  expect(saved.valueMaps.type).not.toBe(TYPE_CODES)
})

test('drops the readable values of a tag the pattern no longer creates', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm(sampleRule)
  expect(screen.getByText('type · SW → Switch')).toBeInTheDocument()

  // Same pattern without the "type" group.
  await user.clear(patternField())
  await enterPattern(user, '^(?<state>[A-Z]{2})-(?<city>[A-Z]{3})-(?<site>[A-Z]+\\d+)-[A-Z]+\\d*$')

  expect(screen.queryByText('type · SW → Switch')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save rule' }))
  expect(onSave.mock.calls[0][0].valueMaps).toStrictEqual({})
})

test('keeps the readable values while a pattern edit passes through a broken state', async () => {
  const user = userEvent.setup()
  const { onSave } = renderForm(sampleRule)

  await user.clear(patternField())
  await enterPattern(user, '^(?<type')
  expect(screen.queryByText('type · SW → Switch')).not.toBeInTheDocument()
  await user.clear(patternField())
  await enterPattern(user, SAMPLE_REGEX_PATTERN)

  expect(screen.getByText('type · SW → Switch')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save rule' }))
  expect(onSave.mock.calls[0][0].valueMaps.type).toEqual(TYPE_CODES)
})

// RulePreviewTable on its own.

const previewOf = (pattern: string, source: RegexRule['source'] = 'all', valueMaps: RegexRule['valueMaps'] = {}) =>
  render(<RulePreviewTable rule={{ pattern, valueMaps, source }} />)

test.each([
  ['an empty pattern', ''],
  ['a blank pattern', '   '],
])('asks for a pattern when it is empty: %s', (_label, pattern) => {
  previewOf(pattern)
  expect(screen.getByText('Enter a pattern to preview matches.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test.each([
  ['an invalid pattern', '('],
  ['a pattern with no named group', '^TX-'],
])('asks for a fix instead of matches: %s', (_label, pattern) => {
  previewOf(pattern)
  expect(screen.getByText('Fix the pattern to see matches.')).toBeInTheDocument()
  expect(screen.queryByText(/^Matches /)).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('lists the devices of one source with the tags each would get', () => {
  previewOf(SAMPLE_REGEX_PATTERN, 'cisco-meraki', { type: { AP: 'Access point' } })

  expect(screen.getByText('Matches 3 of 3 devices')).toBeInTheDocument()
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Hostname', 'Source', 'Tags'])
  const row = screen.getByRole('row', { name: /CA-LAX-STR318-AP2/ })
  expect(within(row).getByText('Cisco Meraki')).toBeInTheDocument()
  expect(within(row).getAllByText(/: /).map((chip) => chip.textContent)).toEqual([
    'state: CA', 'city: LAX', 'site: STR318', 'type: Access point',
  ])
  expect(screen.queryByText('TX-DAL-STR405-SW1')).not.toBeInTheDocument() // a Network Agent device
})

test('says "No match" for a device the pattern does not match', () => {
  previewOf(SAMPLE_REGEX_PATTERN, 'juniper-mist')

  const row = screen.getByRole('row', { name: /Mist-AP-guest-12/ })
  expect(within(row).getByText('Juniper Mist')).toBeInTheDocument()
  expect(within(row).getByText('No match')).toBeInTheDocument()
  expect(screen.getAllByText('No match')).toHaveLength(1)
})

test('says so when a device matches but earns no tags', () => {
  previewOf('^(?<unit>\\d+)?printer')

  expect(screen.getByText(/^Matches 1 of 16 devices/)).toBeInTheDocument()
  const row = screen.getByRole('row', { name: /printer-3f-east/ })
  expect(within(row).getByText('No tags')).toBeInTheDocument()
})

test("names the devices that don't match", () => {
  previewOf(SAMPLE_REGEX_PATTERN)

  expect(screen.getByText(SAMPLE_SUMMARY)).toBeInTheDocument()
})

test('leaves out the names when every device matches', () => {
  previewOf(SAMPLE_REGEX_PATTERN, 'cisco-meraki')

  expect(screen.getByText('Matches 3 of 3 devices')).toBeInTheDocument()
  expect(screen.queryByText(/No match:/)).not.toBeInTheDocument()
})

// The height and minHeight written on the preview's outer element, which sets how tall the modal is.
function previewSize(pattern: string, source: RegexRule['source'] = 'all') {
  const { container, unmount } = previewOf(pattern, source)
  const { height, minHeight } = (container.firstElementChild as HTMLElement).style
  unmount()
  return { height, minHeight }
}

test('keeps the same height for empty, invalid and valid patterns', () => {
  const empty = previewSize('')

  expect(empty.height).toMatch(/^\d+px$/) // one explicit height, not whatever the content needs
  expect(previewSize('   ')).toEqual(empty)
  expect(previewSize('(')).toEqual(empty)
  expect(previewSize('^TX-')).toEqual(empty)
  expect(previewSize(SAMPLE_REGEX_PATTERN)).toEqual(empty)
  expect(previewSize(SAMPLE_REGEX_PATTERN, 'juniper-mist')).toEqual(empty) // a short table too
})
