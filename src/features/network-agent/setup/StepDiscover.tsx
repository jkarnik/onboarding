import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { discoveryView } from '../logic/discovery'
import { SETUP_STEPS, setupPath, stepIndex } from '../logic/setup'
import { scanLine } from '../logic/setupSummary'
import type { SetupStepKey } from '../types'
import { DiscoveryProgress } from './DiscoveryProgress'
import { NewDeviceTypesPanel } from './NewDeviceTypesPanel'
import { SendersPanel } from './SendersPanel'
import { SeparateNetworkCallout } from './SeparateNetworkCallout'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

const LEAD = 'Finding the devices in your ranges and matching each one to a profile.'
const RUNNING_NOTE = 'Discovery keeps running if you leave this page. Come back any time to see where it is.'
const NOT_STARTED = "Discovery hasn't started yet."

// What the footer's Continue says beside it until the discovery is done.
const STILL_RUNNING = 'Discovery is still running.'
const START_FIRST = 'Start discovery in step 2 first.'

// A button names the step it leads to by that step's own label, so the words follow SETUP_STEPS.
const labelOf = (key: SetupStepKey) => SETUP_STEPS[stepIndex(key)].label
const CONTINUE = `Continue to ${labelOf('exclude')}`
const BACK = `Back to ${labelOf('monitor')}`

// The row that holds the status region and, once the discovery is done, the way on. While the scan
// runs it is only the note. The status region takes the room the button leaves, and the button drops
// under it on a narrow screen.
const ROW: CSSProperties = {
  margin: '0 0 20px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
}

// The finished banner: the row as a card like the panels under it, with a green edge on the left.
// The left border comes after the shorthand so that it wins on that side.
const BANNER: CSSProperties = {
  ...ROW, padding: '12px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--green)',
}

const REGION: CSSProperties = { flex: '1 1 240px', display: 'flex', alignItems: 'center', gap: 12 }

const CHECK: CSSProperties = { color: 'var(--green)', fontWeight: 600 }

const SUMMARY: CSSProperties = { margin: 0 }

const RUNNING: CSSProperties = { margin: 0, color: 'var(--muted)' }

// The line about a scan of added ranges, under the summary, in the note's quiet words.
const SCAN: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)' }

// The notes about ranges that look like separate networks, one under the other.
const NOTES: CSSProperties = { margin: '0 0 20px', display: 'grid', gap: 12 }

// Progress on the left, the side panels on the right. Each column takes the height of its own
// cards, so a long list of new device types does not stretch the progress card.
const GRID: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)', gap: 20, alignItems: 'start',
}

const SIDE: CSSProperties = { display: 'grid', gap: 20 }

// What the step says about the discovery, in one status region. The region is on the page from the
// moment discovery has started, because a screen reader announces a change inside a region and not
// one that arrives already filled. It holds the note while the scan runs, and the same element then
// takes the mark and the view's summary, which is what gets announced. The mark is only decoration,
// because the summary already says the discovery finished. Once done, the way on to step 4 sits
// beside the region, not in it, so that it is not read out with the summary. A range added in step 2
// after that is scanned on its own (see "Live editing of step 2" in discovery.ts), and what that scan
// says, in the setup summary's words (scanLine), goes under the summary in the same region, so that
// its end is announced too.
function DiscoveryStatus({ done, summary, scan, onContinue }: {
  done: boolean; summary: string; scan: string | null; onContinue: () => void
}) {
  return (
    <div style={done ? BANNER : ROW}>
      <div role="status" style={REGION}>
        {done && <span aria-hidden="true" style={CHECK}>✓</span>}
        <div>
          <p style={done ? SUMMARY : RUNNING}>{done ? summary : RUNNING_NOTE}</p>
          {scan !== null && <p style={SCAN}>{scan}</p>}
        </div>
      </div>
      {done && <Button onClick={onContinue}>{CONTINUE}</Button>}
    </div>
  )
}

// Step 3 with no discovery to show. Starting one is step 2's button, so the way out is back to it.
function NotStarted() {
  const navigate = useNavigate()
  return (
    <div>
      <p style={{ margin: '0 0 12px' }}>{NOT_STARTED}</p>
      <Button variant="ghost" onClick={() => navigate(setupPath('monitor'))}>{BACK}</Button>
    </div>
  )
}

// Step 3: finding the devices in the ranges chosen in step 2 and matching each to a profile. It lays
// out the pieces and decides which of them to show, and works nothing out itself: the banner line and
// the ranges to call out come from discoveryView, the line about a scan of added ranges from the setup
// summary's scanLine, and each panel reads its own numbers. The app's
// clock (NetworkAgentRuntime) ticks discovery, so the screen is a view of the saved ticks: leaving it
// stops nothing, and coming back finds it where it got to. Step 4 is reached through the banner once
// the discovery is done, and through the footer's Continue, which waits for the same thing and says
// what it is waiting for. With no discovery started, none of the panels would have anything but zeros
// to show, so the step offers the way back to step 2 instead.
export function StepDiscover({ onBack, onContinue }: StepProps) {
  const state = useNetworkAgent()
  const { status } = state.discovery
  const { summary, separateNetworks } = discoveryView(state)
  const reason = status === 'done' ? null : status === 'idle' ? START_FIRST : STILL_RUNNING

  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Discover</h2>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>{LEAD}</p>
      {status === 'idle' ? (
        <NotStarted />
      ) : (
        <>
          <DiscoveryStatus
            done={status === 'done'}
            summary={summary}
            scan={scanLine(state)}
            onContinue={onContinue}
          />
          {separateNetworks.length > 0 && (
            <div style={NOTES}>
              {separateNetworks.map((network) => (
                <SeparateNetworkCallout key={network.text} network={network} />
              ))}
            </div>
          )}
          <div style={GRID}>
            <DiscoveryProgress />
            <div style={SIDE}>
              <SendersPanel />
              <NewDeviceTypesPanel />
            </div>
          </div>
        </>
      )}
      <StepFooter onBack={onBack} onContinue={onContinue} reason={reason} />
    </section>
  )
}
