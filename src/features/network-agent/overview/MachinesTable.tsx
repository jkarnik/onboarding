import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { StatusPill } from '../../../components/ui/StatusPill'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { machineRows } from '../logic/fleet'
import type { MachineRow } from '../logic/fleet'
import { machineUpgradeStatus, upgradeMachine } from '../logic/upgrade'
import type { MachineUpgradeStatus } from '../logic/upgrade'

// The Overview's table of machines (step 7): a row for each machine that has joined, in the order
// they joined. A row says whether the machine is online or taking the new version, the version it
// runs, how much of its CPU, memory and disk is used, the network that comes in and goes out, and how
// many collectors run on it. The last cell is the machine's part in the upgrade: an "Upgrade" button
// while the new version is on offer and the machine has not been queued, and a word for where it is
// otherwise. The table keeps nothing of its own and works nothing out. Every figure and word comes
// from the saved demo through the logic, so the table follows a machine that joins, the collectors
// that move and the upgrade as it rolls from one machine to the next.

// What stands in place of the table while no machine has joined.
const NOTHING = 'No machines yet: none has joined.'

// The widths are fixed, so the columns stay where they are when a status changes from "Online" to
// "Upgrading to 2.4.1", and they add up to 100%. Status and Network in / out have the most room,
// because their words are the longest.
const COLUMNS = [
  { name: 'Machine', width: '15%' },
  { name: 'Status', width: '17%' },
  { name: 'Version', width: '8%' },
  { name: 'CPU', width: '7%' },
  { name: 'Memory', width: '8%' },
  { name: 'Disk', width: '7%' },
  { name: 'Network in / out', width: '17%' },
  { name: 'Collectors', width: '10%' },
  { name: 'Upgrade', width: '11%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell.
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

// The text stands in the middle of the row's height, so that a row with an Upgrade button, which is
// taller than the words, keeps its figures level with the button.
const CELL: CSSProperties = {
  padding: '8px 10px', textAlign: 'left', verticalAlign: 'middle',
  borderTop: '1px solid var(--border)',
}

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// What the last cell says of a machine that has no button: waiting for its turn, being upgraded, or
// on the newest version. Built as a record keyed by the type, so a status added to the type and left
// out here fails to compile. A machine that can be upgraded (`available`) has the button instead.
const UPGRADE_WORDS: Record<Exclude<MachineUpgradeStatus, 'available'>, string> = {
  queued: 'Queued',
  upgrading: 'Upgrading…',
  current: 'Up to date',
}

// The last cell of a machine's row. A machine that can be upgraded has an "Upgrade" button, which
// queues that machine alone, and upgrades it at once if nobody else is being upgraded. The others
// have a word, in the quiet grey, so the button is the one thing in the column that stands out.
function UpgradeCell({ name, status }: { name: string; status: MachineUpgradeStatus }) {
  if (status === 'available') {
    return (
      <Button variant="ghost" onClick={() => updateState((s) => upgradeMachine(s, name))}>
        Upgrade
      </Button>
    )
  }
  return <span style={MUTED}>{UPGRADE_WORDS[status]}</span>
}

// One machine: a cell for each column. The status is a pill: the green one while the machine is
// online, and the quiet one, with its own words, while it takes the new version.
function BodyRow({
  row, upgrade,
}: { row: Readonly<MachineRow>; upgrade: MachineUpgradeStatus }) {
  return (
    <tr>
      <td style={CELL}>{row.name}</td>
      <td style={CELL}>
        <StatusPill status={row.status === 'Online' ? 'connected' : 'syncing'} label={row.status} />
      </td>
      <td style={CELL}>{row.version}</td>
      <td style={CELL}>{`${row.cpu}%`}</td>
      <td style={CELL}>{`${row.memory}%`}</td>
      <td style={CELL}>{`${row.disk}%`}</td>
      <td style={CELL}>{`${row.networkIn} / ${row.networkOut}`}</td>
      <td style={CELL}>{row.collectors}</td>
      <td style={CELL}>
        <UpgradeCell name={row.name} status={upgrade} />
      </td>
    </tr>
  )
}

// The header row.
function HeaderRow() {
  return (
    <tr>
      {COLUMNS.map(({ name, width }) => (
        <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
      ))}
    </tr>
  )
}

// The table of machines, in a box that scrolls sideways where the page is too narrow for it. With no
// machine to show, a line says so in place of the table.
export function MachinesTable() {
  const state = useNetworkAgent()
  const rows = machineRows(state)

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <div style={TABLE_BOX}>
      <table aria-label="Machines" style={TABLE}>
        <thead>
          <HeaderRow />
        </thead>
        <tbody>
          {rows.map((row) => (
            <BodyRow key={row.name} row={row} upgrade={machineUpgradeStatus(state, row.name)} />
          ))}
        </tbody>
      </table>
    </div>
  )
}
