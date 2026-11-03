import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { listenerRows } from '../logic/fleet'

// The Overview's listeners (step 7): a figure for each listener that step 2 turned on, saying what
// arrives at it every second, such as "Flow · 4,440 flows/s" and "Syslog · 240 messages/s", flow
// first. A listener that is off has no figure, and with both off a line says that none is on. The
// extra flow listener has no figure of its own: the flow it hears is counted in the flow figure.
// The page keeps nothing of its own and works nothing out. Every label and number comes from the
// saved demo through the logic, so the figures follow step 2.

// What stands in place of the figures while no listener is on.
const NOTHING = 'No listeners are on.'

// The figures stand side by side, and wrap onto a new line where the page is too narrow for them.
// They are a list, whose bullets and indent are taken off.
const FIGURES: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', gap: 12, margin: 0, padding: 0, listStyle: 'none',
}

// A figure is a bordered box, in the look of an alert of the Overview.
const FIGURE: CSSProperties = {
  padding: '10px 14px', background: 'var(--panel)',
  border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The line that stands in place of the figures, in the quiet grey.
const QUIET: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// The listeners that are on, a figure each. With none on, a line says so.
export function Listeners() {
  const rows = listenerRows(useNetworkAgent())

  if (rows.length === 0) return <p style={QUIET}>{NOTHING}</p>

  return (
    <ul aria-label="Listeners" style={FIGURES}>
      {rows.map(({ kind, label, rate }) => (
        <li key={kind} style={FIGURE}>{`${label} · ${rate}`}</li>
      ))}
    </ul>
  )
}
