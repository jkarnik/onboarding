import {
  createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState,
} from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { RailNoteCard } from './NoteCard'
import { useNotesOn } from './notesStore'
import { placeNotes } from './placeNotes'
import type { Note } from './types'

// A `Noted` that is on the page now: the box it drew round its content, and the note it pins. The
// `id` is the `Noted`'s own, so that it can find its number again in what the layout hands back.
export interface Pinned {
  id: string
  el: HTMLElement
  note: Note
}

// What a layout hands to the `Noted` elements inside it.
export interface NotesLayoutValue {
  // Puts a pin on the page and gives back the function that takes it off. It is the same function
  // for as long as the layout is mounted, so a `Noted` can depend on it without registering anew
  // each time the list of pins changes.
  register: (pinned: Pinned) => () => void
  // The number on each pin, by the `id` it registered with. An element that isn't on the page has
  // none.
  numbers: ReadonlyMap<string, number>
  // Whether a `Noted` shows its card under its own element. The layout decides this: yes, unless
  // the rail is on the page to hold the cards (with notes off a `Noted` has no card to show).
  cardsInline: boolean
}

const NotesLayoutContext = createContext<NotesLayoutValue | null>(null)

// The layout that a `Noted` sits in, or null when it sits in none.
export function useNotesLayout(): NotesLayoutValue | null {
  return useContext(NotesLayoutContext)
}

// The pins in the order a page reads: by where their boxes stand in the document, and a box comes
// before the boxes inside it. A block that shows up later but sits above one already there is
// ahead of it, because the order in which the pins registered doesn't matter.
function inPageOrder(all: readonly Pinned[]): Pinned[] {
  return [...all].sort((a, b) => {
    const where = a.el.compareDocumentPosition(b.el)
    if (where & Node.DOCUMENT_POSITION_FOLLOWING) return -1
    if (where & Node.DOCUMENT_POSITION_PRECEDING) return 1
    return 0
  })
}

// The layout has a rail from this width up, in px. Under it the rail has no room, and each note
// goes under its own element instead.
const WIDE_FROM = 900

// A layout that has gone narrow comes back to wide only from this width, 24px higher. The rail can
// change how tall the page is and so whether it needs a scrollbar, and a scrollbar that takes room
// narrows the row by its own width (15 to 17px). A page whose height falls between its height with
// the rail and without it would cross 900px at every frame: wide, so a scrollbar, so narrow, so no
// scrollbar, so wide again. With 24px between going and coming back, the scrollbar that the rail
// brings can't take the row across again.
const WIDE_AGAIN = WIDE_FROM + 24

// A width of 0 means there is nothing to measure: the layout isn't laid out yet, or this is jsdom,
// which does no layout and so reports 0 for every element. That counts as wide, so that the first
// render, and a test, see the rail. Only a width that has been measured can be narrow. `was` is
// whether the layout was narrow until now, which decides where the line is between narrow and wide.
function isNarrow(width: number, was: boolean): boolean {
  return width > 0 && width < (was ? WIDE_AGAIN : WIDE_FROM)
}

// The row holds the content and, beside it, the rail, 20px apart. `width: 100%` makes the row as
// wide as its page gives it and not as wide as what is inside it, because the breakpoint reads
// this width and the rail coming or going must not change it.
const ROW: CSSProperties = { display: 'flex', gap: 20, width: '100%' }

// The content has 3 parts to the rail's 2. `min-width: 0` lets it shrink below what is in it, so
// that a wide table can't push the rail out of the row. With no rail beside it, it grows to fill
// the row. It is as tall as what is in it and no taller (`align-self: flex-start`), not stretched
// to the row: the rail can reach lower than the content (a long note on the last block) and make
// the row taller, and a stretched column would then be as tall as the rail, so the observer on the
// column would not hear of content above a noted element growing or shrinking.
const COLUMN: CSSProperties = { flex: '3 1 0', minWidth: 0, alignSelf: 'flex-start' }

// The rail never gets narrower than 240px. It is the box that the cards are placed against, each at
// its own top, so it is positioned itself. The cards are taken out of the flow, so it has no height
// of its own: it is given one (`minHeight`) from where the lowest card ends, and the page is never
// too short for a card.
//
// It keeps 40px under it (`marginBottom`, which the row's height counts and its own min height does not),
// for the Demo controls button: the button is fixed 16px from the window's bottom right corner, 36px tall,
// over the rail, and the page ends 24px under the row. A rail whose lowest card reached the end of the
// page would have it under the button when scrolled to the end. With the 24px, 40px leaves 12px between
// the card and the button (24 + 40 - 16 - 36).
const DEMO_BUTTON_ROOM = 40
const RAIL: CSSProperties = { flex: '2 1 0', minWidth: 240, position: 'relative' }

