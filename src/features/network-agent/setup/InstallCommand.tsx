import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'

const COMMAND: CSSProperties = {
  margin: '0 0 12px', padding: '12px 16px', overflowX: 'auto', fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The command that installs the agent: the masked command in a box, and a Copy button that puts the
// whole command on the clipboard, real token and all. Step 1 shows it, and step 3's separate-network
// callout offers the same one, so both come from here and cannot drift apart. It is a box and a
// button with no wrapper, so the parent lays them out as it did when each kept its own copy. The box
// always shows the masked command; `command` is what the button copies, which is the first machine's
// command unless a machine that replaces a failed one gives its own (step 8), with a new token.
export function InstallCommand({ command = installCommand(JOIN_TOKEN) }: { command?: string }) {
  return (
    <>
      <pre style={COMMAND}>{installCommand(MASKED_JOIN_TOKEN)}</pre>
      <CopyButton text={command} />
    </>
  )
}
