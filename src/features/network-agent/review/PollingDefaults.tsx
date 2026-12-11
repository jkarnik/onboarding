import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { Checkbox } from '../../../components/ui/Checkbox'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  MISSED_PINGS_CHOICES, PING_ALWAYS_ON, PING_CHOICES, SNMP_CHOICES, intervalWords, missedPingsWords,
  offlineAfterHint, setDefault, setOfflineAfter,
} from '../logic/polling'
import { setupNote } from '../notes/setupNotes'
import type { PollKind, PollSetting } from '../types'

// The polling defaults of step 5 and of the Profiles page: how every device is monitored, unless its
// profile says otherwise. Ping and SNMP each have a list of how often it runs, and SNMP has a box that
// turns it on or off. Under Ping's row is how many missed pings in a row make a device offline. Every
// change is saved as it is made (setDefault and setOfflineAfter, in logic/polling.ts), so the plan in
// step 6 re-sizes from it. Ping is always on, since it decides whether a device is online or offline, so
// it has no box, and the words beside its list say why. SNMP off makes the devices of every profile that
// doesn't set its own ping only. SNMP, when it is off, keeps its interval, greyed in its list, and
// turning it on again brings back the interval it had. A profile follows these defaults except for the
// overrides set on its row in the Profiles table. A simple setup has no overrides per profile, so there
// the title and the notes say nothing of a profile (setupNote, in notes/setupNotes.ts).
//
// Four notes are pinned here: the engineering one on the whole panel, since Ping and SNMP making one
// entity is about how both are monitored, the one about defaults and overrides on the title, the one
// about Ping always on, on the Ping row, and the one about the offline count, on its row.

const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The space under the panel is kept outside the box a note puts round it, so that the card of that
// note, when it shows under the panel, is close to the panel and not 20px away.
const SPACING: CSSProperties = { margin: '0 0 20px' }

const TITLE: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// The words of the title. An advanced setup's profiles can poll on their own, and a simple setup's can't.
const TITLE_ADVANCED = 'How every device is monitored, unless its profile says otherwise'
const TITLE_SIMPLE = 'How every device is monitored'

// The rows, one under the other, so that the words that come beside the Ping list never push the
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

// Room for "10 missed pings", the longest of the offline count's choices, and its arrow.
const MISSED_BOX: CSSProperties = { flex: '0 0 160px' }

const HINT: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const NAMES: Record<PollKind, string> = { ping: 'Ping', snmp: 'SNMP' }

// The intervals of a kind as its list offers them, shortest first. The value is the number of seconds.
const optionsFor = (choices: readonly number[]) =>
  choices.map((seconds) => ({ value: String(seconds), label: intervalWords(seconds) }))

const OPTIONS: Record<PollKind, { value: string; label: string }[]> = {
  ping: optionsFor(PING_CHOICES),
  snmp: optionsFor(SNMP_CHOICES),
}

// The offline count's list, 1 to 10, built as the interval lists are. The value is the count.
const MISSED_OPTIONS = MISSED_PINGS_CHOICES.map((count) => ({ value: String(count), label: missedPingsWords(count) }))

// One kind's row. A change is worked out from the saved state when it is made and not from what this
// row last drew, and keeps the half of the setting it does not change: the interval when the box is
// ticked, and whether it is on when the interval is picked. setDefault passes over an interval that is
// no choice of the kind. Ping has the word and no box, with PING_ALWAYS_ON beside its list and tied to
// it, so a screen reader reads the words after the list's name. SNMP's list is off while SNMP is: an
// interval means nothing for a kind that does not run. Ping's is never off, since Ping always runs.
function DefaultRow({ kind, setting }: { kind: PollKind; setting: PollSetting }) {
  const name = NAMES[kind]
  const alwaysOnId = useId()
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
          disabled={kind === 'snmp' && !setting.on}
          ariaDescribedBy={kind === 'ping' ? alwaysOnId : undefined}
          value={String(setting.seconds)}
          options={OPTIONS[kind]}
          onChange={(value) =>
            updateState((s) => setDefault(s, kind, { on: s.polling.defaults[kind].on, seconds: Number(value) }))}
        />
      </div>
      {kind === 'ping' && <span id={alwaysOnId} style={HINT}>{PING_ALWAYS_ON}</span>}
    </div>
  )
}

// The offline count, under the Ping row: how many pings in a row a device has to miss to be offline, one
// number for the whole setup, and under it the time that comes to at the Ping default's interval. A
// change is saved as it is made, like the intervals, and the line under it is tied to the list so a
// screen reader reads it after the list's name. The list is never off: Ping always runs.
function OfflineRow({ offlineAfter, hint }: { offlineAfter: number; hint: string }) {
  const hintId = useId()
  return (
    <div>
      <div style={ROW}>
        <span>A device is offline after</span>
        <div style={MISSED_BOX}>
          <Select
            label="Missed pings before offline"
            hideLabel
            ariaDescribedBy={hintId}
            value={String(offlineAfter)}
            options={MISSED_OPTIONS}
            onChange={(value) => updateState((s) => setOfflineAfter(s, Number(value)))}
          />
        </div>
        <span>in a row</span>
      </div>
      <div id={hintId} style={{ ...HINT, marginTop: 4 }}>{hint}</div>
    </div>
  )
}

// The panel. Its title is an h3 under step 5's h2, and the Profiles page, where it comes right under the
// h1, asks for an h2 (`level`), so neither page skips a level of headings.
export function PollingDefaults({ level = 3 }: { level?: 2 | 3 }) {
  const state = useNetworkAgent()
  const { ping, snmp } = state.polling.defaults
  const Title = level === 2 ? 'h2' : 'h3'
  // A simple setup has no polling per profile, so its title and notes say nothing of a profile.
  const { mode } = state
  return (
    <div style={SPACING}>
      <Noted note={setupNote('reviewEntity', mode)}>
        <section style={PANEL}>
          <Noted note={setupNote('reviewDefaults', mode)} inline>
            <Title style={TITLE}>{mode === 'advanced' ? TITLE_ADVANCED : TITLE_SIMPLE}</Title>
          </Noted>
          <div style={ROWS}>
            <Noted note={setupNote('reviewPingAlways', mode)}>
              <DefaultRow kind="ping" setting={ping} />
            </Noted>
            <Noted note={setupNote('reviewOfflineAfter', mode)}>
              <OfflineRow offlineAfter={state.polling.offlineAfter} hint={offlineAfterHint(state)} />
            </Noted>
            <DefaultRow kind="snmp" setting={snmp} />
          </div>
        </section>
      </Noted>
    </div>
  )
}