// What holds a card in the rail: as wide as the rail, at the top it is given. The slot is what is
// measured and moved, and the card inside it is the `NoteCard` that `Noted` shows under its element,
// folded to its first lines when it is long (`RailNoteCard`). A card under its element is never folded.
const SLOT: CSSProperties = { position: 'absolute', left: 0, right: 0 }

// Where the cards go: the top of each, in number order, and how far down the lowest one reaches.
interface Placed {
  tops: readonly number[]
  bottom: number
}

// Before anything is measured no card is placed, and none reaches down.
const UNPLACED: Placed = { tops: [], bottom: 0 }

// Whether two places are the same. The state is only set to a place that is not the one it has,
// because an equal copy is a new object and would render the rail again for nothing.
function samePlace(a: Placed, b: Placed): boolean {
  return a.bottom === b.bottom && a.tops.length === b.tops.length
    && a.tops.every((top, i) => top === b.tops[i])
}

// A measurement as `placeNotes` needs it, a finite number. What was not measured, a card that isn't
// there or a rect without a height, counts 0. It is never NaN, which would take the top away from
// every card below it.
function finite(n: number | undefined): number {
  return n !== undefined && Number.isFinite(n) ? n : 0
}

// Reads the page and works out where each card goes, in the order of `notes`. An element's top is
// measured against the top of the content column, where the rail starts as well, and is never less
// than 0: an element that is hidden measures 0 from the top of the page, which can put it above the
// column, and its card belongs at the top of the rail. A card is as tall as its slot.
function placeCards(
  column: Element,
  notes: readonly Pinned[],
  slots: ReadonlyArray<Element | undefined>,
): Placed {
  const base = column.getBoundingClientRect().top
  const items = notes.map((p, i) => ({
    top: Math.max(0, finite(p.el.getBoundingClientRect().top - base)),
    height: finite(slots[i]?.getBoundingClientRect().height),
  }))
  const tops = placeNotes(items)
  return { tops, bottom: Math.max(0, ...tops.map((top, i) => top + items[i].height)) }
}

// The notes of the page in a column beside it: a group named "Notes". The role is what lets the name
// be read (a plain box with only an `aria-label` has none), and a group is not a landmark, so the
// rail is not listed among the regions of the page. The cards are in the order of their numbers,
// each the same `NoteCard` that `Noted` would show under its element, and each is put level with
// its element: at the element's top, or just under the card above when they would overlap
// (`placeNotes` works that out).
//
// The cards are measured in a layout effect, so they are in place before the page is painted. They
// are measured again when the notes change (the effect runs anew, as the cards are other cards) and
// when anything that can move an element or change a card's height changes size: the content column
// (the elements move with it, and it is as tall as its content, however far down the rail reaches),
// each noted element (when one grows, those below it move, and the column need not change if
// something beside it is taller still), each card (its text wraps again when the rail gets
// narrower) and the window. The effect's dependencies are the notes and the column, not what it
// puts in the state, so its own update does not run it again, and the state is only set to a place
// it does not have yet, so a measurement that finds nothing changed renders nothing. Placing the
// cards moves no element, but it can resize what is watched: the rail's height can make the page
// tall enough to need a scrollbar, and a scrollbar that takes room narrows the row and, with it, the
// column and the rail. The measuring that follows places the cards for the narrower rail once and
// settles. What it could set off is the layout crossing 900px at every frame, wide with the
// scrollbar and narrow without it, and `WIDE_AGAIN` is what stops that.
//
// A pure move, with no size change anywhere that is watched, is still caught only on the next
// resize or the next time a note comes or goes. For example, a taller sibling inside the column
// holds its height while content beside it, above a noted element, grows or shrinks.
function NotesRail({ notes, column, endsPage }: {
  notes: readonly Pinned[]
  column: RefObject<HTMLElement>
  endsPage: boolean
}) {
  const rail = useRef<HTMLDivElement>(null)
  const [placed, setPlaced] = useState(UNPLACED)

  useLayoutEffect(() => {
    const columnEl = column.current
    const railEl = rail.current
    if (!columnEl || !railEl) return undefined
    // The rail holds the cards' slots and nothing else, in the order of `notes`.
    const slots = Array.from(railEl.children)
    const measure = () => {
      const next = placeCards(columnEl, notes, slots)
      setPlaced((now) => (samePlace(now, next) ? now : next))
    }
    measure()
    window.addEventListener('resize', measure)
    // jsdom has no ResizeObserver: a test resizes the window, or calls the observer itself.
    const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watcher?.observe(columnEl)
    notes.forEach((p) => watcher?.observe(p.el))
    slots.forEach((slot) => watcher?.observe(slot))
    return () => {
      window.removeEventListener('resize', measure)
      watcher?.disconnect()
    }
  }, [notes, column])

  return (
    <div
      ref={rail}
      role="group"
      aria-label="Notes"
      style={{ ...RAIL, minHeight: placed.bottom, marginBottom: endsPage ? DEMO_BUTTON_ROOM : 0 }}
    >
      {notes.map((p, i) => (
        <div key={p.id} style={{ ...SLOT, top: placed.tops[i] ?? 0 }}>
          <RailNoteCard note={p.note} number={i + 1} />
        </div>
      ))}
    </div>
  )
}

