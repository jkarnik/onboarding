import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  applyLiveMonitor, discardLiveMonitor, liveMonitorAction, startDiscovery,
} from '../logic/discovery'
import type { LiveMonitorAction } from '../logic/discovery'
import { liveSaveLine } from '../logic/history'
import { startDiscoveryProblem, unfinishedCredentialProblem } from '../logic/monitor'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { SETUP_NOTES } from '../notes/setupNotes'
import { IpExclusions } from '../review/ExclusionRules'
import { ClusterScreen } from './ClusterScreen'
import { ClustersSection } from './ClustersSection'
import { CredentialsSection } from './CredentialsSection'
import { FlowSyslogSection } from './FlowSyslogSection'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'
import { TargetsSection } from './TargetsSection'

// The 20px under the cards of ranges and exclusions and of credentials is on a box outside their notes, as
// the volumes' is (FlowSyslogSection), and not on the last card inside. A note's card follows what it notes
// inside the note's box, so a margin on that card would keep the note's card 20px off, where a card sits 8px
// under what it notes. The ranges card keeps its own 20px above the exclusions card: they share one box.
const SPACE: CSSProperties = { margin: '0 0 20px' }

// What the footer's main button says once the first discovery is done, by what pressing it would do: once
// live, and in setup, where a change that scans nothing new is applied on the way on to step 3.
const LIVE_LABEL: Record<LiveMonitorAction, string> = {
  discover: 'Discover the new ranges',
  save: 'Save changes',
  none: 'Continue',
}
const SETUP_LABEL: Record<LiveMonitorAction, string> = { ...LIVE_LABEL, save: 'Continue' }

// The footer once the first discovery is done, where step 2 is saved and not started over, before go live
// as after. Its main button is worded by what pressing it would do (liveMonitorAction): "Discover the new
// ranges" when ranges or addresses were added, which are scanned on their own at once, then once live "Save
// changes" for any other change, and plain "Continue" to step 3 when there is nothing to save. Under the
// buttons, quiet and on the right, is what pressing does or why it is off, and the button points to it. On,
// once live, that is a line saying the change applies at once and what changes (liveSaveLine); before go live
// nothing runs yet for it to apply to, so there is none. Off, it is the problem Start discovery would show,
// because a step 2 that can't be saved can't be gone on from either; and once live, the buttons that apply a
// change ("Save changes" and "Discover the new ranges") are off too while any credential is unfinished, with
// the reason that says to finish or remove it (unfinishedCredentialProblem), though Start discovery would let
// one stand beside a complete one. Once live, pressing a button that saves applies the change to the running
// agents and opens the setup summary, not step 3, telling it the save came from What to monitor so it can move
// the focus there. Before go live any change that scans nothing new reads "Continue", and either label applies
// the change and opens step 3, which shows the scan of what was added. It never starts a discovery, so what
// was found stays found. "Discard changes" stands beside it whenever dropping would change step 2, which
// includes a step 2 that can't be saved, and puts step 2 back to the answers saved last (discardLiveMonitor).
// A credential can't be put back, since the saved answers keep no secrets, so an edit of one, or a move of one
// to or from a secret manager, waits for the main button and shows no Discard changes of its own: a button
// that changed nothing would read as broken. Dropping the change takes that button off the page, and the focus
// with it, so the focus moves to the main button. That button can be off at that moment, which is why the
// footer is told to hold the focus (aria-disabled and not disabled: a disabled button can't hold it). It is
// the same button whatever its label, so the focus stays on it when the label turns to Continue. This is its
// own component because only it needs the router, which the footer of a setup whose first discovery is not
// done does not.
function LiveFooter({ onBack, onContinue, problem }: StepProps & { problem: string | null }) {
  const state = useNetworkAgent()
  const navigate = useNavigate()
  const live = state.golive.started
  const action = liveMonitorAction(state)
  const canDiscard = discardLiveMonitor(state) !== state
  // Once live, the button that applies the change, Save changes or Discover the new ranges, is off while any
  // credential is unfinished, the setup's or a cluster's own: applying drops it from the tried list, and the
  // devices that answered to it would answer to nothing. Before go live Continue keeps Start discovery's rule.
  const reason = problem ?? (live && action !== 'none' ? unfinishedCredentialProblem(state) : null)

  const press = () => {
    if (action === 'none') {
      onContinue()
      return
    }
    updateState(applyLiveMonitor)
    if (live) navigate(SETUP_SUMMARY_PATH, { state: { focus: 'monitor' } })
    else onContinue()
  }

  // The main button is found by the mark StepFooter puts on its Continue, on the side of the footer where
  // this one stands too. It is found before the change is made, because dropping the change takes this
  // button off the page.
  const discard = (event: MouseEvent<HTMLButtonElement>) => {
    const main = event.currentTarget.parentElement?.querySelector<HTMLElement>('[data-continue]')
    updateState(discardLiveMonitor)
    main?.focus()
  }

  return (
    <StepFooter
      onBack={onBack}
      onContinue={press}
      continueLabel={(live ? LIVE_LABEL : SETUP_LABEL)[action]}
      reason={reason}
      note={liveSaveLine(state)}
      holdFocus
      lineBelow
      extra={canDiscard && <Button variant="ghost" onClick={discard}>Discard changes</Button>}
    />
  )
}

