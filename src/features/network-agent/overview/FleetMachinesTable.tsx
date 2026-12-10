import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { fleetMachineRows } from '../logic/machineRows'
import type { FleetMachineRow, FleetMachineStatus } from '../logic/machineRows'
import { countOf } from '../logic/targets'
import { HeaderRow } from './HeaderRow'
import { namesKept } from './namesKept'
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
// "Standing in for nyc-netagent-04", and they add up to 100%. At TABLE_MIN_WIDTH they give each column
// the room its longest line needs at 13 px, with the cell's 20 px of padding, measured in the browser:
// the machine's name ("nyc-netagent-24") 124 px, the status pill ("Upgrading to 2.4.1") 138, the load
// ("600%") 57, the polls ("6 timeouts · 41 ms") 131, the host's longer line ("Disk 20% · 0.6 MB/s /
// 85 kB/s") 199, and the role 150, enough for "10.20.0.31 UDP 9995" to stand on a second line under
// "Flow · holds". The share is left the 120 px that remain, so it wraps to a second line ("1,500
// records a" over "second"), as it already does for the two subnets of a machine. A status with more
// words than its column takes wraps to a second line. A name in a share, "running on nyc-netagent-23",
// is wider than the share and keeps a line of its own, its last few px in the cell's padding.
const COLUMNS = [
  { name: 'Machine', width: '12.59%' },
  { name: 'Role', width: '15.23%' },
  { name: 'Status', width: '14.03%' },
  { name: 'Version', width: '6.7%' },
  { name: 'Share', width: '12.16%' },
  { name: 'Load', width: '5.77%' },
  { name: 'Host', width: '20.18%' },
  { name: 'Polls', width: '13.34%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell. It is the width the
// columns above are worked out at. The page leaves the table 990 px at 1,280 px with the notes off, so
// it needs no scrolling there; with the notes on it has 581 px at 1,280 and 633 at 1,366, and the box
// shows a fade at the edge where the table is cut off (ScrollBox).
const TABLE_MIN_WIDTH = 985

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
// are dashes where the row has no figure. The share of a machine that runs its work on another, and
// the status of one that stands in for another, name that machine, and the name is kept whole
// (namesKept): the columns are narrower than a name and a line could otherwise break it at its hyphen.
function BodyRow({ row, machines }: { row: Readonly<FleetMachineRow>; machines: string[] }) {
  return (
    <tr>
      <td style={CELL}>{row.name}</td>
      <td style={CELL}>{row.role}</td>
      <td style={CELL}><StatusPill status={pillOf(row.status)} label={namesKept(row.status, machines)} /></td>
      <td style={CELL}>{row.version}</td>
      <td style={CELL}>{namesKept(row.share, machines)}</td>
      <td style={CELL}><Figure value={percentText(row.load)} /></td>
      <td style={CELL}><HostCell row={row} /></td>
      <td style={CELL}><PollsCell row={row} /></td>
    </tr>
  )
}

// The fade over the edge of the box where the table is cut off: the right edge while there is more of
// the table to the right, the left edge once the box has been scrolled. It stands over the corner of
// the box and takes no clicks.
const WIDTH_OF_FADE = 40
const FADE: CSSProperties = {
  position: 'absolute', top: 1, bottom: 1, width: WIDTH_OF_FADE, pointerEvents: 'none',
}
const FADE_RIGHT: CSSProperties = {
  ...FADE, right: 1, borderRadius: '0 calc(var(--radius) - 1px) calc(var(--radius) - 1px) 0',
  background: 'linear-gradient(to right, transparent, var(--bg))',
}
const FADE_LEFT: CSSProperties = {
  ...FADE, left: 1, borderRadius: 'calc(var(--radius) - 1px) 0 0 calc(var(--radius) - 1px)',
  background: 'linear-gradient(to left, transparent, var(--bg))',
}

// The box the table scrolls in, with the fades (above) at the edges where it is cut off. Whether it is
// depends on the room the page leaves the table, which the notes change, so the edges are read when the
// box goes on the page, when it is scrolled and whenever it is resized, where the browser has a
// ResizeObserver (jsdom has none: a test scrolls the box or resizes the window).
function ScrollBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState({ left: false, right: false })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const read = () => {
      const left = el.scrollLeft > 0
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setCut((was) => (was.left === left && was.right === right ? was : { left, right }))
    }
    read()
    el.addEventListener('scroll', read)
    window.addEventListener('resize', read)
    const watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    watcher?.observe(el)
    return () => {
      el.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
      watcher?.disconnect()
    }
  }, [])
  return (
    <div style={{ position: 'relative' }}>
      <div ref={box} role="region" aria-label="Machines" tabIndex={0} style={TABLE_BOX}>
        {children}
      </div>
      {cut.left && <div aria-hidden="true" data-cut="left" style={FADE_LEFT} />}
      {cut.right && <div aria-hidden="true" data-cut="right" style={FADE_RIGHT} />}
    </div>
  )
}

// The table of machines, in a region that scrolls sideways where the page is too narrow for it and
// that the keyboard can reach. With no machine to show, a line says so in place of the table.
export function FleetMachinesTable() {
  const rows = fleetMachineRows(useNetworkAgent())
  const machines = rows.map(({ name }) => name)

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <ScrollBox>
      <table style={TABLE}>
        <thead>
          <HeaderRow columns={COLUMNS} />
        </thead>
        <tbody>
          {rows.map((row) => (
            <BodyRow key={row.name} row={row} machines={machines} />
          ))}
        </tbody>
      </table>
    </ScrollBox>
  )
}
