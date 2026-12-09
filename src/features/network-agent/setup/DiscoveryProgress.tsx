import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { BUILDING_PROFILE, discoveryView } from '../logic/discovery'
import type { DiscoveryView, FoundDevice } from '../logic/discovery'
import { discoverySplitLine } from '../logic/discoverySplit'
import { noProfileModels } from '../logic/modelRows'
import { countOf, formatCount } from '../logic/targets'

const NOTHING_YET = 'No devices found yet.'
const NOTHING_ANSWERED = 'No devices answered in these ranges.'

// The widths are fixed, so the columns stay where they are however long the rows turn out to be.
const COLUMNS = [
  { name: 'Name', width: '30%' },
  { name: 'IP', width: '16%' },
  { name: 'Vendor / model', width: '27%' },
  { name: 'Profile', width: '27%' },
]

// Every digit the same width, so a number that changes every tick does not shift what is beside it.
const TABULAR: CSSProperties = { fontVariantNumeric: 'tabular-nums' }

const CARD: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TRACK: CSSProperties = {
  height: 10, overflow: 'hidden',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 999,
}

// The fill's width eases between ticks, so the bar glides instead of jumping.
const FILL: CSSProperties = { height: '100%', background: 'var(--blue)', transition: 'width 0.4s' }

// How discovery is split: the panel's first line, in the text colour, a step above the captions.
const SPLIT: CSSProperties = { margin: '0 0 12px', color: 'var(--text)', fontSize: 14, fontWeight: 600 }

const CAPTION: CSSProperties = { margin: '8px 0 0', color: 'var(--muted)', fontSize: 13, ...TABULAR }

// Wide enough for "196,608 of 196,608", the widest value, on one line: it measures 173px in Chrome, and
// the tile adds 24px of padding and 2px of border, so 199px. 210px leaves some room for another font. Three
// tiles to a row in the card at the width step 3 gives it, two on the row under them; two to a row, and
// three rows, where the notes rail narrows the card; fewer on a narrow screen.
const COUNTS: CSSProperties = {
  margin: '16px 0 0', display: 'grid', gap: 12,
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
}

const TILE: CSSProperties = {
  padding: '10px 12px',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TILE_LABEL: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

const TILE_VALUE: CSSProperties = { margin: '2px 0 0', fontSize: 18, fontWeight: 600, ...TABULAR }

// The heading on the left, how many devices that is on the right.
const LIST_HEADER: CSSProperties = {
  margin: '20px 0 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16,
}

const HEADING: CSSProperties = { margin: 0, fontSize: 15 }

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const COUNT: CSSProperties = { ...MUTED, ...TABULAR }

const TABLE_BOX: CSSProperties = {
  overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TABLE: CSSProperties = {
  width: '100%', tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: 13,
}

const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600,
  color: 'var(--muted)', background: 'var(--panel-2)',
}

// A body cell is one line. What does not fit ends in an ellipsis; the cell's title has all of it.
const CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', verticalAlign: 'top', borderTop: '1px solid var(--border)',
  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
}

// The overall bar. Its fill follows the fraction done, in whole percent, which is also what a
// screen reader is told.
function Bar({ fraction }: { fraction: number }) {
  const percent = Math.round(fraction * 100)
  return (
    <div
      role="progressbar"
      aria-label="Discovery progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      style={TRACK}
    >
      <div style={{ ...FILL, width: `${percent}%` }} />
    </div>
  )
}

// One running count, its label over its value.
function CountTile({ label, value }: { label: string; value: string }) {
  return (
    <div style={TILE}>
      <dt style={TILE_LABEL}>{label}</dt>
      <dd style={TILE_VALUE}>{value}</dd>
    </div>
  )
}

// The five running counts, in the order a device passes them: scanned, answering, reachable over
// SNMP, identified, then the models that have no profile yet.
function Counts({ view, noProfile }: { view: DiscoveryView; noProfile: number }) {
  const tiles = [
    { label: 'IPs scanned', value: `${formatCount(view.ipsScanned)} of ${formatCount(view.ipCount)}` },
    { label: 'Responding', value: formatCount(view.responding) },
    { label: 'Reachable over SNMP', value: formatCount(view.snmpReachable) },
    { label: 'Identified', value: formatCount(view.identified) },
    { label: 'No profile yet', value: countOf(noProfile, 'model') },
  ]
  return (
    <dl style={COUNTS}>
      {tiles.map(({ label, value }) => <CountTile key={label} label={label} value={value} />)}
    </dl>
  )
}

// One device just found. Its profile is in amber while the profile for its model is still being
// built.
function DeviceRow({ device }: { device: FoundDevice }) {
  const building = device.profileName === BUILDING_PROFILE
  return (
    <tr>
      <td style={CELL} title={device.hostname}>{device.hostname}</td>
      <td style={CELL} title={device.ip}>{device.ip}</td>
      <td style={CELL} title={device.vendorModel}>{device.vendorModel}</td>
      <td style={building ? { ...CELL, color: 'var(--amber)' } : CELL} title={device.profileName}>
        {device.profileName}
      </td>
    </tr>
  )
}

// The devices just found, newest first.
function DevicesTable({ devices }: { devices: FoundDevice[] }) {
  return (
    <div style={TABLE_BOX}>
      <table aria-label="Devices found" style={TABLE}>
        <thead>
          <tr>
            {COLUMNS.map(({ name, width }) => (
              <th key={name} scope="col" style={{ ...HEAD_CELL, width }}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => <DeviceRow key={device.hostname} device={device} />)}
        </tbody>
      </table>
    </div>
  )
}

// "Found so far" (just "Found" once the scan is done) with the number of devices, then the newest
// ones. With none to list, one line says why: the scan is still looking, or it ended and nothing in
// the ranges answered.
function LiveList({ view, done }: { view: DiscoveryView; done: boolean }) {
  const countLabel = `${formatCount(view.found)} ${view.found === 1 ? 'device' : 'devices'}`
  return (
    <>
      <div style={LIST_HEADER}>
        <h3 style={HEADING}>{done ? 'Found' : 'Found so far'}</h3>
        <span style={COUNT}>{countLabel}</span>
      </div>
      {view.recent.length > 0 ? (
        <DevicesTable devices={view.recent} />
      ) : (
        <p style={{ ...MUTED, margin: 0 }}>{done ? NOTHING_ANSWERED : NOTHING_YET}</p>
      )}
    </>
  )
}

// Step 3's progress panel: the line that says how discovery is split, the overall bar with the time
// left under it, the five running counts, and the live list of devices as they are found. Everything on
// it comes from discoveryView and the split and model logic; the status is read only to tell a scan that
// is running from one that is done.
export function DiscoveryProgress() {
  const state = useNetworkAgent()
  const view = discoveryView(state)
  const done = state.discovery.status === 'done'
  const splitLine = discoverySplitLine(state)

  return (
    <div style={CARD}>
      {splitLine !== null && <p style={SPLIT}>{splitLine}</p>}
      <Bar fraction={view.fraction} />
      <p style={CAPTION}>{view.timeLeft}</p>
      <Counts view={view} noProfile={noProfileModels(state)} />
      <LiveList view={view} done={done} />
    </div>
  )
}
