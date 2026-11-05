import { useState } from 'react'
import type { CSSProperties } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { POLLING_CHOICES, pollingChoiceOf } from '../logic/devices'
import { profilePolling, setOverride } from '../logic/polling'
import { profileRows, resetProfile } from '../logic/profiles'
import type { ProfileRow } from '../logic/profiles'
import { countOf } from '../logic/targets'
import { useRoutedNotice } from './useRoutedNotice'

// The Profiles tab of setup step 4, and the table of the Profiles page: every profile in use, with
// whether it is Standard or Local, the devices that use it, the metrics it collects (the ones the
// customer added counted apart), what the profile says about Ping, the SNMP interval it polls at, and
// what can be done with it. The interval is set here, in a list on the row, as an override of the
// setup's SNMP default, and every device of the profile follows it; it is a setting of the row and does
// not make a profile Local. Customize (Edit for a Local profile) opens the profile in the editor, a
// page of its own. A draft still being drafted has nothing to open yet. A standard profile the
// customer customized stays in the table, greyed, below the Local profile that has its devices now,
// with nothing to set or press. Reset to standard gives that Local profile back to the standard one,
// after they confirm it in a dialog.
// Which rows there are and what each says is worked out by the logic from the saved demo, and the
// interval and the reset are saved there too. Only the profile being asked about in the dialog
// belongs to the screen.
//
// The editor sends the customer back here with a notice in the router's state ("Saved to your
// account"). useRoutedNotice gives the notice to the tab, and takes it out of the history entry at
// once, so it shows once: a reload, or Back and Forward to the entry, do not bring it back. It shows
// over the table until the customer changes an interval or confirms a reset.

const NOTHING = 'No profiles in use yet.'

// The widths are fixed, so the columns stay where they are however long the rows turn out to be, and
// with the last column's they add up to 100%. A cell keeps 20px of its width for padding. In a table
// 1,060px wide, Profile has about 265px for text, enough for the longest name with "(Acme)" after it.
// What still does not fit ends in dots, and the line under a name wraps. The last column holds the
// buttons. It has room for any one of them, and a row that has two puts one under the other.
const COLUMNS = [
  { name: 'Profile', width: '27%' },
  { name: 'Type', width: '8%' },
  { name: 'Devices', width: '11%' },
  { name: 'Metrics', width: '11%' },
  { name: 'Ping', width: '11%' },
  { name: 'SNMP', width: '12%' },
]
const ACTIONS_WIDTH = '20%'

// A table narrower than this scrolls sideways, rather than squeezing every cell into dots.
const TABLE_MIN_WIDTH = 1060

const TABLE_BOX: CSSProperties = {
  overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TABLE: CSSProperties = {
  width: '100%', minWidth: TABLE_MIN_WIDTH, tableLayout: 'fixed',
  borderCollapse: 'collapse', fontSize: 13,
}

const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600,
  color: 'var(--muted)', background: 'var(--panel-2)',
}

// The text sits in the middle of the row's height, level with the list.
const CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', verticalAlign: 'middle',
  borderTop: '1px solid var(--border)',
}

// A line of text in a cell is one line. What does not fit ends in an ellipsis; the title of the line
// has all of it.
const LINE: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }

// The line under a profile's name, which says where a Local profile comes from. It is quieter, and it
// wraps, as the longest of them is longer than the column.
const DETAIL: CSSProperties = { color: 'var(--muted)', fontSize: 12 }

// A greyed row is a standard profile the customer customized: it is kept in the table, faded, with
// nothing to set or press.
const GREYED_ROW: CSSProperties = { opacity: 0.55, color: 'var(--muted)' }

const BUTTONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 }

const NOTICE: CSSProperties = { margin: '0 0 12px', color: 'var(--green)' }

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The words on the button that opens a profile in the editor: Customize on a Standard profile, Edit on a
// Local one. Built as a record keyed by the type, so a kind added to the type and left out here fails
// to compile.
const ACTION_LABELS: Record<NonNullable<ProfileRow['action']>, string> = {
  customize: 'Customize',
  edit: 'Edit',
}

// The words on the button that gives a Local profile made by customizing back to the standard one.
const RESET_LABEL = 'Reset to standard'

// The words of the Type column.
const TYPE_LABELS: Record<ProfileRow['type'], string> = { standard: 'Standard', local: 'Local' }

// The intervals to pick from, as the Devices table writes them: "120 s".
const POLLING_OPTIONS = POLLING_CHOICES.map((seconds) => ({
  value: String(seconds), label: `${seconds} s`,
}))

// What the Metrics column says: the count, and for a profile the customer added metrics to, how many
// of them are theirs: "114 · 4 custom".
const metricsText = (row: ProfileRow) =>
  row.customMetrics > 0 ? `${row.metrics} · ${row.customMetrics} custom` : String(row.metrics)

