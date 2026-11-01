import type { CSSProperties } from 'react'
import type { SeparateNetwork } from '../logic/discovery'
import { InstallCommand } from './InstallCommand'

const RUN_THE_SAME = 'Run the same command on a machine inside that network. It joins this setup.'

// A card like the other step 3 panels, with an amber edge on the left to say it wants attention. The
// left border comes after the shorthand so that it wins on that side.
const CALLOUT: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
  borderLeft: '3px solid var(--amber)',
}

// The mark sits in front of the first line, and a message that wraps stays in its own column.
const MESSAGE: CSSProperties = { margin: 0, display: 'flex', alignItems: 'baseline', gap: 8 }

// The "!" the preflight checklist puts in front of a warning.
const MARK: CSSProperties = { color: 'var(--amber)', fontWeight: 600 }

const INSTRUCTION: CSSProperties = { margin: '4px 0 12px' }

// Step 3's callout for a range the scan found no device in. Nothing there answers from the agent's
// machine, so it is likely a separate network that needs an agent of its own. The message is the one
// discoveryView wrote for the range. The command is step 1's: masked on screen, whole on the
// clipboard. The mark is only decoration, because the message already says what is wrong.
export function SeparateNetworkCallout({ network }: { network: SeparateNetwork }) {
  return (
    <div role="note" style={CALLOUT}>
      <p style={MESSAGE}>
        <span aria-hidden="true" style={MARK}>!</span>
        <span>{network.message}</span>
      </p>
      <p style={INSTRUCTION}>{RUN_THE_SAME}</p>
      <InstallCommand />
    </div>
  )
}
