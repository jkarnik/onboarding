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

test('is described by the words it points at, which are not part of its name', () => {
  render(
    <>
      <Checkbox checked={false} onChange={() => {}} label="Share" ariaDescribedBy="share-note" />
      <p id="share-note">Gives someone read-only access.</p>
    </>,
  )

  const box = screen.getByRole('checkbox', { name: 'Share' })
  expect(box).toHaveAttribute('aria-describedby', 'share-note')
  expect(box).toHaveAccessibleDescription('Gives someone read-only access.')
})

test('has no description unless it points at one', () => {
  render(<Checkbox checked={false} onChange={() => {}} label="Share" />)

  const box = screen.getByRole('checkbox', { name: 'Share' })
  expect(box).not.toHaveAttribute('aria-describedby')
  expect(box).toHaveAccessibleDescription('')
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

test('a disabled box keeps its state and cannot be changed', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  const { rerender } = render(<Checkbox checked onChange={onChange} label="Keep SNMP" disabled />)

  // Still shows what it is set to, and a click goes nowhere.
  const box = screen.getByRole('checkbox', { name: 'Keep SNMP' })
  expect(box).toBeDisabled()
  expect(box).toBeChecked()
  await user.click(box)
  expect(onChange).not.toHaveBeenCalled()

  // Without `disabled` it is a box like any other.
  rerender(<Checkbox checked onChange={onChange} label="Keep SNMP" />)
  expect(box).toBeEnabled()
  await user.click(box)
  expect(onChange).toHaveBeenCalledWith(false)
})
