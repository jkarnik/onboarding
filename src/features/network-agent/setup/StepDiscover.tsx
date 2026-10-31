import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { discoveryView } from '../logic/discovery'
import { setupPath } from '../logic/setup'
import { DiscoveryProgress } from './DiscoveryProgress'
import { NewDeviceTypesPanel } from './NewDeviceTypesPanel'
import { SendersPanel } from './SendersPanel'
import { SeparateNetworkCallout } from './SeparateNetworkCallout'
import type { StepProps } from './SetupPage'

const LEAD = 'Finding the devices in your ranges and matching each one to a profile.'
const RUNNING_NOTE = 'Discovery keeps running if you leave this page. Come back any time to see where it is.'
const NOT_STARTED = "Discovery hasn't started yet."

// The finished banner: a card like the panels under it, with a green edge on the left. The left
// border comes after the shorthand so that it wins on that side. The words take the room the button
// leaves, and the button drops under them on a narrow screen.
const BANNER: CSSProperties = {
  margin: '0 0 20px', padding: '12px 20px',
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--green)',
}

const CHECK: CSSProperties = { color: 'var(--green)', fontWeight: 600 }

const SUMMARY: CSSProperties = { flex: '1 1 240px', margin: 0 }

const RUNNING: CSSProperties = { margin: '0 0 20px', color: 'var(--muted)' }

// The notes about ranges that look like separate networks, one under the other.
const NOTES: CSSProperties = { margin: '0 0 20px', display: 'grid', gap: 12 }

// Progress on the left, the side panels on the right. Each column takes the height of its own
// cards, so a long list of new device types does not stretch the progress card.
const GRID: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)', gap: 20, alignItems: 'start',
}

const SIDE: CSSProperties = { display: 'grid', gap: 20 }

// What the step says once discovery is done: the view's summary, and the way on to step 4. The mark
// is only decoration, because the summary already says the discovery finished.
function FinishedBanner({ summary, onContinue }: { summary: string; onContinue: () => void }) {
  return (
    <div role="status" style={BANNER}>
      <span aria-hidden="true" style={CHECK}>✓</span>
      <p style={SUMMARY}>{summary}</p>
      <Button onClick={onContinue}>Continue to Review and customize</Button>
    </div>
  )
}

// Step 3 with no discovery to show. Starting one is step 2's button, so the way out is back to it.
function NotStarted() {
  const navigate = useNavigate()
  return (
    <div>
      <p style={{ margin: '0 0 12px' }}>{NOT_STARTED}</p>
      <Button variant="ghost" onClick={() => navigate(setupPath('monitor'))}>Back to What to monitor</Button>
    </div>
  )
}

// Step 3: finding the devices in the ranges chosen in step 2 and matching each to a profile. It lays
// out the pieces and decides which of them to show, and works nothing out itself: the banner line and
// the ranges to call out come from discoveryView, and each panel reads its own numbers. The app's
// clock (NetworkAgentRuntime) ticks discovery, so the screen is a view of the saved ticks: leaving it
// stops nothing, and coming back finds it where it got to. Step 4 is reached through the banner once
// the discovery is done. With no discovery started, none of the panels would have anything but zeros
// to show, so the step offers the way back to step 2 instead.
export function StepDiscover({ onContinue }: StepProps) {
  const state = useNetworkAgent()
  const { status } = state.discovery
  const { summary, separateNetworks } = discoveryView(state)

  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Discover</h2>
      <p style={{ margin: '0 0 16px', color: 'var(--muted)' }}>{LEAD}</p>
      {status === 'idle' ? (
        <NotStarted />
      ) : (
        <>
          {status === 'done' ? (
            <FinishedBanner summary={summary} onContinue={onContinue} />
          ) : (
            <p style={RUNNING}>{RUNNING_NOTE}</p>
          )}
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
    </section>
  )
}
