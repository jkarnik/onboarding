import { expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { NoteCard, NotePinBadge } from './NoteCard'
import type { Note } from './types'

// A behaviour note with the two parts that most notes have.
const COPY: Note = {
  id: 'copy',
  title: 'Copy',
  kind: 'behaviour',
  parts: [
    { label: 'What happens', text: 'The connection panel appears only after Copy is pressed.' },
    { label: 'Backend', text: 'The command carries a one-time join token.' },
  ],
}

// An engineering note: a larger backend piece, which may add parts of its own.
const JOINING: Note = {
  id: 'joining',
  title: 'Joining an account',
  kind: 'engineering',
  parts: [
    { label: 'Backend', text: 'The first heartbeat marks the install connected.' },
    { label: 'Must get right', text: 'A token joins one machine and then expires.' },
  ],
}

test('shows the number, title and every part in order', () => {
  render(<NoteCard note={COPY} number={2} />)

  const card = screen.getByRole('note', { name: 'Note 2: Copy' })
  // The title carries the number. Each label is a piece of its own, with its colon.
  expect(within(card).getByText('2 · Copy')).toBeInTheDocument()
  expect(within(card).getByText('What happens:')).toBeInTheDocument()
  expect(within(card).getByText('Backend:')).toBeInTheDocument()

  // One line each, in the order the note lists them: the label, a colon, a space, then its text.
  expect(Array.from(card.children, (line) => line.textContent)).toEqual([
    '2 · Copy',
    'What happens: The connection panel appears only after Copy is pressed.',
    'Backend: The command carries a one-time join token.',
  ])
})

test('a card is a note and not a landmark, even inside a named region', () => {
  render(
    <section aria-label="Setup">
      <NoteCard note={COPY} number={1} />
    </section>,
  )

  // A card sits under its element, which is often inside a region the page has named. As a landmark
  // it would be one inside another, listed with the landmarks of the page itself.
  const region = screen.getByRole('region', { name: 'Setup' })
  expect(within(region).getByRole('note', { name: 'Note 1: Copy' })).toBeInTheDocument()
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
})

test('behaviour and engineering notes look different', () => {
  render(
    <>
      <NoteCard note={COPY} number={1} />
      <NoteCard note={JOINING} number={2} />
    </>,
  )

  // Amber for a note about one element, blue for a note about the backend: the left edge and the tint.
  // jsdom computes no border-left from a value with a var() in it, so the edge is read off the card's
  // own style.
  const behaviour = screen.getByRole('note', { name: 'Note 1: Copy' })
  expect(behaviour.style.borderLeft).toBe('4px solid var(--amber)')
  expect(behaviour).toHaveStyle({ background: 'rgba(217, 119, 6, 0.12)' })

  const engineering = screen.getByRole('note', { name: 'Note 2: Joining an account' })
  expect(engineering.style.borderLeft).toBe('4px solid var(--blue)')
  expect(engineering).toHaveStyle({ background: 'rgba(59, 130, 246, 0.12)' })
})

test('the badge shows its number', () => {
  render(<NotePinBadge number={3} kind="behaviour" />)

  // The label is what a screen reader says in place of the digit.
  const pin = screen.getByRole('img', { name: 'Note 3' })
  expect(pin.textContent).toBe('3')
})

test('the badge is a 20px circle with a 12px bold number, in the colours of its kind', () => {
  render(
    <>
      <NotePinBadge number={1} kind="behaviour" />
      <NotePinBadge number={2} kind="engineering" />
    </>,
  )

  const circle = { width: '20px', height: '20px', borderRadius: '50%', fontSize: '12px', fontWeight: '700' }
  // Dark words on both pins: white is under the 4.5:1 that text needs on either colour.
  expect(screen.getByRole('img', { name: 'Note 1' })).toHaveStyle({ ...circle, background: 'var(--amber)', color: 'var(--bg)' })
  expect(screen.getByRole('img', { name: 'Note 2' })).toHaveStyle({ ...circle, background: 'var(--blue)', color: 'var(--bg)' })
})

test('sets the card in a padded 13px box with a bold title and bold labels', () => {
  render(<NoteCard note={COPY} number={2} />)

  const card = screen.getByRole('note')
  expect(card).toHaveStyle({ padding: '10px 12px', fontSize: '13px', lineHeight: '1.45', borderRadius: '4px' })
  expect(within(card).getByText('2 · Copy')).toHaveStyle({ fontWeight: '700' })
  expect(within(card).getByText('What happens:')).toHaveStyle({ fontWeight: '700' })
})

// A note whose last part is a question for engineering, as a note of either kind.
function asking(label: string, kind: Note['kind']): Note {
  return {
    id: 'asking',
    title: 'Token life',
    kind,
    parts: [
      { label: 'What happens', text: 'A token joins one machine.' },
      { label, text: 'How long does a token stay valid?' },
    ],
  }
}

test.each(['Open question', 'Open questions'])('the %s label is amber on a behaviour note', (label) => {
  render(<NoteCard note={asking(label, 'behaviour')} number={1} />)

  expect(screen.getByText(`${label}:`)).toHaveStyle({ color: 'var(--amber)' })
  // Only that label stands out: the other label and the question itself keep the card's colour.
  expect(screen.getByText('What happens:')).not.toHaveStyle({ color: 'var(--amber)' })
  expect(screen.getByText('How long does a token stay valid?')).not.toHaveStyle({ color: 'var(--amber)' })
})

test('an Open question label is not amber on an engineering note', () => {
  render(<NoteCard note={asking('Open question', 'engineering')} number={1} />)

  expect(screen.getByText('Open question:')).not.toHaveStyle({ color: 'var(--amber)' })
})
