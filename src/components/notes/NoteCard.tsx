import type { CSSProperties } from 'react'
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
export function NoteCard({ note, number }: { note: Note; number: number }) {
  const { tint, edge } = LOOK[note.kind]
  return (
    <div
      role="note"
      aria-label={`Note ${number}: ${note.title}`}
      style={{ ...CARD, background: tint, borderLeft: `4px solid ${edge}` }}
    >
      <div style={TITLE}>{`${number} · ${note.title}`}</div>
      {note.parts.map((part, i) => (
        <div key={`${i}-${part.label}`} style={PART}>
          <b style={labelStyle(note, part.label)}>{`${part.label}:`}</b>{' '}
          {part.text}
        </div>
      ))}
    </div>
  )
}
