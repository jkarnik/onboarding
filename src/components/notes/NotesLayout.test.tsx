import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Noted } from './Noted'
import { NotesLayout } from './NotesLayout'
import { NotesSwitch } from './NotesSwitch'
import { setNotesOn } from './notesStore'
import type { Note } from './types'

beforeEach(() => localStorage.clear())
// A test that gives the layout a width, or a ResizeObserver, replaces something of jsdom's. Put it
// back, so that the next test finds jsdom as it is.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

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

// The names of the cards in the rail, top to bottom.
function cardNames(rail: HTMLElement): Array<string | null> {
  return within(rail).getAllByRole('complementary').map((card) => card.getAttribute('aria-label'))
}

// What `getBoundingClientRect` says of an element that is `width` px wide. jsdom does no layout, so
// without this every element is 0 wide, and a layout that can't measure itself counts as wide.
function widthOf(width: number): DOMRect {
  return {
    width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0, toJSON: () => ({}),
  }
}

// The ResizeObserver that jsdom lacks. It keeps its callback so that a test can say "the layout was
// just resized", and it notes whether it has been let go.
class FakeResizeObserver {
  static made: FakeResizeObserver[] = []
  watching: Element[] = []
  disconnected = false
  constructor(private readonly callback: () => void) { FakeResizeObserver.made.push(this) }
  observe(el: Element) { this.watching.push(el) }
  unobserve() {}
  disconnect() { this.disconnected = true }
  resized() { act(() => this.callback()) }
}

