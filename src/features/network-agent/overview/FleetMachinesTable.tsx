import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { clustersInForce } from '../logic/clusters'
import { fleetMachineRows } from '../logic/machineRows'
import type { FleetMachineRow, FleetMachineStatus } from '../logic/machineRows'
import { placeClusters } from '../logic/places'
import { listOf } from '../logic/planText'
import { isWorkRole, roleOf } from '../logic/roles'
import { countOf } from '../logic/targets'
import { standsInFor } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'
import { HeaderRow } from './HeaderRow'
import { namesKept } from './namesKept'
import { CELL, MUTED, TABLE_BOX, tableStyle } from './tableStyles'

// The Overview's table of machines, by role (step 7): a group of two lines for each machine that has
// joined, in the order they joined. The first line says who the machine is and how it is: its name with
// the clusters it works for under it, if any (Q17), the role it holds with the address it holds if any,
// whether it is online, upgrading, standing in for another machine or not responding, the version it
// runs and how full that makes its one container. The second line, under it across the table, says what
// it does: the share of the work its container takes, the figures of its host and, for a machine that
// polls SNMP, how its polls go. Eight columns in one line would be 985 px wide, more than the room the
// notes leave the table (581 px at 1,280 and 633 at 1,366), so the second line is what lets the table
// fit them. It is one table in place of round 1's two, of machines and of collectors, as a machine now
// runs one container. Beyond the names of its clusters, which the table reads from the machine and its
// place (clusterNamesOf), it works nothing out. Every figure and word comes from the rows
// (fleetMachineRows, machineRows.ts), so the table follows a machine that joins, the work that moves to
// the failover machine when another fails or upgrades, and a machine that is replaced. A machine that
// has stopped responding reports nothing, so a dash stands where its load, host and polls would be, and
// a dash stands for any figure a machine has none of, like the polls of a machine that doesn't poll.
//
// No row has a button or a link, as the table has no action for a machine. With nothing in it that
// takes the focus, the box it scrolls in takes the focus itself, as a region of its own, or a keyboard
// user could not reach what is off the page in a window too narrow for the table.

// What stands in place of the table until monitoring has started, which is when machines get rows.
const NOTHING = 'No machines yet: monitoring has not started.'

// What a cell shows of a figure there is none of.
const NO_FIGURE = '—'

// The widths are fixed, so the columns stay where they are when a status changes from "Online" to
// "Standing in for nyc-netagent-04", and they add up to 100%. At TABLE_MIN_WIDTH they give each column
// the room its longest line needs at 13 px, with the cell's 20 px of padding, measured in the browser:
// the machine's name ("nyc-netagent-24") 124 px, the role 148, enough for "10.20.0.31 UDP 9995" to
// stand on a second line under "Flow · holds", the status pill 130, the version 66 and the load ("600%")
// 57. A status with more words than its column takes ("Upgrading to 2.4.1", "Standing in for
// nyc-netagent-04") wraps to a second line.
const COLUMNS = [
  { name: 'Machine', width: '23.62%' },
  { name: 'Role', width: '28.19%' },
  { name: 'Status', width: '24.76%' },
  { name: 'Version', width: '12.57%' },
  { name: 'Load', width: '10.86%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell. It is the width the
// columns above are worked out at, and under the room the notes leave the table: 581 px at 1,280 px,
// 633 at 1,366 and 611 at 901, the narrowest window that has their rail (measured in the browser). So
// with the notes on or off the table fits whole; a window narrower than that shows a fade at the edge
// where it is cut off (ScrollBox).
const TABLE_MIN_WIDTH = 525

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

// A first line's cell has little room under it, as the second line is part of the same machine, and the
// second line's cell has none above it and no line over it. It spans the five columns and holds the share,
// the host and the polls side by side, the host the widest as its lines are the longest.
const FIRST_CELL: CSSProperties = { ...CELL, paddingBottom: 2 }
const SECOND_CELL: CSSProperties = { padding: '0 10px 8px', textAlign: 'left', verticalAlign: 'top' }
const FIELDS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr) minmax(0, 1fr)',
  columnGap: 12, margin: 0,
}

