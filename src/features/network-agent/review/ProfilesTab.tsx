import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { POLLING_CHOICES } from '../logic/devices'
import { profileRows, resetProfile, setProfilePolling } from '../logic/profiles'
import type { ProfileRow } from '../logic/profiles'
import { formatCount } from '../logic/targets'

// The Profiles tab of setup step 4, and the table of the Profiles page: every profile in use, with
// the devices that use it, the metrics it collects (the ones the customer added counted apart), the
// interval it polls at, where it comes from, and what can be done with it. The interval is set here,
// in a list on the row, and every device of the profile follows it unless the device has an interval
// of its own, which is set in Devices and wins. Customize (View draft for a profile being drafted)
// opens the profile in the editor, a page of its own. Reset gives a profile the customer changed
// back as it ships, after they confirm it in a dialog. Which rows there are and what each says is
// worked out by the logic from the saved demo, and the interval and the reset are saved there too.
// Only the profile being asked about in the dialog belongs to the screen.
//
// The editor sends the customer back here with a notice in the router's state ("Saved to your
// account"). The tab takes the notice into its own state when it opens, and at once clears it from the
// history entry, so it shows once: a reload, or Back and Forward to the entry, do not bring it back.
// It shows over the table until the customer changes an interval or confirms a reset.

const NOTHING = 'No profiles in use yet.'

// The widths are fixed, so the columns stay where they are however long the rows turn out to be, and
// with the last column's they add up to 100%. A cell keeps 20px of its width for padding. In a table
// 1,060px wide, Source has about 230px for text, enough for "Draft · PR #482 open · your account", its
// longest value (218px at 13px), and Profile has about 200px, enough for "RUCKUS ICX 8200-48PF
// (draft)" (194px). What still does not fit, like a long model, ends in dots. The last column holds
// the buttons. It has room for any one of them, and a row that has two puts one under the other.
const COLUMNS = [
  { name: 'Profile', width: '21%' },
  { name: 'Used by', width: '18.5%' },
  { name: 'Metrics', width: '10.5%' },
  { name: 'Polling', width: '9.5%' },
  { name: 'Source', width: '23.5%' },
]
const ACTIONS_WIDTH = '17%'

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
// has all of it. A second line, like the model under the devices, is quieter.
const LINE: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
const QUIET_LINE: CSSProperties = { ...LINE, color: 'var(--muted)' }

const BUTTONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8 }

const NOTICE: CSSProperties = { margin: '0 0 12px', color: 'var(--green)' }

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The words on the button that opens a profile in the editor, and on the one that gives a profile
// back as it ships. Built as records keyed by the type, so a kind added to the type and left out
// here fails to compile.
const ACTION_LABELS: Record<NonNullable<ProfileRow['action']>, string> = {
  customize: 'Customize',
  'view-draft': 'View draft',
}
const RESET_LABELS: Record<NonNullable<ProfileRow['reset']>, string> = {
  standard: 'Reset to standard',
  draft: 'Reset to draft',
}

// The intervals to pick from, as the Devices table writes them: "120 s".
const POLLING_OPTIONS = POLLING_CHOICES.map((seconds) => ({
  value: String(seconds), label: `${seconds} s`,
}))

// The interval that a value of the list stands for, or undefined if it stands for none. A list only
// gives back one of its own options, so this is a check for the types, not a filter.
const secondsOf = (value: string) => POLLING_CHOICES.find((seconds) => String(seconds) === value)

// A number of devices written out: "1 device", "5,030 devices".
const deviceCount = (n: number) => `${formatCount(n)} ${n === 1 ? 'device' : 'devices'}`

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

// The notice that came with the router's state, or null for a state with none, or one that holds
// something else than text.
function noticeOf(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null
  const notice = (state as { notice?: unknown }).notice
  return typeof notice === 'string' && notice !== '' ? notice : null
}

// One line of text in a cell, with the whole of it in the title. `id` is for the line that names a
// profile.
function Line({ text, quiet = false, id }: { text: string; quiet?: boolean; id?: string }) {
  return <div id={id} title={text} style={quiet ? QUIET_LINE : LINE}>{text}</div>
}

// One profile: a cell for each column. The list on the row sets this profile's interval. Customize (or
// View draft) and the reset button, when the row has them, point to the profile's name as their
// description.
function BodyRow({
  row, onOpen, onReset, onPolling,
}: {
  row: ProfileRow
  onOpen: (profileId: string) => void
  onReset: (row: ProfileRow) => void
  onPolling: (profileId: string, value: string) => void
}) {
  return (
    <tr>
      <td style={CELL}><Line id={nameId(row)} text={row.name} /></td>
      <td style={CELL}>
        <Line text={deviceCount(row.devices)} />
        <Line text={row.model} quiet />
      </td>
      <td style={CELL}><Line text={metricsText(row)} /></td>
      <td style={CELL}>
        <Select
          label={`Polling interval for ${row.name}`}
          hideLabel
          value={String(row.polling)}
          onChange={(value) => onPolling(row.id, value)}
          options={POLLING_OPTIONS}
        />
      </td>
      <td style={CELL}>
        <Line text={row.sourceText} />
        {row.draftNote !== null && <Line text={row.draftNote} quiet />}
      </td>
      <td style={CELL}>
        <div style={BUTTONS}>
          {row.action !== null && (
            <Button type="button" variant="ghost" aria-describedby={nameId(row)} onClick={() => onOpen(row.id)}>
              {ACTION_LABELS[row.action]}
            </Button>
          )}
          {row.reset !== null && (
            <Button type="button" variant="ghost" aria-describedby={nameId(row)} onClick={() => onReset(row)}>
              {RESET_LABELS[row.reset]}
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

// The dialog that asks before a profile is given back as it ships: the customer's changes to it, its
// saved metrics and its interval, are removed from their account, and that can't be undone.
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
  const { pathname, search, state: routed } = useLocation()
  const navigate = useNavigate()
  const [asked, setAsked] = useState<ProfileRow | null>(null)
  // The notice the tab opened with, kept in the tab: the router's state is not read again.
  const [notice, setNotice] = useState(() => noticeOf(routed))

  // When the tab opens with a notice, the history entry is replaced by itself without the state. It is
  // the same path and query (`?tab=` stays), so the page stays where it is: the app shell only scrolls
  // back to the top for another path.
  useEffect(() => {
    if (noticeOf(routed) !== null) navigate({ pathname, search }, { replace: true, state: null })
  }, [])

  const rows = profileRows(state)

  const pickInterval = (profileId: string, value: string) => {
    const seconds = secondsOf(value)
    if (seconds === undefined) return
    updateState((s) => setProfilePolling(s, profileId, seconds))
    setNotice(null)
  }

  const confirmReset = () => {
    if (asked !== null) updateState((s) => resetProfile(s, asked.id))
    setAsked(null)
    setNotice(null)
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
