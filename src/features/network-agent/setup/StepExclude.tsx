import type { CSSProperties } from 'react'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

const LEAD = 'Excluded devices drop out of the profiles and the plan. Nothing is required here.'

// The lead stops at a line length that reads well, as the other steps' leads do.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// Step 4: taking devices out of monitoring. This is a stand-in until the step's own screen is built:
// it says what excluding does, and that nothing is required, and has only the footer's Back and
// Continue. Nothing here can hold the customer back, so Continue is always on, with no reason.
export function StepExclude({ onBack, onContinue }: StepProps) {
  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Exclude devices</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <StepFooter onBack={onBack} onContinue={onContinue} />
    </section>
  )
}
