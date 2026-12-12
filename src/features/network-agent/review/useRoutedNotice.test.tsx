import { StrictMode } from 'react'
import { expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { useRoutedNotice } from './useRoutedNotice'

const SAVED = 'Saved to your account'

// A page that shows what the hook hands out ("none" when it is null), with a button that clears it.
function Page() {
  const [notice, clearNotice] = useRoutedNotice()
  return (
    <div>
      <p data-testid="notice">{notice === null ? 'none' : notice}</p>
      <button type="button" onClick={clearNotice}>Clear</button>
    </div>
  )
}

// Where the router has taken the customer, and what it keeps with the address: the state of the
// history entry the customer is on, as text. "null" is an entry with none.
function Where() {
  const { pathname, search, state } = useLocation()
  return (
    <>
      <p data-testid="where">{`${pathname}${search}`}</p>
      <p data-testid="carried">{JSON.stringify(state)}</p>
    </>
  )
}

// A way back, as the browser's Back button leads, and a way to another page.
function Moves() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
      <button type="button" onClick={() => navigate('/away')}>Away</button>
    </>
  )
}

// The page at an address, which is a path with the state the router carries to it, after the pages
// `before` it in the history.
function renderAt(entry: Partial<Location>, before: string[] = []) {
  return render(
    <TestRouter initialEntries={[...before, entry]} initialIndex={before.length}>
      <Page />
      <Where />
      <Moves />
    </TestRouter>,
  )
}

const notice = () => screen.getByTestId('notice').textContent
const where = () => screen.getByTestId('where').textContent
const carried = () => screen.getByTestId('carried').textContent

test('hands out the notice the router carries', () => {
  renderAt({ pathname: '/page', search: '?tab=profiles', state: { notice: SAVED } })

  expect(notice()).toBe(SAVED)
})

// An entry whose state holds no text for a notice: nothing, a state that is text, an object with no
// notice, one that is not text, one that is empty. None of them is touched, and none shows a notice.
test.each([
  ['no state', undefined],
  ['a state that is text', SAVED],
  ['a state with no notice', { from: 'the editor' }],
  ['a notice that is not text', { notice: 42 }],
  ['a notice that is empty', { notice: '' }],
])('hands out none for %s, and leaves the entry as it is', (_, state) => {
  renderAt({ pathname: '/page', state })

  expect(notice()).toBe('none')
  expect(carried()).toBe(JSON.stringify(state ?? null))
})

test('takes the notice out of the history entry at once, and keeps the address', () => {
  renderAt({ pathname: '/page', search: '?tab=profiles', state: { notice: SAVED } })

  // It still shows: the page has it in its own state, and the entry no longer holds it, so a reload
  // of the page, or Back and Forward to the entry, would not bring it back.
  expect(notice()).toBe(SAVED)
  expect(carried()).toBe('null')
  expect(where()).toBe('/page?tab=profiles')
})

// The entry is replaced and not added to: Back from it leads to the page before it, and not to a
// second copy of the page.
test('replaces the history entry and does not add one', async () => {
  const user = userEvent.setup()
  renderAt({ pathname: '/page', state: { notice: SAVED } }, ['/before'])
  expect(where()).toBe('/page')

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(where()).toBe('/before')
})

test('shows once: it does not come back when the customer leaves the page and returns', async () => {
  const user = userEvent.setup()
  render(
    <TestRouter initialEntries={[{ pathname: '/page', state: { notice: SAVED } }]}>
      <Routes>
        <Route path="/page" element={<Page />} />
        <Route path="/away" element={<p>Somewhere else</p>} />
      </Routes>
      <Where />
      <Moves />
    </TestRouter>,
  )
  expect(notice()).toBe(SAVED)

  // The page is gone, and its notice with it. Back leads to the same entry, which no longer has it.
  await user.click(screen.getByRole('button', { name: 'Away' }))
  expect(screen.queryByTestId('notice')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(where()).toBe('/page')
  expect(notice()).toBe('none')
})

test('keeps the notice on the page until the page clears it', async () => {
  const user = userEvent.setup()
  renderAt({ pathname: '/page', state: { notice: SAVED } })
  expect(notice()).toBe(SAVED)

  await user.click(screen.getByRole('button', { name: 'Clear' }))

  expect(notice()).toBe('none')
})

// React runs every effect twice when it develops, in StrictMode: the notice must still show, and the
// entry must still be left without it.
test('hands out the notice under StrictMode too', () => {
  render(
    <StrictMode>
      <TestRouter initialEntries={[{ pathname: '/page', state: { notice: SAVED } }]}>
        <Page />
        <Where />
      </TestRouter>
    </StrictMode>,
  )

  expect(notice()).toBe(SAVED)
  expect(carried()).toBe('null')
})
