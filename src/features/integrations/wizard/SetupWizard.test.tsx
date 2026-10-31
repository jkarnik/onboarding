import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { SetupWizard } from './SetupWizard'
import { createIntegration, getIntegration } from '../data/integrationsStore'

beforeEach(() => localStorage.clear())

// An integration saved before the Tagging step was removed: it still carries a rule.
const savedWithOldRules = () => createIntegration({
  type: 'juniper-mist', name: 'Old Mist',
  connection: { region: 'global', tokenLast4: '1234' },
  scope: { orgIds: ['o1'], siteIds: ['s1'], deviceIds: [] },
  taggingRules: [{ id: 'rule-0', pattern: 'x' }],
})

test('Next is disabled on Connect until connection is tested', () => {
  render(<MemoryRouter><SetupWizard type="juniper-mist" onClose={() => {}} onComplete={() => {}} /></MemoryRouter>)
  expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
})

test('shows three steps: Connect, Select scope, Review', () => {
  render(<MemoryRouter><SetupWizard type="juniper-mist" onClose={() => {}} onComplete={() => {}} /></MemoryRouter>)
  expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(3)
  expect(screen.getByText('Connect')).toBeInTheDocument()
  expect(screen.getByText('Select scope')).toBeInTheDocument()
  expect(screen.getByText('Review')).toBeInTheDocument()
  expect(screen.queryByText(/tagging/i)).not.toBeInTheDocument()
  expect(screen.queryByText(/optional/i)).not.toBeInTheDocument()
  expect(screen.queryByText('Name & settings')).not.toBeInTheDocument()
})

test('editing an integration with old tagging rules opens at Review and saves', async () => {
  const saved = savedWithOldRules()
  render(<MemoryRouter><SetupWizard type="juniper-mist" editing={saved} onClose={() => {}} onComplete={() => {}} /></MemoryRouter>)
  expect(screen.getByText('Review').closest('li')).toHaveAttribute('data-active', 'true')
  expect(screen.getByText('Old Mist')).toBeInTheDocument()
  expect(screen.queryByText('Tagging rules')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /connect integration/i }))
  expect(screen.getByTestId('wizard-success')).toBeInTheDocument()
  // The wizard ignores the old rules, but saving sends them back unchanged.
  expect(getIntegration(saved.id)?.taggingRules).toEqual([{ id: 'rule-0', pattern: 'x' }])
})

test('no step has a Skip button', async () => {
  render(<MemoryRouter><SetupWizard type="juniper-mist" editing={savedWithOldRules()} onClose={() => {}} onComplete={() => {}} /></MemoryRouter>)
  const steps = within(screen.getByRole('list')).getAllByRole('listitem')
  for (const step of steps) {
    await userEvent.click(step) // editing makes every step in the list clickable
    expect(step).toHaveAttribute('data-active', 'true')
    expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument()
  }
})
