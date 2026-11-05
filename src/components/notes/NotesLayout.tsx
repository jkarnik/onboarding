import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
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
  // Whether a `Noted` shows its card under its own element. The layout decides this, and for now it
  // always says yes.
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

// One per page. It keeps the list of the `Noted` elements that are on the page now and numbers
// them 1, 2, … down the page, so an element that isn't rendered (a panel that isn't open, notes
// switched off) takes no number and the next one takes it. The order is read from the document
// when the list changes, that is when an element comes or goes. It adds no markup of its own.
export function NotesLayout({ children }: { children: ReactNode }) {
  const [pinned, setPinned] = useState<readonly Pinned[]>([])

  const register = useCallback((p: Pinned) => {
    setPinned((all) => [...all, p])
    return () => setPinned((all) => all.filter((other) => other !== p))
  }, [])

  // New only when the list changes, so the elements below re-render when a pin comes or goes and
  // not otherwise.
  const value = useMemo<NotesLayoutValue>(() => {
    const numbers = new Map<string, number>()
    inPageOrder(pinned).forEach((p, i) => numbers.set(p.id, i + 1))
    return { register, numbers, cardsInline: true }
  }, [register, pinned])

  return <NotesLayoutContext.Provider value={value}>{children}</NotesLayoutContext.Provider>
}
