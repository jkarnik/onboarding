import { useState } from 'react'
import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { draftedModelOf, draftedProfilePath } from '../logic/draftedProfile'
import {
  PING_CHOICES, SNMP_CHOICES, intervalWords, overrideOf, pollingProblem, setOverride,
} from '../logic/polling'
import { editorPath } from '../logic/profileEditor'
import { profileRows, resetProfile } from '../logic/profiles'
import type { ProfileRow } from '../logic/profiles'
import { countOf } from '../logic/targets'
import { SETUP_NOTES } from '../notes/setupNotes'
import { CELL, HEAD_CELL, MUTED, TABLE_BOX, tableStyle } from '../overview/tableStyles'
import type { NetworkAgentState, PollKind } from '../types'
import { useRoutedNotice } from './useRoutedNotice'

// The table of the profiles in use, on step 5 and on the Profiles page: for each profile whether it is
// Standard or Local, the devices that use it, the metrics it collects (the ones the customer added
// counted under the total), how it is pinged and how it is polled with SNMP, and what can be done with
// it. Each profile has two lines, so that the table fits beside the notes: its words in columns, and
// under them its lists and its buttons. Ping and SNMP each have a list: Default, an interval, or Off,
// which for SNMP says that the profile's devices are only pinged. What a list sets is an override of the
// setup's defaults, and every device of the profile follows it. It is a setting of the row and does not
// make a profile Local.
// A choice that would leave the profile with neither on is not in the list (pollingProblem), and
// changing one re-sizes the plan in step 6. Customize (Edit for a Local profile) opens the profile in
// the editor, a page of its own that leads back to `backTo`. A draft still being drafted has nothing to
// edit yet. A profile drafted for a device model that had none has View drafted profile too, first of
// its buttons, which opens the draft's screen (also leading back to `backTo`) whatever its stage, even
// after its pull request has merged. A standard profile the customer customized stays in the table,
// greyed, below the Local profile that has its devices now, with nothing to set or press. Reset to
// standard gives that Local profile back to the standard one, after they confirm it in a dialog.
// Which rows there are and what each says is worked out by the logic from the saved demo, and the
// overrides and the reset are saved there too. Only the profile being asked about in the dialog
// belongs to the screen. A row is known by its own id: a Local profile made by customizing has the id
// of the profile, and the greyed row of the standard profile it extends has another.
//
// The editor sends the customer back here with a notice in the router's state ("Saved to your
// account"). useRoutedNotice gives the notice to the table, and takes it out of the history entry at
// once, so it shows once: a reload, or Back and Forward to the entry, do not bring it back. It shows
// over the table until the customer changes a list or confirms a reset.
//
// Two notes are pinned here. A note can't go inside a cell: on a narrow page its card would go under
// the pin, in the cell. So the one on Customize, Edit and Reset to standard is round the whole table,
// and the one on drafted profiles is on the line above it, while the table has a draft.

const NOTHING = 'No profiles in use yet.'

// The line above the table, and what it says: the spec's own name for what the table lists.
const CAPTION_WORDS = 'Every profile in use'

// The columns of a profile's first line. The widths are fixed, so the columns stay where they are
// however long the rows turn out to be, and they add up to 100%. A cell keeps 20px of its width for
// padding. In a table 520px wide, Profile has about 224px for text, more than the 191px of the longest
// name of a profile, Type 68px for its pill (65px), Devices 89px for "5,030 devices" (86px) and Metrics
// 58px for "+4 added". What still does not fit ends in dots, and the line under a name wraps.
const COLUMNS = [
  { name: 'Profile', width: '47%' },
  { name: 'Type', width: '17%' },
  { name: 'Devices', width: '21%' },
  { name: 'Metrics', width: '15%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell into dots. With the
// notes on, step 5's column is 583px wide at a 1280px window and 635px at 1366, and never under 528px
// while the notes have their rail (it goes below a layout 900px wide). The table's box takes 2px for its
// border. So what is set and done for a profile is on a line of its own, and the line of words fits.
const TABLE_MIN_WIDTH = 520

const TABLE = tableStyle(TABLE_MIN_WIDTH)

// A line of text in a cell is one line. What does not fit ends in an ellipsis; the title of the line
// has all of it.
const LINE: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }

// The line under a profile's name, which says where a Local profile comes from, and the metrics the
// customer added under the total. It is quieter, and it wraps, as the longest of them is longer than
// the column.
const DETAIL: CSSProperties = { color: 'var(--muted)', fontSize: 12 }

// A greyed row is a standard profile the customer customized: it is kept in the table, faded, with
// nothing to set or press.
const GREYED_ROW: CSSProperties = { opacity: 0.55, color: 'var(--muted)' }

// The type of a profile, in a pill that stays quiet: an outline in the grey of a label.
const PILL: CSSProperties = {
  display: 'inline-block', padding: '1px 8px', borderRadius: 999, fontSize: 12,
  color: 'var(--muted)', border: '1px solid var(--border)',
}

// A profile's second line: one cell as wide as the table, under the first line's cells and with no
// line between them, so the two read as one profile. Its lists and its buttons are in a row that wraps
// where the table is narrow, the buttons going under the lists.
const CONTROLS_CELL: CSSProperties = { padding: '0 10px 10px', textAlign: 'left' }

const CONTROLS: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px',
}