// A field of the second line: its name in the grey of a label, over what it says.
const FIELD_NAME: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 12 }
const FIELD_VALUE: CSSProperties = { margin: 0 }

// The clusters a machine works for, under its name, in the grey of a hint.
const CLUSTERS: CSSProperties = { color: 'var(--muted)' }

function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt style={FIELD_NAME}>{name}</dt>
      <dd style={FIELD_VALUE}>{children}</dd>
    </div>
  )
}

// One machine, as a group of its own with two lines. The first has a cell for each column: the name
// with its clusters under it, the role, the status as a pill (pillOf), the version and the load. The
// second has what the machine does and how: its share, its host and its polls, each under its name and
// a dash where the row has no figure. The share of a machine that runs its work on another, and the
// status of one that stands in for another, name that machine, and the name is kept whole (namesKept):
// the columns are narrower than a name and a line could otherwise break it at its hyphen.
function MachineRows({ row, machines, clusters }: {
  row: Readonly<FleetMachineRow>; machines: string[]; clusters: string[]
}) {
  return (
    <tbody>
      <tr>
        <td style={FIRST_CELL}>
          <div>{row.name}</div>
          {clusters.length > 0 && <div style={CLUSTERS}>{listOf(clusters)}</div>}
        </td>
        <td style={FIRST_CELL}>{row.role}</td>
        <td style={FIRST_CELL}>
          <StatusPill status={pillOf(row.status)} label={namesKept(row.status, machines)} />
        </td>
        <td style={FIRST_CELL}>{row.version}</td>
        <td style={FIRST_CELL}><Figure value={percentText(row.load)} /></td>
      </tr>
      <tr>
        <td colSpan={COLUMNS.length} style={SECOND_CELL}>
          <dl style={FIELDS}>
            <Field name="Share">{namesKept(row.share, machines)}</Field>
            <Field name="Host"><HostCell row={row} /></Field>
            <Field name="Polls"><PollsCell row={row} /></Field>
          </dl>
        </td>
      </tr>
    </tbody>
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

// The names of the clusters a machine works for, in the order of step 2's list: the clusters its
// command names (`-e NR_CLUSTERS=`), or none for a machine of no cluster. The machine that holds a
// place of a role works for the clusters of the place (placeClusters, places.ts), which follow the place
// after a takeover, so a failover machine that took over a cluster's machine names that cluster. One
// that stands in for a machine while it upgrades holds no place, and names the clusters of the machine
// it stands in for (standsInFor).
function clusterNamesOf(
  s: NetworkAgentState, name: string, standIn: ReturnType<typeof standsInFor>,
): string[] {
  const held = roleOf(s, standIn !== null && standIn.by === name ? standIn.for : name)
  const named = s.machines.find((machine) => machine.name === name)?.clusters ?? []
  const ids = held !== null && isWorkRole(held.role) ? placeClusters(s, held.role, held.slot) : named
  return clustersInForce(s).filter(({ id }) => ids.includes(id)).map((cluster) => cluster.name)
}

// The table of machines, in a region that scrolls sideways where the page is too narrow for it and
// that the keyboard can reach. With no machine to show, a line says so in place of the table.
export function FleetMachinesTable() {
  const state = useNetworkAgent()
  const rows = fleetMachineRows(state)
  const machines = rows.map(({ name }) => name)
  const standIn = standsInFor(state)

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <ScrollBox>
      <table style={TABLE}>
        <thead>
          <HeaderRow columns={COLUMNS} />
        </thead>
        {rows.map((row) => (
          <MachineRows
            key={row.name} row={row} machines={machines} clusters={clusterNamesOf(state, row.name, standIn)}
          />
        ))}
      </table>
    </ScrollBox>
  )
}