// The id of the line that names a profile, which the buttons of its row point to as their
// description. Every row has the same words on its buttons, so this says whose they are.
const nameId = (row: ProfileRow) => `profile-name-${row.id}`

// The editor's address for a profile, and the page it leads back to: the one the customer is on, on
// its Profiles tab.
const editorPath = (profileId: string, from: string) =>
  `/network-agent/profiles/${encodeURIComponent(profileId)}/edit?back=${encodeURIComponent(`${from}?tab=profiles`)}`

// One line of text in a cell, with the whole of it in the title. `id` is for the line that names a
// profile.
function Line({ text, id }: { text: string; id?: string }) {
  return <div id={id} title={text} style={LINE}>{text}</div>
}

// One profile: a cell for each column. The list on the row sets this profile's SNMP interval, which is
// `seconds` now (none when SNMP is off for it). Customize or Edit and the reset button, when the row
// has them, point to the profile's name as their description. A greyed row has only its words.
function BodyRow({
  row, seconds, onOpen, onReset, onPolling,
}: {
  row: ProfileRow
  seconds: number | null
  onOpen: (profileId: string) => void
  onReset: (row: ProfileRow) => void
  onPolling: (profileId: string, value: string) => void
}) {
  return (
    <tr style={row.greyed ? GREYED_ROW : undefined}>
      <td style={CELL}>
        <Line id={nameId(row)} text={row.name} />
        {row.detail !== null && <div style={DETAIL}>{row.detail}</div>}
      </td>
      <td style={CELL}><Line text={TYPE_LABELS[row.type]} /></td>
      <td style={CELL}><Line text={countOf(row.devices, 'device')} /></td>
      <td style={CELL}><Line text={metricsText(row)} /></td>
      <td style={CELL}>{!row.greyed && <Line text={row.ping} />}</td>
      <td style={CELL}>
        {!row.greyed && (
          <Select
            label={`Polling interval for ${row.name}`}
            hideLabel
            value={String(seconds ?? '')}
            onChange={(value) => onPolling(row.id, value)}
            options={POLLING_OPTIONS}
          />
        )}
      </td>
      <td style={CELL}>
        <div style={BUTTONS}>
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
      </td>
    </tr>
  )
}

// The header row. The last column has no heading to show, so it is named for a screen reader.
function HeaderRow() {
  return (
    <tr>
      {COLUMNS.map(({ name, width }) => (
        <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
      ))}
      <th scope="col" aria-label="Actions" style={{ ...HEAD_CELL, width: ACTIONS_WIDTH }} />
    </tr>
  )
}

// The dialog that asks before a Local profile is given back to the standard one it extends: the metrics
// the customer added are removed from their account, and that can't be undone. The intervals set for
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

// The table of profiles, with the notice over it when the editor sent one, and the reset dialog while
// the customer is asked. The dialog is for the one profile whose button was pressed, and stays until
// the customer answers. With no profile in use, a line says so in place of the table.
export function ProfilesTab() {
  const state = useNetworkAgent()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [asked, setAsked] = useState<ProfileRow | null>(null)
  // The notice the editor sent the customer back with, if it did: kept in the tab, and shown once.
  const [notice, clearNotice] = useRoutedNotice()

  const rows = profileRows(state)

  // An interval picked in a row's list, which sets the SNMP interval of the profile. A value that
  // stands for no interval is ignored, not saved. This list has no "Default" choice, so picking the
  // interval the setup's SNMP default polls at gives the profile back to the default, as picking 60
  // seconds did before the default could change. With the SNMP default off there is no such interval,
  // and whatever is picked is the profile's own.
  const pickInterval = (profileId: string, value: string) => {
    const seconds = pollingChoiceOf(value)
    if (seconds === null) return
    updateState((s) => {
      const { on, seconds: atDefault } = s.polling.defaults.snmp
      return setOverride(s, profileId, 'snmp', on && seconds === atDefault ? 'default' : seconds)
    })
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
        <div style={TABLE_BOX}>
          <table aria-label="Profiles" style={TABLE}>
            <thead>
              <HeaderRow />
            </thead>
            <tbody>
              {rows.map((row) => (
                <BodyRow
                  key={row.id}
                  row={row}
                  seconds={profilePolling(state, row.id).snmp}
                  onOpen={(profileId) => navigate(editorPath(profileId, pathname))}
                  onReset={setAsked}
                  onPolling={pickInterval}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {asked !== null && (
        <ResetDialog row={asked} onConfirm={confirmReset} onCancel={() => setAsked(null)} />
      )}
    </div>
  )
}