// A list and the word for it before it, Ping or SNMP, as the panel of the defaults has them.
const FIELD: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6 }

// The box of each kind's list, as wide as the list needs for its longest option ("Every 5 min" and
// "Off · Ping only"), so the lists stand in line from one row to the next, whatever each offers.
const LIST_BOX: Record<PollKind, CSSProperties> = {
  ping: { flex: '0 0 124px' },
  snmp: { flex: '0 0 142px' },
}

// The buttons go to the end of the line, so they stand in line from one row to the next too.
const BUTTONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginLeft: 'auto' }

const NOTICE: CSSProperties = { margin: '0 0 12px', color: 'var(--green)' }

// The line above the table. The space under it is its own margin, outside the box a note puts round
// the words, so the card of the note, when it shows under them, is close to the line.
const CAPTION: CSSProperties = { margin: '0 0 8px', color: 'var(--muted)', fontSize: 13 }

// The words on the button that opens a profile in the editor: Customize on a Standard profile, Edit on a
// Local one. Built as a record keyed by the type, so a kind added to the type and left out here fails
// to compile.
const ACTION_LABELS: Record<NonNullable<ProfileRow['action']>, string> = {
  customize: 'Customize',
  edit: 'Edit',
}

// The words on the button that opens a drafted profile's screen.
const VIEW_DRAFT_LABEL = 'View drafted profile'

// The words on the button that gives a Local profile made by customizing back to the standard one.
const RESET_LABEL = 'Reset to standard'

// The words of the Type column.
const TYPE_LABELS: Record<ProfileRow['type'], string> = { standard: 'Standard', local: 'Local' }

// What the lists of a row are made of, for each kind: the intervals to pick from, and the words of Off.
// SNMP off is Ping only: the profile's devices are pinged and no longer polled. Records keyed by the
// kind, so a kind added to the type and left out here fails to compile.
const KIND_NAMES: Record<PollKind, string> = { ping: 'Ping', snmp: 'SNMP' }
const INTERVALS: Record<PollKind, readonly number[]> = { ping: PING_CHOICES, snmp: SNMP_CHOICES }
const OFF_WORDS: Record<PollKind, string> = { ping: 'Off', snmp: 'Off · Ping only' }

// What a list can be set to: back to the default, off, or every so many seconds.
type Choice = 'default' | 'off' | number

// The options a kind's list can have, top to bottom: Default, the intervals of the kind, shortest first,
// and Off. The value of an option is `default`, `off` or the number of seconds.
function optionsFor(kind: PollKind): { value: string; label: string }[] {
  return [
    { value: 'default', label: 'Default' },
    ...INTERVALS[kind].map((seconds) => ({
      value: String(seconds), label: `Every ${intervalWords(seconds)}`,
    })),
    { value: 'off', label: OFF_WORDS[kind] },
  ]
}

const OPTIONS: Record<PollKind, { value: string; label: string }[]> = {
  ping: optionsFor('ping'),
  snmp: optionsFor('snmp'),
}

// What the value of an option stands for, or null for a value that is none. Which seconds are choices
// of a kind is for setOverride to say.
function choiceOf(value: string): Choice | null {
  if (value === 'default' || value === 'off') return value
  return /^\d+$/.test(value) ? Number(value) : null
}

