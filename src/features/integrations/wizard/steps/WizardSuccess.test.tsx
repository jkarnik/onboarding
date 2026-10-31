import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { WizardSuccess } from './WizardSuccess'

const TAGGING = 'Set up tagging rules in Network management'

function renderSuccess(handlers: { onOpenTaggingRules?: () => void; onViewDashboard?: () => void; onDone?: () => void } = {}) {
  render(
    <WizardSuccess
      name="Juniper Mist – Global" scopeSummary="2 sites"
      onOpenTaggingRules={handlers.onOpenTaggingRules ?? (() => {})}
      onViewDashboard={handlers.onViewDashboard ?? (() => {})}
      onDone={handlers.onDone ?? (() => {})}
    />,
  )
}

test('offers tagging rules in Network management', async () => {
  const onOpenTaggingRules = vi.fn()
  const onViewDashboard = vi.fn()
  const onDone = vi.fn()
  renderSuccess({ onOpenTaggingRules, onViewDashboard, onDone })
  await userEvent.click(screen.getByRole('button', { name: TAGGING }))
  expect(onOpenTaggingRules).toHaveBeenCalledTimes(1)
  expect(onViewDashboard).not.toHaveBeenCalled()
  expect(onDone).not.toHaveBeenCalled()
})

test('keeps View dashboard and Done, with the tagging rules button first', () => {
  renderSuccess()
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([TAGGING, 'View dashboard', 'Done'])
})
