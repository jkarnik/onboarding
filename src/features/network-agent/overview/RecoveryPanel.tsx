import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { failureBanner, listenerNote, replacementCommand, restoredText } from '../logic/recovery'
import { InstallCommand } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'

// What the Overview says about a machine that stopped responding and the machine that takes its place
// (step 8), at the top of the alerts. From top to bottom, each only while it has something to say:
// the banner for a failure whose collectors found room on the other machines ("nyc-netagent-02
// stopped responding. Its 4 collectors moved to nyc-netagent-01 and nyc-netagent-03."); the note about
// the address the devices send to, when the machine that holds the listeners is the one that is down;
// the box for a replacement that has been asked for; and, once the new machine has joined, where it
// was restored from. A machine whose collectors found no room is not told here: its row in the
// Machines table reads Offline, with "Replace machine", and the problems list the collectors that
// wait. The panel keeps nothing of its own and works nothing out. Every sentence comes from the saved
// demo through the logic, so the panel follows the failure, the wait for the new machine and its join.

// The line that says the new machine has not joined yet, and the one that says where its credentials
// come from: the customer does not type them again.
const WAITING = 'Waiting for the new machine…'
const CREDENTIALS =
  'Credentials come from your New Relic account, stored encrypted, so the new machine gets them ' +
  'automatically. Nothing needs re-entering.'

// The lead-in over the command, with a gap under it. Under the command comes the wait, a little
// below the Copy button, and then where the credentials come from, in the grey of a hint.
const LEAD: CSSProperties = { margin: '0 0 10px' }
const WAIT: CSSProperties = { margin: '12px 0 0' }
const HINT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The box for a replacement that has been asked for: the command to run on the new machine, which is
// the first install's with a new token, masked on the screen and whole on the clipboard (Copy), the
// wait, and the line about the credentials. The new machine joins under the old one's name and takes
// over its collectors, so the lead-in names the machine that is being replaced.
function ReplacementBox({ name }: { name: string }) {
  return (
    <AlertRow>
      <p style={LEAD}>
        {`Replacing ${name}. Run this command on the new machine: it takes over the same collectors.`}
      </p>
      <InstallCommand command={replacementCommand()} />
      <p style={WAIT}>{WAITING}</p>
      <p style={HINT}>{CREDENTIALS}</p>
    </AlertRow>
  )
}

// The panel: the banner, the note, the box and the message, in that order, as far as the demo has
// them. The banner is a status, so a screen reader says it when the machine stops responding. A fleet
// whose machines all respond, and that has not just replaced one, has no row, so no room is taken.
export function RecoveryPanel() {
  const state = useNetworkAgent()
  const banner = failureBanner(state)
  const note = listenerNote(state)
  const restored = restoredText(state)
  const { replacing } = state.recovery
  return (
    <>
      {banner !== null && (
        <div role="status">
          <AlertRow>{banner}</AlertRow>
        </div>
      )}
      {note !== null && <AlertRow>{note}</AlertRow>}
      {replacing !== null && <ReplacementBox name={replacing.name} />}
      {restored !== null && <AlertRow>{restored}</AlertRow>}
    </>
  )
}
