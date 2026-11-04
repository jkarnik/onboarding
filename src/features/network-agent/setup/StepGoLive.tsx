import { useId, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { CopyButton } from '../../../components/ui/CopyButton'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { installCommand } from '../data/sampleData'
import { CollectorTable } from '../golive/CollectorTable'
import { MachineCards } from '../golive/MachineCards'
import { canStartMonitoring, startMonitoring } from '../logic/golive'
import { collectorPlan } from '../logic/plan'
import { planHeader, sizingNotes, startLabel } from '../logic/planText'
import { joinToken } from '../logic/recovery'
import { setupPath } from '../logic/setup'
import type { NetworkAgentState } from '../types'
import type { StepProps } from './SetupPage'

const STILL_RUNNING = 'Discovery is still running.'
// The note for a plan with nothing to monitor is these words, then a link to step 4 named for the
// step, then a full stop.
const NO_DEVICES = 'There are no devices to monitor. Choose what to monitor in'
const REVIEW_LABEL = 'Review and customize'
const STARTED = 'Monitoring has started. Collectors on machines that join later start on their own.'
const COPY_LABEL = 'Copy install command for more machines'
const DASHBOARD_LABEL = 'Go to the network dashboard'
const RESIZE_LABEL = 'Change polling or metrics'

// Where the polling interval and the metrics of a profile are set: the Profiles tab of step 4.
// Changing either there re-sizes this plan.
const RESIZE_PATH = `${setupPath('review')}?tab=profiles`

// The network dashboard is the app's home page, the Summary page of the Network section.
const DASHBOARD_PATH = '/'

// As wide as the Discover and Unrecognized steps: the four machine cards fit side by side and the
// table has the room it asks for.
const PAGE: CSSProperties = { maxWidth: 1040 }

// The plan in one line, in bold, right under the step's heading.
const HEADLINE: CSSProperties = { margin: 0, fontWeight: 700 }

const SUBHEADING: CSSProperties = { margin: '24px 0 8px', fontSize: 15 }

// The notes on how the plan was sized stop at a line length that reads well, while the cards and the
// table under them use the whole width.
const NOTES: CSSProperties = { margin: 0, paddingLeft: 20, maxWidth: 720, fontSize: 14 }

const NOTE_ITEM: CSSProperties = { padding: '3px 0' }

// A link in the text: the blue of the other links in the app, with no underline.
const LINK: CSSProperties = { color: 'var(--blue)', textDecoration: 'none' }

// The link to the dashboard is the way on once monitoring has started, so it takes the look of the
// solid button that the start had before it: the primary look of Button itself.
const PRIMARY_LINK: CSSProperties = buttonLinkStyle('primary')

const FOOTER: CSSProperties = { marginTop: 24 }

// The actions in a row that wraps on a narrow screen. They stand at the top of the row, because the
// start can have a note under it.
const ACTIONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 }

// Says why the start is off, in the same quiet words as the note beside Start discovery in step 2.
const WHY_OFF: CSSProperties = { margin: '6px 0 0', color: 'var(--muted)', fontSize: 13 }

const STARTED_LINE: CSSProperties = { margin: '0 0 12px' }

// Why the start is off, as the words for a note under the button, or nothing when there is no reason
// to give. While discovery is not done the plan is still being found. Once it is done and the plan
// has no collector, there is nothing to monitor (every device ignored, say), and the way out is to
// choose again in step 4, so the note links there.
function whyOff(state: NetworkAgentState): ReactNode {
  if (state.discovery.status !== 'done') return STILL_RUNNING
  if (collectorPlan(state).collectors.length > 0) return null
  return <>{NO_DEVICES} <Link to={setupPath('review')} style={LINK}>{REVIEW_LABEL}</Link>.</>
}

