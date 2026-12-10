import type { CSSProperties, ReactNode } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { installCommand, maskedToken } from '../data/sampleData'
import { commandOptions, registryAddressMissing } from '../logic/install'
import { joinToken } from '../logic/recovery'

const COMMAND: CSSProperties = {
  margin: '0 0 12px', padding: '12px 16px', overflowX: 'auto', fontSize: 13,
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The box with words in it where the command would be, in the text's own font and in the muted colour.
const MISSING: CSSProperties = { ...COMMAND, color: 'var(--muted)', fontFamily: 'inherit' }

// What the command's place says until a data region is picked: the command is tied to the region, so
// there is nothing to copy before it. Step 1 exports it too, for the tests of the page.
export const REGION_NEEDED = 'Choose a data region to see the command.'

// What its place says while the setup uses the company's registry and no address is typed yet: the image
// is named by the address, so there is nothing to copy before it.
export const REGISTRY_NEEDED = "Enter your registry's address to see the command."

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
// gives `onCopy`, as step 1 does to start waiting for the agent; the button calls it. A page that has a
// note for the button gives `note`, as step 1 does: the pin goes just after the button (a button is not
// a block, so `Noted` is inline) and nothing else about the command changes. A page that has a note for
// the command's box gives `commandNote`, as step 1 does: a block `Noted` wraps the box, whatever it
// holds, the command or the words that stand in its place, since the note is about how every machine
// gets its config and that holds before a region is picked too. The Copy button stays outside it. Without
// either note there is no wrapper at all, as step 3's callout and the setup summary have it. While no
// data region is picked (`install.region` is null) there is no command: REGION_NEEDED stands in its box
// and there is no button, so there is no `note` to pin; the `commandNote` stays on the box. The same
// goes for the company's registry with no address typed, with REGISTRY_NEEDED in its place; the region
// comes first, since it is the first thing the step asks for. A page that offers the command of a machine
// set up for clusters gives their ids as `clusters`, which the command carries as NR_CLUSTERS (the setup
// summary does, for each cluster); without them it is the command of a machine of no cluster.
export function InstallCommand({ token, label, onCopy, note, commandNote, clusters }: {
  token?: string; label?: string; onCopy?: () => void; note?: Note; commandNote?: Note
  clusters?: readonly string[]
}) {
  const state = useNetworkAgent()
  // Every way out has the box first, in a fragment, so that the pin's box stays the same one as the box
  // gives way to the command and a card that is open is not made anew.
  const boxed = (box: ReactNode) => (commandNote ? <Noted note={commandNote}>{box}</Noted> : box)
  if (state.install.region === null) {
    return <>{boxed(<div style={MISSING}>{REGION_NEEDED}</div>)}</>
  }
  if (registryAddressMissing(state)) {
    return <>{boxed(<div style={MISSING}>{REGISTRY_NEEDED}</div>)}</>
  }
  const shown = token ?? joinToken(state)
  const options = commandOptions(state, clusters)
  const copy = <CopyButton text={installCommand(shown, options)} label={label} onCopy={onCopy} />
  return (
    <>
      {boxed(<pre style={COMMAND}>{installCommand(maskedToken(shown), options)}</pre>)}
      {note ? <Noted note={note} inline>{copy}</Noted> : copy}
    </>
  )
}
