import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Checkbox } from '../../../components/ui/Checkbox'
import { CopyButton } from '../../../components/ui/CopyButton'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  listeners, setExtraFlowListener, setFlow, setSyslog, type Listener,
} from '../logic/monitor'

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// A question with its Yes and No beside it. On a narrow screen the buttons wrap under it.
const QUESTION: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
  gap: 8, margin: '0 0 12px',
}

// The extra-listener checkbox sits under the flow question, a little in from it.
const OPTION: CSSProperties = { margin: '0 0 12px', paddingLeft: 16 }

// The running listeners are a list of cards, a step lighter than the panel they sit in.
const CARDS: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

const CARD: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 8px', padding: '10px 12px',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// Green says it is running. The dot lines up with the first line of the card, not its middle.
const DOT: CSSProperties = {
  width: 8, height: 8, borderRadius: '50%', background: 'var(--green)',
  flexShrink: 0, alignSelf: 'flex-start', marginTop: 6,
}

// Addresses are easier to read, and to read out, in a fixed-width face.
const SEND_TO: CSSProperties = {
  marginTop: 2, fontSize: 13, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
}

const TIP: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// Where the listeners are said to run when no machine is saved, or its name is blank.
const FIRST_MACHINE_FALLBACK = 'the first machine'

const DNS_TIP =
  'Tip: point devices at a DNS name or virtual IP for this address, like ' +
  'netagent-ingest.acme.internal. A replacement machine can then take over without changing any device.'

// One of the two answers. The one that is picked is outlined in blue, bold and marked with a check,
// so it stands out by more than colour, and it is not a solid button: Start discovery is the only
// one of those on the screen. The check is for the eye. aria-pressed says which answer is picked,
// so the button keeps the name "Yes" or "No" for a screen reader.
function Answer({ label, pressed, onClick }: {
  label: string
  pressed: boolean
  onClick: () => void
}) {
  return (
    <Button type="button" variant={pressed ? 'selected' : 'ghost'} aria-pressed={pressed} onClick={onClick}>
      {pressed && <span aria-hidden="true">{'✓ '}</span>}
      {label}
    </Button>
  )
}

// A yes or no question. Its two buttons are one group, named by the question. Nothing is collected
// until the customer says yes, so a question that has not been touched reads as No.
function YesNo({ question, yes, onAnswer }: {
  question: string
  yes: boolean
  onAnswer: (yes: boolean) => void
}) {
  const questionId = useId()

  return (
    <div style={QUESTION}>
      <span id={questionId} style={{ fontWeight: 600 }}>{question}</span>
      <div role="group" aria-labelledby={questionId} style={{ display: 'flex', gap: 6 }}>
        <Answer label="Yes" pressed={yes} onClick={() => onAnswer(true)} />
        <Answer label="No" pressed={!yes} onClick={() => onAnswer(false)} />
      </div>
    </div>
  )
}

// One running listener: a green dot and what is running where, the address devices send to, and a
// button that copies the address. The Send to line is in one face, with the address in a span of
// its own.
function ListenerCard({ listener, machine }: { listener: Listener; machine: string }) {
  const { label, address } = listener

  return (
    <li style={CARD}>
      <span aria-hidden="true" style={DOT} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{`${label} listener running on ${machine}`}</div>
        <div style={SEND_TO}>
          {'Send to '}
          <span>{address}</span>
        </div>
      </div>
      <CopyButton text={address} />
    </li>
  )
}

// What step 2 asks about flow and syslog. Devices send both to the agent, so there is nothing to
// set up beyond yes or no, and each yes shows at once that its listener is running on the first
// machine and the address to send to. Every answer is saved as it is given.
export function ListenersSection() {
  const state = useNetworkAgent()
  const { flow, syslog, extraFlowListener } = state.monitor
  const running = listeners(state)
  // The first machine runs the listeners. A save with no machine, or one with a blank name, still
  // shows them.
  const machine = state.machines[0]?.name.trim() || FIRST_MACHINE_FALLBACK

  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>Flow and syslog</h3>
      <p style={{ margin: '0 0 12px', color: 'var(--muted)' }}>
        Devices send flow and syslog to the agent. Nothing to set up here beyond yes or no.
      </p>
      <YesNo
        question="Collect flow?"
        yes={flow}
        onAnswer={(yes) => updateState((s) => setFlow(s, yes))}
      />
      {flow && (
        <div style={OPTION}>
          <Checkbox
            checked={extraFlowListener}
            onChange={(on) => updateState((s) => setExtraFlowListener(s, on))}
            label="Also sending Cisco ASA, NBAR or Palo Alto flow?"
          />
        </div>
      )}
      <YesNo
        question="Collect syslog?"
        yes={syslog}
        onAnswer={(yes) => updateState((s) => setSyslog(s, yes))}
      />
      {/* A live region, so a screen reader hears that a listener has started. It is always on the
          page, because a region that arrives with its content is not announced. */}
      <div aria-live="polite">
        {running.length > 0 && (
          <>
            <ul aria-label="Running listeners" style={CARDS}>
              {running.map((listener) => (
                <ListenerCard key={listener.id} listener={listener} machine={machine} />
              ))}
            </ul>
            <p style={TIP}>{DNS_TIP}</p>
          </>
        )}
      </div>
    </section>
  )
}
