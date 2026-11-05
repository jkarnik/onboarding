import type { MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  applyLiveMonitor, discardLiveMonitor, liveMonitorAction, startDiscovery,
} from '../logic/discovery'
import type { LiveMonitorAction } from '../logic/discovery'
import { liveSaveLine } from '../logic/history'
import { startDiscoveryProblem } from '../logic/monitor'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { SETUP_NOTES } from '../notes/setupNotes'
import { ExclusionRules } from '../review/ExclusionRules'
import { CredentialsSection } from './CredentialsSection'
import { FlowSyslogSection } from './FlowSyslogSection'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'
import { TargetsSection } from './TargetsSection'

// What the footer's main button says once monitoring has started, by what pressing it would do.
const LIVE_LABEL: Record<LiveMonitorAction, string> = {
  discover: 'Discover it now',
  save: 'Save changes',
  none: 'Continue',
}

// The footer once monitoring has started, where step 2 is saved and not started over. Its main button is
// worded by what pressing it would do (liveMonitorAction): "Discover it now" when ranges or addresses were
// added, which are scanned at once, "Save changes" for any other change, and plain "Continue" to step 3
// when there is nothing to save. Beside it, quiet, is what pressing does or why it is off, and the button
// points to it. On, that is a line saying the change applies at once and what changes (liveSaveLine). Off,
// it is the problem Start discovery would show, because a step 2 that can't be saved can't be gone on
// from either. Pressing a button that saves applies the change to the running agents and opens the setup
// summary, not step 3, telling it the save came from What to monitor so it can move the focus there. It
// never starts a discovery, so what was found stays found. "Discard changes" stands beside it whenever
// there is a change to drop, which includes a step 2 that can't be saved, and puts step 2 back to the
// answers saved last (discardLiveMonitor). Dropping the change takes that button off the page, and the
// focus with it, so the focus moves to the main button. That button can be off at that moment, which is
// why the footer is told to hold the focus (aria-disabled and not disabled: a disabled button can't hold
// it). It is the same button whatever its label, so the focus stays on it when the label turns to
// Continue. This is its own component because only it needs the router, which the footer of a setup in
// progress does not.
function LiveFooter({ onBack, onContinue, problem }: StepProps & { problem: string | null }) {
  const state = useNetworkAgent()
  const navigate = useNavigate()
  const action = liveMonitorAction(state)
  const canDiscard = action !== 'none' || discardLiveMonitor(state) !== state

  const press = () => {
    if (action === 'none') {
      onContinue()
      return
    }
    updateState(applyLiveMonitor)
    navigate(SETUP_SUMMARY_PATH, { state: { focus: 'monitor' } })
  }

  // The main button is the first on its side of the footer, and this one stands after it there. It is
  // found before the change is made, because dropping the change takes this button off the page.
  const discard = (event: MouseEvent<HTMLButtonElement>) => {
    const main = event.currentTarget.parentElement?.querySelector('button')
    updateState(discardLiveMonitor)
    main?.focus()
  }

  return (
    <StepFooter
      onBack={onBack}
      onContinue={press}
      continueLabel={LIVE_LABEL[action]}
      reason={problem}
      note={liveSaveLine(state)}
      holdFocus
      extra={canDiscard && <Button variant="ghost" onClick={discard}>Discard changes</Button>}
    />
  )
}

// Step 2: what to scan and never scan, the exclusion rules, which credentials to try, and whether to collect
// flow and syslog, with how many of each to expect. The rules are step 4's card, in a card of their own
// under the one with Never scan, and they are one list, so a rule added here is the one step 4 shows. A note
// is pinned to one element, and Never scan is a box inside the first card and not a card of its own, so the
// note on Never scan and the rules goes round the two cards together. The note on the credentials goes round
// their card, and the one on the volumes is pinned by the Flow and syslog section itself.
// Its footer's Continue is Start discovery, which unlocks when startDiscoveryProblem has nothing left to say,
// and until then the footer shows that problem beside it. Pressing it starts discovery over a snapshot of
// this step, and only then moves on, so the snapshot is saved before the page saves step 3 as the place to
// resume. Pressing it again after changing the ranges, the never-scan list or the credentials starts a new
// discovery and takes a setup that had moved past step 3 back to it; a changed flow or syslog answer or
// volume only updates the snapshot. Once monitoring has started the footer saves instead (see LiveFooter).
export function StepMonitor({ onBack, onContinue }: StepProps) {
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
        Discovery needs the ranges to scan and the credentials to try, and the volume of any flow or syslog you
        collect.
      </p>
      <Noted note={SETUP_NOTES.monitorExclusions}>
        <TargetsSection />
        <ExclusionRules />
      </Noted>
      <Noted note={SETUP_NOTES.monitorCredentials}>
        <CredentialsSection />
      </Noted>
      <FlowSyslogSection />
      {state.golive.started ? (
        <LiveFooter onBack={onBack} onContinue={onContinue} problem={problem} />
      ) : (
        <StepFooter
          onBack={onBack}
          onContinue={startAndContinue}
          continueLabel="Start discovery"
          reason={problem}
        />
      )}
    </section>
  )
}
