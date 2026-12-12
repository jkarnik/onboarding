import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { TestRouter } from '../../../test/router'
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
  render(<TestRouter><SetupWizard type="juniper-mist" onClose={() => {}} onComplete={() => {}} /></TestRouter>)
  expect(screen.getByRole('button', { name: /next/i })).toBeDisabled()
})

test('shows three steps: Connect, Select scope, Review', () => {
  render(<TestRouter><SetupWizard type="juniper-mist" onClose={() => {}} onComplete={() => {}} /></TestRouter>)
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
  render(<TestRouter><SetupWizard type="juniper-mist" editing={saved} onClose={() => {}} onComplete={() => {}} /></TestRouter>)
  expect(screen.getByText('Review').closest('li')).toHaveAttribute('data-active', 'true')
  expect(screen.getByText('Old Mist')).toBeInTheDocument()
  expect(screen.queryByText('Tagging rules')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /connect integration/i }))
  expect(screen.getByTestId('wizard-success')).toBeInTheDocument()
  // The wizard ignores the old rules, but saving sends them back unchanged.
  expect(getIntegration(saved.id)?.taggingRules).toEqual([{ id: 'rule-0', pattern: 'x' }])
})

test('no step has a Skip button', async () => {
  render(<TestRouter><SetupWizard type="juniper-mist" editing={savedWithOldRules()} onClose={() => {}} onComplete={() => {}} /></TestRouter>)
  const steps = within(screen.getByRole('list')).getAllByRole('listitem')
  for (const step of steps) {
    await userEvent.click(step) // editing makes every step in the list clickable
    expect(step).toHaveAttribute('data-active', 'true')
    expect(screen.queryByRole('button', { name: /skip/i })).not.toBeInTheDocument()
  }
})

test('finishing setup and choosing tagging rules goes to Network management', async () => {
  const onComplete = vi.fn()
  const onClose = vi.fn()
  render(
    <TestRouter>
      <Routes>
        <Route path="/" element={<SetupWizard type="juniper-mist" onClose={onClose} onComplete={onComplete} />} />
        <Route path="/network-management/tagging-rules" element={<div data-testid="tagging-rules-page" />} />
      </Routes>
    </TestRouter>,
  )
  // Connect: the mock check passes (after half a second) for any token without "fail" in it.
  await userEvent.type(screen.getByLabelText(/api token/i), 'good-token')
  await userEvent.click(screen.getByRole('button', { name: /test connection/i }))
  await waitFor(() => expect(screen.getByRole('button', { name: /next/i })).toBeEnabled(), { timeout: 5000 })
  await userEvent.click(screen.getByRole('button', { name: /next/i }))
  // Select scope: everything starts selected, so there is nothing to change.
  await userEvent.click(screen.getByRole('button', { name: /next/i }))
  // Review
  await userEvent.click(screen.getByRole('button', { name: /connect integration/i }))
  expect(screen.getByTestId('wizard-success')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Set up tagging rules in Network management' }))
  expect(screen.getByTestId('tagging-rules-page')).toBeInTheDocument()
  expect(screen.queryByTestId('wizard-success')).not.toBeInTheDocument()
  expect(onComplete).toHaveBeenCalledTimes(1)
  expect(onClose).toHaveBeenCalledTimes(1)
}, 20000)
