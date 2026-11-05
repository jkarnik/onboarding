import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { installCommand, maskedToken } from '../data/sampleData'
import { joinToken } from '../logic/recovery'

const COMMAND: CSSProperties = {
  margin: '0 0 12px', padding: '12px 16px', overflowX: 'auto', fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The command that installs the agent: the masked command in a box, and a Copy button that puts the
// whole command on the clipboard, real token and all. Step 1 shows it, and step 3's separate-network
// callout offers the same one, so both come from here and cannot drift apart. It is a box and a
// button with no wrapper, so the parent lays them out as it did when each kept its own copy. Both are
// built from one `token`: the box shows the command with the token masked and the button copies it
// with the token whole, so what is shown is always the command that is copied. The token is the one
// that works now (joinToken): the first machine's, until a machine that replaces a failed one is asked
// for (step 8), and that replacement's from then on. The box for the replacement gives its own. The
// button says "Copy" unless the page gives it other words (`label`), as the setup summary does for the
// command that adds a machine; the label is all that changes. A page that wants to hear of the press
// gives `onCopy`, as step 1 does to start waiting for the agent; the button calls it.
export function InstallCommand({ token, label, onCopy }: {
  token?: string; label?: string; onCopy?: () => void
}) {
  const state = useNetworkAgent()
  const shown = token ?? joinToken(state)
  return (
    <>
      <pre style={COMMAND}>{installCommand(maskedToken(shown))}</pre>
      <CopyButton text={installCommand(shown)} label={label} onCopy={onCopy} />
    </>
  )
}
