import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { Button, buttonLinkStyle } from './Button'
import type { ButtonVariant } from './Button'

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

// A record, so a look added to Button and left out here does not compile and slip past the test.
const LOOKS: Record<ButtonVariant, true> = { primary: true, ghost: true, danger: true, selected: true }
const VARIANTS = Object.keys(LOOKS) as ButtonVariant[]

test('a link takes the look of the button of the same variant', () => {
  render(
    <>
      {VARIANTS.map((variant) => (
        <div key={variant}>
          <Button variant={variant}>{`${variant} button`}</Button>
          <a href="/x" style={buttonLinkStyle(variant)}>{`${variant} link`}</a>
        </div>
      ))}
    </>,
  )

  // The colours, the border, the room around the words and the corners are the button's own. The
  // link adds only what a link needs to be a box in the line with no underline.
  for (const variant of VARIANTS) {
    const asButton = button(`${variant} button`)
    const asLink = screen.getByRole('link', { name: `${variant} link` })
    for (const property of ['background', 'color', 'border', 'padding', 'borderRadius', 'fontWeight'] as const) {
      expect(asLink.style[property], `${variant} ${property}`).toBe(asButton.style[property])
    }
    expect(asLink.style.display).toBe('inline-block')
    expect(asLink.style.textDecoration).toBe('none')
  }
})

test('a link looks like a primary button unless it says otherwise, as a button does', () => {
  expect(buttonLinkStyle()).toEqual(buttonLinkStyle('primary'))
})
