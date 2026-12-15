import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Noted } from './Noted'
import { NotesLayout } from './NotesLayout'
import { NotesSwitch } from './NotesSwitch'
import { setNotesOn } from './notesStore'
import { widthOf } from './testing'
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

// The rail, found by its role and name. It is a group called "Notes" and not a landmark: a
// landmark would be listed among the regions of the page, and a plain box could not carry a name.
function getRail(): HTMLElement {
  return screen.getByRole('group', { name: 'Notes' })
}

// The rail if there is one, and null if not.
function queryRail(): HTMLElement | null {
  return screen.queryByRole('group', { name: 'Notes' })
}

// The names of the cards in the rail, top to bottom.
function cardNames(rail: HTMLElement): Array<string | null> {
  return within(rail).getAllByRole('note').map((card) => card.getAttribute('aria-label'))
}

// The box that holds a card in the rail. It is what is measured and what is moved, and the card is
// inside it.
function slotOf(card: string): HTMLElement {
  return screen.getByRole('note', { name: card }).parentElement!
}

// The ResizeObserver that jsdom lacks. It keeps its callback so that a test can say "this was just
// resized", and it notes whether it has been let go. Like a browser's, it only hears of what it
// watches: `resized(el)` does nothing for an element that it does not watch, and `resized()` says
// that everything it watches was resized.
class FakeResizeObserver {
  static made: FakeResizeObserver[] = []
  watching: Element[] = []
  disconnected = false
  constructor(private readonly callback: () => void) { FakeResizeObserver.made.push(this) }
  observe(el: Element) { this.watching.push(el) }
  unobserve() {}
  disconnect() { this.disconnected = true }
  resized(el?: Element) {
    if (el && !this.watching.includes(el)) return
    act(() => this.callback())
  }
}

// The observer that is still watching `el`: one that has not been let go. There is exactly one.
function watcherOf(el: Element): FakeResizeObserver {
  const found = FakeResizeObserver.made.filter((w) => !w.disconnected && w.watching.includes(el))
  expect(found).toHaveLength(1)
  return found[0]
}

// What `getBoundingClientRect` says of an element that starts `top` px down the page and is
// `height` px tall. With no `height` the rect has none, like that of something not measured.
function rectAt(top: number, height?: number): DOMRect {
  const rect = {
    width: 0, x: 0, y: top, top, left: 0, right: 0, bottom: top + (height ?? 0), toJSON: () => ({}),
  }
  return (height === undefined ? rect : { ...rect, height }) as DOMRect
}

// Where the parts of the page are, since jsdom lays nothing out. `tops` are the tops of the two
// noted blocks and `heights` the heights of their two cards, in number order (a height of
// `undefined` is a card that was not measured); `column` is the top of the content column, and
// every other element measures 0. A part is known by what it holds, as the page is built: a block's
// box holds its content (a <p>), a card's slot holds the card (`role="note"`) and the column holds
// the boxes.
interface Layout {
  column?: number
  tops: number[]
  heights: Array<number | undefined>
}

// Lays the page out like that, and gives back the way to move its parts, for a test that changes
// the layout.
function layOut(start: Layout): (next: Layout) => void {
  let now = start
  const nth = (el: Element) => Array.from(el.parentElement?.children ?? []).indexOf(el)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const inside = this.firstElementChild
    if (inside?.tagName === 'P') return rectAt(now.tops[nth(this)])
    if (inside?.getAttribute('role') === 'note') return rectAt(0, now.heights[nth(this)])
    if (inside?.firstElementChild?.tagName === 'P') return rectAt(now.column ?? 0)
    return rectAt(0)
  })
  return (next) => { now = next }
}

test('numbers the pins in page order and shows each note', () => {
  render(<Page />)

  // Each block has its own pin: 1 for the block above, 2 for the one below. The notes are numbered
  // the same. With no width to measure (jsdom) the layout counts as wide, so they are in the rail;
  // the narrow test below has them in the blocks' boxes.
  expect(within(boxOf('First block')).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(within(boxOf('Second block')).getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(screen.getByRole('note', { name: 'Note 1: First' })).toBeInTheDocument()
  expect(screen.getByRole('note', { name: 'Note 2: Second' })).toBeInTheDocument()
})

test('a hidden element gives its number to the next', () => {
  const { rerender } = render(<Page />)
  expect(screen.getByRole('note', { name: 'Note 2: Second' })).toBeInTheDocument()

  // Without the first block the second is the first note on the page, and number 2 is not used.
  rerender(<Page first={false} />)
  expect(screen.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(screen.getByRole('note', { name: 'Note 1: Second' })).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: 'Note 2' })).not.toBeInTheDocument()
  expect(screen.queryByRole('note', { name: /^Note 2/ })).not.toBeInTheDocument()
})

