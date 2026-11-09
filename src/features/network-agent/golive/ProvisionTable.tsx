import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useNetworkAgent } from '../data/networkAgentStore'
import { setupPath } from '../logic/setup'
import { provisionHeader, provisionRows, sizingText } from '../logic/sizing'
import type { ProvisionRow } from '../logic/sizing'
import { HeaderRow } from '../overview/HeaderRow'
import { CELL, MUTED, TABLE_BOX, tableStyle } from '../overview/tableStyles'

// What step 6 asks the customer to provision, by role: a bold line that says how many machines and
// how big each one is, a table of what each role carries and takes, and the sentences that say how
// that was worked out. The component keeps nothing of its own and works nothing out. The line, the
// rows and every sentence come from the saved demo through the logic (provisionHeader,
// provisionRows and sizingText, in logic/sizing.ts), so it follows a new polling interval, a change
// to what is monitored and the volumes that step 2 expects.

// What stands in place of all of it until discovery is done. The devices are not all found before
// then, so the machines the plan needs are not known, and the logic gives no rows. It says so the
// way the Devices and Profiles pages do.
const WAITING = 'The machines to provision appear here after discovery.'

// The link under the sentences. Polling and profiles are what re-size the plan, and step 5, Review
// and customize, is where they are set.
const RESIZE_LABEL = 'Change polling or profiles'

// The widths are fixed and add up to 100%, so the columns stay where they are whatever a cell says.
// With the notes on, step 6's column is 583 px wide at 1280 px and 635 px at 1366 px. There Role,
// Load and One machine takes keep "SNMP polling", "3,000 messages a second", their heading and
// "nothing until needed" on one line, and only the Machines of flow and syslog, "8 (one holds the
// address)", go onto a second. A narrower table wraps more cells, each onto two lines in an 800 px
// window, and none is ever cut off.
const COLUMNS = [
  { name: 'Role', width: '18%' },
  { name: 'Load', width: '32%' },
  { name: 'One machine takes', width: '25%' },
  { name: 'Machines', width: '25%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell. It is a little
// under step 6's column in an 800 px window (512 px, notes on or off), so the table fits there
// whole, and in every wider window.
const TABLE_MIN_WIDTH = 500

const TABLE = tableStyle(TABLE_MIN_WIDTH)

// The line over the table, in bold, with room under it before the table.
const HEADLINE: CSSProperties = { margin: '0 0 12px', fontWeight: 700 }

const SUBHEADING: CSSProperties = { margin: '24px 0 8px', fontSize: 15 }

// The sentences stop at a line length that reads well, while the table over them uses the whole
// width.
const SENTENCES: CSSProperties = { margin: 0, paddingLeft: 20, maxWidth: 720, fontSize: 14 }

const SENTENCE: CSSProperties = { padding: '3px 0' }

// A link in the text: the blue of the other links in the app, with no underline.
const LINK: CSSProperties = { color: 'var(--blue)', textDecoration: 'none' }

// One role: its name, the load it has, what one machine takes of that and how many machines it
// needs. Every word in the cells is the logic's, shown as it is.
function BodyRow({ row }: { row: ProvisionRow }) {
  return (
    <tr>
      <td style={CELL}>{row.label}</td>
      <td style={CELL}>{row.load}</td>
      <td style={CELL}>{row.takes}</td>
      <td style={CELL}>{row.machines}</td>
    </tr>
  )
}

// The line, the table and the sentences, one under the other, in one block so that the page can
// place or wrap them as a whole. The table stands in a box that scrolls sideways where the page is
// too narrow for it. The sentences are a list named by their heading (an h3, one level under step
// 6's own), so a screen reader says what the list is. Until discovery is done there are no rows,
// and only the line that says so is shown: a count of machines worked out before the devices are
// found would be wrong.
export function ProvisionTable() {
  const state = useNetworkAgent()
  const sizedId = useId()
  const rows = provisionRows(state)

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{WAITING}</p>

  return (
    <div>
      <p style={HEADLINE}>{provisionHeader(state)}</p>
      <div style={TABLE_BOX}>
        <table aria-label="What to provision" style={TABLE}>
          <thead>
            <HeaderRow columns={COLUMNS} />
          </thead>
          <tbody>
            {rows.map((row) => <BodyRow key={row.role} row={row} />)}
          </tbody>
        </table>
      </div>
      <h3 id={sizedId} style={SUBHEADING}>How this was sized</h3>
      <ul aria-labelledby={sizedId} style={SENTENCES}>
        {sizingText(state).map((sentence) => <li key={sentence} style={SENTENCE}>{sentence}</li>)}
      </ul>
      <p style={{ margin: '8px 0 0' }}>
        <Link to={setupPath('review')} style={LINK}>{RESIZE_LABEL}</Link>
      </p>
    </div>
  )
}
