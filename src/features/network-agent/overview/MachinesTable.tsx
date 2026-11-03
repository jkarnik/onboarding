import { Button } from '../../../components/ui/Button'
import { StatusPill } from '../../../components/ui/StatusPill'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { machineRows } from '../logic/fleet'
import type { MachineRow, MachineStatus } from '../logic/fleet'
import { startReplacement } from '../logic/recovery'
import { machineUpgradeStatus, upgradeMachine } from '../logic/upgrade'
import type { MachineUpgradeStatus } from '../logic/upgrade'
import { Figure } from './CollectorsTable'
import { HeaderRow } from './HeaderRow'
import { CELL_MIDDLE, MUTED, TABLE_BOX, tableStyle } from './tableStyles'

// The Overview's table of machines (step 7): a row for each machine that has joined, in the order
// they joined. A row says whether the machine is online, taking the new version or not responding,
// the version it runs, how much of its CPU, memory and disk is used, the network that comes in and
// goes out, and how many collectors run on it. The last cell, under "Action", is the machine's part
// in the upgrade: an "Upgrade" button while the new version is on offer and the machine has not been
// queued, and a word for where it is otherwise. A machine that has stopped responding (step 8) reads
// Offline and has "Replace machine" in that cell in place of the upgrade. It reports nothing, so a
// dash stands where its CPU, memory, disk and network would be, as in the Collectors table for a
// collector with no polls; the collectors it runs are a real 0. The table keeps nothing of its own
// and works nothing out. Every figure and word comes from the saved demo through the logic, so the
// table follows a machine that joins, the collectors that move, the upgrade as it rolls from one
// machine to the next and a machine that fails and is replaced.

// What stands in place of the table while no machine has joined.
const NOTHING = 'No machines yet: none has joined.'

// The widths are fixed, so the columns stay where they are when a status changes from "Online" to
// "Upgrading to 2.4.1", and they add up to 100%. Status and Network in / out have the most room,
// because their words are the longest, and the last column has as much, for the "Replace machine"
// button, whose two words stand on one line. At the table's 1,000 px minimum, 16% leaves that button
// (about 130 px) about 10 px to spare; 15% left about 1 px, and a slightly wider font wrapped it.
// The last column is headed Action because it holds "Upgrade" in one row and "Replace machine" in
// another.
const COLUMNS = [
  { name: 'Machine', width: '14%' },
  { name: 'Status', width: '16%' },
  { name: 'Version', width: '8%' },
  { name: 'CPU', width: '6%' },
  { name: 'Memory', width: '8%' },
  { name: 'Disk', width: '6%' },
  { name: 'Network in / out', width: '16%' },
  { name: 'Collectors', width: '10%' },
  { name: 'Action', width: '16%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell.
const TABLE_MIN_WIDTH = 1000

const TABLE = tableStyle(TABLE_MIN_WIDTH)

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
// have a word, in the quiet grey, so the button is the one thing in the column that stands out. The
// button says only "Upgrade", as the column's header does, and is named for its machine, because a
// column of buttons that are all called "Upgrade" does not tell a screen reader's user which is which.
// The press takes the button off the page, and the focus with it: the upgrade banner takes the focus.
function UpgradeCell({ name, status }: { name: string; status: MachineUpgradeStatus }) {
  if (status === 'available') {
    return (
      <Button
        variant="ghost"
        aria-label={`Upgrade ${name}`}
        onClick={() => updateState((s) => upgradeMachine(s, name))}
      >
        Upgrade
      </Button>
    )
  }
  return <span style={MUTED}>{UPGRADE_WORDS[status]}</span>
}

// What a "Replace machine" that is off says when it is hovered: the saved setup holds one replacement
// at a time, so the others have to wait for the new machine to join.
const ONE_AT_A_TIME = 'One machine is replaced at a time.'

// The last cell of the row of a machine that has stopped responding, in place of the upgrade: the
// "Replace machine" button, which asks for a new machine to take its place. While a replacement is on
// its way the machine it is for says so in the quiet grey, and the button of any other machine that
// has stopped responding is off until the new machine has joined. The setup summary puts the same button
// beside the line of a machine that has stopped responding, so both ask in the same way.
export function ReplaceCell({ name, replacing }: { name: string; replacing: string | null }) {
  if (replacing === name) return <span style={MUTED}>Replacing…</span>
  const waitsForAnother = replacing !== null
  return (
    <Button
      variant="ghost"
      disabled={waitsForAnother}
      title={waitsForAnother ? ONE_AT_A_TIME : undefined}
      onClick={() => updateState((s) => startReplacement(s, name))}
    >
      Replace machine
    </Button>
  )
}

// The pill of a status: the green one while the machine is online, the red one while it has stopped
// responding, and the quiet one, with its own words, while it takes the new version.
function pillOf(status: MachineStatus): 'connected' | 'error' | 'syncing' {
  if (status === 'Online') return 'connected'
  return status === 'Offline' ? 'error' : 'syncing'
}

// A percent of CPU, memory or disk as the cell writes it, or null for a machine that reports none.
const percentOf = (value: number | null): string | null => (value === null ? null : `${value}%`)

// The network in and out as the cell writes it, "2.3 MB/s / 0.4 MB/s", or null for a machine that
// reports none.
const networkOf = ({ networkIn, networkOut }: Readonly<MachineRow>): string | null =>
  networkIn === null || networkOut === null ? null : `${networkIn} / ${networkOut}`

// One machine: a cell for each column. The status is a pill (pillOf). The figures are a dash for a
// machine that reports none. The last cell is the upgrade, or "Replace machine" for a machine that
// has stopped responding, which can't be upgraded.
function BodyRow({
  row, upgrade, replacing,
}: { row: Readonly<MachineRow>; upgrade: MachineUpgradeStatus; replacing: string | null }) {
  return (
    <tr>
      <td style={CELL_MIDDLE}>{row.name}</td>
      <td style={CELL_MIDDLE}>
        <StatusPill status={pillOf(row.status)} label={row.status} />
      </td>
      <td style={CELL_MIDDLE}>{row.version}</td>
      <td style={CELL_MIDDLE}><Figure value={percentOf(row.cpu)} /></td>
      <td style={CELL_MIDDLE}><Figure value={percentOf(row.memory)} /></td>
      <td style={CELL_MIDDLE}><Figure value={percentOf(row.disk)} /></td>
      <td style={CELL_MIDDLE}><Figure value={networkOf(row)} /></td>
      <td style={CELL_MIDDLE}>{row.collectors}</td>
      <td style={CELL_MIDDLE}>
        {row.status === 'Offline'
          ? <ReplaceCell name={row.name} replacing={replacing} />
          : <UpgradeCell name={row.name} status={upgrade} />}
      </td>
    </tr>
  )
}

// The table of machines, in a box that scrolls sideways where the page is too narrow for it. With no
// machine to show, a line says so in place of the table.
export function MachinesTable() {
  const state = useNetworkAgent()
  const rows = machineRows(state)
  const replacing = state.recovery.replacing?.name ?? null

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <div style={TABLE_BOX}>
      <table aria-label="Machines" style={TABLE}>
        <thead>
          <HeaderRow columns={COLUMNS} />
        </thead>
        <tbody>
          {rows.map((row) => (
            <BodyRow
              key={row.name}
              row={row}
              upgrade={machineUpgradeStatus(state, row.name)}
              replacing={replacing}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}
