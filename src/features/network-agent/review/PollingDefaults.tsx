import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { Checkbox } from '../../../components/ui/Checkbox'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { PING_CHOICES, SNMP_CHOICES, setDefault } from '../logic/polling'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { PollKind, PollSetting } from '../types'

// The polling defaults of step 5 and of the Profiles page: how every device is monitored, unless its
// profile says otherwise. Ping and SNMP each have a box that turns it on or off and a list of how often
// it runs, and every change is saved as it is made (setDefault, in logic/polling.ts), so the plan in
// step 6 re-sizes from it. At least one of the two stays on, so the box of the one that is left is
// locked, with the words that say why beside it. A kind that is off keeps its interval, greyed in its
// list, and turning the kind on again brings back the interval it had. A profile follows these
// defaults except for the overrides set on its row in the Profiles table.
//
// Two notes are pinned here: the engineering one on the whole panel, since Ping and SNMP making one
// entity is about how both are monitored, and the one about defaults and overrides on the title.

const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The space under the panel is kept outside the box a note puts round it, so that the card of that
// note, when it shows under the panel, is close to the panel and not 20px away.
const SPACING: CSSProperties = { margin: '0 0 20px' }

const TITLE: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// The two rows, one under the other, so that the words that come beside a locked box never push the
// other row about.
const ROWS: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 }

// A row: the box, "every", the list and, when it applies, the words beside the box. They wrap on a
// narrow screen. The box and the list have widths of their own so that "every" and the lists stand in
// line from one row to the next, whichever of "Ping" and "SNMP" is longer. The box has room to spare
// for "SNMP" and its tick (about 73px), because a box too narrow for what is in it grows to fit, and
// then the rows no longer line up.
const ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 }

const KIND_BOX: CSSProperties = { flex: '0 0 84px' }

const INTERVAL_BOX: CSSProperties = { flex: '0 0 110px' }

const HINT: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const NAMES: Record<PollKind, string> = { ping: 'Ping', snmp: 'SNMP' }

// What the customer reads when the box of the last kind that is on is locked. It is the same sentence
// as pollingProblem gives for a profile whose override would leave it with both off.
const KEEP_ONE = 'Keep Ping or SNMP on.'

// An interval in the words of the lists: seconds below a minute, minutes from there.
function intervalWords(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`
}

// The intervals of a kind as its list offers them, shortest first. The value is the number of seconds.
const optionsFor = (choices: readonly number[]) =>
  choices.map((seconds) => ({ value: String(seconds), label: intervalWords(seconds) }))

const OPTIONS: Record<PollKind, { value: string; label: string }[]> = {
  ping: optionsFor(PING_CHOICES),
  snmp: optionsFor(SNMP_CHOICES),
}

// One kind's row. A change is worked out from the saved state when it is made and not from what this
// row last drew, and keeps the half of the setting it does not change: the interval when the box is
// ticked, and whether it is on when the interval is picked. setDefault passes over a change it must
// refuse: the last one that is on being turned off, or an interval that is no choice of the kind.
//
// The words beside a locked box are tied to it, so a screen reader reads them after its name, and they
// are in a live region that is always on the page, because one that arrives with its words is not
// announced. The list is off while its kind is: an interval means nothing for a kind that does not run.
function DefaultRow({ kind, setting, locked }: { kind: PollKind; setting: PollSetting; locked: boolean }) {
  const hintId = useId()
  const name = NAMES[kind]
  return (
    <div style={ROW}>
      <div style={KIND_BOX}>
        <Checkbox
          checked={setting.on}
          disabled={locked}
          label={name}
          ariaDescribedBy={locked ? hintId : undefined}
          onChange={(on) =>
            updateState((s) => setDefault(s, kind, { on, seconds: s.polling.defaults[kind].seconds }))}
        />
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
      <span id={hintId} aria-live="polite" style={HINT}>{locked ? KEEP_ONE : null}</span>
    </div>
  )
}

// The panel. The row of a kind is locked when that kind is the only one on.
export function PollingDefaults() {
  const { ping, snmp } = useNetworkAgent().polling.defaults
  return (
    <div style={SPACING}>
      <Noted note={SETUP_NOTES.reviewEntity}>
        <section style={PANEL}>
          <Noted note={SETUP_NOTES.reviewDefaults} inline>
            <h3 style={TITLE}>How every device is monitored, unless its profile says otherwise</h3>
          </Noted>
          <div style={ROWS}>
            <DefaultRow kind="ping" setting={ping} locked={ping.on && !snmp.on} />
            <DefaultRow kind="snmp" setting={snmp} locked={snmp.on && !ping.on} />
          </div>
        </section>
      </Noted>
    </div>
  )
}
