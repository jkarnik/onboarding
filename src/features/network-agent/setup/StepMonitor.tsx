import { useId } from 'react'
import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { applyLiveMonitor, liveMonitorAction, startDiscovery } from '../logic/discovery'
import { startDiscoveryProblem } from '../logic/monitor'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { CredentialsSection } from './CredentialsSection'
import { ListenersSection } from './ListenersSection'
import type { StepProps } from './SetupPage'
import { TargetsSection } from './TargetsSection'

const NO_CHANGES = 'No changes to save.'

// The row the step's button stands in, with the reason it is off beside it in quiet words.
const ACTION_ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12 }
const REASON: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The button once monitoring has started, where step 2 is saved and not started over. It is worded by
// what pressing it would do (liveMonitorAction): "Discover it now" when ranges or addresses were
// added, which are scanned at once, "Save changes" for any other change, and off when there is
// nothing to save. The reason it is off stands beside it and the button points to it: that nothing
// changed or, when step 2 can't be saved, the problem Start discovery would show. Pressing it
// applies the change to the running agents and opens the setup summary, not step 3. It never starts a
// discovery, so what was found stays found. This is its own component because only it needs the
// router, which the button of a setup in progress does not.
function SaveChanges({ problem }: { problem: string | null }) {
  const state = useNetworkAgent()
  const navigate = useNavigate()
  const reasonId = useId()
  const action = liveMonitorAction(state)
  const reason = action === 'none' ? (problem ?? NO_CHANGES) : null

  const save = () => {
    updateState(applyLiveMonitor)
    navigate(SETUP_SUMMARY_PATH)
  }

  return (
    <>
      <Button
        disabled={action === 'none'}
        aria-describedby={reason !== null ? reasonId : undefined}
        onClick={save}
      >
        {action === 'discover' ? 'Discover it now' : 'Save changes'}
      </Button>
      {reason !== null && <span id={reasonId} style={REASON}>{reason}</span>}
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
