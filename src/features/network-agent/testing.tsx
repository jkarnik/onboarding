// Helpers that the Network Agent's test files share. Only tests import this file.
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { expect } from 'vitest'
import type { Note } from '../../components/notes/types'
import { TestRouter } from '../../test/router'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent } from './data/networkAgentStore'

// A reload: what the store saved is read again, as the store does when the page opens. Resetting first
// drops the copy the store keeps in memory, so the next read is a real load of the saved string.
export function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

// The pin a `Noted` puts on a block, found by its number (null when there is none).
export const pin = (n: number) => screen.queryByRole('img', { name: `Note ${n}` })
// The box a `Noted` puts round a block: the pin is in a corner span, inside the box.
export const boxOfPin = (n: number) => pin(n)!.parentElement!.parentElement!

// What a card of the notes layer says: "N · Title", then each part as "Label: text", with nothing
// between them, which is what its text content comes to.
const cardText = (note: Note, n: number) =>
  `${n} · ${note.title}${note.parts.map((part) => `${part.label}: ${part.text}`).join('')}`

// The numbers of the pins that carry this very note, wording and all: the cards are notes named "Note
// N: Title", and only a card that says what the note says counts, so a note of the same title (the
// simple setup's wording of a default, or another element's "Ping only") is never taken for it.
export function numbersOf(note: Note): number[] {
  return screen.queryAllByRole('note', { name: /^Note \d+: / }).flatMap((card) => {
    const n = Number(/^Note (\d+): /.exec(card.getAttribute('aria-label') ?? '')?.[1])
    return card.textContent === cardText(note, n) ? [n] : []
  })
}

// The note is pinned on the page: a card for it in the rail, and the pin of each such card on an
// element (`pin`, an image named "Note N"). A note that is on the page twice has two cards.
export function expectPinned(note: Note) {
  const numbers = numbersOf(note)
  expect(numbers, `a card for "${note.title}"`).not.toHaveLength(0)
  for (const n of numbers) {
    expect(pin(n), `the pin of "${note.title}"`).toBeInTheDocument()
  }
}

// A page of a feature as the app mounts it: the feature's own routes, so each page is inside the notes
// layout it brings, in the shared test router, opened at `path`.
export function renderRoutesAt(routes: ReadonlyArray<{ path: string; element: ReactNode }>, path: string) {
  return render(
    <TestRouter initialEntries={[path]}>
      <Routes>
        {routes.map((r) => <Route key={r.path} path={r.path} element={r.element} />)}
      </Routes>
    </TestRouter>,
  )
}

// A state is built once and shared: a test that only reads it can call this for every case, and the
// store takes it by value.
export function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined
  return () => {
    if (made === undefined) made = { value: make() }
    return made.value
  }
}

// userEvent.setup() puts a clipboard stub on navigator, and the tests that refuse the copy swap in their
// own with `setClipboard`. A test file that does so runs `afterEach(restoreClipboard)`, which puts
// navigator back the way it started: jsdom has no clipboard.
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

export function setClipboard(clipboard: unknown) {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true })
}

export function restoreClipboard() {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard)
  else Reflect.deleteProperty(navigator, 'clipboard')
}
