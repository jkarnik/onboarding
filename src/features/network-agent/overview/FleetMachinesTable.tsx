import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { fleetMachineRows } from '../logic/machineRows'
import type { FleetMachineRow, FleetMachineStatus } from '../logic/machineRows'
import { countOf } from '../logic/targets'
import { HeaderRow } from './HeaderRow'
import { CELL, MUTED, TABLE_BOX, tableStyle } from './tableStyles'

// The Overview's table of machines, by role (step 7): a row for each machine that has joined, in the
// order they joined. A row says the role the machine holds, with the address it holds if any, whether
// it is online, upgrading, standing in for another machine or not responding, the version it runs, the
// share of the work its one container takes, how full that makes it, the figures of its host and, for
// a machine that polls SNMP, how its polls go. It is one table in place of round 1's two, of machines
// and of collectors, as a machine now runs one container. The table keeps nothing of its own and
// works nothing out. Every figure and word comes from the rows (fleetMachineRows,
// machineRows.ts), so the table follows a machine that joins, the work that moves to the failover
// machine when another fails or upgrades, and a machine that is replaced. A machine that has stopped
// responding reports nothing, so a dash stands where its load, host and polls would be, and a dash
// stands for any figure a machine has none of, like the polls of a machine that doesn't poll.
//
// No row has a button or a link, as the table has no action for a machine. With nothing in it that
// takes the focus, the box it scrolls in takes the focus itself, as a region of its own, or a keyboard
// user could not reach the columns that are off the page.

// What stands in place of the table until monitoring has started, which is when machines get rows.
const NOTHING = 'No machines yet: monitoring has not started.'

// What a cell shows of a figure there is none of.
const NO_FIGURE = '—'

// The widths are fixed, so the columns stay where they are when a status changes from "Online" to
// "Standing in for nyc-netagent-04", and they add up to 100%. The share, host and polls have the most
// room, because the ranges of a machine that takes two subnets and the two lines of the host and the
// polls are the longest things in the table. A role, a share or a status that has more words than its
// column takes wraps to a second line, as the host and the polls are two lines already.
const COLUMNS = [
  { name: 'Machine', width: '11%' },
  { name: 'Role', width: '14%' },
  { name: 'Status', width: '14%' },
  { name: 'Version', width: '7%' },
  { name: 'Share', width: '18%' },
  { name: 'Load', width: '5%' },
  { name: 'Host', width: '18%' },
  { name: 'Polls', width: '13%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell. It is sized so that
// the longest line of the host ("Disk 30% · 2.3 / 1.1 MB/s") and of the polls ("2 timeouts · 41 ms")
// stand on one line in their columns, at 13 px.
const TABLE_MIN_WIDTH = 1200

const TABLE = tableStyle(TABLE_MIN_WIDTH)

// A figure, or a dash in the quiet grey where there is none.
function Figure({ value }: { value: string | null }) {
  return value === null ? <span style={MUTED}>{NO_FIGURE}</span> : <>{value}</>
}

// The pill of a status: the green one while the machine is online, the red one while it has stopped
// responding, and the quiet one, with its own words, while it takes the new version or stands in for
// another machine.
function pillOf(status: FleetMachineStatus): 'connected' | 'error' | 'syncing' {
  if (status === 'Online') return 'connected'
  return status === 'Offline' ? 'error' : 'syncing'
}

// A percent as the cell writes it, or null for a machine that has none.
const percentText = (value: number | null): string | null => (value === null ? null : `${value}%`)

// The two rates of the network, in and then out, sharing their unit when they have the same one:
// "2.3 / 1.1 MB/s", and "0.2 MB/s / 25 kB/s" when out is under 0.1 MB/s and in is not.
function ratesText(networkIn: string, networkOut: string): string {
  const [value, unit] = networkIn.split(' ')
  return unit === networkOut.split(' ')[1] ? `${value} / ${networkOut}` : `${networkIn} / ${networkOut}`
}

// The host's figures in two lines, "CPU 42% · Memory 61%" over "Disk 30% · 2.3 / 1.1 MB/s", the network
// that comes in and then the network that goes out. A machine that has stopped responding reports
// none of them, and its cell is one dash.
function HostCell({ row }: { row: Readonly<FleetMachineRow> }) {
  const { cpu, memory, disk, networkIn, networkOut } = row
  if (cpu === null || memory === null || disk === null || networkIn === null || networkOut === null) {
    return <Figure value={null} />
  }
  return (
    <>
      <div>{`CPU ${cpu}% · Memory ${memory}%`}</div>
      <div>{`Disk ${disk}% · ${ratesText(networkIn, networkOut)}`}</div>
    </>
  )
}

// How the machine's polls go in two lines, "99.3% answered" over "2 timeouts · 41 ms". Only a machine
// that polls SNMP, and whose container is running, has them: any other row has a dash.
function PollsCell({ row }: { row: Readonly<FleetMachineRow> }) {
  const { successRate, timeouts, responseMs } = row
  if (successRate === null || timeouts === null || responseMs === null) return <Figure value={null} />
  return (
    <>
      <div>{`${successRate} answered`}</div>
      <div>{`${countOf(timeouts, 'timeout')} · ${responseMs} ms`}</div>
    </>
  )
}

// One machine: a cell for each column. The status is a pill (pillOf), and the load, host and polls
// are dashes where the row has no figure.
function BodyRow({ row }: { row: Readonly<FleetMachineRow> }) {
  return (
    <tr>
      <td style={CELL}>{row.name}</td>
      <td style={CELL}>{row.role}</td>
      <td style={CELL}><StatusPill status={pillOf(row.status)} label={row.status} /></td>
      <td style={CELL}>{row.version}</td>
      <td style={CELL}>{row.share}</td>
      <td style={CELL}><Figure value={percentText(row.load)} /></td>
      <td style={CELL}><HostCell row={row} /></td>
      <td style={CELL}><PollsCell row={row} /></td>
    </tr>
  )
}

// The table of machines, in a region that scrolls sideways where the page is too narrow for it and
// that the keyboard can reach. With no machine to show, a line says so in place of the table.
export function FleetMachinesTable() {
  const rows = fleetMachineRows(useNetworkAgent())

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <div role="region" aria-label="Machines" tabIndex={0} style={TABLE_BOX}>
      <table style={TABLE}>
        <thead>
          <HeaderRow columns={COLUMNS} />
        </thead>
        <tbody>
          {rows.map((row) => (
            <BodyRow key={row.name} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  )
}
