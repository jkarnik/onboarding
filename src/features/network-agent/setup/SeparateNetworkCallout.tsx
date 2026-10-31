import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import type { SeparateNetwork } from '../logic/discovery'

const RUN_THE_SAME = 'Run the same command on a machine inside that network. It joins this setup.'

// A card like the other step 3 panels, with an amber edge on the left to say it wants attention. The
// left border comes after the shorthand so that it wins on that side.
const CALLOUT: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--amber)',
}

const MESSAGE: CSSProperties = { margin: 0 }

const INSTRUCTION: CSSProperties = { margin: '4px 0 12px' }

// The command box of step 1, so the same command looks the same here.
const COMMAND: CSSProperties = {
  margin: '0 0 12px', padding: '12px 16px', overflowX: 'auto', fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// Step 3's callout for a range the scan found no device in. Nothing there answers from the agent's
// machine, so it is likely a separate network that needs an agent of its own. The message is the one
// discoveryView wrote for the range. The command is step 1's: masked on screen, whole on the clipboard.
export function SeparateNetworkCallout({ network }: { network: SeparateNetwork }) {
  return (
    <div role="note" style={CALLOUT}>
      <p style={MESSAGE}>{network.message}</p>
      <p style={INSTRUCTION}>{RUN_THE_SAME}</p>
      <pre style={COMMAND}>{installCommand(MASKED_JOIN_TOKEN)}</pre>
      <CopyButton text={installCommand(JOIN_TOKEN)} />
    </div>
  )
}
