import type { CSSProperties, ReactNode } from 'react'

// A bordered row with the room around it that every alert of the Overview has, so they line up. The
// 12px under it is the gap to the next alert, and it is the row's own, so a place with no alert to show
// takes no room.
const ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
  gap: 12, margin: '0 0 12px', padding: '10px 14px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The message takes the room the action leaves, and when there is less than this much, the action
// drops under it. `minWidth: 0` lets a long word in the message wrap and not push the row wider.
const MESSAGE: CSSProperties = { flex: '1 1 320px', minWidth: 0 }

// The action's buttons and links stand in a row of their own, which wraps where there is no room.
const ACTION: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }

// What goes under the message and the action, when there is something wide for them, such as a
// command: a part of the row of its own with the row's whole width, as the message's column shares
// its line with the action and gives the part only what the action leaves. The row's gap is the room
// above it.
const BELOW: CSSProperties = { flexBasis: '100%', minWidth: 0 }

// One alert of the Overview: the message, which can be a sentence or several lines, and beside it the
// action to take, when there is one, such as a button or a link, and under both, when there is one, a
// part that needs the row's whole width, such as a command to copy. Every alert on the Overview is one
// of these, whatever it warns about, and the part that warns is the message.
export function AlertRow({ children, action, below }: {
  children: ReactNode; action?: ReactNode; below?: ReactNode
}) {
  return (
    <div style={ROW}>
      <div style={MESSAGE}>{children}</div>
      {action !== undefined && <div style={ACTION}>{action}</div>}
      {below !== undefined && <div style={BELOW}>{below}</div>}
    </div>
  )
}
