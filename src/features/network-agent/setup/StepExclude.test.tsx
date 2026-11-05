import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StepExclude } from './StepExclude'

beforeEach(() => localStorage.clear())

const LINE = 'Excluded devices drop out of the profiles and the plan. Nothing is required here.'

test('opens with its heading and the one line that says nothing is required', () => {
  render(<StepExclude onBack={() => {}} onContinue={() => {}} />)

  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(screen.getByText(LINE)).toHaveStyle({ color: 'var(--muted)' })
})

// Nothing here is required, so the way on is never held back, and it has no reason to give.
test('Continue is there and moves on', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  render(<StepExclude onBack={() => {}} onContinue={onContinue} />)

  const next = screen.getByRole('button', { name: 'Continue' })
  expect(next).toBeEnabled()
  expect(next).not.toHaveAttribute('aria-describedby')
  await user.click(next)

  expect(onContinue).toHaveBeenCalledTimes(1)
})

test('Back is there and goes back', async () => {
  const user = userEvent.setup()
  const onBack = vi.fn()
  render(<StepExclude onBack={onBack} onContinue={() => {}} />)

  // The footer holds the step's only buttons.
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Back', 'Continue'])
  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(onBack).toHaveBeenCalledTimes(1)
})