// One per page. It keeps the list of the `Noted` elements that are on the page now and numbers
// them 1, 2, … down the page, so an element that isn't rendered (a panel that isn't open, notes
// switched off) takes no number and the next one takes it. The order is read from the document
// when the list changes, that is when an element comes or goes.
//
// The page goes in a row: the content in a column and, beside it, the rail, which holds the notes'
// cards, each level with its element, while the elements keep only their pins. The rail is there
// when notes are on and the layout is at least 900px wide (924px, once it has gone narrower).
// Without it the content is alone in the row and has the whole width, and a narrow layout with
// notes on shows each note under its element instead. The row and the content's column are the same
// in every case, so the content is never mounted anew when the rail comes or goes.
//
// The rail keeps room under it for the Demo controls button, since the layout is where the page ends.
// A layout that wraps only the top of a page, with more page after it, passes `endsPage={false}`, and
// the rail leaves no gap there.
export function NotesLayout({ children, endsPage = true }: { children: ReactNode; endsPage?: boolean }) {
  const on = useNotesOn()
  const [pinned, setPinned] = useState<readonly Pinned[]>([])
  // As last measured. It starts wide, and the layout effect below corrects it before the first
  // paint.
  const [narrow, setNarrow] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  // The content column, which the rail measures its elements against.
  const column = useRef<HTMLDivElement>(null)

  const register = useCallback((p: Pinned) => {
    setPinned((all) => [...all, p])
    return () => setPinned((all) => all.filter((other) => other !== p))
  }, [])

  // Measured when the layout goes on the page and again whenever it is resized, where the browser
  // has a ResizeObserver (jsdom has none: a test sets the width before it renders). Each time the
  // state is set to what the width says given what it was, and setting it to what it already is
  // changes nothing, so only a resize across the line renders again: 900px going narrower, 924px
  // going wider (see `WIDE_AGAIN`). Its dependency list is empty, so it runs once, when the layout
  // is mounted, and the observer does the rest: no render runs it anew. It measures with notes off
  // too, so the mode is known when they come on.
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return undefined
    const measure = () => {
      const { width } = el.getBoundingClientRect()
      setNarrow((was) => isNarrow(width, was))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])

  // The pins in number order: what the numbers are made from and what the rail lists.
  const ordered = useMemo(() => inPageOrder(pinned), [pinned])
  const railShown = on && !narrow

  // New only when the pins or the rail change, so the elements below re-render then and not
  // otherwise.
  const value = useMemo<NotesLayoutValue>(() => {
    const numbers = new Map<string, number>()
    ordered.forEach((p, i) => numbers.set(p.id, i + 1))
    return { register, numbers, cardsInline: !railShown }
  }, [register, ordered, railShown])

  return (
    <NotesLayoutContext.Provider value={value}>
      <div ref={row} style={ROW}>
        <div ref={column} style={COLUMN}>{children}</div>
        {railShown && <NotesRail notes={ordered} column={column} endsPage={endsPage} />}
      </div>
    </NotesLayoutContext.Provider>
  )
}
