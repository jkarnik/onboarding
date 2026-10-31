import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { Link, MemoryRouter } from 'react-router-dom'
import { AppShell } from './AppShell'

beforeEach(() => localStorage.clear())

// The shell scrolls inside its main element, which stays on the page from one route to the next.
function renderShell() {
  render(
    <MemoryRouter initialEntries={['/one']}>
      <AppShell>
        <Link to="/two">Go to page two</Link>
        <Link to="/one?tab=b">Same page, other tab</Link>
      </AppShell>
    </MemoryRouter>,
  )
  return screen.getByRole('main')
}

test('opens every page at the top', async () => {
  const user = userEvent.setup()
  const main = renderShell()
  main.scrollTop = 500
  expect(main.scrollTop).toBe(500)

  await user.click(screen.getByRole('link', { name: 'Go to page two' }))

  expect(main.scrollTop).toBe(0)
})

test('keeps its place when only the query string changes', async () => {
  const user = userEvent.setup()
  const main = renderShell()
  main.scrollTop = 500

  await user.click(screen.getByRole('link', { name: 'Same page, other tab' }))

  expect(main.scrollTop).toBe(500)
})
