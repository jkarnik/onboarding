import { setNotesOn, useNotesOn } from './notesStore'

// On wears the tint of the notes it shows. Off is quiet: an outline and muted words, which are
// 5.6:1 or better on --bg, --panel and --panel-2 (text needs 4.5:1).
const LOOK = {
  on: { background: 'rgba(217, 119, 6, 0.12)', color: 'var(--text)', border: '1px solid var(--amber)' },
  off: { background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border)' },
} as const

// What both looks have alike: a small pill. Its label stays on one line, even in a header row that is
// short of room.
const PILL = {
  padding: '4px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
} as const

// The Notes: On / Off switch for a page's header. The words say which it is now, and aria-pressed
// says the same to a screen reader. It hides or shows every note in the app and the choice is saved
// (see notesStore). It has no position of its own: each page puts it right-aligned in its header row.
export function NotesSwitch() {
  const on = useNotesOn()
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => setNotesOn(!on)}
      style={{ ...LOOK[on ? 'on' : 'off'], ...PILL }}
    >
      {`Notes: ${on ? 'On' : 'Off'}`}
    </button>
  )
}
