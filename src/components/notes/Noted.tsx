import { useCallback, useId, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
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

// The pin of a block whose corner another note's pin already holds: under that pin, 4px below it, on
// the same edge. Its top is the first pin's 20px and the 4px gap, less the 8px the pins stand above.
const CORNER_BELOW: CSSProperties = { ...CORNER, top: 16 }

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
// The pin takes no clicks, but it does cover the box's top right corner. A control that sits there
// is better noted `inline`, so that its pin stands beside it and not over it.
//
// A block noted inside another noted block, at the same top right corner (two notes on one element),
// is given `stacked`, and its pin stands under the other's instead of on it. It does nothing to an
// `inline` element, whose pin is beside it already.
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
export function Noted({ note, inline = false, stacked = false, children }: {
  note: Note
  inline?: boolean
  stacked?: boolean
  children: ReactNode
}) {
  const on = useNotesOn()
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

  const pin = number === undefined ? null : <NotePinBadge number={number} kind={note.kind} />
  const Box = inline ? 'span' : 'div'
  const look = on ? (inline ? INLINE : BLOCK) : OFF
  return (
    <Box ref={keepBox} style={look}>
      {children}
      {pin && (inline ? pin : <span style={stacked ? CORNER_BELOW : CORNER}>{pin}</span>)}
      {number !== undefined && cardHere && (
        <div style={inline ? CARD_INLINE : CARD_BLOCK}>
          <NoteCard note={note} number={number} />
        </div>
      )}
    </Box>
  )
}
