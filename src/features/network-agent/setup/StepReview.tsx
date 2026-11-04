import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { setReviewDeferred } from '../logic/devices'
import { listenersInForce } from '../logic/discovery'
import { DevicesTab } from '../review/DevicesTab'
import { FlowTab } from '../review/FlowTab'
import { ProfilesTab } from '../review/ProfilesTab'
import { ReviewTabs } from '../review/ReviewTabs'
import type { StepProps } from './SetupPage'

const LEAD =
  'Check what discovery found and choose how each device is monitored. Every rule you set here also applies to future discoveries.'
const LATER_NOTE = 'Nothing here blocks go live. You can come back from Devices and Profiles.'

// The note's id, which "Do this later" points at as its description.
const NOTE_ID = 'review-later-note'

// The lead stops at a line length that reads well, while the tabs under it use the whole width.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// The way on: the two buttons and the note, side by side and wrapping on a narrow screen. The bar
// stays in view at the bottom of the scrolling page, as the form's buttons do in the tagging rule
// modal, so the buttons are in reach however far down the table or the flow cards go. The page's
// own background hides what scrolls under it. The page keeps 24px of padding below the stuck bar,
// which the background does not reach and the rows would show in, so the shadow fills it.
const FOOTER: CSSProperties = {
  position: 'sticky', bottom: 0,
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
  marginTop: 20, padding: '16px 0', background: 'var(--bg)', borderTop: '1px solid var(--border)',
  boxShadow: '0 24px 0 var(--bg)',
}

const NOTE: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// Step 4: check what discovery found and choose how each device is monitored, in three tabs. Devices
// has the exclusion rules and the table, Profiles has the table of the profiles in use, and Flow has
// the keep-or-drop choices for the flow senders. The tabs do the work and save their own choices, so
// this view only lays them out and leaves the step. Continue and "Do this later" both go on to step
// 5: "Do this later" saves that the customer chose it, and Continue clears that again. Nothing here
// blocks going live. The tabs are ReviewTabs: which one is open is in the address (`?tab=`) and not
// in storage, so a visit with none opens Devices and a link with `?tab=profiles` opens Profiles. That
// link is how the profile editor, opened from a row of the Profiles table, comes back to the tab the
// customer left. Flow is there only while flow is turned on, which is step 2's answer to "Collect
// flow?" (the saved one once live, listenersInForce): with flow off there is nothing to keep or
// drop. The footer stays in view at the bottom.
// "Do this later", and the note that goes with it, are for a setup in progress: once monitoring has
// started this step is opened from the setup summary, there is nothing to put off, and the setup
// frame's link back to the summary stands where the way out was.
export function StepReview({ onContinue }: StepProps) {
  const state = useNetworkAgent()
  const flowOn = listenersInForce(state).flow
  const { golive } = state

  const leave = (deferred: boolean) => {
    updateState((s) => setReviewDeferred(s, deferred))
    onContinue()
  }

  return (
    <section>
      <h2 style={{ margin: '0 0 8px' }}>Review and customize</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <ReviewTabs
        idPrefix="review"
        label="Review and customize"
        tabs={[
          { id: 'devices', label: 'Devices' },
          { id: 'profiles', label: 'Profiles' },
          { id: 'flow', label: 'Flow', show: flowOn },
        ]}
        panels={{
          devices: <DevicesTab />,
          profiles: <ProfilesTab />,
          flow: <FlowTab />,
        }}
      />
      <div style={FOOTER}>
        <Button onClick={() => leave(false)}>Continue</Button>
        {!golive.started && (
          <>
            <Button variant="ghost" aria-describedby={NOTE_ID} onClick={() => leave(true)}>
              Do this later
            </Button>
            <span id={NOTE_ID} style={NOTE}>{LATER_NOTE}</span>
          </>
        )}
      </div>
    </section>
  )
}
