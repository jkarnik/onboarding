import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { StepReview } from './StepReview'
import { initDraft } from '../draft'

const draft = { ...initDraft('juniper-mist'), name: 'My Mist', connection: { token: 'abcd1234', region: 'global', tested: true }, scope: { orgIds: ['o1'], siteIds: ['s1'], deviceIds: [] } }

test('shows masked token and lets you jump to a step', async () => {
  const onEditStep = vi.fn()
  render(<StepReview draft={draft} onEditStep={onEditStep} />)
  expect(screen.getByText(/1234/)).toBeInTheDocument()
  expect(screen.queryByText('abcd1234')).not.toBeInTheDocument()
  await userEvent.click(screen.getAllByRole('button', { name: /edit/i })[0])
  expect(onEditStep).toHaveBeenCalled()
})

test('has no tagging rules row', () => {
  // Old saved integrations can still carry rules; the review ignores them.
  const withOldRules = { ...draft, taggingRules: [{ id: 'rule-0', pattern: 'x' }] }
  render(<StepReview draft={withOldRules} onEditStep={() => {}} />)
  expect(screen.getByText('Connection name')).toBeInTheDocument()
  expect(screen.getByText('Connection')).toBeInTheDocument()
  expect(screen.getByText('Scope')).toBeInTheDocument()
  expect(screen.queryByText('Tagging rules')).not.toBeInTheDocument()
  expect(screen.queryByText('/x/')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /edit/i })).toHaveLength(3)
})
