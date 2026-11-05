import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StepExclude } from './StepExclude'

beforeEach(() => localStorage.clear())

const LINE = 'Excluded devices drop out of the profiles and the plan. Nothing is required here.'

test('opens with its heading and the one line that says nothing is required', () => {
  render(<StepExclude onContinue={() => {}} />)

  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(screen.getByText(LINE)).toHaveStyle({ color: 'var(--muted)' })
})

// Nothing here is required, so the way on is never held back.
test('Continue is there and moves on', async () => {
  const user = userEvent.setup()
  const onContinue = vi.fn()
  render(<StepExclude onContinue={onContinue} />)

  const next = screen.getByRole('button', { name: 'Continue' })
  expect(next).toBeEnabled()
  await user.click(next)

  expect(onContinue).toHaveBeenCalledTimes(1)
})