test('numbers the pins in page order and shows each note', () => {
  render(<Page />)

  // Each block has its own pin: 1 for the block above, 2 for the one below. The notes are numbered
  // the same. With no width to measure (jsdom) the layout counts as wide, so they are in the rail;
  // the narrow test below has them in the blocks' boxes.
  expect(within(boxOf('First block')).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(within(boxOf('Second block')).getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: 'Note 1: First' })).toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: 'Note 2: Second' })).toBeInTheDocument()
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
  // The rail, and the two cards in it.
  expect(screen.getAllByRole('complementary')).toHaveLength(3)

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))
  expect(screen.queryAllByRole('complementary')).toHaveLength(0)
  expect(screen.queryAllByRole('img')).toHaveLength(0)
  expect(screen.getByText('First block')).toBeInTheDocument()

  // Back on, each pin is again on its own block with the number it had, and the rail lists the
  // notes again.
  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(within(boxOf('Second block')).getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  const rail = screen.getByRole('complementary', { name: 'Notes' })
  expect(cardNames(rail)).toEqual(['Note 1: First', 'Note 2: Second'])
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

test('wide layout lists the notes in the rail in number order', () => {
  render(<Page />)

  // jsdom does no layout, so the layout reads a width of 0, and a width of 0 counts as wide.
  const rail = screen.getByRole('complementary', { name: 'Notes' })
  expect(cardNames(rail)).toEqual(['Note 1: First', 'Note 2: Second'])
  // Each block keeps its pin and has no card after it, so the rail's two are the only cards.
  const first = within(boxOf('First block'))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(first.queryByRole('complementary')).not.toBeInTheDocument()
  const second = within(boxOf('Second block'))
  expect(second.getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(second.queryByRole('complementary')).not.toBeInTheDocument()
  expect(screen.getAllByRole('complementary')).toHaveLength(3)
})

test('the rail sits beside the content, which has the larger share', () => {
  render(<Page />)

  const rail = screen.getByRole('complementary', { name: 'Notes' })
  const column = boxOf('First block').parentElement!
  // jsdom does no layout, so the shares are read from the styles that make them: a row with 20px
  // between its two columns; the content takes 3 parts to the rail's 2 and may shrink to nothing,
  // while the rail keeps 240px; the rail's cards are stacked, 12px apart.
  expect(column.parentElement).toHaveStyle({ display: 'flex', gap: '20px' })
  expect(column.nextElementSibling).toBe(rail)
  expect(column).toHaveStyle({ flexGrow: '3', minWidth: '0' })
  expect(rail).toHaveStyle({ flexGrow: '2', minWidth: '240px' })
  expect(rail).toHaveStyle({ display: 'flex', flexDirection: 'column', gap: '12px' })
})

test('the rail follows the page order, not the order the blocks arrived in', () => {
  // The second block is on the page first, and the first joins above it afterwards.
  const { rerender } = render(<Page first={false} />)
  rerender(<Page />)

  const rail = screen.getByRole('complementary', { name: 'Notes' })
  expect(cardNames(rail)).toEqual(['Note 1: First', 'Note 2: Second'])
})

test('a note leaves the rail with its element, and the rest are numbered again', () => {
  const { rerender } = render(<Page />)
  rerender(<Page first={false} />)

  const rail = screen.getByRole('complementary', { name: 'Notes' })
  expect(cardNames(rail)).toEqual(['Note 1: Second'])
})

test('a narrow layout shows each note under its element', () => {
  // A layout 800 px wide is narrower than the 900 px that the rail needs.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(widthOf(800))
  render(<Page />)

  expect(screen.queryByRole('complementary', { name: 'Notes' })).not.toBeInTheDocument()
  // Each block's pin and card are in its own box, the card after the content.
  const first = within(boxOf('First block'))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(first.getByRole('complementary', { name: 'Note 1: First' })).toBeInTheDocument()
  const second = within(boxOf('Second block'))
  expect(second.getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(second.getByRole('complementary', { name: 'Note 2: Second' })).toBeInTheDocument()
  expect(screen.getAllByRole('complementary')).toHaveLength(2)
  // The content is alone in the layout's row, so it has the whole width.
  expect(boxOf('First block').parentElement!.parentElement!.children).toHaveLength(1)
})

test('a layout needs 900 px for the rail', () => {
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  measure.mockReturnValue(widthOf(899))
  const { unmount } = render(<Page />)
  expect(screen.queryByRole('complementary', { name: 'Notes' })).not.toBeInTheDocument()
  unmount()

  measure.mockReturnValue(widthOf(900))
  render(<Page />)
  expect(screen.getByRole('complementary', { name: 'Notes' })).toBeInTheDocument()
})

test('notes off leaves no rail', () => {
  setNotesOn(false)
  render(<Page />)

  // The layout is wide, as jsdom has no width to measure, and the rail is still not there.
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  // The content is alone in the layout's row and grows to fill it, so no room is kept for the rail.
  const column = boxOf('First block').parentElement!
  expect(column.parentElement!.children).toHaveLength(1)
  expect(column).toHaveStyle({ flexGrow: '3' })
})

test('a resize takes the rail away and brings it back', () => {
  FakeResizeObserver.made = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  measure.mockReturnValue(widthOf(1200))
  const { unmount } = render(<Page />)
  expect(screen.getByRole('complementary', { name: 'Notes' })).toBeInTheDocument()

  // One observer, and it watches the element that holds the whole page.
  expect(FakeResizeObserver.made).toHaveLength(1)
  const [watcher] = FakeResizeObserver.made
  expect(watcher.watching).toHaveLength(1)
  expect(watcher.watching[0]).toContainElement(screen.getByRole('complementary', { name: 'Notes' }))
  expect(watcher.watching[0]).toContainElement(screen.getByText('First block'))

  // Narrower than 900 px: the rail goes and each card comes under its element.
  measure.mockReturnValue(widthOf(800))
  watcher.resized()
  expect(screen.queryByRole('complementary', { name: 'Notes' })).not.toBeInTheDocument()
  const first = within(boxOf('First block'))
  expect(first.getByRole('complementary', { name: 'Note 1: First' })).toBeInTheDocument()

  // Wide again: the cards are back in the rail and none is left under an element.
  measure.mockReturnValue(widthOf(1200))
  watcher.resized()
  const rail = screen.getByRole('complementary', { name: 'Notes' })
  expect(cardNames(rail)).toEqual(['Note 1: First', 'Note 2: Second'])
  expect(first.queryByRole('complementary')).not.toBeInTheDocument()

  // The observer lasts as long as the layout does.
  expect(watcher.disconnected).toBe(false)
  unmount()
  expect(watcher.disconnected).toBe(true)
})
