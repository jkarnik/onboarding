import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { Button } from './Button'

beforeEach(() => localStorage.clear())

const button = (name: string) => screen.getByRole('button', { name })

test('keeps the look of the primary, ghost and danger buttons', () => {
  render(
    <>
      <Button>Save</Button>
      <Button variant="ghost">Cancel</Button>
      <Button variant="danger">Delete</Button>
    </>,
  )

  expect(button('Save')).toHaveStyle({ background: 'var(--blue)', color: '#fff', border: '1px solid var(--blue)' })
  expect(button('Cancel')).toHaveStyle({
    background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)',
  })
  expect(button('Delete')).toHaveStyle({ background: 'var(--red)', color: '#fff', border: '1px solid var(--red)' })
  // Only the selected look is bold.
  for (const name of ['Save', 'Cancel', 'Delete']) expect(button(name).style.fontWeight).toBe('')
})

test('a selected button is outlined in blue and bold, not filled', () => {
  render(<Button variant="selected">Yes</Button>)

  // Bold as well as outlined, so it does not differ from its neighbours by colour alone.
  expect(button('Yes')).toHaveStyle({
    background: 'transparent', color: 'var(--text)', border: '2px solid var(--blue)', fontWeight: '700',
  })
})
