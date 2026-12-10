import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { Button } from '../../../components/ui/Button'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { setFlow, setFlowRate, setSyslog, setSyslogRate, setTraps, volumeProblem } from '../logic/monitor'
import { TRAPS_NEED_SNMP, trapsAvailable } from '../logic/traps'
import { SETUP_NOTES } from '../notes/setupNotes'

// The 20px under the section is on a box outside the note, and not on the section. The note's card
// follows the section inside the note's box, so a margin on the section would keep the card 20px
// off, where a card sits 8px under what it notes. Out here the 20px comes after the card.
const SPACE: CSSProperties = { margin: '0 0 20px' }

const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// A question with its Yes and No beside it. On a narrow screen the buttons wrap under it.
const QUESTION: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap',
  gap: 8, margin: '0 0 12px',
}

// A volume box sits under its question, a little in from it, and is no wider than a number needs. The
// box brings its own 12px below it.
const VOLUME: CSSProperties = { paddingLeft: 16, maxWidth: 300 }

const ADDRESS_LINE: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// Why a question is off, quietly under it. The question gives up its 12px below for 4, and the reason
// brings the 12 itself.
const OFF_REASON: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

// One of the two answers. The one that is picked is outlined in blue, bold and marked with a check,
// so it stands out by more than colour, and it is not a solid button: Start discovery is the only
// one of those on the screen. The check is for the eye. aria-pressed says which answer is picked,
// so the button keeps the name "Yes" or "No" for a screen reader.
export function Answer({ label, pressed, disabled, onClick }: {
  label: string
  pressed: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      variant={pressed ? 'selected' : 'ghost'}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {pressed && <span aria-hidden="true">{'✓ '}</span>}
      {label}
    </Button>
  )
}

// A yes or no question. Its two buttons are one group, named by the question. Nothing is collected
// until the customer says yes, so a question that has not been touched reads as No. A question that
// can't be answered now has `offReason`: both buttons go off, the answer stays marked as it was, and
// the reason shows under the question. A question with a `note` carries its pin just after its words, in
// a box of its own (`inline`): the pin of a note round the whole row would stand on the corner of the No
// button, and there is no room above the row for it between one question and the next.
export function YesNo({ question, note, yes, offReason, onAnswer }: {
  question: string
  note?: Note
  yes: boolean
  offReason?: string
  onAnswer: (yes: boolean) => void
}) {
  const questionId = useId()
  const reasonId = useId()
  const off = offReason !== undefined
  const text = <span id={questionId} style={{ fontWeight: 600 }}>{question}</span>

  return (
    <>
      <div style={off ? { ...QUESTION, margin: '0 0 4px' } : QUESTION}>
        {note === undefined ? text : <Noted note={note} inline>{text}</Noted>}
        <div
          role="group"
          aria-labelledby={questionId}
          aria-describedby={off ? reasonId : undefined}
          style={{ display: 'flex', gap: 6 }}
        >
          <Answer label="Yes" pressed={yes} disabled={off} onClick={() => onAnswer(true)} />
          <Answer label="No" pressed={!yes} disabled={off} onClick={() => onAnswer(false)} />
        </div>
      </div>
      {off && <p id={reasonId} style={OFF_REASON}>{offReason}</p>}
    </>
  )
}

// The volume expected of one kind of data, asked under its Yes. What is typed is saved as it stands, so
// half a number stays on the screen, and it is checked at once (volumeProblem). Something typed that
// is not a volume is said so in red under the box. An empty box is not wrong yet: the same words show
// there quietly, as what is wanted, and whether a Yes with no number holds Start discovery back is for
// the footer to say (startDiscoveryProblem).
export function VolumeField({ label, value, onChange }: {
  label: string
  value: string
  onChange: (text: string) => void
}) {
  const problem = volumeProblem(value) ?? undefined

  return (
    <div style={VOLUME}>
      <TextField
        label={label}
        value={value}
        onChange={onChange}
        hint={problem}
        error={value.trim() === '' ? undefined : problem}
      />
    </div>
  )
}

// What step 2 asks about flow, syslog and traps: for flow and syslog, whether to collect it, and if so
// how many to expect each second; for traps, only whether to receive them, since traps are sized with
// SNMP polling and have no volume. The numbers only size the plan, in step 6. There is no question about
// the kinds of flow, because one address takes them all, and no listener or address to show: the address
// comes when the machine that runs it connects, which the last line says. The traps question is off,
// with its answer kept, while no device is polled with SNMP (trapsAvailable). Every answer is saved as
// it is given. The note about the volumes is pinned round the whole section, which is always on the page,
// and the note about traps on the words of its question inside it, since the question is always on the page too.
export function FlowSyslogSection() {
  const state = useNetworkAgent()
  const { flow, flowRate, syslog, syslogRate, traps } = state.monitor

  return (
    <div style={SPACE}>
      <Noted note={SETUP_NOTES.monitorVolumes}>
        <section style={PANEL}>
          <h3 style={SUBHEADING}>Also collect</h3>
          <YesNo
            question="Collect flow from your devices?"
            yes={flow}
            onAnswer={(yes) => updateState((s) => setFlow(s, yes))}
          />
          {flow && (
            <VolumeField
              label="Expected flow records per second"
              value={flowRate}
              onChange={(text) => updateState((s) => setFlowRate(s, text))}
            />
          )}
          <YesNo
            question="Collect syslog from your devices?"
            yes={syslog}
            onAnswer={(yes) => updateState((s) => setSyslog(s, yes))}
          />
          {syslog && (
            <VolumeField
              label="Expected syslog messages per second"
              value={syslogRate}
              onChange={(text) => updateState((s) => setSyslogRate(s, text))}
            />
          )}
          <YesNo
            question="Receive SNMP traps from your devices?"
            note={SETUP_NOTES.monitorTraps}
            yes={traps}
            offReason={trapsAvailable(state) ? undefined : TRAPS_NEED_SNMP}
            onAnswer={(yes) => updateState((s) => setTraps(s, yes))}
          />
          <p style={ADDRESS_LINE}>You'll get the address to send to when its machine connects, in step 6.</p>
        </section>
      </Noted>
    </div>
  )
}