// Step 2: what to scan and never scan, the IP exclusions, which credentials to try, and whether to collect
// flow and syslog, with how many of each to expect. The IP exclusions are the rules by range of the one
// list of exclusion rules that step 4 reads, in a card of their own under the one with Never scan, so one
// added here is the one step 4 counts. A note is pinned to one element, and Never scan is a box inside the
// first card and not a card of its own, so the note on Never scan and the IP exclusions goes round the two
// cards together. The note on the credentials goes round their card, and the ones on the volumes and the
// traps question are pinned by the Also collect section itself, and the one on the clusters by their
// section.
// Its footer's Continue is Start discovery, which unlocks when startDiscoveryProblem has nothing left to say,
// and until then the footer shows that problem beside it. Pressing it starts discovery over a snapshot of
// this step, and only then moves on, so the snapshot is saved before the page saves step 3 as the place to
// resume. Pressing it again while the discovery runs, after changing the ranges, the never-scan list or the
// credentials, starts it again; a changed flow or syslog answer or volume only updates the snapshot. Once the
// first discovery is done the footer saves instead, and Start discovery is not offered again (see LiveFooter).
// `saves` picks the footer that saves: it is true once the first discovery is done, and also once monitoring
// has started, even if the discovery is not marked done, because Start discovery would run the discovery over
// again and a running fleet would lose the devices it monitors.
// An advanced setup also lists its clusters after those questions (ClustersSection). Adding or editing one
// opens the cluster's own screen in place of all of step 2 (ClusterScreen). It is a view inside the step and
// not a route, because it opens only from here and a reload has no use for it, so which cluster is open is
// React state of this page and is not saved. Everything step 2 answers is in the store, so closing the
// screen brings step 2 back as it was, an edit that is waiting for the footer's save included. The button
// that opened the screen goes off the page with the rest of step 2, so when the screen closes, saved or not,
// the focus goes back to the button that opened it: the Edit with the cluster's id as its `data-cluster-open`,
// or Add cluster, which has its own `data-cluster-add` (a cluster named "New" has the id `new`, which Add
// cluster must not share). Opening the screen moves the focus to its own heading (ClusterScreen).
export function StepMonitor({ onBack, onContinue }: StepProps) {
  const state = useNetworkAgent()
  const problem = startDiscoveryProblem(state)
  const saves = state.golive.started || state.discovery.status === 'done'
  const [open, setOpen] = useState<{ id: string | null } | null>(null)
  const page = useRef<HTMLElement>(null)
  // The cluster the open screen came from (null for Add cluster), until the focus has gone back to its button.
  const openedFrom = useRef<{ id: string | null } | null>(null)

  const openCluster = (id: string | null) => {
    openedFrom.current = { id }
    setOpen({ id })
  }

  useEffect(() => {
    if (open !== null || openedFrom.current === null) return
    const { id } = openedFrom.current
    const back = id === null
      ? page.current?.querySelector<HTMLElement>('[data-cluster-add]')
      : [...(page.current?.querySelectorAll<HTMLElement>('[data-cluster-open]') ?? [])].find((b) => b.dataset.clusterOpen === id)
    openedFrom.current = null
    back?.focus()
  }, [open])

  const startAndContinue = () => {
    updateState(startDiscovery)
    onContinue()
  }

  if (open !== null) return <ClusterScreen clusterId={open.id} onClose={() => setOpen(null)} />

  return (
    <section ref={page} style={{ maxWidth: 640 }}>
      <h2 style={{ margin: '0 0 8px' }}>Tell us what to monitor</h2>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>
        Discovery needs the ranges to scan and the credentials to try, and the volume of any flow or syslog you
        collect.
      </p>
      <div style={SPACE}>
        <Noted note={SETUP_NOTES.monitorExclusions}>
          <TargetsSection />
          <IpExclusions />
        </Noted>
      </div>
      <div style={SPACE}>
        <Noted note={SETUP_NOTES.monitorCredentials}>
          <CredentialsSection />
        </Noted>
      </div>
      <FlowSyslogSection />
      {state.mode === 'advanced' && <ClustersSection onOpen={openCluster} />}
      {saves ? (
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
