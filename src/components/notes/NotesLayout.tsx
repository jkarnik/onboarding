import {
  createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState,
} from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { NoteCard } from './NoteCard'
import { useNotesOn } from './notesStore'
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

// A width of 0 means there is nothing to measure: the layout isn't laid out yet, or this is jsdom,
// which does no layout and so reports 0 for every element. That counts as wide, so that the first
// render, and a test, see the rail. Only a width that has been measured can be narrow.
function isNarrow(width: number): boolean {
  return width > 0 && width < WIDE_FROM
}

// The row holds the content and, beside it, the rail, 20px apart. `width: 100%` makes the row as
// wide as its page gives it and not as wide as what is inside it, because the breakpoint reads
// this width and the rail coming or going must not change it.
const ROW: CSSProperties = { display: 'flex', gap: 20, width: '100%' }

// The content has 3 parts to the rail's 2. `min-width: 0` lets it shrink below what is in it, so
// that a wide table can't push the rail out of the row. With no rail beside it, it grows to fill
// the row.
const COLUMN: CSSProperties = { flex: '3 1 0', minWidth: 0 }

// The rail never gets narrower than 240px, and its cards stack with 12px between them.
const RAIL: CSSProperties = {
  flex: '2 1 0', minWidth: 240, display: 'flex', flexDirection: 'column', gap: 12,
}

// The notes of the page in a column beside it, as a landmark named "Notes", in the order of their
// numbers. Each card is the same `NoteCard` that `Noted` would show under its element. For now they
// just stack. The next step is to put each card level with its element, and it belongs here: measure
// the tops of the `el`s in `notes` (against the content column) and the heights of the cards, give
// them to `placeNotes`, and set each card's top from what comes back.
function NotesRail({ notes }: { notes: readonly Pinned[] }) {
  return (
    <div role="complementary" aria-label="Notes" style={RAIL}>
      {notes.map((p, i) => <NoteCard key={p.id} note={p.note} number={i + 1} />)}
    </div>
  )
}

// One per page. It keeps the list of the `Noted` elements that are on the page now and numbers
// them 1, 2, … down the page, so an element that isn't rendered (a panel that isn't open, notes
// switched off) takes no number and the next one takes it. The order is read from the document
// when the list changes, that is when an element comes or goes.
//
// The page goes in a row: the content in a column and, beside it, the rail, which lists the notes
// while the elements keep only their pins. The rail is there when notes are on and the layout is
// at least 900px wide. Without it the content is alone in the row and has the whole width, and a
// narrow layout with notes on shows each note under its element instead. The row and the content's
// column are the same in every case, so the content is never mounted anew when the rail comes or
// goes.
export function NotesLayout({ children }: { children: ReactNode }) {
  const on = useNotesOn()
  const [pinned, setPinned] = useState<readonly Pinned[]>([])
  // As last measured. It starts wide, and the layout effect below corrects it before the first
  // paint.
  const [narrow, setNarrow] = useState(false)
  const row = useRef<HTMLDivElement>(null)

  const register = useCallback((p: Pinned) => {
    setPinned((all) => [...all, p])
    return () => setPinned((all) => all.filter((other) => other !== p))
  }, [])

  // Measured when the layout goes on the page and again whenever it is resized, where the browser
  // has a ResizeObserver (jsdom has none: a test sets the width before it renders). Each time the
  // state is set to what the width says, and setting it to what it already is changes nothing, so
  // only a resize across 900px renders again. The effect depends on nothing, so no render runs it
  // anew. It measures with notes off too, so the mode is known when they come on.
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return undefined
    const measure = () => setNarrow(isNarrow(el.getBoundingClientRect().width))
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
        <div style={COLUMN}>{children}</div>
        {railShown && <NotesRail notes={ordered} />}
      </div>
    </NotesLayoutContext.Provider>
  )
}
