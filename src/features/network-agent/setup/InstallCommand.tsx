import type { CSSProperties } from 'react'
import { CopyButton } from '../../../components/ui/CopyButton'
import { JOIN_TOKEN, installCommand, maskedToken } from '../data/sampleData'

const COMMAND: CSSProperties = {
  margin: '0 0 12px', padding: '12px 16px', overflowX: 'auto', fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The command that installs the agent: the masked command in a box, and a Copy button that puts the
// whole command on the clipboard, real token and all. Step 1 shows it, and step 3's separate-network
// callout offers the same one, so both come from here and cannot drift apart. It is a box and a
// button with no wrapper, so the parent lays them out as it did when each kept its own copy. Both are
// built from one `token`: the box shows the command with the token masked and the button copies it
// with the token whole, so what is shown is always the command that is copied. The token is the first
// machine's unless a machine that replaces a failed one gives its own (step 8), a new one. The button
// says "Copy" unless the page gives it other words (`label`), as the setup summary does for the command
// that adds a machine; the label is all that changes.
export function InstallCommand({ token = JOIN_TOKEN, label }: { token?: string; label?: string }) {
  return (
    <>
      <pre style={COMMAND}>{installCommand(maskedToken(token))}</pre>
      <CopyButton text={installCommand(token)} label={label} />
    </>
  )
}
