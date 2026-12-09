import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { Checkbox } from '../../../components/ui/Checkbox'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { PING_ALWAYS_ON, PING_CHOICES, SNMP_CHOICES, intervalWords, setDefault } from '../logic/polling'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { PollKind, PollSetting } from '../types'

// The polling defaults of step 5 and of the Profiles page: how every device is monitored, unless its
// profile says otherwise. Ping and SNMP each have a list of how often it runs, and SNMP has a box that
// turns it on or off. Every change is saved as it is made (setDefault, in logic/polling.ts), so the plan
// in step 6 re-sizes from it. Ping is always on, since it decides whether a device is online or
// offline, so it has no box, and the words beside its list say why. SNMP off makes the devices of every
// profile that doesn't set its own ping only. A kind that is off keeps its interval, greyed in its list,
// and turning the kind on again brings back the interval it had. A profile follows these defaults except
// for the overrides set on its row in the Profiles table.
//
// Three notes are pinned here: the engineering one on the whole panel, since Ping and SNMP making one
// entity is about how both are monitored, the one about defaults and overrides on the title, and the
// one about Ping always on, on the Ping row.

const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The space under the panel is kept outside the box a note puts round it, so that the card of that
// note, when it shows under the panel, is close to the panel and not 20px away.
const SPACING: CSSProperties = { margin: '0 0 20px' }

const TITLE: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// The two rows, one under the other, so that the words that come beside the Ping list never push the
// other row about.
const ROWS: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 }

// A row: the box (or the word Ping), "every", the list and, for Ping, the words beside it. They wrap on a
// narrow screen. The box and the list have widths of their own so that "every" and the lists stand in
// line from one row to the next, whichever of "Ping" and "SNMP" is longer. The box has room to spare
// for "SNMP" and its tick (about 73px), because a box too narrow for what is in it grows to fit, and
// then the rows no longer line up.
const ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }

const KIND_BOX: CSSProperties = { flex: '0 0 84px' }

const INTERVAL_BOX: CSSProperties = { flex: '0 0 110px' }

const HINT: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const NAMES: Record<PollKind, string> = { ping: 'Ping', snmp: 'SNMP' }

// The intervals of a kind as its list offers them, shortest first. The value is the number of seconds.
const optionsFor = (choices: readonly number[]) =>
  choices.map((seconds) => ({ value: String(seconds), label: intervalWords(seconds) }))

const OPTIONS: Record<PollKind, { value: string; label: string }[]> = {
  ping: optionsFor(PING_CHOICES),
  snmp: optionsFor(SNMP_CHOICES),
}

// One kind's row. A change is worked out from the saved state when it is made and not from what this
// row last drew, and keeps the half of the setting it does not change: the interval when the box is
// ticked, and whether it is on when the interval is picked. setDefault passes over an interval that is
// no choice of the kind. Ping has the word and no box, with PING_ALWAYS_ON beside its list. The list is
// off while its kind is: an interval means nothing for a kind that does not run.
function DefaultRow({ kind, setting }: { kind: PollKind; setting: PollSetting }) {
  const name = NAMES[kind]
  return (
    <div style={ROW}>
      <div style={KIND_BOX}>
        {kind === 'ping' ? <span>{name}</span> : (
          <Checkbox
            checked={setting.on}
            label={name}
            onChange={(on) =>
              updateState((s) => setDefault(s, kind, { on, seconds: s.polling.defaults[kind].seconds }))}
          />
        )}
      </div>
      <span>every</span>
      <div style={INTERVAL_BOX}>
        <Select
          label={`${name} interval`}
          hideLabel
          disabled={!setting.on}
          value={String(setting.seconds)}
          options={OPTIONS[kind]}
          onChange={(value) =>
            updateState((s) => setDefault(s, kind, { on: s.polling.defaults[kind].on, seconds: Number(value) }))}
        />
      </div>
      {kind === 'ping' && <span style={HINT}>{PING_ALWAYS_ON}</span>}
    </div>
  )
}

// The panel. Its title is an h3 under step 5's h2, and the Profiles page, where it comes right under the
// h1, asks for an h2 (`level`), so neither page skips a level of headings.
export function PollingDefaults({ level = 3 }: { level?: 2 | 3 }) {
  const { ping, snmp } = useNetworkAgent().polling.defaults
  const Title = level === 2 ? 'h2' : 'h3'
  return (
    <div style={SPACING}>
      <Noted note={SETUP_NOTES.reviewEntity}>
        <section style={PANEL}>
          <Noted note={SETUP_NOTES.reviewDefaults} inline>
            <Title style={TITLE}>How every device is monitored, unless its profile says otherwise</Title>
          </Noted>
          <div style={ROWS}>
            <Noted note={SETUP_NOTES.reviewPingAlways}>
              <DefaultRow kind="ping" setting={ping} />
            </Noted>
            <DefaultRow kind="snmp" setting={snmp} />
          </div>
        </section>
      </Noted>
    </div>
  )
}
