import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { Checkbox } from './Checkbox'

beforeEach(() => localStorage.clear())

test('labels a checkbox with no visible label', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Checkbox checked={false} onChange={onChange} ariaLabel="Select NY-NYC-HQ01-RTR1" />)

  const box = screen.getByRole('checkbox', { name: 'Select NY-NYC-HQ01-RTR1' })
  expect(box).toHaveAttribute('aria-label', 'Select NY-NYC-HQ01-RTR1')
  // Still a working checkbox, and nothing is written beside it.
  expect(box.closest('label')?.textContent).toBe('')
  await user.click(box)
  expect(onChange).toHaveBeenCalledWith(true)
})

test('still takes its name from a visible label', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(<Checkbox checked onChange={onChange} label="Keep flow" />)

  const box = screen.getByRole('checkbox', { name: 'Keep flow' })
  expect(box).not.toHaveAttribute('aria-label')
  expect(box).toBeChecked()
  await user.click(box)
  expect(onChange).toHaveBeenCalledWith(false)
})
