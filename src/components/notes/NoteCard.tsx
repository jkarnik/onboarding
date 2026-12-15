import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, Ref } from 'react'
import type { Note, NoteKind } from './types'

// What tells the two kinds apart: the tint of the card, the colour of its left edge, and the colours
// of its pin. Amber is a note about one element and blue is a note about the backend. Both pins take
// dark words (--bg), because white is short of the 4.5:1 that text needs on either: --bg is 6.1:1 on
// the amber (white 3.2:1) and 5.3:1 on the blue (white 3.7:1).
interface Look {
  tint: string
  edge: string
  pin: CSSProperties
}

const LOOK: Record<NoteKind, Look> = {
  behaviour: {
    tint: 'rgba(217, 119, 6, 0.12)',
    edge: 'var(--amber)',
    pin: { background: 'var(--amber)', color: 'var(--bg)' },
  },
  engineering: {
    tint: 'rgba(59, 130, 246, 0.12)',
    edge: 'var(--blue)',
    pin: { background: 'var(--blue)', color: 'var(--bg)' },
  },
}

// A 20px circle with the number centred in it. It doesn't shrink when it sits in a row with the
// element it marks. It takes no clicks (`pointer-events: none`): it lies over a corner of the element
// it marks, and a click on it is meant for what is under it.
const PIN: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  width: 20, height: 20, borderRadius: '50%',
  fontSize: 12, fontWeight: 700,
  pointerEvents: 'none',
}

// The numbered pin that marks an element as having a note, in the colours of that note's kind. It has
// no position of its own: `Noted` puts it on the element's top right corner, or just after it. A plain
// span's aria-label isn't read, so the role gives the label ("Note 2") something to name.
export function NotePinBadge({ number, kind }: { number: number; kind: NoteKind }) {
  return (
    <span role="img" aria-label={`Note ${number}`} style={{ ...PIN, ...LOOK[kind].pin }}>
      {number}
    </span>
  )
}

// A small box with the kind's tint and a 4px edge on its left. It sets its own text colour so that it
// reads the same wherever a page puts it. It has no margin: whoever places the card sets the space
// around it.
const CARD: CSSProperties = {
  padding: '10px 12px', borderRadius: 4,
  fontSize: 13, lineHeight: 1.45, color: 'var(--text)',
}

// The title and each part are lines of their own, 4px apart. The title and the labels are bold.
const TITLE: CSSProperties = { fontWeight: 700 }
const PART: CSSProperties = { marginTop: 4 }
const LABEL: CSSProperties = { fontWeight: 700 }

// An open question is what engineering still has to answer. On a behaviour note its label stands out
// in amber, which is 4.6:1 or better on the tint over --bg, --panel and --panel-2.
const QUESTION_LABEL: CSSProperties = { ...LABEL, color: 'var(--amber)' }
const OPEN_QUESTION = /^Open questions?$/

function labelStyle(note: Note, label: string): CSSProperties {
  return note.kind === 'behaviour' && OPEN_QUESTION.test(label) ? QUESTION_LABEL : LABEL
}

// One note as the notes layer shows it: "N · Title" over its parts, each on a line of its own as
// "Label: text". `number` is the one on the note's pin, which the layer works out from the page. The
// card is a note named "Note N: Title". It is a `note` and not an `aside`, because an aside is a
// landmark, and a landmark must not sit inside another. Every card is inside the app's `<main>`, and
// one under its element can be inside a region that the screen has named as well.
//
// A card in the rail can be folded to its first lines (`fold`, see RailNoteCard): the title and the
// parts then go in a box of their own that clips them to that many lines with CSS, so the whole text
// stays in the page and a fold changes nothing but what shows. `fold` is null for the same box left
// open, so that opening a card does not mount its text anew, and it is left out for a card that is
// never folded, which has no box and has the lines as its own children. `bodyRef` is that box, which
// the rail measures. `joined` squares the card's bottom corners, as a row of its own follows it.
export function NoteCard({ note, number, fold, bodyRef, joined = false }: {
  note: Note
  number: number
  fold?: number | null
  bodyRef?: Ref<HTMLDivElement>
  joined?: boolean
}) {
  const { tint, edge } = LOOK[note.kind]
  const lines = (
    <>
      <div style={TITLE}>{`${number} · ${note.title}`}</div>
      {note.parts.map((part, i) => (
        <div key={`${i}-${part.label}`} style={PART}>
          <b style={labelStyle(note, part.label)}>{`${part.label}:`}</b>{' '}
          {part.text}
        </div>
      ))}
    </>
  )
  return (
    <div
      role="note"
      aria-label={`Note ${number}: ${note.title}`}
      style={{
        ...CARD, background: tint, borderLeft: `4px solid ${edge}`,
        ...(joined ? { borderRadius: '4px 4px 0 0' } : null),
      }}
    >
      {fold === undefined ? lines : <div ref={bodyRef} style={fold === null ? undefined : clamp(fold)}>{lines}</div>}
    </div>
  )
}