test('a block that shows up above the others takes number 1', () => {
  // Only the second block to begin with, so it is Note 1.
  const { rerender } = render(<Page first={false} />)
  expect(screen.getByRole('note', { name: 'Note 1: Second' })).toBeInTheDocument()

  // The first block joins after the second, but it sits above it, so the page's order decides.
  rerender(<Page />)
  expect(screen.getByRole('note', { name: 'Note 1: First' })).toBeInTheDocument()
  expect(screen.getByRole('note', { name: 'Note 2: Second' })).toBeInTheDocument()
})

test('notes off shows the content alone', () => {
  setNotesOn(false)
  const { container } = render(<Page />)

  expect(screen.getByText('First block')).toBeInTheDocument()
  expect(screen.getByText('Second block')).toBeInTheDocument()
  expect(screen.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  // Nothing named is left in the page, and the box round each block takes no room. jsdom does no
  // layout, so that is read from the box's style: `contents` leaves the block as if it stood alone.
  expect(container.querySelector('[aria-label]')).toBeNull()
  expect(boxOf('First block')).toHaveStyle({ display: 'contents' })
})

test('outside a layout the note shows under its element', () => {
  render(<Noted note={FIRST}><p>Alone</p></Noted>)

  // With no layout to count it, a note is number 1. Its card follows the content in the page.
  expect(screen.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  const card = screen.getByRole('note', { name: 'Note 1: First' })
  const follows = screen.getByText('Alone').compareDocumentPosition(card)
  expect(follows & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('the switch hides and shows the notes in place', async () => {
  const user = userEvent.setup()
  render(<><NotesSwitch /><Page /></>)
  const first = within(boxOf('First block'))
  // The two cards, in the rail.
  expect(screen.getAllByRole('note')).toHaveLength(2)

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))
  expect(screen.queryAllByRole('note')).toHaveLength(0)
  expect(queryRail()).not.toBeInTheDocument()
  expect(screen.queryAllByRole('img')).toHaveLength(0)
  expect(screen.getByText('First block')).toBeInTheDocument()

  // Back on, each pin is again on its own block with the number it had, and the rail lists the
  // notes again.
  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(within(boxOf('Second block')).getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])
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

test("a block noted inside another stacked has its pin in the column of the other's, 4px under it", () => {
  render(
    <NotesLayout>
      <Noted note={FIRST}>
        <Noted stacked note={SECOND}><p>Both</p></Noted>
      </Noted>
    </NotesLayout>,
  )

  // Both pins are in the one box at the corner, a column with 4px between them, the outer's first.
  const outer = screen.getByRole('img', { name: 'Note 1' })
  const inner = screen.getByRole('img', { name: 'Note 2' })
  const column = outer.parentElement as HTMLElement
  expect(inner.parentElement).toBe(column)
  expect(column).toHaveStyle({
    position: 'absolute', top: '-8px', right: '-8px', display: 'flex', flexDirection: 'column', gap: '4px',
  })
  expect(Array.from(column.children)).toEqual([outer, inner])
  // The pin is not in the stacked note's box, though the note is: the box of the outer holds the column.
  expect(boxOf('Both')).not.toContainElement(inner)
  expect(boxOf('Both').parentElement).toContainElement(inner)
  // The stacked note's box is tall enough for the two pins and a gap, so what comes next is clear of them.
  expect(boxOf('Both')).toHaveStyle({ minHeight: '40px' })
})

test('a note that is not stacked has its pin at the corner of its own box, and no minimum height', () => {
  render(
    <NotesLayout>
      <Noted note={FIRST}>
        <Noted note={SECOND}><p>Both</p></Noted>
      </Noted>
    </NotesLayout>,
  )

  const inner = screen.getByRole('img', { name: 'Note 2' })
  expect(inner.parentElement).not.toBe(screen.getByRole('img', { name: 'Note 1' }).parentElement)
  expect(boxOf('Both')).toContainElement(inner)
  expect(boxOf('Both')).not.toHaveStyle({ minHeight: '40px' })
})

test('a stacked note with no block note round it has its pin at its own corner', () => {
  render(<NotesLayout><Noted stacked note={FIRST}><p>Alone</p></Noted></NotesLayout>)

  const pin = screen.getByRole('img', { name: 'Note 1' })
  expect(boxOf('Alone')).toContainElement(pin)
  expect(pin.parentElement).toHaveStyle({ position: 'absolute', top: '-8px', right: '-8px' })
  expect(boxOf('Alone')).not.toHaveStyle({ minHeight: '40px' })
})

test('an inline element has its pin just after it, with its card under the row', () => {
  render(<Noted inline note={FIRST}><button type="button">Copy</button></Noted>)

  const copy = screen.getByRole('button', { name: 'Copy' })
  const row = copy.parentElement!
  const pin = screen.getByRole('img', { name: 'Note 1' })
  expect(copy.nextElementSibling).toBe(pin)
  const card = within(row).getByRole('note', { name: 'Note 1: First' })
  expect(pin.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // jsdom does no layout, so "under the row" is read from the styles that do it: the row wraps and
  // the card takes a whole line of it.
  expect(row).toHaveStyle({ display: 'inline-flex', flexWrap: 'wrap' })
  expect(card.parentElement).toHaveStyle({ flexBasis: '100%' })
})

// What a click at one place on the page reaches, given the elements that lie there, top one first.
// A browser skips an element that has `pointer-events: none` and gives the click to the next one
// under it. jsdom does no hit-testing, so the test says which elements overlap, and this picks.
function reachedBy(...layers: HTMLElement[]): HTMLElement {
  const reached = layers.find((layer) => getComputedStyle(layer).pointerEvents !== 'none')
  if (!reached) throw new Error('every layer lets the click through, so it reaches the page behind')
  return reached
}

test('a click on the corner pin reaches the control under it', async () => {
  const user = userEvent.setup()
  const onClick = vi.fn()
  render(<Noted note={FIRST}><button type="button" onClick={onClick}>Close</button></Noted>)

  // The pin lies over the box's top right corner, and so over a control that sits there. The click
  // is at the pin's place: the pin is on top, then the box that holds it, then the control.
  const pin = screen.getByRole('img', { name: 'Note 1' })
  const control = screen.getByRole('button', { name: 'Close' })
  await user.click(reachedBy(pin, pin.parentElement!, control))

  expect(onClick).toHaveBeenCalledTimes(1)
})

test('a click on the inline pin goes through it to the row under it', () => {
  render(<Noted inline note={FIRST}><button type="button">Copy</button></Noted>)

  // The pin stands in the row, just after the control, so what lies under it is the row's box.
  const pin = screen.getByRole('img', { name: 'Note 1' })
  const row = pin.parentElement!
  expect(reachedBy(pin, row)).toBe(row)
})

test('wide layout lists the notes in the rail in number order', () => {
  render(<Page />)

  // jsdom does no layout, so the layout reads a width of 0, and a width of 0 counts as wide.
  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])
  // Each block keeps its pin and has no card after it, so the rail's two are the only cards.
  const first = within(boxOf('First block'))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(first.queryByRole('note')).not.toBeInTheDocument()
  const second = within(boxOf('Second block'))
  expect(second.getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(second.queryByRole('note')).not.toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(2)
  // Nothing on the page is a landmark: the rail is a group and each card is a note.
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
})

test('the rail shows even when no block on the page has a note', () => {
  render(<NotesLayout><p>Plain</p></NotesLayout>)

  // The content keeps the share it has beside a rail, so it does not jump when the first noted
  // block comes. The rail is there and holds no card.
  expect(getRail()).toBeEmptyDOMElement()
  expect(screen.getByText('Plain').parentElement!.nextElementSibling).toBe(getRail())
})

// The rail keeps room under it for the Demo controls button, which the page's end needs. A layout that
// wraps only the top of a page (the Flow page's title row) is not where the page ends, so it can turn
// the room off and leave no gap above what comes after it.
test('the rail keeps 40px under it for the Demo button, unless its layout is not where the page ends', () => {
  const { unmount } = render(<Page />)
  expect(getRail()).toHaveStyle({ marginBottom: '40px' })
  unmount()

  render(
    <NotesLayout endsPage={false}>
      <Noted note={FIRST}><p>First block</p></Noted>
    </NotesLayout>,
  )
  expect(getRail()).toHaveStyle({ marginBottom: '0px' })
})

test('the rail sits beside the content, which has the larger share', () => {
  render(<Page />)

  const rail = getRail()
  const column = boxOf('First block').parentElement!
  // jsdom does no layout, so the shares are read from the styles that make them: a row with 20px
  // between its two columns; the content takes 3 parts to the rail's 2 (grow 3 and 2, both able to
  // shrink, both from a basis of 0) and may shrink to nothing, while the rail keeps 240px.
  expect(column.parentElement).toHaveStyle({ display: 'flex', gap: '20px' })
  expect(column.nextElementSibling).toBe(rail)
  expect(column).toHaveStyle({ flexGrow: '3', flexShrink: '1', flexBasis: '0px', minWidth: '0' })
  expect(rail).toHaveStyle({ flexGrow: '2', flexShrink: '1', flexBasis: '0px', minWidth: '240px' })
  // The content is as tall as what is in it and no taller, not stretched to the row. The rail can
  // reach lower than the content (a long note on the last block) and make the row taller, and a
  // stretched column would then be as tall as the rail: content above a noted element growing or
  // shrinking would change no size that is watched. jsdom does no stretching, so it is the style.
  expect(column).toHaveStyle({ alignSelf: 'flex-start' })
  // The cards are put at their tops in it, so it is the box they are placed against. It is a group
  // with the name "Notes": a name needs a role to carry it, and a group is not a landmark.
  expect(rail).toHaveStyle({ position: 'relative' })
  expect(rail).toHaveAttribute('role', 'group')
  expect(rail).toHaveAttribute('aria-label', 'Notes')
})

test('the rail follows the page order, not the order the blocks arrived in', () => {
  // The second block is on the page first, and the first joins above it afterwards.
  const { rerender } = render(<Page first={false} />)
  rerender(<Page />)

  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])
})

test('a note leaves the rail with its element, and the rest are numbered again', () => {
  const { rerender } = render(<Page />)
  rerender(<Page first={false} />)

  expect(cardNames(getRail())).toEqual(['Note 1: Second'])
})

test('a narrow layout shows each note under its element', () => {
  // A layout 800 px wide is narrower than the 900 px that the rail needs.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(widthOf(800))
  render(<Page />)

  expect(queryRail()).not.toBeInTheDocument()
  // Each block's pin and card are in its own box, the card after the content.
  const first = within(boxOf('First block'))
  expect(first.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(first.getByRole('note', { name: 'Note 1: First' })).toBeInTheDocument()
  const second = within(boxOf('Second block'))
  expect(second.getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(second.getByRole('note', { name: 'Note 2: Second' })).toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(2)
  // The content is alone in the layout's row, so it has the whole width.
  expect(boxOf('First block').parentElement!.parentElement!.children).toHaveLength(1)
})

test('a layout needs 900 px for the rail', () => {
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  measure.mockReturnValue(widthOf(899))
  const { unmount } = render(<Page />)
  expect(queryRail()).not.toBeInTheDocument()
  unmount()

  measure.mockReturnValue(widthOf(900))
  render(<Page />)
  expect(getRail()).toBeInTheDocument()
})

test('notes off leaves no rail', () => {
  setNotesOn(false)
  render(<Page />)

  // The layout is wide, as jsdom has no width to measure, and the rail is still not there, nor any
  // card.
  expect(queryRail()).not.toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
  // The content is alone in the layout's row and grows to fill it, so no room is kept for the rail.
  const column = boxOf('First block').parentElement!
  expect(column.parentElement!.children).toHaveLength(1)
  expect(column).toHaveStyle({ flexGrow: '3', flexShrink: '1', flexBasis: '0px' })
})

test('a resize takes the rail away and brings it back', () => {
  FakeResizeObserver.made = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  measure.mockReturnValue(widthOf(1200))
  const { unmount } = render(<Page />)
  expect(getRail()).toBeInTheDocument()

  // One observer watches the row that holds the whole page, the content and the rail. (The rail has
  // observers of its own, for placing the cards; they are looked at below.)
  const row = boxOf('First block').parentElement!.parentElement!
  const watcher = watcherOf(row)
  expect(watcher.watching).toEqual([row])
  expect(row).toContainElement(getRail())

  // Narrower than 900 px: the rail goes and each card comes under its element.
  measure.mockReturnValue(widthOf(800))
  watcher.resized()
  expect(queryRail()).not.toBeInTheDocument()
  const first = within(boxOf('First block'))
  expect(first.getByRole('note', { name: 'Note 1: First' })).toBeInTheDocument()

  // Wide again: the cards are back in the rail and none is left under an element.
  measure.mockReturnValue(widthOf(1200))
  watcher.resized()
  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])
  expect(first.queryByRole('note')).not.toBeInTheDocument()

  // The observers last as long as the layout does.
  expect(watcher.disconnected).toBe(false)
  unmount()
  expect(FakeResizeObserver.made.every((w) => w.disconnected)).toBe(true)
})

test('a layout that went narrow comes back to wide only from 924 px', () => {
  FakeResizeObserver.made = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  measure.mockReturnValue(widthOf(905))
  render(<Page />)
  const watcher = watcherOf(boxOf('First block').parentElement!.parentElement!)
  expect(getRail()).toBeInTheDocument()

  // A page just wide enough for the rail can be too tall for the screen with it, and its scrollbar
  // takes 15 px of the row: narrow.
  measure.mockReturnValue(widthOf(890))
  watcher.resized()
  expect(queryRail()).not.toBeInTheDocument()

  // Without the rail the page is short enough and the scrollbar goes, so the row is 905 px again.
  // It stays narrow. If it went wide here, the page would be too tall again, and the layout would
  // flip between the two in every frame.
  measure.mockReturnValue(widthOf(905))
  watcher.resized()
  expect(queryRail()).not.toBeInTheDocument()
  measure.mockReturnValue(widthOf(923))
  watcher.resized()
  expect(queryRail()).not.toBeInTheDocument()

  // 24 px above the breakpoint it is wide again, and then it stays wide down to 900 px.
  measure.mockReturnValue(widthOf(924))
  watcher.resized()
  expect(getRail()).toBeInTheDocument()
  measure.mockReturnValue(widthOf(900))
  watcher.resized()
  expect(getRail()).toBeInTheDocument()
  measure.mockReturnValue(widthOf(899))
  watcher.resized()
  expect(queryRail()).not.toBeInTheDocument()
})

test('each card sits level with its element', () => {
  // The first block starts at the top of the column and the second 200 px down. The cards are 50
  // and 40 px tall, so there is room between them.
  layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)

  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('200px')
  // Each card is put against the rail, and takes the rail's width.
  expect(slotOf('Note 2: Second')).toHaveStyle({ position: 'absolute', left: '0px', right: '0px' })
})

test('a card is pushed below the card above it', () => {
  // The second block starts 40 px down, which is inside the first card, 100 px tall. The second
  // card goes 12 px under the first, at 112.
  layOut({ tops: [0, 40], heights: [100, 30] })
  render(<Page />)

  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('112px')
})

test('the elements are measured against the top of the content column', () => {
  // The column starts 100 px down the page, so its first block is level with the top of the rail.
  layOut({ column: 100, tops: [100, 300], heights: [50, 40] })
  render(<Page />)

  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('200px')
})

test('a card never goes above the top of the rail', () => {
  // An element that is hidden measures 0 from the top of the page, which puts it above the column.
  // Its card still starts at the top of the rail, and the next one is placed from there.
  layOut({ column: 100, tops: [0, 120], heights: [50, 40] })
  render(<Page />)

  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('62px')
})

test('a card that was not measured counts as 0 tall', () => {
  // Nothing is known of the first card's height. The second goes 12 px under the first card's top,
  // and not nowhere, which is where a height of NaN would put it.
  layOut({ tops: [0, 5], heights: [undefined, 40] })
  render(<Page />)

  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('12px')
})

test('an element that has no top counts as at the top of the column', () => {
  // The same for the other number: NaN for the first block's top would otherwise leave both cards
  // without a place.
  layOut({ tops: [NaN, 5], heights: [50, 40] })
  render(<Page />)

  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('62px')
})

test('the rail is as tall as the bottom of its lowest card', () => {
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)
  // The cards are taken out of the flow, so without this the page would end where the content does
  // and cut the last card off.
  expect(getRail()).toHaveStyle({ minHeight: '240px' })

  // The second card is pushed down by the first and ends at 112 + 30.
  move({ tops: [0, 40], heights: [100, 30] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(getRail()).toHaveStyle({ minHeight: '142px' })
})

// The Demo controls button is fixed at the window's bottom right corner, 16px from each edge and 36px
// tall, over the rail, and the page scrolls under it. A page that ends with a card in the rail ends 24px
// under the row, which is not room enough for the button, so the rail keeps 40px under its lowest card
// that no card is in: the card is clear of the button, with 8px between, once the page is scrolled to its
// end.
test('the rail leaves room under its lowest card for the Demo controls button', () => {
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)

  expect(getRail()).toHaveStyle({ marginBottom: '40px' })
  // The room is under the rail and not part of its height, which is where the lowest card ends.
  expect(getRail()).toHaveStyle({ minHeight: '240px' })

  // It is the same for a rail of one card, and when the cards move.
  move({ tops: [0, 40], heights: [100, 30] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(getRail()).toHaveStyle({ marginBottom: '40px', minHeight: '142px' })
})

test('the rail grows when only its lowest card gets taller', () => {
  // No card moves, because the second has room, but it ends lower, and the rail has to follow it.
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)
  expect(getRail()).toHaveStyle({ minHeight: '240px' })

  move({ tops: [0, 200], heights: [50, 90] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(slotOf('Note 2: Second').style.top).toBe('200px')
  expect(getRail()).toHaveStyle({ minHeight: '290px' })
})

test('a card moves when only its own element moves', () => {
  // The last card stays where it was and ends where it did, so the rail is no taller or shorter.
  const move = layOut({ tops: [0, 300], heights: [50, 40] })
  render(<Page />)

  move({ tops: [40, 300], heights: [50, 40] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(slotOf('Note 1: First').style.top).toBe('40px')
  expect(slotOf('Note 2: Second').style.top).toBe('300px')
  expect(getRail()).toHaveStyle({ minHeight: '340px' })
})

test('the cards are placed again when the window is resized', () => {
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)
  expect(slotOf('Note 2: Second').style.top).toBe('200px')

  // The text of the first block wrapped onto more lines, so the second block is further down.
  move({ tops: [0, 320], heights: [50, 40] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(slotOf('Note 2: Second').style.top).toBe('320px')
})

test('the cards are placed again when the content column or a card changes size', () => {
  FakeResizeObserver.made = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)

  // One observer watches the content column, each noted element and each card.
  const column = boxOf('First block').parentElement!
  const watcher = watcherOf(column)
  expect(watcher.watching).toEqual([
    column, boxOf('First block'), boxOf('Second block'),
    slotOf('Note 1: First'), slotOf('Note 2: Second'),
  ])

  // Something above the second block grew, so the column is taller and the block is further down.
  move({ tops: [0, 300], heights: [50, 40] })
  watcher.resized(column)
  expect(slotOf('Note 2: Second').style.top).toBe('300px')
  // The first card wrapped onto more lines, so it is taller and pushes the second one down.
  move({ tops: [0, 300], heights: [320, 40] })
  watcher.resized(slotOf('Note 1: First'))
  expect(slotOf('Note 2: Second').style.top).toBe('332px')
})

test('the cards are placed again when a noted element changes size', () => {
  FakeResizeObserver.made = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(<Page />)
  const watcher = watcherOf(boxOf('First block').parentElement!)

  // The first block grew by 100 px, which moved the second one down. The content column need not be
  // any taller, if something beside the blocks is taller still, so the block is the only one to say
  // that anything changed.
  move({ tops: [0, 300], heights: [50, 40] })
  watcher.resized(boxOf('First block'))
  expect(slotOf('Note 2: Second').style.top).toBe('300px')
})

test('the observers follow the notes, and go with the layout', () => {
  FakeResizeObserver.made = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  const { rerender, unmount } = render(<Page />)
  const column = boxOf('First block').parentElement!
  const before = watcherOf(column)

  // The first note goes. The observer of the two notes is let go, and a new one watches the note
  // that is left: its element and its card.
  rerender(<Page first={false} />)
  expect(before.disconnected).toBe(true)
  expect(watcherOf(column).watching).toEqual([
    column, boxOf('Second block'), slotOf('Note 1: Second'),
  ])

  unmount()
  expect(FakeResizeObserver.made.every((w) => w.disconnected)).toBe(true)
})

test('nothing is measured once the layout is gone', () => {
  // This is jsdom's own getBoundingClientRect, which only counts the calls.
  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  const { unmount } = render(<Page />)
  unmount()
  measure.mockClear()

  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(measure).not.toHaveBeenCalled()
})

test('a measurement that finds nothing changed does not render the cards again', () => {
  // A card reads its note's parts each time it renders, so the reads count its renders.
  let renders = 0
  const COUNTED: Note = {
    id: 'counted',
    title: 'Counted',
    kind: 'behaviour',
    get parts() { renders += 1; return FIRST.parts },
  }
  const move = layOut({ tops: [0, 200], heights: [50, 40] })
  render(
    <NotesLayout>
      <Noted note={COUNTED}><p>First block</p></Noted>
      <Noted note={SECOND}><p>Second block</p></Noted>
    </NotesLayout>,
  )
  const settled = renders

  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(renders).toBe(settled)

  // When a card does move, the rail renders once more.
  move({ tops: [0, 300], heights: [50, 40] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(renders).toBe(settled + 1)
})

test('placing the cards does not set off placing them again', () => {
  // The first block is a little lower each time it is measured, so a layout that measured again
  // after its own update would never settle. This one measures it once, for the change that placed
  // it.
  let measured = 0
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.firstElementChild?.tagName !== 'P' || !this.textContent?.startsWith('First')) {
      return rectAt(0)
    }
    measured += 1
    return rectAt(measured)
  })
  render(<Page />)

  expect(measured).toBe(1)
})

test('a box that holds another is numbered before it', () => {
  // The inner block's layout effect runs first, so it registers before the block round it. The
  // page's order still numbers the outer one first: a box comes before the boxes inside it.
  render(
    <NotesLayout>
      <Noted note={FIRST}>
        <p>Outer block</p>
        <Noted note={SECOND}><p>Inner block</p></Noted>
      </Noted>
    </NotesLayout>,
  )

  const inner = within(boxOf('Inner block'))
  expect(inner.getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(inner.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(within(boxOf('Outer block')).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])
})

// A block and, below it, a control that is noted as a block or, with `inline`, as a line.
function Flip({ inline }: { inline: boolean }) {
  return (
    <NotesLayout>
      <Noted note={FIRST}><p>First block</p></Noted>
      <Noted note={SECOND} inline={inline}><button type="button">Copy</button></Noted>
    </NotesLayout>
  )
}

test('flipping inline on a mounted block keeps its note on the new box', () => {
  const { rerender } = render(<Flip inline={false} />)
  // The box changes from a div to a span, so the layout has to take the new box in place of the
  // old one.
  rerender(<Flip inline />)

  const copy = screen.getByRole('button', { name: 'Copy' })
  const box = copy.parentElement!
  expect(box.tagName).toBe('SPAN')
  expect(copy.nextElementSibling).toBe(screen.getByRole('img', { name: 'Note 2' }))
  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])

  // The card is placed level with the new box, 200 px down, and not with the box that went.
  vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(rectAt(200))
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(slotOf('Note 2: Second').style.top).toBe('200px')
})

// A block that has to be on the page before its note applies (step 1's waiting line is in a live region,
// which a screen reader announces only if the region was there before the words): `withNote={false}` keeps
// the block and its box, with no pin, no card and no number, and the note comes when it turns true, in the
// same box and with the same content, which is not mounted anew.
test('a block that is not yet noted stays on the page without its note, then takes it in place', () => {
  const Late = ({ withNote }: { withNote: boolean }) => (
    <NotesLayout>
      <Noted note={FIRST} withNote={withNote}><p>First block</p></Noted>
      <Noted note={SECOND}><p>Second block</p></Noted>
    </NotesLayout>
  )
  const { rerender } = render(<Late withNote={false} />)
  const block = screen.getByText('First block')
  const box = boxOf('First block')

  // The box takes no room, as with the notes off, and the second block is the first note on the page.
  expect(box).toHaveStyle({ display: 'contents' })
  expect(within(box).queryByRole('img')).not.toBeInTheDocument()
  expect(cardNames(getRail())).toEqual(['Note 1: Second'])

  rerender(<Late withNote />)

  expect(screen.getByText('First block')).toBe(block)
  expect(boxOf('First block')).toBe(box)
  expect(box).toHaveStyle({ position: 'relative' })
  expect(within(box).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(cardNames(getRail())).toEqual(['Note 1: First', 'Note 2: Second'])
})

// A line that goes with an element and is read with it, such as the reason a button is off, is the
// element's `after`. The card is not to come between the two.
const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING
const WHY = 'Connect a machine first.'

function Start() {
  return (
    <NotesLayout>
      <Noted inline note={FIRST} after={<span>{WHY}</span>}><button type="button">Start</button></Noted>
    </NotesLayout>
  )
}

test('a line given as `after` is between the element and its card where the card is under the element', () => {
  // A layout 800 px wide has no rail, so the card is under the element, in the element's box.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(widthOf(800))
  render(<Start />)

  const button = screen.getByRole('button', { name: 'Start' })
  const box = button.parentElement!
  const line = within(box).getByText(WHY)
  const card = within(box).getByRole('note', { name: 'Note 1: First' })
  expect(button.compareDocumentPosition(line) & FOLLOWING).toBeTruthy()
  expect(line.compareDocumentPosition(card) & FOLLOWING).toBeTruthy()
  // On a line of its own: the row wraps, and the line takes the whole of it, as the card does.
  expect(line.parentElement).toHaveStyle({ flexBasis: '100%' })
  expect(card.parentElement).toHaveStyle({ flexBasis: '100%' })
})

test('a line given as `after` follows the element, as it would with no note, where the card is in the rail', () => {
  render(<Start />)

  expect(queryRail()).toBeInTheDocument()
  const box = screen.getByRole('button', { name: 'Start' }).parentElement!
  const line = screen.getByText(WHY)
  expect(box).not.toContainElement(line)
  expect(box.nextElementSibling).toBe(line)
})

test('a line given as `after` follows the element with the notes off, and with no layout and no note', () => {
  setNotesOn(false)
  const { unmount } = render(<Start />)

  const box = screen.getByRole('button', { name: 'Start' }).parentElement!
  expect(box).not.toContainElement(screen.getByText(WHY))
  expect(box.nextElementSibling).toBe(screen.getByText(WHY))
  unmount()

  // A `Noted` with nothing for `after` has the box and nothing after it, as before.
  render(<Noted inline note={FIRST}><button type="button">Plain</button></Noted>)
  expect(screen.getByRole('button', { name: 'Plain' }).parentElement!.nextElementSibling).toBeNull()
})

test('a line given as `after` stays in place when the notes come on and go', () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(widthOf(800))
  render(<Start />)
  expect(screen.getByRole('note', { name: 'Note 1: First' })).toBeInTheDocument()

  act(() => setNotesOn(false))

  expect(screen.getByText(WHY)).toBeInTheDocument()
  expect(screen.queryByRole('note')).not.toBeInTheDocument()
})

// A card in the rail that is longer than its few lines is folded, with "Show more" under it. Opening it
// makes it taller, and the cards below it move down. jsdom does no layout, so the test says how tall
// the cards are, and that the box of each card's lines scrolls further than it shows.
test('a long card in the rail folds, and opening it moves the cards under it down', async () => {
  const user = userEvent.setup()
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(90)
  const move = layOut({ tops: [0, 20], heights: [90, 90] })
  render(<Page />)

  // Folded, the first card is 90 tall, so the second goes 12 below it: the elements are only 20 apart.
  const slotOf = (name: string) => screen.getByRole('note', { name }).parentElement!
  expect(slotOf('Note 1: First').style.top).toBe('0px')
  expect(slotOf('Note 2: Second').style.top).toBe('102px')
  // Both cards fold, and each button names its own card, so a screen reader can tell them apart.
  const buttons = screen.getAllByRole('button', { name: /^Show more/ })
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
    'Show more of note 1: First', 'Show more of note 2: Second',
  ])
  expect(buttons.map((b) => b.textContent)).toEqual(['Show more', 'Show more'])
  const [first] = buttons

  await user.click(first)
  move({ tops: [0, 20], heights: [300, 90] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(screen.getByRole('button', { name: 'Show less of note 1: First' })).toBeInTheDocument()
  expect(slotOf('Note 2: Second').style.top).toBe('312px')

  await user.click(screen.getByRole('button', { name: 'Show less of note 1: First' }))
  move({ tops: [0, 20], heights: [90, 90] })
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(slotOf('Note 2: Second').style.top).toBe('102px')
})

test('a card under its element is whole, whatever its length', () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(90)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(widthOf(800))
  render(<Page />)

  expect(queryRail()).not.toBeInTheDocument()
  expect(screen.getAllByRole('note')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: /^Show (more|less)$/ })).not.toBeInTheDocument()
  for (const card of screen.getAllByRole('note')) expect(card.innerHTML).not.toContain('line-clamp')
})
