import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Checkbox } from '../../../components/ui/Checkbox'
import { pageOf } from '../logic/deviceRows'
import type { DeviceRow } from '../logic/deviceRows'
import { formatCount } from '../logic/targets'

// Step 4's table of devices: one page of the rows at a time, a box on each row to select the
// device, and the pager under it. It keeps nothing of its own. The rows, the page and the
// selection come from the screen that holds it, and it reports a click on a box or on Previous or
// Next.

const NOTHING = 'No devices match.'

// The widths are fixed, so the columns stay where they are however long the rows turn out to be,
// and with the box's they add up to 100%. The box has a column before the others, just wide enough
// for a checkbox. Vendor / model and Profile hold the long names, so they get the most room, and
// what still does not fit ends in dots. A cell keeps 20px of its width for padding. In a table
// 1,000px wide, Status has 100px for text, enough for "Building profile", its longest value, and
// Polling has room for "120 s · device".
const BOX_WIDTH = '4%'
const COLUMNS = [
  { name: 'Name', width: '17%' },
  { name: 'IP', width: '11%' },
  { name: 'Vendor / model', width: '18%' },
  { name: 'Profile', width: '18%' },
  { name: 'Monitoring', width: '9%' },
  { name: 'Polling', width: '11%' },
  { name: 'Status', width: '12%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell into dots.
const TABLE_MIN_WIDTH = 960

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

// A body cell is one line. What does not fit ends in an ellipsis; the cell's title has all of it.
// The text sits in the middle of the row's height, level with the box.
const CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', verticalAlign: 'middle',
  borderTop: '1px solid var(--border)',
  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
}

// The cells that hold a box have no room to spare on the right, so the box fits its narrow column.
const BOX_PADDING = '6px 0 6px 10px'

// A device that is excluded or ignored is not monitored, so its whole row goes quiet.
const MUTED_ROW: CSSProperties = { color: 'var(--muted)' }

const PAGER: CSSProperties = {
  marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16,
}

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// Every digit the same width, so the range does not shift as the pages go by.
const SHOWING: CSSProperties = { ...MUTED, fontVariantNumeric: 'tabular-nums' }

const PAGER_BUTTONS: CSSProperties = { display: 'flex', gap: 8 }

// What a status cell's title says: the rule that removes an excluded device, so the table can say
// why a row is quiet, and the status itself for any other.
function statusTitle(row: DeviceRow): string {
  return row.excludedBy === null ? row.status : `Excluded by ${row.excludedBy}`
}

// One device: its box, then a cell for each column. The box selects or unselects this device alone.
// The row is muted when the device is excluded or ignored.
function BodyRow({
  row, selected, onSelect,
}: { row: DeviceRow; selected: boolean; onSelect: (ids: string[], on: boolean) => void }) {
  const quiet = row.status === 'Excluded' || row.status === 'Ignored'
  return (
    <tr style={quiet ? MUTED_ROW : undefined}>
      <td style={{ ...CELL, padding: BOX_PADDING }}>
        <Checkbox
          checked={selected}
          onChange={(on) => onSelect([row.id], on)}
          ariaLabel={`Select ${row.hostname}`}
        />
      </td>
      <td style={CELL} title={row.hostname}>{row.hostname}</td>
      <td style={CELL} title={row.ip}>{row.ip}</td>
      <td style={CELL} title={row.vendorModel}>{row.vendorModel}</td>
      <td style={CELL} title={row.profileName}>{row.profileName}</td>
      <td style={CELL} title={row.monitoring}>{row.monitoring}</td>
      <td style={CELL} title={row.polling}>{row.polling}</td>
      <td style={CELL} title={statusTitle(row)}>{row.status}</td>
    </tr>
  )
}

// The header row. Its box selects the whole page, or clears it when all of it is selected, and
// shows partly ticked while only some of the page is. `ids` are the devices on the page and
// `picked` how many of them are selected.
function HeaderRow({
  ids, picked, onSelect,
}: { ids: string[]; picked: number; onSelect: (ids: string[], on: boolean) => void }) {
  return (
    <tr>
      <th scope="col" style={{ ...HEAD_CELL, width: BOX_WIDTH, padding: BOX_PADDING }}>
        <Checkbox
          checked={ids.length > 0 && picked === ids.length}
          indeterminate={picked > 0 && picked < ids.length}
          onChange={(on) => onSelect(ids, on)}
          ariaLabel="Select all on this page"
        />
      </th>
      {COLUMNS.map(({ name, width }) => (
        <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
      ))}
    </tr>
  )
}

// "Showing 1–50 of 9,870" with Previous and Next. Previous has nowhere to go from the first page
// and Next from the last. The line is a polite live region, read whole, so a screen reader says the
// new range after a page turn. A button that is disabled can't keep the focus, so when the one in
// focus runs out of pages, the other takes it. Button takes no ref, so the two are found in the
// box that holds them, Previous first.
function Pager({
  from, to, total, page, pages, onPage,
}: {
  from: number; to: number; total: number; page: number; pages: number
  onPage: (page: number) => void
}) {
  const range = `${formatCount(from)}–${formatCount(to)}`
  const atStart = page <= 1
  const atEnd = page >= pages
  const buttons = useRef<HTMLDivElement>(null)

  // A layout effect, so it runs as soon as the buttons are updated, before the browser can drop the
  // focus.
  useLayoutEffect(() => {
    const [previous, next] = Array.from(buttons.current?.querySelectorAll('button') ?? [])
    const inFocus = document.activeElement
    if (inFocus === previous && atStart) next.focus()
    else if (inFocus === next && atEnd) previous.focus()
  }, [atStart, atEnd])

  return (
    <div style={PAGER}>
      <span style={SHOWING} aria-live="polite" aria-atomic="true">
        {`Showing ${range} of ${formatCount(total)}`}
      </span>
      <div ref={buttons} style={PAGER_BUTTONS}>
        <Button
          type="button"
          variant="ghost"
          disabled={atStart}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={atEnd}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

// One page of `rows` as a table, with the pager under it. `rows` is every row that matches, and
// `page` the page asked for, where a page past the end shows the last one. `selected` holds the
// devices selected on any page, and the box over the column of boxes reads and sets the page
// shown. With no rows, a line says so in place of the table and the pager.
export function DevicesTable({
  rows, page, onPage, selected, onSelect,
}: {
  rows: readonly DeviceRow[]
  page: number
  onPage: (page: number) => void
  selected: ReadonlySet<string>
  onSelect: (ids: string[], on: boolean) => void
}) {
  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  const view = pageOf(rows, page)
  const ids = view.rows.map((row) => row.id)
  const picked = ids.filter((id) => selected.has(id)).length
  return (
    <>
      <div style={TABLE_BOX}>
        <table aria-label="Devices" style={TABLE}>
          <thead>
            <HeaderRow ids={ids} picked={picked} onSelect={onSelect} />
          </thead>
          <tbody>
            {view.rows.map((row) => (
              <BodyRow key={row.id} row={row} selected={selected.has(row.id)} onSelect={onSelect} />
            ))}
          </tbody>
        </table>
      </div>
      <Pager
        from={view.from}
        to={view.to}
        total={rows.length}
        page={view.page}
        pages={view.pages}
        onPage={onPage}
      />
    </>
  )
}