// The option a profile's list shows: the one for its override, or Default when it has none.
const selectedValue = (set: 'off' | number | undefined): string => (set === undefined ? 'default' : String(set))

// The options a row's list offers: all of them but the ones pollingProblem refuses, which would leave
// the profile with neither Ping nor SNMP. The option the row has stays, whatever the defaults have
// become since, or the list would show another choice than the one that is set.
function offeredFor(s: NetworkAgentState, row: ProfileRow, kind: PollKind, current: string) {
  return OPTIONS[kind].filter(({ value }) => {
    const choice = choiceOf(value)
    return value === current || (choice !== null && pollingProblem(s, row.id, kind, choice) === null)
  })
}

// A draft is a Local profile that was not made by customizing a standard one. Those are the only Local
// profiles with Reset to standard, so any other is a draft: while it is being drafted, once it is
// proposed to the library, and after the customer has changed it.
const isDraft = (row: ProfileRow) => row.type === 'local' && !row.resettable

// The id of the line that names a profile, which the buttons of its row point to as their
// description. Every row has the same words on its buttons, so this says whose they are.
const nameId = (row: ProfileRow) => `profile-name-${row.id}`

// One line of text in a cell, with the whole of it in the title. `id` is for the line that names a
// profile.
function Line({ text, id }: { text: string; id?: string }) {
  return <div id={id} title={text} style={LINE}>{text}</div>
}

// A row's list for Ping or SNMP, after the word for it. The list is named for the profile ("Ping for
// Ruckus ICX switches") so that it stays apart from the controls of the defaults, whose names are Ping,
// SNMP, Ping interval and SNMP interval, and its name holds the word shown beside it. Its options come
// from the state the table was drawn from; the change is worked out from the saved state when it is made.
function PollField({ state, row, kind, onPick }: {
  state: NetworkAgentState
  row: ProfileRow
  kind: PollKind
  onPick: (profileId: string, kind: PollKind, value: string) => void
}) {
  const current = selectedValue(overrideOf(state, row.id)?.[kind])
  return (
    <div style={FIELD}>
      <span>{KIND_NAMES[kind]}</span>
      <div style={LIST_BOX[kind]}>
        <Select
          label={`${KIND_NAMES[kind]} for ${row.name}`}
          hideLabel
          value={current}
          options={offeredFor(state, row, kind, current)}
          onChange={(value) => onPick(row.id, kind, value)}
        />
      </div>
    </div>
  )
}

