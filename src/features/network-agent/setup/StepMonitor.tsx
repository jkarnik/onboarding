import { useId, useRef } from 'react'
import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  applyLiveMonitor, discardLiveMonitor, liveMonitorAction, startDiscovery,
} from '../logic/discovery'
import { liveSaveLine } from '../logic/history'
import { startDiscoveryProblem } from '../logic/monitor'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { CredentialsSection } from './CredentialsSection'
import { ListenersSection } from './ListenersSection'
import type { StepProps } from './SetupPage'
import { TargetsSection } from './TargetsSection'

const NO_CHANGES = 'No changes to save.'

// The row the step's button stands in, with the reason it is off beside it in quiet words. The row
// wraps, so a line that takes the whole width goes under the buttons.
const ACTION_ROW: CSSProperties = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }
const REASON: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// What pressing the live button does, in the same quiet words, on a row of its own under the buttons.
const PRESS_LINE: CSSProperties = { ...REASON, flexBasis: '100%' }

// The box the live button stands in. When the button is off the box dims it, as Button dims a disabled
// one: the button is off with aria-disabled and not the disabled attribute, so it can still hold the
// focus that Discard changes hands it (a disabled button cannot).
const MAIN_BOX: CSSProperties = { display: 'inline-flex' }
const MAIN_BOX_OFF: CSSProperties = { ...MAIN_BOX, opacity: 0.5 }

// The button once monitoring has started, where step 2 is saved and not started over. It is worded by
// what pressing it would do (liveMonitorAction): "Discover it now" when ranges or addresses were
// added, which are scanned at once, "Save changes" for any other change, and off when there is
// nothing to save. Beside it, quiet, is what the button does or why it is off, and the button points to
// it. On, that is a line saying the change applies at once and what changes (liveSaveLine), under the
// buttons. Off, it is that nothing changed or, when step 2 can't be saved, the problem Start discovery
// would show. Pressing the button applies the change to the running agents and opens the setup summary,
// not step 3, telling it the save came from What to monitor so it can move the focus there. It never
// starts a discovery, so what was found stays found. "Discard changes" stands beside it whenever
// there is a change to drop, which includes a step 2 that can't be saved, and puts step 2 back to the
// answers saved last (discardLiveMonitor). Dropping the change takes that button off the page, and the
// focus with it, so the focus moves to the main button. That button is off by then, which is why an
// off button is aria-disabled and not disabled: a disabled button can't hold the focus. A press of an
// off button does nothing. This is its own component because only it needs the router, which the
// button of a setup in progress does not.
function SaveChanges({ problem }: { problem: string | null }) {
  const state = useNetworkAgent()
  const navigate = useNavigate()
  const noteId = useId()
  const mainBox = useRef<HTMLSpanElement>(null)
  const action = liveMonitorAction(state)
  const off = action === 'none'
  const note = off ? (problem ?? NO_CHANGES) : liveSaveLine(state)
  const canDiscard = !off || discardLiveMonitor(state) !== state

  const save = () => {
    if (off) return
    updateState(applyLiveMonitor)
    navigate(SETUP_SUMMARY_PATH, { state: { focus: 'monitor' } })
  }

  const discard = () => {
    updateState(discardLiveMonitor)
    mainBox.current?.querySelector('button')?.focus()
  }

  const noteText = note !== null && (
    <span id={noteId} style={off ? REASON : PRESS_LINE}>{note}</span>
  )

  return (
    <>
      <span ref={mainBox} style={off ? MAIN_BOX_OFF : MAIN_BOX}>
        <Button
          aria-disabled={off ? true : undefined}
          aria-describedby={note !== null ? noteId : undefined}
          onClick={save}
        >
          {action === 'discover' ? 'Discover it now' : 'Save changes'}
        </Button>
      </span>
      {off && noteText}
      {canDiscard && <Button variant="ghost" onClick={discard}>Discard changes</Button>}
      {!off && noteText}
    </>
  )
}

// Step 2: what to scan, which credentials to try, and whether to collect flow and syslog. Start
// discovery unlocks when startDiscoveryProblem has nothing left to say, and until then it shows
// that problem beside the button. Pressing it starts discovery over a snapshot of this step, and
// only then moves on, so the snapshot is saved before the page saves step 3 as the place to resume.
// Pressing it again after changing the ranges, the never-scan list or the credentials starts a new
// discovery and takes a setup that had moved past step 3 back to it; a changed flow or syslog
// answer only updates the snapshot. Once monitoring has started the button saves instead (see
// SaveChanges), in the same place and look.
export function StepMonitor({ onContinue }: StepProps) {
  const state = useNetworkAgent()
  const problem = startDiscoveryProblem(state)

  const startAndContinue = () => {
    updateState(startDiscovery)
    onContinue()
  }

  return (
    <section style={{ maxWidth: 640 }}>
      <h2 style={{ margin: '0 0 8px' }}>Tell us what to monitor</h2>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>
        Nothing else is needed before discovery: the ranges to scan and the credentials to try.
      </p>
      <TargetsSection />
      <CredentialsSection />
      <ListenersSection />
      <div style={ACTION_ROW}>
        {state.golive.started ? (
          <SaveChanges problem={problem} />
        ) : (
          <>
            <Button disabled={problem !== null} onClick={startAndContinue}>Start discovery</Button>
            {problem !== null && <span style={REASON}>{problem}</span>}
          </>
        )}
      </div>
    </section>
  )
}
