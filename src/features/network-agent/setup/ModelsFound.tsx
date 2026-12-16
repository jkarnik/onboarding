import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CSSProperties, Ref } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { Modal } from '../../../components/ui/Modal'
import { useNetworkAgent } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import { discoveryView, standardNameOf } from '../logic/discovery'
import { draftedProfilePath } from '../logic/draftedProfile'
import type { Device } from '../logic/inventory'
import { modelRows, noProfileLine } from '../logic/modelRows'
import type { ModelRow } from '../logic/modelRows'
import { setupPath } from '../logic/setup'
import { countOf, formatCount, ipToNumber } from '../logic/targets'
import { CANT_IDENTIFY, CANT_IDENTIFY_ONE, snmpwalkOf } from '../logic/unidentified'
import { HeaderRow } from '../overview/HeaderRow'
import { CELL, MUTED, TABLE_BOX, tableStyle } from '../overview/tableStyles'

// Step 3's list of the devices found, by model: one row for each device model discovery has found a
// device of, with the profile its devices are monitored with, or the mark that none exists yet, and
// how many devices it has. A row opens to list its devices, a few at a time, and on the row of a
// profile drafted for the model, to the screen of that draft. The rows come from modelRows; what is
// open, and how many devices each open row has shown, is this component's, kept by the model's name
// so a row stays as it is when the rows move while the scan fills them in.

const NOTHING_YET = 'No devices found yet.'
const NOTHING_ANSWERED = 'No devices answered in these ranges.'

// How many devices a row lists when it opens, and how many more each press of "+ N more" adds.
const FIRST_DEVICES = 3
const MORE_DEVICES = 10

// The widths are fixed and add up to 100%, so the columns stay where they are however long the rows
// turn out to be. A cell wraps, and the Devices cell, with the shortest words, never does.
const COLUMNS = [
  { name: 'Model', width: '36%' },
  { name: 'Profile', width: '46%' },
  { name: 'Devices', width: '18%' },
]

// A table narrower than this scrolls sideways, rather than letting a count run out of its cell. It is
// under step 3's column with the notes on (583px at a 1280px window, 635px at 1366), so the table
// fits there whole. "5,030 devices", the longest count, measures 90px in Chrome in bold, and the
// Devices column, 18% of the table, has room for it from a table 570px wide.
const TABLE_MIN_WIDTH = 570

const TABLE = tableStyle(TABLE_MIN_WIDTH)

// Every digit the same width, so a count that changes every tick does not shift what is beside it.
const TABULAR: CSSProperties = { fontVariantNumeric: 'tabular-nums' }

// The heading on the left, how many devices that is on the right.
const LIST_HEADER: CSSProperties = {
  margin: '20px 0 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16,
}

const HEADING: CSSProperties = { margin: 0, fontSize: 15 }

const COUNT: CSSProperties = { ...MUTED, ...TABULAR }

// The button that opens a row: the arrow, then the model's name, in the look of the row's text and not
// of a button. A name longer than the cell goes on to a second line.
const TOGGLE: CSSProperties = {
  display: 'flex', alignItems: 'baseline', gap: 6, padding: 0, border: 'none', background: 'none',
  color: 'inherit', font: 'inherit', fontWeight: 600, textAlign: 'left', cursor: 'pointer',
  overflowWrap: 'anywhere',
}

const ARROW: CSSProperties = { color: 'var(--blue)', fontSize: 16 }

// The Devices cell: its count stays on one line. The room at its right is small, as the column is only
// 18% of the table and the count is the widest thing in it.
const DEVICES: CSSProperties = {
  ...CELL, padding: '8px 2px 8px 10px', whiteSpace: 'nowrap', fontWeight: 600, ...TABULAR,
}

// The second line of an open row, one cell across the three, under the model's name. It has no line
// above it, so it reads as part of its row.
const DETAILS: CSSProperties = { padding: '0 10px 10px 26px', verticalAlign: 'top' }

const DEVICE_LIST: CSSProperties = {
  margin: 0, padding: 0, listStyle: 'none', display: 'grid', rowGap: 2, fontSize: 12, ...TABULAR,
}

