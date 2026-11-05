import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Noted } from './Noted'
import { NotesLayout } from './NotesLayout'
import { NotesSwitch } from './NotesSwitch'
import { setNotesOn } from './notesStore'
import type { Note } from './types'

beforeEach(() => localStorage.clear())

// Two notes of different kinds, told apart by their titles.
const FIRST: Note = {
  id: 'first',
  title: 'First',
  kind: 'behaviour',
  parts: [{ label: 'What happens', text: 'The first block does one thing.' }],
}
const SECOND: Note = {
  id: 'second',
  title: 'Second',
  kind: 'engineering',
  parts: [{ label: 'Backend', text: 'The second block does another.' }],
}

// A page with two noted blocks, in this order. A block that `first` or `second` leaves out is not
// rendered at all, as a screen leaves out a panel that isn't open. The other block stays mounted
// when its neighbour comes and goes, because the `false` keeps the neighbour's place.
function Page({ first = true, second = true }: { first?: boolean; second?: boolean }) {
  return (
    <NotesLayout>
      {first && <Noted note={FIRST}><p>First block</p></Noted>}
      {second && <Noted note={SECOND}><p>Second block</p></Noted>}
    </NotesLayout>
  )
}

// The box a `Noted` puts around its content: the parent of the content's top element.
function boxOf(text: string): HTMLElement {
  return screen.getByText(text).parentElement!
}

test('numbers the pins in page order and shows each note', () => {
  render(<Page />)

  // Each block's pin and card are in its own box: 1 for the block above, 2 for the one below.
  const first = within(boxOf('First block'))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(first.getByRole('complementary', { name: 'Note 1: First' })).toBeInTheDocument()
  const second = within(boxOf('Second block'))
  expect(second.getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(second.getByRole('complementary', { name: 'Note 2: Second' })).toBeInTheDocument()
})

test('a hidden element gives its number to the next', () => {
  const { rerender } = render(<Page />)
  expect(screen.getByRole('complementary', { name: 'Note 2: Second' })).toBeInTheDocument()

  // Without the first block the second is the first note on the page, and number 2 is not used.
  rerender(<Page first={false} />)
  expect(screen.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: 'Note 1: Second' })).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: 'Note 2' })).not.toBeInTheDocument()
  expect(screen.queryByRole('complementary', { name: /^Note 2/ })).not.toBeInTheDocument()
})

test('a block that shows up above the others takes number 1', () => {
  // Only the second block to begin with, so it is Note 1.
  const { rerender } = render(<Page first={false} />)
  expect(screen.getByRole('complementary', { name: 'Note 1: Second' })).toBeInTheDocument()

  // The first block joins after the second, but it sits above it, so the page's order decides.
  rerender(<Page />)
  expect(screen.getByRole('complementary', { name: 'Note 1: First' })).toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: 'Note 2: Second' })).toBeInTheDocument()
})

test('notes off shows the content alone', () => {
  setNotesOn(false)
  const { container } = render(<Page />)

  expect(screen.getByText('First block')).toBeInTheDocument()
  expect(screen.getByText('Second block')).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  // Nothing named is left in the page, and the box round each block takes no room. jsdom does no
  // layout, so that is read from the box's style: `contents` leaves the block as if it stood alone.
  expect(container.querySelector('[aria-label]')).toBeNull()
  expect(boxOf('First block')).toHaveStyle({ display: 'contents' })
})

test('outside a layout the note shows under its element', () => {
  render(<Noted note={FIRST}><p>Alone</p></Noted>)

  // With no layout to count it, a note is number 1. Its card follows the content in the page.
  expect(screen.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  const card = screen.getByRole('complementary', { name: 'Note 1: First' })
  const follows = screen.getByText('Alone').compareDocumentPosition(card)
  expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('the switch hides and shows the notes in place', async () => {
  const user = userEvent.setup()
  render(<><NotesSwitch /><Page /></>)
  const first = within(boxOf('First block'))
  expect(screen.getAllByRole('complementary')).toHaveLength(2)

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))
  expect(screen.queryAllByRole('complementary')).toHaveLength(0)
  expect(screen.queryAllByRole('img')).toHaveLength(0)
  expect(screen.getByText('First block')).toBeInTheDocument()

  // Back on, each note is again in its own block's box, with the number it had.
  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(first.getByRole('complementary', { name: 'Note 1: First' })).toBeInTheDocument()
  expect(within(boxOf('Second block')).getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
})

test('turning the notes off and on leaves the content as it was', async () => {
  const user = userEvent.setup()
  render(
    <>
      <NotesSwitch />
      <NotesLayout>
        <Noted note={FIRST}><input aria-label="Name" /></Noted>
      </NotesLayout>
    </>,
  )
  const input = screen.getByRole('textbox', { name: 'Name' })
  await user.type(input, 'abc')

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))
  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))

  // The same field, still holding what was typed, not a new one: notes never change how a screen
  // behaves.
  expect(screen.getByRole('textbox', { name: 'Name' })).toBe(input)
  expect(input).toHaveValue('abc')
})

test('a block has its pin at the top right corner of its box', () => {
  render(<Noted note={FIRST}><p>Block</p></Noted>)

  expect(boxOf('Block')).toHaveStyle({ position: 'relative' })
  const corner = screen.getByRole('img', { name: 'Note 1' }).parentElement
  expect(corner).toHaveStyle({ position: 'absolute', top: '-8px', right: '-8px' })
})

test('an inline element has its pin just after it, with its card under the row', () => {
  render(<Noted inline note={FIRST}><button type="button">Copy</button></Noted>)

  const copy = screen.getByRole('button', { name: 'Copy' })
  const row = copy.parentElement!
  const pin = screen.getByRole('img', { name: 'Note 1' })
  expect(copy.nextElementSibling).toBe(pin)
  const card = within(row).getByRole('complementary', { name: 'Note 1: First' })
  expect(pin.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // jsdom does no layout, so "under the row" is read from the styles that do it: the row wraps and
  // the card takes a whole line of it.
  expect(row).toHaveStyle({ display: 'inline-flex', flexWrap: 'wrap' })
  expect(card.parentElement).toHaveStyle({ flexBasis: '100%' })
})
