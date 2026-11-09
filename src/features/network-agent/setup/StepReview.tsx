import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { listenersInForce } from '../logic/discovery'
import { FlowTab } from '../review/FlowTab'
import { ProfilesTab } from '../review/ProfilesTab'
import { ReviewTabs } from '../review/ReviewTabs'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

const LEAD = 'Check the profiles in use and choose how often each one polls.'

// The lead stops at a line length that reads well, while the tabs under it use the whole width.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// The bar the footer stands in. It stays in view at the bottom of the scrolling page, as the form's
// buttons do in the tagging rule modal, so the buttons are in reach however far down the table or the
// flow cards go. The page's own background hides what scrolls under it. The page keeps 24px of
// padding below the stuck bar, which the background does not reach and the rows would show in, so
// the shadow fills it. The footer's own line and the room above its buttons are StepFooter's.
const STUCK_BAR: CSSProperties = {
  position: 'sticky', bottom: 0, paddingBottom: 16, background: 'var(--bg)', boxShadow: '0 24px 0 var(--bg)',
}

// Step 5: check the profiles in use and choose how often each polls, in two tabs. Profiles has the
// table of the profiles in use, and Flow has the keep-or-drop choices for the flow senders. The tabs
// do the work and save their own choices, so this view only lays them out and leaves the step. A
// device has no choices of its own: it is monitored the way its profile says, unless it was excluded
// in step 4. The tabs are ReviewTabs: which one is open is in the address (`?tab=`) and not in
// storage, so a visit with none opens Profiles and a link with `?tab=flow` opens Flow. A link with
// `?tab=profiles` is how the profile editor, opened from a row of the Profiles table, comes back to
// the tab the customer left. Flow is there only while flow is turned on, which is the flow answer in
// force (listenersInForce): the saved one once the first discovery is done, live or not. With flow
// off there is nothing to keep or drop. The footer, Back and Continue, stays in view at the bottom.
// Nothing here blocks going live, so Continue is always on and gives no reason, and Back only opens
// the step before and saves nothing.
export function StepReview({ onBack, onContinue }: StepProps) {
  const flowOn = listenersInForce(useNetworkAgent()).flow

  return (
    <section>
      <h2 style={{ margin: '0 0 8px' }}>Review and customize</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <ReviewTabs
        idPrefix="review"
        label="Review and customize"
        tabs={[
          { id: 'profiles', label: 'Profiles' },
          { id: 'flow', label: 'Flow', show: flowOn },
        ]}
        panels={{ profiles: <ProfilesTab />, flow: <FlowTab /> }}
      />
      <div style={STUCK_BAR}>
        <StepFooter onBack={onBack} onContinue={onContinue} />
      </div>
    </section>
  )
}
