import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties, Ref } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { failureBanners } from '../logic/failover'
import { listenerNote, restoredText } from '../logic/recovery'
import { InstallCommand } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'

// What the Overview says about a machine that stopped responding and the machine that takes its place
// (step 8), at the top of the alerts. From top to bottom, each only while it has something to say:
// the banner of the oldest failure, which says who took over the machine's work or that the work
// waits ("nyc-netagent-02 stopped responding. nyc-netagent-23 took over its SNMP polling (710
// devices), …", failureBanners in failover.ts); the note about the address the devices send to, when
// the machine that holds the listeners is the one that is down; the box for a replacement that has
// been asked for; and, once the new machine has joined, where it was restored from. The failed
// machine's row in the Machines table reads Offline, with "Replace machine". The panel keeps nothing
// of its own and works nothing out. Every sentence comes from the saved demo through the logic, so
// the panel follows the failure, the wait for the new machine and its join.
//
// "Replace machine" is a button in the Machines table that goes when it is pressed, and the box it opens
// is up here, above that table, so the panel moves the focus itself and a keyboard user keeps their
// place: to the box's lead-in when the box opens, and to the restored line when the new machine has
// joined and the box goes. A panel that opens with the box or the line already there, as a reloaded
// page does, leaves the focus alone.

// The end of the lead-in over the command, which starts with the name of the machine that is being
// replaced; the line that says the new machine has not joined yet, the one that says its command has a
// token of its own, and the one that says where its credentials come from: the customer does not type
// them again.
const TAKES_OVER = 'it takes over the collectors that are waiting for it.'
const WAITING = 'Waiting for the new machine…'
const NEW_TOKEN = 'The command has a new token; the old one no longer works.'
const CREDENTIALS =
  'Credentials come from your New Relic account, stored encrypted, so the new machine gets them ' +
  'automatically. Nothing needs re-entering.'

// The lead-in over the command, with a gap under it. Under the command comes the line about its token,
// in the grey of a hint, then the wait, a little below, and then where the credentials come from, in
// the same grey. The restored line is a paragraph of its own so the focus has a line to go to, with
// none of the margin a paragraph brings, so it sits as the bare text did.
const LEAD: CSSProperties = { margin: '0 0 10px' }
const WAIT: CSSProperties = { margin: '12px 0 0' }
const HINT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }
const TOKEN_HINT: CSSProperties = { ...HINT, margin: '8px 0 0' }
const RESTORED_LINE: CSSProperties = { margin: 0 }

// The box for a replacement that has been asked for: the command to run on the new machine, which is
// the first install's with the replacement's own token, masked on the screen and whole on the
// clipboard (Copy), a line saying the token is new, the wait, and the line about the credentials. The
// new machine joins under the old one's name and takes over the collectors that are waiting for it, so
// the lead-in names the machine that is being replaced. A collector that found room on another machine
// stays there. The lead-in can take the focus, from the script and not from the Tab key (`tabIndex` -1),
// and the panel gives it the ref (`leadIn`) to do so. The wait is a status, so a screen reader reads it
// as it is written.
function ReplacementBox({ name, token, leadIn }: {
  name: string; token: string; leadIn: Ref<HTMLParagraphElement>
}) {
  return (
    <AlertRow>
      <p ref={leadIn} tabIndex={-1} style={LEAD}>
        {`Replacing ${name}. Run this command on the new machine: ${TAKES_OVER}`}
      </p>
      <InstallCommand token={token} />
      <p style={TOKEN_HINT}>{NEW_TOKEN}</p>
      <p role="status" style={WAIT}>{WAITING}</p>
      <p style={HINT}>{CREDENTIALS}</p>
    </AlertRow>
  )
}

// The panel: the banner, the note, the box and the message, in that order, as far as the demo has
// them. The banner is a status, so a screen reader says it when the machine stops responding. A fleet
// whose machines all respond, and that has not just replaced one, has no row, so no room is taken.
export function RecoveryPanel() {
  const state = useNetworkAgent()
  const banner = failureBanners(state)[0] ?? null
  const note = listenerNote(state)
  const restored = restoredText(state)
  const { replacing } = state.recovery
  const isReplacing = replacing !== null
  const hasRestored = restored !== null
  const leadIn = useRef<HTMLParagraphElement>(null)
  const restoredLine = useRef<HTMLParagraphElement>(null)
  const wasReplacing = useRef(isReplacing)
  const hadRestored = useRef(hasRestored)

  // Layout effects, so the focus moves as soon as the box or the line is on the page, before the browser
  // can drop it with the button that was pressed. Each acts only on the change, from no box to a box and
  // from no line to a line, and the refs hold what it was before, so a panel that opens with the box or
  // the line already there does not count, and nor does a tick of the wait.
  useLayoutEffect(() => {
    if (isReplacing && !wasReplacing.current) leadIn.current?.focus()
    wasReplacing.current = isReplacing
  }, [isReplacing])
  useLayoutEffect(() => {
    if (hasRestored && !hadRestored.current) restoredLine.current?.focus()
    hadRestored.current = hasRestored
  }, [hasRestored])

  return (
    <>
      {banner !== null && (
        <div role="status">
          <AlertRow>{banner}</AlertRow>
        </div>
      )}
      {note !== null && <AlertRow>{note}</AlertRow>}
      {replacing !== null && (
        <ReplacementBox name={replacing.name} token={replacing.token} leadIn={leadIn} />
      )}
      {restored !== null && (
        <AlertRow>
          <p ref={restoredLine} tabIndex={-1} style={RESTORED_LINE}>{restored}</p>
        </AlertRow>
      )}
    </>
  )
}
