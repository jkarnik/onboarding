import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { collectorRows } from '../logic/fleet'
import type { CollectorRow } from '../logic/fleet'
import { STATUS_TEXT } from '../logic/planText'
import { formatCount } from '../logic/targets'
import { CELL, HEAD_CELL, MUTED, TABLE_BOX, tableStyle } from './tableStyles'

// The Overview's table of collectors (step 7): a row for each collector of the plan, in the order of
// the plan. A row says which ranges of addresses the collector polls, how many devices are in them,
// the machine it runs on, and how its polls go: the share that succeed, how many time out, how long
// a device takes to answer on average, and how long ago the last poll was. Only a collector that is
// running has polled. One that is not, because it waits for a machine or is still starting, has no
// figures: where its success rate would be, a status pill says where it is at, and the other cells
// of its polls show a dash, as does the machine of a collector that has none. The table keeps
// nothing of its own and works nothing out. Every figure and word comes from the saved demo through
// the logic, so the table follows a machine that joins, the collectors that start and the ones that
// move to another machine while theirs is upgraded.

// What stands in place of the table while the plan has no collector.
const NOTHING = 'No collectors yet: there are no devices to monitor.'

// What a cell shows of a figure there is none of.
const NO_FIGURE = '—'

// The widths are fixed, so the columns stay where they are when a pill grows from "Starting" to
// "Waiting for machine" or a number to more digits, and they add up to 100%. Poll success has the
// most room, because the pill of a collector that waits is the longest thing in the table.
const COLUMNS = [
  { name: 'Collector', width: '12%' },
  { name: 'Ranges', width: '16%' },
  { name: 'Devices', width: '9%' },
  { name: 'Machine', width: '15%' },
  { name: 'Poll success', width: '18%' },
  { name: 'Timeouts', width: '9%' },
  { name: 'Avg response', width: '11%' },
  { name: 'Last poll', width: '10%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell. It is the width of
// the table of machines above it, so that the two scroll at the same window width.
const TABLE_MIN_WIDTH = 960

const TABLE = tableStyle(TABLE_MIN_WIDTH)

// A figure of the collector's polls, or a dash in the quiet grey where it has none. The table of
// machines shows the figures of a machine that reports nothing the same way.
export function Figure({ value }: { value: string | null }) {
  return value === null ? <span style={MUTED}>{NO_FIGURE}</span> : <>{value}</>
}

// The first cell of a collector's polls. A collector that is running shows its success rate. One
// that is not shows where it is at, in the quiet pill, with the words of the go-live step:
// "Waiting for machine" or "Starting". There is no green pill for a running collector: its figures
// say it runs.
function SuccessCell({ row }: { row: Readonly<CollectorRow> }) {
  if (row.status === 'running') return <Figure value={row.successRate} />
  return <StatusPill status="syncing" label={STATUS_TEXT[row.status]} />
}

// One collector: a cell for each column. Each of its ranges is a line of its own, so a collector
// with two ranges has two lines. The machine is the one it runs on, or a dash while it has none.
function BodyRow({ row }: { row: Readonly<CollectorRow> }) {
  const timeouts = row.timeouts === null ? null : formatCount(row.timeouts)
  const response = row.responseMs === null ? null : `${row.responseMs} ms`
  return (
    <tr>
      <td style={CELL}>{row.name}</td>
      <td style={CELL}>
        {row.ranges.map((range) => (
          <div key={range}>{range}</div>
        ))}
      </td>
      <td style={CELL}>{formatCount(row.devices)}</td>
      <td style={CELL}><Figure value={row.machine} /></td>
      <td style={CELL}><SuccessCell row={row} /></td>
      <td style={CELL}><Figure value={timeouts} /></td>
      <td style={CELL}><Figure value={response} /></td>
      <td style={CELL}><Figure value={row.lastPoll} /></td>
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

// The table of collectors, in a box that scrolls sideways where the page is too narrow for it. With
// no collector in the plan, a line says so in place of the table.
export function CollectorsTable() {
  const rows = collectorRows(useNetworkAgent())

  if (rows.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <div style={TABLE_BOX}>
      <table aria-label="Collectors" style={TABLE}>
        <thead>
          <HeaderRow />
        </thead>
        <tbody>
          {rows.map((row) => (
            <BodyRow key={row.id} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  )
}
