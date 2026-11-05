import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import type { StepProps } from './SetupPage'

const LEAD = 'Excluded devices drop out of the profiles and the plan. Nothing is required here.'

// The lead stops at a line length that reads well, as the other steps' leads do.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// Step 4: taking devices out of monitoring. This is a stand-in until the step's own screen is built:
// it says what excluding does, and that nothing is required, and has only Continue. Nothing here can
// hold the customer back, so Continue is always there.
export function StepExclude({ onContinue }: StepProps) {
  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Exclude devices</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <Button onClick={onContinue}>Continue</Button>
    </section>
  )
}
