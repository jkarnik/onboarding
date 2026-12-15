import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { NoteCard, NotePinBadge } from './NoteCard'
import { useNotesLayout } from './NotesLayout'
import { useNotesOn } from './notesStore'
import type { Note } from './types'

// The box round a block element. It is what the pin is placed against, and it has no margin or
// padding of its own, so it leaves no gap.
const BLOCK: CSSProperties = { position: 'relative' }

// The box round an inline element: the element, then its pin, in a row. The row wraps so that the
// card, which takes the width of the box, goes on a line of its own under them. 4px between the
// element and its pin, and 8px between the row and the card.
const INLINE: CSSProperties = {
  display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 4px',
}

// Notes off. The box stays, because taking it away would make React mount the content anew when
// the notes come back, and what has been typed in it, or where the focus was, would be lost. It
// takes no room: its content is laid out as if it stood alone.
const OFF: CSSProperties = { display: 'contents' }

// The pin on a block: half out of the box, at its top right corner. The pin takes no clicks, and
// neither does this box round it, which is as tall as a line of text and so a little bigger than
// the pin: a click at the pin's place goes to what is under it.
const CORNER: CSSProperties = { position: 'absolute', top: -8, right: -8, pointerEvents: 'none' }

// The pins of a block, in a column: the corner's box lays them out one under the other, 4px apart, and
// is as tall as they are. A block noted twice (`stacked`) has both pins in it.
const PIN_GAP = 4
const COLUMN: CSSProperties = {
  ...CORNER, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: PIN_GAP,
}

// The box of the stacked note reaches at least to the end of the two pins and a gap more, so that
// the pin of what comes next stands clear of them: the pins are 20px each, they start 8px above the
// box, and the next element's own pin starts 8px above that element.
const PIN_SIZE = 20
const STACK_ROOM = PIN_SIZE + PIN_GAP + PIN_SIZE - 8 + PIN_GAP

// The column of pins of the block note nearest round the element, or null where there is none. A
// `stacked` note puts its pin in it.
const PinColumn = createContext<HTMLElement | null>(null)

// Space around the card. Under a block it is 8px below the content. Under an inline element it
// takes the whole row, and the row's gap gives the space above it.
const CARD_BLOCK: CSSProperties = { marginTop: 8 }
const CARD_INLINE: CSSProperties = { flexBasis: '100%' }

