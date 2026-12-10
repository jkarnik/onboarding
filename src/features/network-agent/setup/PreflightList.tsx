import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  CLOCK_FIX, CLOCK_WARNING, isAgentConnected, passDetailOf, preflightChecks, recheckClock,
} from '../logic/install'
import type { PreflightStatus } from '../types'

const HEADING: CSSProperties = { margin: '20px 0 8px', fontSize: 15 }

const LIST: CSSProperties = {
  margin: 0, padding: 0, listStyle: 'none',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const ROW: CSSProperties = { padding: '10px 16px' }

// The check's name on the left, how it is going on the right.
const ROW_LINE: CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16,
}

const MARKED: CSSProperties = { display: 'inline-flex', alignItems: 'baseline', gap: 8 }

const FIX_NOTE: CSSProperties = {
  margin: '8px 0 0', padding: '10px 12px', fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// A result with its mark in front: "✓" in green for a pass, "!" in amber for a warning.
function Marked({ mark, color, text }: { mark: string; color: string; text: string }) {
  return (
    <span style={MARKED}>
      <span style={{ color, fontWeight: 600 }}>{mark}</span>
      <span>{text}</span>
    </span>
  )
}

// How one check is going: waiting its turn, running, or the result it ended on.
function Result({ status, passDetail }: { status: PreflightStatus; passDetail: string }) {
  switch (status) {
    case 'pending':
      return <span style={{ color: 'var(--muted)' }}>Waiting</span>
    case 'running':
      return <span>Checking…</span>
    case 'pass':
      return <Marked mark="✓" color="var(--green)" text={passDetail} />
    case 'warn':
      // The clock is the only check that warns, so this is its warning.
      return <Marked mark="!" color="var(--amber)" text={CLOCK_WARNING} />
  }
}

// What to do about the clock warning, with the button that asks for another look.
function FixNote({ recheckDisabled }: { recheckDisabled: boolean }) {
  return (
    <div style={FIX_NOTE}>
      <strong>How to fix</strong>
      <p style={{ margin: '4px 0 10px', color: 'var(--muted)' }}>{CLOCK_FIX}</p>
      <Button variant="ghost" disabled={recheckDisabled} onClick={() => updateState(recheckClock)}>
        Re-check
      </Button>
    </div>
  )
}

// The preflight checklist: shows nothing until the agent has connected, then one row per check in
// the order they run. The simulation moves the rows along; the only thing a customer can do here
// is ask for the clock to be checked again.
export function PreflightList() {
  const state = useNetworkAgent()
  if (!isAgentConnected(state)) return null

  // Off while a re-check would change nothing: the reducer returns the same state then, so its own
  // answer decides, and the button never restates the reducer's guard (see recheckClock).
  const recheckDisabled = recheckClock(state) === state

  return (
    <div>
      <h3 style={HEADING}>Preflight checks</h3>
      <ul style={LIST}>
        {preflightChecks(state).map((check, i) => {
          const { id, label } = check
          const status = state.install.preflight[id]
          return (
            <li key={id} style={{ ...ROW, borderTop: i === 0 ? 'none' : '1px solid var(--border)' }}>
              <div style={ROW_LINE}>
                <span>{label}</span>
                <Result status={status} passDetail={passDetailOf(state, check)} />
              </div>
              {status === 'warn' && <FixNote recheckDisabled={recheckDisabled} />}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