// One profile, as a row group of two lines: the first has a cell for each column, and the second its
// lists and, when it has them, View drafted profile, Customize or Edit and the reset button, which point
// to the profile's name as their description. A greyed profile has nothing to set or press, so it is its
// first line alone.
function ProfileRows({ state, row, onOpen, onView, onReset, onPick }: {
  state: NetworkAgentState
  row: ProfileRow
  onOpen: (profileId: string) => void
  onView: (profileId: string) => void
  onReset: (row: ProfileRow) => void
  onPick: (profileId: string, kind: PollKind, value: string) => void
}) {
  // Every row whose id is a draft model's has the draft's screen to view, at any stage; a greyed row has
  // no buttons at all.
  const viewable = !row.greyed && draftedModelOf(row.id) !== null
  return (
    <tbody style={row.greyed ? GREYED_ROW : undefined}>
      <tr>
        <td style={CELL}>
          <Line id={nameId(row)} text={row.name} />
          {row.detail !== null && <div style={DETAIL}>{row.detail}</div>}
        </td>
        <td style={CELL}><span style={PILL}>{TYPE_LABELS[row.type]}</span></td>
        <td style={CELL}><Line text={countOf(row.devices, 'device')} /></td>
        <td style={CELL}>
          <Line text={String(row.metrics)} />
          {row.customMetrics > 0 && <div style={DETAIL}>{`+${row.customMetrics} added`}</div>}
        </td>
      </tr>
      {!row.greyed && (
        <tr>
          <td colSpan={COLUMNS.length} style={CONTROLS_CELL}>
            <div style={CONTROLS}>
              {(['ping', 'snmp'] as const).map((kind) => (
                <PollField key={kind} state={state} row={row} kind={kind} onPick={onPick} />
              ))}
              {(viewable || row.action !== null || row.resettable) && (
                <div style={BUTTONS}>
                  {viewable && (
                    <Button type="button" variant="ghost" aria-describedby={nameId(row)} onClick={() => onView(row.id)}>
                      {VIEW_DRAFT_LABEL}
                    </Button>
                  )}
                  {row.action !== null && (
                    <Button type="button" variant="ghost" aria-describedby={nameId(row)} onClick={() => onOpen(row.id)}>
                      {ACTION_LABELS[row.action]}
                    </Button>
                  )}
                  {row.resettable && (
                    <Button type="button" variant="ghost" aria-describedby={nameId(row)} onClick={() => onReset(row)}>
                      {RESET_LABEL}
                    </Button>
                  )}
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </tbody>
  )
}

// The header row, over the cells of each profile's first line.
function HeaderRow() {
  return (
    <tr>
      {COLUMNS.map(({ name, width }) => (
        <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
      ))}
    </tr>
  )
}

// The dialog that asks before a Local profile is given back to the standard one it extends: the metrics
// the customer added are removed from their account, and that can't be undone. The overrides set for
// the profile are settings of its row, and stay.
function ResetDialog({
  row, onConfirm, onCancel,
}: { row: ProfileRow; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal
      open
      title={`Reset ${row.name}?`}
      onClose={onCancel}
      width="min(480px, 92vw)"
      footer={<>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="button" variant="danger" onClick={onConfirm}>Reset</Button>
      </>}
    >
      <p style={{ margin: 0 }}>Your changes are removed from your account.</p>
    </Modal>
  )
}

// The line above the table. The note on drafted profiles is pinned on it, with its pin right after the
// words, while the table has a draft: a draft is a row like any other, and the note can't go in its
// cell.
function Caption({ drafts }: { drafts: boolean }) {
  const words = <span>{CAPTION_WORDS}</span>
  return (
    <div style={CAPTION}>
      {drafts ? <Noted note={SETUP_NOTES.reviewDrafts} inline>{words}</Noted> : words}
    </div>
  )
}

// The table of profiles, with the notice over it when the editor sent one, and the reset dialog while
// the customer is asked. The dialog is for the one profile whose button was pressed, and stays until
// the customer answers. With no profile in use, a line says so in place of the table.
export function ProfilesTable({ backTo }: { backTo: string }) {
  const state = useNetworkAgent()
  const navigate = useNavigate()
  const [asked, setAsked] = useState<ProfileRow | null>(null)
  // The notice the editor sent the customer back with, if it did: kept in the table, and shown once.
  const [notice, clearNotice] = useRoutedNotice()

  const rows = profileRows(state)

  // A choice picked in a row's list, for Ping or for SNMP. A value that stands for no choice is ignored,
  // and so is one the profile can't have, which setOverride passes over.
  const pick = (profileId: string, kind: PollKind, value: string) => {
    const choice = choiceOf(value)
    if (choice === null) return
    updateState((s) => setOverride(s, profileId, kind, choice))
    clearNotice()
  }

  const confirmReset = () => {
    if (asked !== null) updateState((s) => resetProfile(s, asked.id))
    setAsked(null)
    clearNotice()
  }

  return (
    <div>
      {notice !== null && <p role="status" style={NOTICE}>{notice}</p>}
      {rows.length === 0 ? (
        <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>
      ) : (
        <>
          <Caption drafts={rows.some(isDraft)} />
          <Noted note={SETUP_NOTES.reviewCustomize}>
            <div style={TABLE_BOX}>
              <table aria-label="Profiles" style={TABLE}>
                <thead>
                  <HeaderRow />
                </thead>
                {rows.map((row) => (
                  <ProfileRows
                    key={row.id}
                    state={state}
                    row={row}
                    onOpen={(profileId) => navigate(editorPath(profileId, backTo))}
                    onView={(profileId) => navigate(draftedProfilePath(profileId, backTo))}
                    onReset={setAsked}
                    onPick={pick}
                  />
                ))}
              </table>
            </div>
          </Noted>
        </>
      )}
      {asked !== null && (
        <ResetDialog row={asked} onConfirm={confirmReset} onCancel={() => setAsked(null)} />
      )}
    </div>
  )
}
