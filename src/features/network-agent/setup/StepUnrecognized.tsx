import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { UnrecognizedList } from '../review/UnrecognizedList'
import type { StepProps } from './SetupPage'

const LEAD =
  'Nothing to do here: every device model with no profile gets one automatically, and nothing here blocks go live.'

// The lead stops at a line length that reads well, while the cards under it use the whole width.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// The way on sits under the list. There are at most three cards, so unlike step 4's long tables the
// list never needs a bar that stays in view.
const FOOTER: CSSProperties = { marginTop: 20 }

// Step 5: the device models discovery found that had no profile, which New Relic builds one for with
// no help from the customer. The list is UnrecognizedList: the notice about the draft profiles and
// the pull requests, then a card for each model, and the demo's ticks move the cards along. When the
// customer comes back from saving in the editor, the list starts with "Saved to your account". There
// is nothing to decide here and nothing that blocks going live, so Continue is always there, whether
// the drafts are done, under way or not started, and even when there is no model to list.
export function StepUnrecognized({ onContinue }: StepProps) {
  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Unrecognized devices</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <UnrecognizedList />
      <div style={FOOTER}>
        <Button onClick={onContinue}>Continue</Button>
      </div>
    </section>
  )
}
