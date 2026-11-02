import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { updateState } from '../data/networkAgentStore'
import { startSetup } from '../logic/setup'
import { BackToSetupLink } from './BackToSetupLink'

beforeEach(() => localStorage.clear())

// The link on its own, under a router as the pages have it. Its container holds nothing else, so an
// empty container is a link that is not shown.
function renderLink() {
  return render(
    <MemoryRouter>
      <BackToSetupLink />
    </MemoryRouter>,
  )
}

test('leads back to the saved step while setting up', () => {
  updateState(startSetup)
  updateState((s) => ({ ...s, currentStep: 'review' }))
  renderLink()

  expect(screen.getByRole('link', { name: 'Back to setup' })).toHaveAttribute('href', '/network-agent/setup/review')
})

// It is a link in the look of a ghost button: an outline in the text colour, with the button's room
// around the words and its corners, a box in the line and no underline. The style the link was given
// is read, not the one the browser works out, because jsdom works out no border for a link.
test('looks like a ghost button', () => {
  updateState(startSetup)
  renderLink()

  const { style } = screen.getByRole('link', { name: 'Back to setup' })
  expect({
    background: style.background, color: style.color, border: style.border, padding: style.padding,
    borderRadius: style.borderRadius, display: style.display, textDecoration: style.textDecoration,
  }).toEqual({
    background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)',
    padding: '8px 14px', borderRadius: 'var(--radius)', display: 'inline-block', textDecoration: 'none',
  })
})

// The saved step is still one with a page, so it is the status alone that keeps the link away.
test('nothing once live', () => {
  updateState(startSetup)
  updateState((s) => ({ ...s, status: 'live', currentStep: 'review' }))
  const { container } = renderLink()

  expect(container).toBeEmptyDOMElement()
})

test('nothing while empty', () => {
  const { container } = renderLink()

  expect(container).toBeEmptyDOMElement()
})
