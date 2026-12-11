import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties, Ref } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { failureBanners, failureClusters, replacementTakes } from '../logic/failover'
import { restoredText, startReplacement } from '../logic/recovery'
import { InstallCommand } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'
import { namesKept } from './namesKept'

// What the Overview says about a machine that stopped responding and the machine that takes its place
// (step 8), at the top of the alerts. From top to bottom, each only while it has something to say: a
// banner for each machine that has stopped responding, the oldest first, which says who took over its
// work or that the work waits ("nyc-netagent-13 stopped responding. nyc-netagent-23 took over its flow
// processing (1,500 records a second) and its flow address 10.20.0.31, …", failureBanners in
// failover.ts), with "Replace machine" beside it, and under the banner of a cluster's machine the
// cluster's own command, with Copy, which sets up another machine for the cluster; the box for a
// replacement that has been asked for; and, once the new machine has joined, where it was restored
// from. The banner is where the customer asks for the new machine. The panel keeps nothing of its own
// and works nothing out. Every sentence comes from the saved demo through the logic, so the panel
// follows the failure, the wait for the new machine and its join.
//
// "Replace machine" is a button in the banner that goes when it is pressed, and the box it opens is
// under the banners, so the panel moves the focus itself and a keyboard user keeps their place: to the
// box's lead-in when the box opens, and to the restored line when the new machine has joined and the
// box goes. A panel that opens with the box or the line already there, as a reloaded page does, leaves
// the focus alone.

// The line that says the new machine has not joined yet, the one that says its command has a token of
// its own, and the one that says where its credentials come from: the customer does not type them
// again. And what the button of a banner says when it is off, hovered: the saved setup holds one
// replacement at a time, so the others have to wait for the new machine to join.
const WAITING = 'Waiting for the new machine…'
const NEW_TOKEN = 'The command has a new token; the old one no longer works.'
const CREDENTIALS =
  'Credentials come from your New Relic account, stored encrypted, so the new machine gets them ' +
  'automatically. Nothing needs re-entering.'
const ONE_AT_A_TIME = 'One machine is replaced at a time.'

// The lead-in over the command, with a gap under it. Under the command comes the line about its token,
// in the grey of a hint, then the wait, a little below, and then where the credentials come from, in
// the same grey. The restored line is a paragraph of its own so the focus has a line to go to, with
// none of the margin a paragraph brings, so it sits as the bare text did.
const LEAD: CSSProperties = { margin: '0 0 10px' }
const WAIT: CSSProperties = { margin: '12px 0 0' }
const HINT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }
const TOKEN_HINT: CSSProperties = { ...HINT, margin: '8px 0 0' }
const RESTORED_LINE: CSSProperties = { margin: 0 }

// The cluster's command under its banner, with room above it.
const CLUSTER_COMMAND: CSSProperties = { margin: '10px 0 0' }

// The box for a replacement that has been asked for: the command to run on the new machine, which is
// the first install's with the replacement's own token, masked on the screen and whole on the
// clipboard (Copy), a line saying the token is new, the wait, and the line about the credentials. The
// new machine joins under the old one's name, and the lead-in, which names the machine that is being
// replaced, says what it takes (`takes`, from replacementTakes in failover.ts): the work and the address
// that wait for it, or that it joins as the new failover machine when a failover machine has the work
// already. The new machine takes the failed machine's clusters (`clusters`), so its command names them
// as the failed machine's did and it joins as a machine for them. The lead-in can take the focus, from
// the script and not from the Tab key (`tabIndex` -1), and the panel gives it the ref (`leadIn`) to do
// so. The wait is a status, so a screen reader reads it as it is written.
function ReplacementBox({ name, token, takes, clusters, leadIn }: {
  name: string; token: string; takes: string; clusters: readonly string[]
  leadIn: Ref<HTMLParagraphElement>
}) {
  return (
    <AlertRow>
      <p ref={leadIn} tabIndex={-1} style={LEAD}>
        {`Replacing ${name}. Run this command on the new machine: ${takes}`}
      </p>
      <InstallCommand token={token} clusters={clusters} />
      <p style={TOKEN_HINT}>{NEW_TOKEN}</p>
      <p role="status" style={WAIT}>{WAITING}</p>
      <p style={HINT}>{CREDENTIALS}</p>
    </AlertRow>
  )
}

// The banner of one machine that has stopped responding, with "Replace machine" beside it. The words are
// a status, so a screen reader says them when the machine stops responding; the button is outside it,
// so its coming and going says nothing. The machine that is being replaced has no button, as the box
// below is its own, and while a replacement is on its way the button of any other machine that is down
// is off until the new machine has joined, with the reason on hover. The banner of a cluster's machine
// (`clusters`, the ids of its clusters) has the cluster's command under it, which gives way to the
// box's own command once the machine is being replaced, so one command is shown for the machine.
function Banner({ name, by, text, replacing, clusters }: {
  name: string; by: string | undefined; text: string; replacing: string | null
  clusters: readonly string[]
}) {
  const waitsForAnother = replacing !== null
  const action = replacing === name ? undefined : (
    <Button
      disabled={waitsForAnother}
      title={waitsForAnother ? ONE_AT_A_TIME : undefined}
      onClick={() => updateState((s) => startReplacement(s, name))}
    >
      Replace machine
    </Button>
  )
  return (
    <AlertRow action={action}>
      <div role="status">{namesKept(text, by === undefined ? [name] : [name, by])}</div>
      {clusters.length > 0 && replacing !== name && (
        <div style={CLUSTER_COMMAND}><InstallCommand clusters={clusters} /></div>
      )}
    </AlertRow>
  )
}

// The panel: the banners, the box and the message, in that order, as far as the demo has them. A banner
// is for each machine that has stopped responding, in the order of failureBanners, which is the order of
// the failed machines (`recovery.failed`), so the name for a banner is the one at its place. A fleet
// whose machines all respond, and that has not just replaced one, has no row, so no room is taken.
export function RecoveryPanel() {
  const state = useNetworkAgent()
  const banners = failureBanners(state)
  const restored = restoredText(state)
  const { replacing, failed, takeovers } = state.recovery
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
      {banners.map((text, i) => (
        <Banner
          key={failed[i]} name={failed[i]} text={text} replacing={replacing?.name ?? null}
          by={takeovers.find((takeover) => takeover.failed === failed[i])?.by}
          clusters={failureClusters(state, failed[i]).map(({ id }) => id)}
        />
      ))}
      {replacing !== null && (
        <ReplacementBox
          name={replacing.name}
          token={replacing.token}
          takes={replacementTakes(state, replacing.name)}
          clusters={state.machines.find(({ name }) => name === replacing.name)?.clusters ?? []}
          leadIn={leadIn}
        />
      )}
      {restored !== null && (
        <AlertRow>
          <p ref={restoredLine} tabIndex={-1} style={RESTORED_LINE}>{restored}</p>
        </AlertRow>
      )}
    </>
  )
}