// Pins a note to an element of a screen: the element goes in `children`, a numbered pin marks its
// top right corner (or, with `inline`, sits just after it, for a button or a line of text), and
// the note's card follows it. The number is where the element stands among the `Noted` elements
// that are on the page now, which its `NotesLayout` works out. With no layout it is number 1. The
// layout also decides whether the card shows under the element at all. Notes off: no pin and no
// card, and nothing else about the screen changes.
//
// `after` is what belongs with the element and is read with it, such as the line that says why a button
// is off. Where the card is under the element (a narrow page, or no layout), it goes between the
// element and the card, so the card does not come between the two. Where the card is not under it, in
// the rail or with the notes off, it comes right after the element's box, as if it were written
// there, so the page is as it is without a note.
//
// `withNote={false}` is for a block that has to be on the page before its note applies, such as a live
// region, which a screen reader announces only if it was there before the words: the box and the
// content stay, laid out as with the notes off and with no pin, card or number, and the note comes in the
// same box when `withNote` turns true, with the content not mounted anew.
//
// The pin takes no clicks, but it does cover the box's top right corner. A control that sits there
// is better noted `inline`, so that its pin stands beside it and not over it.
//
// A block noted inside another noted block, at the same top right corner (two notes on one element),
// is given `stacked`: its pin joins the outer note's, in the column they make at the corner, 4px under
// it, and its box is tall enough for the column, so the pin of the element after it is clear of both
// at any width. It does nothing to an `inline` element, whose pin is beside it already, or to a note
// with no block note round it.
//
// Cautions for a screen:
// - Wrap a whole block, a button, a heading or a line of text of its own, never a word inside a
//   sentence or a `<p>`. The card that shows under the element (in a narrow layout, or with no
//   layout) would split the sentence in two, and it is a `<div>`, which is not valid inside a
//   `<p>`, so React warns about it.
// - An `inline` Noted in a flex row with `align-items: center` stretches the row. Its box is as
//   tall as the element and its card together, so the row grows to that and the other items in it
//   centre on the box and not on the element.
// - A block Noted round a flex or grid child makes its box the item, and not the child, so the
//   child's flex or grid sizing (`flex: 1`, `grid-column`, `align-self`) stops applying while
//   notes are on. Wrap the whole row instead. Noting the child `inline` doesn't help: the inline
//   box becomes the item just the same, so it suits only a control with no sizing of its own.
// - Pass the note constant from the data file. A Noted registers anew whenever its `note` is a
//   different object, so a note object built during render registers anew on every render.
// - A Noted inside a Modal shows only its pin on a wide page, because its card goes to the page's
//   rail, behind the dialog. It gets its card under the element if the dialog has a `NotesLayout`
//   of its own.
export function Noted({ note, inline = false, stacked = false, withNote = true, after, children }: {
  note: Note
  inline?: boolean
  stacked?: boolean
  withNote?: boolean
  after?: ReactNode
  children: ReactNode
}) {
  // A block with no note yet is as if the notes were off for it alone.
  const on = useNotesOn() && withNote
  const layout = useNotesLayout()
  const id = useId()
  const box = useRef<HTMLElement | null>(null)
  // A callback ref, because the box is a div or a span and a ref object can't be both.
  const keepBox = useCallback((el: HTMLElement | null) => { box.current = el }, [])
  // The effect depends on this function and not on `layout`, whose value is new each time a pin
  // comes or goes: registering anew would change the pins, and so on without end.
  const register = layout?.register

  // `inline` is a dependency because it swaps the box for another element, which has to be
  // registered in place of the first.
  useLayoutEffect(() => {
    if (!on || !register || !box.current) return undefined
    return register({ id, el: box.current, note })
  }, [on, register, id, note, inline])

  // Inside a layout the number is there once the layout has the registration, which is before the
  // page is painted. With no layout there is nothing to count against, so it is number 1.
  const counted = layout === null ? 1 : layout.numbers.get(id)
  const number = on ? counted : undefined
  const cardHere = layout === null || layout.cardsInline
  // The card is drawn under the element: it is on, it has a number and no rail takes the card.
  const cardUnder = number !== undefined && cardHere

  const pin = number === undefined ? null : <NotePinBadge number={number} kind={note.kind} />
  const Box = inline ? 'span' : 'div'
  // A stacked note's pin goes in the column of the note round it. The column is a box of that note,
  // known once the note has been drawn, so the pin stands at the corner of its own box until then.
  const outer = useContext(PinColumn)
  const [own, setOwn] = useState<HTMLElement | null>(null)
  const column = stacked && !inline ? outer : null
  const look = on ? (inline ? INLINE : column ? { ...BLOCK, minHeight: STACK_ROOM } : BLOCK) : OFF
  let pinned: ReactNode = null
  if (pin && inline) pinned = pin
  else if (pin && column) pinned = createPortal(pin, column)
  else if (pin) pinned = <span ref={setOwn} style={COLUMN}>{pin}</span>
  return (
    <>
      <Box ref={keepBox} style={look}>
        <PinColumn.Provider value={inline ? null : (column ?? own)}>{children}</PinColumn.Provider>
        {pinned}
        {cardUnder && after !== undefined && (
          <div style={inline ? CARD_INLINE : CARD_BLOCK}>{after}</div>
        )}
        {cardUnder && (
          <div style={inline ? CARD_INLINE : CARD_BLOCK}>
            <NoteCard note={note} number={number} />
          </div>
        )}
      </Box>
      {!cardUnder && after}
    </>
  )
}
