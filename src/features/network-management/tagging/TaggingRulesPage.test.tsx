import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { nmStore } from '../data/networkManagementStore'
import { SAMPLE_REGEX_PATTERN, SAMPLE_RULES, TYPE_CODES } from '../data/sampleData'
import type { CustomTagRule, NmRule, RegexRule } from '../types'
import { RuleCard } from './RuleCard'
import { TaggingRulesPage } from './TaggingRulesPage'

beforeEach(() => localStorage.clear())

const REGEX_NAME = 'Location and type from hostnames'
const CUSTOM_NAME = 'Optics team owns optic metrics'

const renderPage = () => render(<MemoryRouter><TaggingRulesPage /></MemoryRouter>)

test('lists the sample rules with their summaries', () => {
  renderPage()
  expect(screen.getByRole('heading', { level: 1, name: 'Tagging rules' })).toBeInTheDocument()
  expect(screen.getByText(REGEX_NAME)).toBeInTheDocument()
  expect(screen.getByText(CUSTOM_NAME)).toBeInTheDocument()
  expect(screen.getByText('Regex rule')).toBeInTheDocument()
  expect(screen.getByText('Custom tag')).toBeInTheDocument()
  expect(screen.getByText('Matches 13 of 16 devices')).toBeInTheDocument()
  expect(
    screen.getByText('owner = optics-team · Metrics: Optic receive power, Optic transmit power'),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add rule' })).toBeInTheDocument()
})

test('shows the source filter, pattern and tag names on the cards', () => {
  renderPage()
  expect(screen.getAllByText('All sources')).toHaveLength(2)
  expect(screen.getByText(SAMPLE_REGEX_PATTERN).tagName).toBe('CODE')
  expect(screen.getByText('Tags: state, city, site, type')).toBeInTheDocument()
})

test('explains that one set of rules covers every source', () => {
  renderPage()
  expect(
    screen.getByText(
      'One set of rules for devices from every source: Network Agent, Cisco Meraki and Juniper Mist. ' +
        'Rules tag existing devices and new ones from discovery or vendor sync.',
    ),
  ).toBeInTheDocument()
})

test('points profile tags to the Network Agent', () => {
  renderPage()
  expect(
    screen.getByText("Tags inside an SNMP profile are edited in the Network Agent's profile editor."),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Go to profiles' })).toHaveAttribute(
    'href',
    '/network-agent/profiles',
  )
})

test('deleting a rule removes only that card', async () => {
  const user = userEvent.setup()
  renderPage()
  await user.click(screen.getByRole('button', { name: `Delete ${CUSTOM_NAME}` }))
  expect(screen.queryByText(CUSTOM_NAME)).not.toBeInTheDocument()
  expect(screen.getByText(REGEX_NAME)).toBeInTheDocument()
  expect(nmStore.get().rules.map((r) => r.id)).toEqual(['rule-1'])
})

test('deleting every rule shows the empty state', async () => {
  const user = userEvent.setup()
  renderPage()
  await user.click(screen.getByRole('button', { name: `Delete ${REGEX_NAME}` }))
  await user.click(screen.getByRole('button', { name: `Delete ${CUSTOM_NAME}` }))
  expect(screen.getByRole('heading', { level: 2, name: 'No tagging rules yet' })).toBeInTheDocument()
  expect(
    screen.getByText(
      'Rules turn hostname parts into tags and add custom tags to devices and metrics, across every source.',
    ),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add rule' })).toBeInTheDocument()
  expect(nmStore.get().rules).toEqual([])
})

// The notes on the page: a pin is an image named "Note N" and a card is an aside named "Note N: Title".
const pins = () => screen.queryAllByRole('img', { name: /^Note \d+$/ })
const OPTICS_CARD = 'Note 1: Optics team owns optic metrics'

test('Tagging rules pins the optics note on the second sample rule', async () => {
  const user = userEvent.setup()
  renderPage()

  // The pin is on the optics rule's card and on no other. The note itself is in the rail.
  const optics = screen.getByText(CUSTOM_NAME).closest('li')!
  const regex = screen.getByText(REGEX_NAME).closest('li')!
  expect(within(optics).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(within(regex).queryAllByRole('img')).toHaveLength(0)
  expect(pins()).toHaveLength(1)
  expect(within(screen.getByLabelText('Notes')).getByRole('complementary', { name: OPTICS_CARD }))
    .toBeInTheDocument()
  expect(screen.getAllByRole('complementary')).toHaveLength(1)

  // The note goes with the rule.
  await user.click(screen.getByRole('button', { name: `Delete ${CUSTOM_NAME}` }))
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
})

test('the optics note stays with its rule when the other rule goes', async () => {
  const user = userEvent.setup()
  renderPage()

  await user.click(screen.getByRole('button', { name: `Delete ${REGEX_NAME}` }))
  const optics = screen.getByText(CUSTOM_NAME).closest('li')!
  expect(within(optics).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: OPTICS_CARD })).toBeInTheDocument()
})

test('has the Notes switch in its title row, and off hides the note', async () => {
  const user = userEvent.setup()
  renderPage()

  // The switch is in the row with the title and Add rule, after both: at the right end.
  const title = screen.getByRole('heading', { level: 1, name: 'Tagging rules' })
  const addRule = screen.getByRole('button', { name: '+ Add rule' })
  const notesSwitch = screen.getByRole('button', { name: 'Notes: On' })
  expect(notesSwitch).toHaveAttribute('aria-pressed', 'true')
  expect(title.parentElement).toContainElement(addRule)
  expect(title.parentElement).toContainElement(notesSwitch)
  expect(title.compareDocumentPosition(addRule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(addRule.compareDocumentPosition(notesSwitch) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // Off: no pin, no card, no rail. Both rules are still listed.
  await user.click(notesSwitch)
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  expect(pins()).toHaveLength(0)
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(screen.getByText(REGEX_NAME)).toBeInTheDocument()
  expect(screen.getByText(CUSTOM_NAME)).toBeInTheDocument()

  // On again: the note is back.
  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))
  expect(screen.getByRole('complementary', { name: OPTICS_CARD })).toBeInTheDocument()
})

test('keeps the Notes switch when no rule is left', async () => {
  const user = userEvent.setup()
  renderPage()
  await user.click(screen.getByRole('button', { name: `Delete ${REGEX_NAME}` }))
  await user.click(screen.getByRole('button', { name: `Delete ${CUSTOM_NAME}` }))

  // The empty state has no Add rule in the title row, but the row keeps the switch.
  expect(screen.getByRole('heading', { level: 2, name: 'No tagging rules yet' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Notes: On' })).toBeInTheDocument()
  expect(pins()).toHaveLength(0)
})

// RuleCard on its own, with rules the sample data doesn't have.

const renderCard = (rule: NmRule) =>
  render(<RuleCard rule={rule} onEdit={() => {}} onDelete={() => {}} />)

const regexRule = (source: RegexRule['source'], pattern = SAMPLE_REGEX_PATTERN): RegexRule => ({
  id: 'rule-8', kind: 'regex', name: 'Site from hostnames', source, pattern, valueMaps: {},
})

const customTag = (
  target: CustomTagRule['target'],
  source: CustomTagRule['source'] = 'all',
): CustomTagRule => ({
  id: 'rule-9', kind: 'custom', name: 'Owner tag', source, key: 'owner', value: 'netops', target,
})

test.each([
  ['one picked device', customTag({ kind: 'devices', by: 'selection', hostnames: ['TX-DAL-STR405-SW1'] }), 'Applies to 1 device'],
  ['every Cisco Meraki device', customTag({ kind: 'devices', by: 'source' }, 'cisco-meraki'), 'Applies to 3 devices'],
  ['an IP range with no devices', customTag({ kind: 'devices', by: 'range', cidr: '192.168.0.0/16' }), 'Applies to 0 devices'],
])('counts the devices a custom tag applies to: %s', (_label, rule, expected) => {
  renderCard(rule)
  expect(screen.getByText(expected)).toBeInTheDocument()
})

test('leaves out the device count for a metric tag', () => {
  renderCard(SAMPLE_RULES[1])
  expect(screen.getByText(/^owner = optics-team/)).toBeInTheDocument()
  expect(screen.queryByText(/Applies to/)).not.toBeInTheDocument()
})

test("counts regex matches among the devices in the rule's source", () => {
  renderCard(regexRule('juniper-mist'))
  expect(screen.getByText('Juniper Mist only')).toBeInTheDocument()
  expect(screen.getByText('Matches 2 of 3 devices')).toBeInTheDocument()
})

test('says there are no tags when a pattern has no named groups', () => {
  renderCard(regexRule('all', '^TX-'))
  expect(screen.getByText('Tags: none')).toBeInTheDocument()
})

test('passes the rule to onEdit and onDelete', async () => {
  const user = userEvent.setup()
  const onEdit = vi.fn()
  const onDelete = vi.fn()
  const rule = regexRule('all')
  render(<RuleCard rule={rule} onEdit={onEdit} onDelete={onDelete} />)
  await user.click(screen.getByRole('button', { name: `Edit ${rule.name}` }))
  expect(onEdit).toHaveBeenCalledWith(rule)
  expect(onDelete).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: `Delete ${rule.name}` }))
  expect(onDelete).toHaveBeenCalledWith(rule)
})

// The add / edit modal.

type User = ReturnType<typeof userEvent.setup>

const clickAddRule = (user: User) => user.click(screen.getByRole('button', { name: '+ Add rule' }))

// Regex text goes in by pasting: user.type reads "[" and "{" as key syntax.
async function fillRegexForm(user: User, dialog: HTMLElement, name: string) {
  await user.type(within(dialog).getByLabelText('Rule name'), name)
  await user.click(within(dialog).getByLabelText(/^Pattern \(regex\)/))
  await user.paste(SAMPLE_REGEX_PATTERN)
}

test('adds a regex rule', async () => {
  const user = userEvent.setup()
  renderPage()

  await clickAddRule(user)
  const dialog = screen.getByRole('dialog', { name: 'Add tagging rule' })
  await user.click(within(dialog).getByRole('button', { name: 'Regex rule' }))
  await fillRegexForm(user, dialog, 'Site and type tags')
  await user.click(within(dialog).getByRole('button', { name: 'Save rule' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Site and type tags')).toBeInTheDocument()
  expect(screen.getAllByText('Matches 13 of 16 devices')).toHaveLength(2) // the sample card and the new one
  const { rules } = nmStore.get()
  expect(rules.map((rule) => rule.id)).toEqual(['rule-1', 'rule-2', 'rule-3'])
  expect(rules[2]).toStrictEqual({
    id: 'rule-3',
    kind: 'regex',
    name: 'Site and type tags',
    source: 'all',
    pattern: SAMPLE_REGEX_PATTERN,
    valueMaps: {},
  })
})

test('edits a rule in place', async () => {
  const user = userEvent.setup()
  renderPage()

  await user.click(screen.getByRole('button', { name: `Edit ${REGEX_NAME}` }))
  const dialog = screen.getByRole('dialog', { name: 'Edit rule' })
  const name = within(dialog).getByLabelText('Rule name')
  expect(name).toHaveValue(REGEX_NAME)
  expect(within(dialog).getByLabelText(/^Pattern \(regex\)/)).toHaveValue(SAMPLE_REGEX_PATTERN)
  await user.clear(name)
  await user.type(name, 'Location tags')
  await user.click(within(dialog).getByRole('button', { name: 'Save rule' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Location tags')).toBeInTheDocument()
  expect(screen.queryByText(REGEX_NAME)).not.toBeInTheDocument()
  const { rules } = nmStore.get()
  expect(rules.map((rule) => rule.id)).toEqual(['rule-1', 'rule-2'])
  expect(rules[0]).toMatchObject({ id: 'rule-1', kind: 'regex', name: 'Location tags', pattern: SAMPLE_REGEX_PATTERN })
  expect(rules[0]).toHaveProperty('valueMaps', { type: TYPE_CODES })
})

test('offers a regex rule and a custom tag', async () => {
  const user = userEvent.setup()
  renderPage()

  await clickAddRule(user)

  const dialog = screen.getByRole('dialog', { name: 'Add tagging rule' })
  expect(within(dialog).getByRole('button', { name: 'Regex rule' })).toBeEnabled()
  expect(
    within(dialog).getByText(
      'Turn hostname parts into tags, like TX-DAL-STR405-SW1 → state TX, city DAL, site STR405, type Switch.',
    ),
  ).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Custom tag' })).toBeEnabled()
  expect(
    within(dialog).getByText('Add a tag to devices — picked, by source or by IP range — or to metrics.'),
  ).toBeInTheDocument()
  expect(within(dialog).queryByLabelText('Rule name')).not.toBeInTheDocument()

  await user.click(within(dialog).getByRole('button', { name: 'Custom tag' }))

  expect(within(dialog).getByLabelText('Rule name')).toBeInTheDocument()
  expect(within(dialog).getByLabelText('Tag key')).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save tag' })).toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'Regex rule' })).not.toBeInTheDocument()
})

test('the empty state opens the same modal', async () => {
  const user = userEvent.setup()
  renderPage()
  await user.click(screen.getByRole('button', { name: `Delete ${REGEX_NAME}` }))
  await user.click(screen.getByRole('button', { name: `Delete ${CUSTOM_NAME}` }))

  await clickAddRule(user)
  const dialog = screen.getByRole('dialog', { name: 'Add tagging rule' })
  await user.click(within(dialog).getByRole('button', { name: 'Regex rule' }))
  await fillRegexForm(user, dialog, 'First rule')
  await user.click(within(dialog).getByRole('button', { name: 'Save rule' }))

  expect(screen.queryByRole('heading', { name: 'No tagging rules yet' })).not.toBeInTheDocument()
  expect(screen.getByText('First rule')).toBeInTheDocument()
  expect(nmStore.get().rules.map((rule) => rule.id)).toEqual(['rule-3'])
})

test('closing the modal adds nothing, and the next one starts fresh', async () => {
  const user = userEvent.setup()
  renderPage()
  await clickAddRule(user)
  let dialog = screen.getByRole('dialog', { name: 'Add tagging rule' })
  await user.click(within(dialog).getByRole('button', { name: 'Regex rule' }))
  await fillRegexForm(user, dialog, 'Never saved')

  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(nmStore.get().rules).toHaveLength(2)

  await clickAddRule(user)
  dialog = screen.getByRole('dialog', { name: 'Add tagging rule' })
  expect(within(dialog).getByRole('button', { name: 'Regex rule' })).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(nmStore.get().rules).toHaveLength(2)
})

test('edits one rule without touching the other', async () => {
  const user = userEvent.setup()
  renderPage()
  const before = JSON.stringify(SAMPLE_RULES)

  await user.click(screen.getByRole('button', { name: `Edit ${REGEX_NAME}` }))
  const dialog = screen.getByRole('dialog', { name: 'Edit rule' })
  await user.click(within(dialog).getByRole('button', { name: 'Remove type SW' }))
  await user.click(within(dialog).getByRole('button', { name: 'Save rule' }))

  const { rules } = nmStore.get()
  expect(rules[1]).toEqual(SAMPLE_RULES[1])
  expect(JSON.stringify(SAMPLE_RULES)).toBe(before) // the shared sample rules are not edited in place
  expect(rules[0]).not.toHaveProperty('valueMaps.type.SW')
  expect(rules[0]).toHaveProperty('valueMaps.type.MS', 'Switch')
})

test('adds a custom tag', async () => {
  const user = userEvent.setup()
  renderPage()

  await clickAddRule(user)
  const dialog = screen.getByRole('dialog', { name: 'Add tagging rule' })
  await user.click(within(dialog).getByRole('button', { name: 'Custom tag' }))
  await user.type(within(dialog).getByLabelText('Rule name'), 'Meraki gear owned by NetOps')
  await user.selectOptions(within(dialog).getByLabelText('Apply to devices from'), 'Cisco Meraki only')
  await user.type(within(dialog).getByLabelText('Tag key'), 'owner')
  await user.type(within(dialog).getByLabelText('Tag value'), 'netops')
  await user.click(within(dialog).getByRole('radio', { name: 'Devices' }))
  await user.selectOptions(within(dialog).getByLabelText('Choose devices'), 'All devices in these sources')
  await user.click(within(dialog).getByRole('button', { name: 'Save tag' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Meraki gear owned by NetOps')).toBeInTheDocument()
  expect(screen.getByText('owner = netops · All devices from Cisco Meraki')).toBeInTheDocument()
  expect(screen.getByText('Applies to 3 devices')).toBeInTheDocument()
  const { rules } = nmStore.get()
  expect(rules.map((rule) => rule.id)).toEqual(['rule-1', 'rule-2', 'rule-3'])
  expect(rules[2]).toStrictEqual({
    id: 'rule-3',
    kind: 'custom',
    name: 'Meraki gear owned by NetOps',
    source: 'cisco-meraki',
    key: 'owner',
    value: 'netops',
    target: { kind: 'devices', by: 'source' },
  })
})

test('edits the sample custom tag', async () => {
  const user = userEvent.setup()
  renderPage()
  const before = JSON.stringify(SAMPLE_RULES)

  await user.click(screen.getByRole('button', { name: `Edit ${CUSTOM_NAME}` }))
  const dialog = screen.getByRole('dialog', { name: 'Edit rule' })
  expect(within(dialog).getByLabelText('Rule name')).toHaveValue(CUSTOM_NAME)
  expect(within(dialog).getByLabelText('Tag key')).toHaveValue('owner')
  expect(within(dialog).getByLabelText('Tag value')).toHaveValue('optics-team')
  expect(within(dialog).getByRole('radio', { name: 'Metrics' })).toBeChecked()
  expect(within(dialog).getByRole('checkbox', { name: 'Optic receive power' })).toBeChecked()
  expect(within(dialog).getByRole('checkbox', { name: 'Optic transmit power' })).toBeChecked()
  expect(within(dialog).getByRole('checkbox', { name: 'Optic laser bias current' })).not.toBeChecked()

  await user.click(within(dialog).getByRole('checkbox', { name: 'Optic laser bias current' }))
  await user.clear(within(dialog).getByLabelText('Tag value'))
  await user.type(within(dialog).getByLabelText('Tag value'), 'netops')
  await user.click(within(dialog).getByRole('button', { name: 'Save tag' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(
    screen.getByText(
      'owner = netops · Metrics: Optic receive power, Optic transmit power, Optic laser bias current',
    ),
  ).toBeInTheDocument()
  const { rules } = nmStore.get()
  expect(rules.map((rule) => rule.id)).toEqual(['rule-1', 'rule-2'])
  expect(rules[0]).toEqual(SAMPLE_RULES[0])
  expect(rules[1]).toMatchObject({ id: 'rule-2', kind: 'custom', name: CUSTOM_NAME, value: 'netops' })
  expect(JSON.stringify(SAMPLE_RULES)).toBe(before) // the shared sample rules are not edited in place
})

// jsdom has no layout, so the other card's Edit button can still be clicked while the modal is open.
test("switching to another card's Edit opens that rule's form, not the first one's", async () => {
  const user = userEvent.setup()
  renderPage()
  await user.click(screen.getByRole('button', { name: `Edit ${REGEX_NAME}` }))
  const regexDialog = screen.getByRole('dialog', { name: 'Edit rule' })
  await user.type(within(regexDialog).getByLabelText('Rule name'), ' (draft)')

  await user.click(screen.getByRole('button', { name: `Edit ${CUSTOM_NAME}` }))

  const dialog = screen.getByRole('dialog', { name: 'Edit rule' })
  expect(within(dialog).getByLabelText('Rule name')).toHaveValue(CUSTOM_NAME)
  expect(within(dialog).getByLabelText('Tag key')).toHaveValue('owner')
  await user.click(within(dialog).getByRole('button', { name: 'Save tag' }))
  expect(nmStore.get().rules).toEqual(SAMPLE_RULES) // the first rule's draft name was never saved
})