// An address and a hostname, in two columns that line up from one device to the next.
const DEVICE: CSSProperties = { display: 'grid', gridTemplateColumns: '9em 1fr', columnGap: 12 }

const HOSTNAME: CSSProperties = { overflowWrap: 'anywhere' }

const ACTIONS: CSSProperties = { marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 8 }

// The error under the name of a row of devices that cannot be identified, in the amber of the mark that a
// model has no profile, and the sample snmpwalk output in the panel, in the text of a terminal.
const ERROR: CSSProperties = { margin: '0 0 8px', color: 'var(--amber)', fontSize: 13 }

const WALK: CSSProperties = {
  margin: '12px 0 0', padding: 12, overflowX: 'auto', fontSize: 12, lineHeight: 1.5,
  background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// A device's line in the list of a row of devices that cannot be identified: its address and hostname as
// the others have them, and the link to its snmpwalk output at the end.
const DEVICE_WITH_LINK: CSSProperties = { ...DEVICE, gridTemplateColumns: '9em 1fr auto', alignItems: 'baseline' }

// The link: a button that opens a panel, in the look of a link, as its words are.
const LINK: CSSProperties = {
  padding: 0, border: 'none', background: 'none', color: 'var(--blue)', font: 'inherit',
  textDecoration: 'underline', cursor: 'pointer', whiteSpace: 'nowrap',
}
// The devices of a model by address and then hostname, which is not the order they were found in.
// An address is compared as the number it stands for, so 10.10.18.9 comes before 10.10.18.19; one
// that is not an address comes last.
function byAddress(devices: ReadonlyArray<Readonly<Device>>): ReadonlyArray<Readonly<Device>> {
  const keyed = devices.map((device) => ({ device, address: ipToNumber(device.ip) ?? Infinity }))
  keyed.sort((a, b) => a.address - b.address || a.device.hostname.localeCompare(b.device.hostname, 'en'))
  return keyed.map(({ device }) => device)
}

// The open part of a row: the first `shown` devices of the model, then the buttons: "+ N more" while
// there are devices not listed, and "View drafted profile" on the row of a drafted profile, which opens
// its screen with the way back to this row.
function RowDetails({ row, shown, onMore }: { row: ModelRow; shown: number; onMore: () => void }) {
  const navigate = useNavigate()
  const devices = useMemo(() => byAddress(row.devices), [row.devices])
  const [walked, setWalked] = useState<Readonly<Device> | null>(null)
  const left = devices.length - shown
  const draft = row.draft
  return (
    <>
      {row.unresolved && <p style={ERROR}>{CANT_IDENTIFY}</p>}
      <ul aria-label={`Devices of ${row.name}`} style={DEVICE_LIST}>
        {devices.slice(0, shown).map((device) => (
          <li key={device.id} style={row.unresolved ? DEVICE_WITH_LINK : DEVICE}>
            <span>{device.ip}</span>
            <span style={HOSTNAME}>{device.hostname}</span>
            {row.unresolved && (
              <button
                type="button"
                aria-label={`View snmpwalk output of ${device.hostname}`}
                onClick={() => setWalked(device)}
                style={LINK}
              >
                View snmpwalk output
              </button>
            )}
          </li>
        ))}
      </ul>
      {walked !== null && (
        <Modal open title={`snmpwalk output · ${walked.hostname} (${walked.ip})`} onClose={() => setWalked(null)}>
          <p style={{ ...ERROR, fontSize: 14 }}>{CANT_IDENTIFY_ONE}</p>
          <pre style={WALK}>{snmpwalkOf(walked).join('\n')}</pre>
        </Modal>
      )}
      {(left > 0 || draft !== null) && (
        <div style={ACTIONS}>
          {left > 0 && (
            <Button type="button" variant="ghost" size="small" onClick={onMore}>
              {`+ ${formatCount(left)} more`}
            </Button>
          )}
          {draft !== null && (
            <Button
              type="button"
              variant="ghost"
              size="small"
              onClick={() => navigate(draftedProfilePath(draft, `${setupPath('discover')}?model=${draft}`))}
            >
              View drafted profile
            </Button>
          )}
        </div>
      )}
    </>
  )
}

// One model's two lines. The first has the button that opens the row, the profile (the mark in amber
// while the model has none) and the model's devices; the second, once it is open, has the devices
// listed. Each row is a body of its own, so the open part sits under the line it belongs to.
function ModelBody(props: {
  row: ModelRow
  open: boolean
  shown: number
  toggleRef?: Ref<HTMLButtonElement>
  onToggle: () => void
  onMore: () => void
}) {
  const { row, open, shown, toggleRef, onToggle, onMore } = props
  const detailsId = useId()
  return (
    <tbody>
      <tr>
        <td style={CELL}>
          <button
            ref={toggleRef}
            type="button"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={onToggle}
            style={TOGGLE}
          >
            <span aria-hidden="true" style={ARROW}>{open ? '▾' : '▸'}</span>
            {row.name}
          </button>
        </td>
        <td style={row.noProfile || row.unresolved ? { ...CELL, color: 'var(--amber)' } : CELL}>{row.profile}</td>
        <td style={DEVICES}>{countOf(row.devices.length, 'device')}</td>
      </tr>
      {open && (
        <tr id={detailsId}>
          <td colSpan={COLUMNS.length} style={DETAILS}>
            <RowDetails row={row} shown={Math.min(shown, row.devices.length)} onMore={onMore} />
          </td>
        </tr>
      )}
    </tbody>
  )
}

// Step 3's list of the devices found, by model: "Found so far" (just "Found" once the scan is done)
// with how many devices that is, the table, and under it the line about the models with no profile.
// With no model to list, one line says why: the scan is still looking, or it ended and nothing in the
// ranges answered. `openDraft` is the drafted profile whose model's row starts open, from the address
// a drafted profile's screen leads back to; that row is scrolled into view once, just after the list
// opens, so the way back lands where it left, wherever the row falls in the list.
export function ModelsFound({ openDraft }: { openDraft: DraftModelId | null }) {
  const state = useNetworkAgent()
  const view = discoveryView(state)
  const rows = modelRows(state)
  const done = state.discovery.status === 'done'
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(openDraft === null ? [] : [standardNameOf(openDraft)]),
  )
  const [shown, setShown] = useState<Readonly<Record<string, number>>>({})
  const line = noProfileLine(state)
  const reopened = openDraft === null ? null : standardNameOf(openDraft)
  const reopenedToggle = useRef<HTMLButtonElement>(null)
  // On the next frame, not at once: the shell puts <main> back at the top when the path changes, in an
  // effect that runs after this one's, and would scroll the row away again.
  useEffect(() => {
    const frame = requestAnimationFrame(() => reopenedToggle.current?.scrollIntoView({ block: 'center' }))
    return () => cancelAnimationFrame(frame)
  }, [])

  const toggle = (name: string) => setOpen((was) => {
    const next = new Set(was)
    if (!next.delete(name)) next.add(name)
    return next
  })
  const more = (name: string) => setShown((was) => ({ ...was, [name]: (was[name] ?? FIRST_DEVICES) + MORE_DEVICES }))

  return (
    <>
      <div style={LIST_HEADER}>
        <h3 style={HEADING}>{done ? 'Found' : 'Found so far'}</h3>
        <span style={COUNT}>{countOf(view.found, 'device')}</span>
      </div>
      {rows.length > 0 ? (
        <div style={TABLE_BOX}>
          <table aria-label="Devices found, by model" style={TABLE}>
            <thead><HeaderRow columns={COLUMNS} /></thead>
            {rows.map((row) => (
              <ModelBody
                key={row.name}
                row={row}
                open={open.has(row.name)}
                shown={shown[row.name] ?? FIRST_DEVICES}
                toggleRef={row.name === reopened ? reopenedToggle : undefined}
                onToggle={() => toggle(row.name)}
                onMore={() => more(row.name)}
              />
            ))}
          </table>
        </div>
      ) : (
        <p style={{ ...MUTED, margin: 0 }}>{done ? NOTHING_ANSWERED : NOTHING_YET}</p>
      )}
      {line !== null && <p style={{ margin: '8px 0 0', fontSize: 13 }}>{line}</p>}
    </>
  )
}
