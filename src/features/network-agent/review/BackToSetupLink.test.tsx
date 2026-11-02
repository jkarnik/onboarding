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
