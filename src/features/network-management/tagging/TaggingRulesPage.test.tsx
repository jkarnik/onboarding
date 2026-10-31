import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { nmStore } from '../data/networkManagementStore'
import { SAMPLE_REGEX_PATTERN, SAMPLE_RULES } from '../data/sampleData'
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