// How many lines a card in the rail shows before it folds. A card that needs more has "Show more"
// under it, which opens it. Four is the title and three lines of the first part, which is the note's
// point. Five or six lines leave the cards under a long one further from their pins: on step 5 at 1280px
// the sixth card sat 505px below its pin with five lines and 604px with six, and 399px with four.
export const FOLD_LINES = 4

// The box that clips its lines to `lines`, with an ellipsis where the last one is cut. The clip is on
// a box of its own inside the card and not on the card, so the card's padding does not show the next
// line.
const clamp = (lines: number): CSSProperties => ({
  display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden',
})

// The row under a card that is folded or was opened: it has the card's tint and edge, so that it reads
// as the foot of the card, and the button in it opens or folds the card. The button is plain words in
// the card's own colour, underlined, as it is part of the card and not a button of the page.
const TOGGLE_ROW: CSSProperties = {
  padding: '0 12px 8px', borderRadius: '0 0 4px 4px', fontSize: 13, lineHeight: 1.45,
}
const TOGGLE: CSSProperties = {
  padding: 0, border: 'none', background: 'none', color: 'var(--text)', font: 'inherit',
  fontWeight: 700, textDecoration: 'underline', cursor: 'pointer',
}

// A card in the rail: the same card, folded to its first lines (FOLD_LINES) when the note is longer than
// that, with "Show more" under it. Pressing it shows the whole card, which makes the card taller and the
// cards below it move down (the rail measures its cards), and "Show less" folds it again. A card that
// fits has no button. Whether it fits is read from the page, when it is folded and as the rail changes
// its width: the box that clips the lines is taller than the room it has. jsdom does no layout, so
// there nothing is cut and no card has a button. The button is outside the note, so a note's text is
// its card's own. The rail can fold several cards, so each button's name says whose card it opens
// ("Show more of note 3: Title"), as the card's own name does, and starts with its visible words.
export function RailNoteCard({ note, number }: { note: Note; number: number }) {
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const body = useRef<HTMLDivElement>(null)

  // Folded, the box reads whether its lines run past the room: it scrolls further than it shows. An
  // open card keeps its button, as it was cut when it was opened.
  useLayoutEffect(() => {
    const el = body.current
    if (open || !el) return undefined
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1)
    measure()
    const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watcher?.observe(el)
    return () => watcher?.disconnect()
  }, [open, note])

  const toggled = cut || open
  const { tint, edge } = LOOK[note.kind]
  // A fragment: the card and the row under it are the rail's slot's own children, so the slot is as tall
  // as both and the card is still the first thing in it.
  return (
    <>
      <NoteCard
        note={note} number={number} fold={open ? null : FOLD_LINES} bodyRef={body} joined={toggled}
      />
      {toggled && (
        <div style={{ ...TOGGLE_ROW, background: tint, borderLeft: `4px solid ${edge}` }}>
          <button
            type="button" data-fold={open ? 'open' : 'folded'} style={TOGGLE}
            aria-label={`${open ? 'Show less' : 'Show more'} of note ${number}: ${note.title}`}
            aria-expanded={open} onClick={() => setOpen(!open)}
          >
            {open ? 'Show less' : 'Show more'}
          </button>
        </div>
      )}
    </>
  )
}
