import type { ComponentProps, CSSProperties } from 'react'
import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { collectorStatuses } from '../logic/golive'
import type { CollectorStatus } from '../logic/golive'
import { placement } from '../logic/machines'
import { collectorPlan } from '../logic/plan'
import type { PlannedCollector } from '../logic/plan'
import { FIRST_DATA, STATUS_TEXT, rangeText } from '../logic/planText'
import { formatCount } from '../logic/targets'

// Step 6's table of collectors: a row for each collector of the plan, in the order of the plan. A
// row says which ranges of addresses the collector polls (a range that was too big for one
// collector says which part of it this is), how many devices are in them, the machine it runs on,
// and how far it has come: Waiting for machine, Ready, Starting or Running, and a running one adds
// that its first data arrived. The table keeps nothing of its own and works nothing out. The plan,
// the machine of each collector and its status all come from the saved demo through the logic, so
// the table follows a machine that joins, the start of monitoring, the ticks that bring the
// collectors up, and a new polling interval or metrics from step 4, which re-size the plan.

const NOTHING = 'No collectors yet: there are no devices to monitor.'

// What the Machine column says of a collector that no machine has joined for yet.
const NO_MACHINE = '—'

// The widths are fixed, so the columns stay where they are when a status grows from one line to two
// as a collector comes up, and they add up to 100%. Ranges has the most room, so its longest line,
// "10.10.0.0/21 · part 1 of 2: too big for one collector", fits on one line in a wide table. In a
// narrow one it wraps and is never cut off.
const COLUMNS = [
  { name: 'Collector', width: '14%' },
  { name: 'Ranges', width: '40%' },
  { name: 'Devices', width: '10%' },
  { name: 'Machine', width: '19%' },
  { name: 'Status', width: '17%' },
]

// A table narrower than this scrolls sideways, rather than squeezing every cell.
const TABLE_MIN_WIDTH = 880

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

// The text starts at the top of the row's height, so the first lines of a row stand level when one
// cell, like the ranges of a collector that takes two, has more than one.
const CELL: CSSProperties = {
  padding: '8px 10px', textAlign: 'left', verticalAlign: 'top',
  borderTop: '1px solid var(--border)',
}

// A second line under a status, like "First data received", is quieter than the status.
const QUIET_LINE: CSSProperties = { color: 'var(--muted)', fontSize: 12, marginTop: 2 }

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// Which look of the status pill each status takes. Built as a record keyed by the type, so a status
// added to the type and left out here fails to compile. A running collector is the green one. The
// others are not up yet, so they are the quiet one, with their own words in it.
type PillStatus = ComponentProps<typeof StatusPill>['status']
const PILL: Record<CollectorStatus, PillStatus> = {
  waiting: 'syncing',
  ready: 'syncing',
  starting: 'syncing',
  running: 'connected',
}

// One collector: a cell for each column. Each of its ranges is a line of its own. The machine is
// the one it runs on, or a dash while none has joined for it. A running collector says, under its
// status, that its first data arrived.
function BodyRow({
  collector, machine, status,
}: { collector: Readonly<PlannedCollector>; machine: string | null; status: CollectorStatus }) {
  return (
    <tr>
      <td style={CELL}>{collector.name}</td>
      <td style={CELL}>
        {collector.ranges.map((range) => (
          <div key={range.cidr}>{rangeText(range)}</div>
        ))}
      </td>
      <td style={CELL}>{formatCount(collector.devices)}</td>
      <td style={machine === null ? { ...CELL, color: 'var(--muted)' } : CELL}>
        {machine ?? NO_MACHINE}
      </td>
      <td style={CELL}>
        <StatusPill status={PILL[status]} label={STATUS_TEXT[status]} />
        {status === 'running' && <div style={QUIET_LINE}>{FIRST_DATA}</div>}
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

// The table of collectors, in a box that scrolls sideways where the page is too narrow for it. With
// no collector in the plan, a line says so in place of the table.
export function CollectorTable() {
  const state = useNetworkAgent()
  const { collectors } = collectorPlan(state)
  const { machineOf } = placement(state)
  const statuses = collectorStatuses(state)

  if (collectors.length === 0) return <p style={{ ...MUTED, margin: 0 }}>{NOTHING}</p>

  return (
    <div style={TABLE_BOX}>
      <table aria-label="Collectors" style={TABLE}>
        <thead>
          <HeaderRow />
        </thead>
        <tbody>
          {collectors.map((collector) => (
            <BodyRow
              key={collector.id}
              collector={collector}
              machine={machineOf[collector.id]}
              status={statuses[collector.id]}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}
