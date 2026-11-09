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

test('a small button has less room around smaller words, and the look of its variant', () => {
  render(
    <>
      <Button variant="ghost">Normal</Button>
      <Button variant="ghost" size="small">Small</Button>
      <Button variant="danger" size="small" disabled>Small and off</Button>
    </>,
  )

  // The size is only the room around the words and their size: the colours, border and corners are
  // the variant's, as in the normal size, which keeps its room and sets no size for the words.
  expect(button('Normal')).toHaveStyle({ padding: '8px 14px' })
  expect(button('Normal').style.fontSize).toBe('')
  expect(button('Small')).toHaveStyle({ padding: '2px 8px', fontSize: '12px' })
  for (const property of ['background', 'color', 'border', 'borderRadius'] as const) {
    expect(button('Small').style[property], property).toBe(button('Normal').style[property])
  }
  expect(button('Small and off')).toHaveStyle({ background: 'var(--red)', opacity: '0.5' })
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

// A button that has to keep the focus while it is off is marked aria-disabled and not disabled, because the
// disabled attribute takes the focus away. It dims all the same, as a disabled one does.
test('dims when it is off, by the disabled attribute or by aria-disabled', () => {
  render(
    <>
      <Button>On</Button>
      <Button disabled>Disabled</Button>
      <Button aria-disabled>Held</Button>
      <Button aria-disabled="false">Not held</Button>
    </>,
  )

  expect(button('On')).toHaveStyle({ opacity: '1' })
  expect(button('Disabled')).toHaveStyle({ opacity: '0.5' })
  expect(button('Held')).toHaveStyle({ opacity: '0.5' })
  expect(button('Not held')).toHaveStyle({ opacity: '1' })
  // Only the disabled attribute takes a button off the keyboard.
  button('Held').focus()
  expect(button('Held')).toHaveFocus()
})
