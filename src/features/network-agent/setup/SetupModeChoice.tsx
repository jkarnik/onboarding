import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { setSetupMode, simpleRefusal } from '../logic/setup'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { SetupMode } from '../types'

const HEADING = 'How do you want to set this up?'

// The two cards, in the order they are shown. Simple is the one New Relic recommends.
const MODES: Array<{ mode: SetupMode; title: string; recommended: boolean; text: string }> = [
  {
    mode: 'simple',
    title: 'Simple',
    recommended: true,
    text: 'One list of SNMP credentials for all your devices. New Relic decides which machine does what, and every machine runs the same command.',
  },
  {
    mode: 'advanced',
    title: 'Advanced',
    recommended: false,
    text: "For sites or teams with their own credentials and machines, your company's image registry, and profiles and polling tuned your way.",
  },
]

const SWITCH_LINE = "You can switch a simple setup to advanced at any time, and nothing you've set up is lost."

// Why Simple wasn't picked, under the cards: the words the setup summary gives beside Switch to simple,
// in the red for small text (--red is too faint for it, theme.css).
const REFUSAL: CSSProperties = { margin: '8px 0 0', color: 'var(--red-text)', fontSize: 13 }

// A card is a panel like the ones in step 1 (StepInstall's PANEL), and the picked one has the accent border.
const CARD: CSSProperties = {
  display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 16px', cursor: 'pointer',
  background: 'var(--panel)', borderRadius: 'var(--radius)',
}

// Step 1's first block: simple or advanced. The cards are radios in a group named by the heading, and the
// choice is saved as it is made. Simple is picked for a new setup, since a wrong choice costs nothing.
// The step's note on the choice is pinned on the two cards together, under the heading.
// Simple is refused while something advanced is in use (simpleRefusal): the pick then changes nothing, so
// Advanced stays picked, and the reason shows under the cards as an alert, so that a screen reader says
// it as it appears. It is said for a pick that was refused and not before, follows the setup while it
// shows (what is removed leaves its words) and goes with the next pick that is not refused.
export function SetupModeChoice() {
  const state = useNetworkAgent()
  const picked = state.mode
  const id = useId()
  const [refused, setRefused] = useState(false)
  const refusal = refused && picked === 'advanced' ? simpleRefusal(state) : null
  const pick = (mode: SetupMode) => {
    setRefused(mode === 'simple' && simpleRefusal(state) !== null)
    updateState((s) => setSetupMode(s, mode))
  }
  return (
    <div style={{ margin: '0 0 20px' }}>
      <h3 id={`${id}-heading`} style={{ margin: '0 0 8px', fontSize: 15 }}>{HEADING}</h3>
      <Noted note={SETUP_NOTES.installMode}>
        <div
          role="radiogroup"
          aria-labelledby={`${id}-heading`}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          {MODES.map(({ mode, title, recommended, text }) => (
            <label
              key={mode}
              style={{ ...CARD, border: `1px solid ${picked === mode ? 'var(--blue)' : 'var(--border)'}` }}
            >
              <input
                type="radio"
                name={`${id}-mode`}
                checked={picked === mode}
                onChange={() => pick(mode)}
                aria-labelledby={`${id}-${mode}-title`}
                aria-describedby={`${id}-${mode}-text`}
                style={{ marginTop: 3 }}
              />
              <span>
                <span id={`${id}-${mode}-title`} style={{ display: 'block' }}>
                  <strong>{title}</strong>
                  {/* A space, not a margin, between the two: it is read out as one too. */}
                  {recommended && <>{' '}<span style={{ color: 'var(--muted)' }}>(recommended)</span></>}
                </span>
                <span id={`${id}-${mode}-text`} style={{ display: 'block', marginTop: 2, color: 'var(--muted)' }}>
                  {text}
                </span>
              </span>
            </label>
          ))}
        </div>
      </Noted>
      {refusal !== null && <p role="alert" style={REFUSAL}>{refusal}</p>}
      <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }}>{SWITCH_LINE}</p>
    </div>
  )
}
