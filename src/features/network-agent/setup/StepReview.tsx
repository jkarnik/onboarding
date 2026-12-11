import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { setupPath } from '../logic/setup'
import { PollingDefaults } from '../review/PollingDefaults'
import { ProfilesTable } from '../review/ProfilesTable'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

// A simple setup has no polling per profile, so its lead leaves out choosing how often each one polls.
const LEAD = 'Check the profiles in use and choose how often each one polls.'
const LEAD_SIMPLE = 'Check the profiles in use and how often devices are polled.'

// The lead stops at a line length that reads well, while the panel and the table under it use the
// whole width.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// The bar the footer stands in. It stays in view at the bottom of the scrolling page, as the form's
// buttons do in the tagging rule modal, so the buttons are in reach however far down the table goes.
// The page's own background hides what scrolls under it. The page keeps 24px of padding below the
// stuck bar, which the background does not reach and the rows would show in, so the shadow fills it.
// The footer's own line and the room above its buttons are StepFooter's.
const STUCK_BAR: CSSProperties = {
  position: 'sticky', bottom: 0, paddingBottom: 16, background: 'var(--bg)', boxShadow: '0 24px 0 var(--bg)',
}

// Step 5: how every device is monitored, and the profiles in use, on one screen with no tabs. The
// devices are step 4's, and flow is kept or dropped on the Flow page once it arrives. First the
// defaults, Ping, which is always on, SNMP on or off, how often each runs, and the offline count,
// then the table of the profiles in use, where in an advanced setup a profile can have its own Ping and
// SNMP, and Customize or Edit open it in the profile editor, which leads back here; a simple setup's
// table has none of that, and its lead does not speak of it. The Profiles page is the
// same screen, with the same panel and table. They save every change as it is made and the plan in
// step 6 re-sizes from it, so this view only lays them out and leaves the step. A tab named in the
// address, which old links still carry, opens this screen all the same. The notes of the panel and
// the table are numbered by the notes layout round the step, the panel's first. The footer, Back and
// Continue, stays in view at the bottom. Nothing here blocks going live, so Continue is always on and
// gives no reason, and Back only opens the step before and saves nothing.
export function StepReview({ onBack, onContinue }: StepProps) {
  const advanced = useNetworkAgent().mode === 'advanced'
  return (
    <section>
      <h2 style={{ margin: '0 0 8px' }}>Review and customize</h2>
      <p style={LEAD_STYLE}>{advanced ? LEAD : LEAD_SIMPLE}</p>
      <PollingDefaults />
      <h3 style={SUBHEADING}>Profiles</h3>
      <ProfilesTable backTo={setupPath('review')} />
      <div style={STUCK_BAR}>
        <StepFooter onBack={onBack} onContinue={onContinue} />
      </div>
    </section>
  )
}