// The button that starts monitoring, worded by the plan: what fits now while some collector still
// has no machine, the whole plan once every collector has one. It is off until the plan can start
// something. When there is a reason it is off, a note under the button gives it (see `whyOff`), and
// the button points to the note for a screen reader.
function StartAction() {
  const state = useNetworkAgent()
  const noteId = useId()
  const why = whyOff(state)

  return (
    <div>
      <Button
        disabled={!canStartMonitoring(state)}
        aria-describedby={why ? noteId : undefined}
        onClick={() => updateState(startMonitoring)}
      >
        {startLabel(state)}
      </Button>
      {why && <p id={noteId} style={WHY_OFF}>{why}</p>}
    </div>
  )
}

// What the customer can do at the foot of the page. Before monitoring starts: start what fits now.
// After, there is no second start. A line says monitoring has started and that collectors on
// machines that join later start on their own, and a link leads to the dashboard. The line goes in a
// status region that is on the page from the start, because a screen reader announces what is
// written into a region and not a region that arrives already filled. Copying the install command,
// to add machines, is there both before and after: it is the same command as in step 1, with the
// real token, and the token is never written on the screen. The token is the one that works now
// (joinToken): the first install's, or the replacement's once a replacement has been asked for, because
// the old one no longer works. Start takes itself off the page when it is used, and the focus with it,
// so when monitoring starts with the page open the focus moves to the link that takes its place, and a
// keyboard user keeps their place on the page. A page opened after the start leaves the focus alone.
function Actions() {
  const state = useNetworkAgent()
  const { golive } = state
  const dashboardLink = useRef<HTMLAnchorElement>(null)
  const wasStarted = useRef(golive.started)

  // A layout effect, so the focus moves as soon as the link is on the page, before the browser can
  // drop it. It acts only on the change from not started to started, and the ref holds what it was
  // before, so the page the step opens with does not count.
  useLayoutEffect(() => {
    if (golive.started && !wasStarted.current) dashboardLink.current?.focus()
    wasStarted.current = golive.started
  }, [golive.started])

  return (
    <div style={FOOTER}>
      <div role="status">
        {golive.started && <p style={STARTED_LINE}>{STARTED}</p>}
      </div>
      <div style={ACTIONS}>
        {golive.started ? (
          <Link ref={dashboardLink} to={DASHBOARD_PATH} style={PRIMARY_LINK}>{DASHBOARD_LABEL}</Link>
        ) : (
          <StartAction />
        )}
        <CopyButton text={installCommand(joinToken(state))} label={COPY_LABEL} />
      </div>
    </div>
  )
}

// Step 6, the last one: the collector plan for the devices discovery found, and the start. From the
// top: the plan in a line, how it was sized, the machines it runs on, the collectors on them, and the
// actions. The plan is not saved. The step works nothing out: the logic works the plan out from the
// devices, how they are monitored and the machines that have joined, and the step lays out what the
// logic says. So the page follows a machine that joins, the start and the ticks that bring the
// collectors up, and a new polling interval or metrics from step 4, which re-size the plan. Nothing
// comes after this step, so it has no Continue.
export function StepGoLive(_: StepProps) {
  const state = useNetworkAgent()
  const sizedId = useId()

  return (
    <section style={PAGE}>
      <h2 style={{ margin: '0 0 8px' }}>Go live</h2>
      <p style={HEADLINE}>{planHeader(state)}</p>
      <h3 id={sizedId} style={SUBHEADING}>How this was sized</h3>
      <ul aria-labelledby={sizedId} style={NOTES}>
        {sizingNotes(state).map((note, i) => <li key={i} style={NOTE_ITEM}>{note}</li>)}
      </ul>
      <p style={{ margin: '8px 0 0' }}>
        <Link to={RESIZE_PATH} style={LINK}>{RESIZE_LABEL}</Link>
      </p>
      <h3 style={SUBHEADING}>Machines</h3>
      <MachineCards />
      <h3 style={SUBHEADING}>Collectors</h3>
      <CollectorTable />
      <Actions />
    </section>
  )
}
