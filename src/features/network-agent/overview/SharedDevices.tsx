import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { alsoMonitoredLine } from '../logic/sharedDevices'
import type { SharedDeviceRow } from '../logic/sharedDevices'
import { formatCount } from '../logic/targets'
import { HeaderRow } from './HeaderRow'
import { CELL, MUTED, TABLE_BOX, tableStyle } from './tableStyles'

// The Overview's list of the devices the picked setup monitors that another agent monitors too: a
// line that says how many, and that each agent sends its data so the customer is sent it more than
// once (alsoMonitoredLine, the line step 4 shows), with a button at the end of the same paragraph that
// opens the list under it. The line is amber, as step 4's is, because it warns. The list is closed
// whenever the section comes on the page and is not saved: it is a look at something, not a setting.
// The rows come from the account (sharedDeviceRows), so the list follows a change in either setup, and
// the section is on the page only while there is a row, so this is never given none.

// The line, in the amber of a warning.
const LINE: CSSProperties = { margin: 0, color: 'var(--amber)' }

// The separator and the button go together: where the line has no room for them at its end they move
// to the next line as one, and do not leave the dot behind.
const TOGETHER: CSSProperties = { whiteSpace: 'nowrap' }

// How many devices the list shows, the first ones the setup found. A setup can share thousands of
// devices, and a page that long helps no one find one of them.
const SHOWN = 50

// The columns add up to 100%. Who else monitors a device takes the most, as it wraps where it names
// more than one ("Acme Retail – Lab and an agent outside your setups"). An address never wraps, so its column
// is wide enough for one in full.
const COLUMNS = [
  { name: 'Device', width: '34%' },
  { name: 'IP', width: '22%' },
  { name: 'Also monitored by', width: '44%' },
]

// The list stands in the box the Overview's other tables have, and takes the room the page leaves it,
// with no width below which it scrolls: its names wrap in the columns.
const BOX: CSSProperties = { ...TABLE_BOX, margin: '12px 0 0' }
const TABLE = tableStyle(0)
const IP_CELL: CSSProperties = { ...CELL, whiteSpace: 'nowrap' }
const MORE: CSSProperties = { ...MUTED, margin: '8px 0 0' }

// "Acme Retail – Lab" stays as it is, and the agent outside the setups, which the logic words for the
// middle of a sentence ("an agent outside your setups"), starts the cell with a capital.
const capitalized = (names: string): string => names.charAt(0).toUpperCase() + names.slice(1)

// The list: a row for each device, its address and who else monitors it, and under it, when the list
// is cut short, how many there are in all.
function SharedTable({ rows }: { rows: ReadonlyArray<Readonly<SharedDeviceRow>> }) {
  return (
    <>
      <div style={BOX}>
        <table aria-label="Devices more than one agent monitors" style={TABLE}>
          <thead>
            <HeaderRow columns={COLUMNS} />
          </thead>
          <tbody>
            {rows.slice(0, SHOWN).map(({ id, hostname, ip, alsoBy }) => (
              <tr key={id}>
                <td style={CELL}>{hostname}</td>
                <td style={IP_CELL}>{ip}</td>
                <td style={CELL}>{capitalized(alsoBy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > SHOWN && <p style={MORE}>{`Showing ${SHOWN} of ${formatCount(rows.length)}.`}</p>}
    </>
  )
}

// The line with its button, and while the list is open the list under them. The button says "See them"
// and then "Hide them" ("See it" and "Hide it" for the one device), and is marked expanded or not, with
// the list it opens as what it controls. The separator and the button are one unit to the line's wrap
// (TOGETHER).
export function SharedDevices({ rows }: { rows: ReadonlyArray<Readonly<SharedDeviceRow>> }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const them = rows.length === 1 ? 'it' : 'them'
  return (
    <div>
      <p style={LINE}>
        {alsoMonitoredLine(rows.length)}
        <span style={TOGETHER}>
          {' · '}
          <Button
            variant="ghost"
            size="small"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(!open)}
          >
            {`${open ? 'Hide' : 'See'} ${them}`}
          </Button>
        </span>
      </p>
      <div id={listId}>{open && <SharedTable rows={rows} />}</div>
    </div>
  )
}
