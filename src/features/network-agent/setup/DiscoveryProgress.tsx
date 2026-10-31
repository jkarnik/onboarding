import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { BUILDING_PROFILE, discoveryView } from '../logic/discovery'
import type { DiscoveryView, FoundDevice } from '../logic/discovery'
import { formatCount } from '../logic/targets'

const NOTHING_YET = 'No devices found yet.'
const NOTHING_ANSWERED = 'No devices answered in these ranges.'

const COLUMNS = ['Name', 'IP', 'Vendor / model', 'Profile']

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

const CAPTION: CSSProperties = { margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }

// Wide enough for "98,304 of 196,608" on one line: three tiles to a row in the main column, two on
// the row under them, fewer on a narrow screen.
const COUNTS: CSSProperties = {
  margin: '16px 0 0', display: 'grid', gap: 12,
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
}

const TILE: CSSProperties = {
  padding: '10px 12px',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TILE_LABEL: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

const TILE_VALUE: CSSProperties = { margin: '2px 0 0', fontSize: 18, fontWeight: 600 }

// "Found so far" on the left, how many devices that is on the right.
const LIST_HEADER: CSSProperties = {
  margin: '20px 0 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 16,
}

const HEADING: CSSProperties = { margin: 0, fontSize: 15 }

const MUTED: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

const TABLE_BOX: CSSProperties = {
  overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const TABLE: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13 }

const HEAD_CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', fontWeight: 600,
  color: 'var(--muted)', background: 'var(--panel-2)',
}

const CELL: CSSProperties = {
  padding: '6px 10px', textAlign: 'left', verticalAlign: 'top', borderTop: '1px solid var(--border)',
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

// The line under the bar: the time left and the workers busy while the scan runs, the view's closing
// word once it is done.
function captionOf(view: DiscoveryView, done: boolean): string {
  if (done) return view.timeLeft
  const workers = `${view.workers} ${view.workers === 1 ? 'worker' : 'workers'} in use`
  return `${view.timeLeft} · ${workers}`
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
// SNMP, then identified or not.
function Counts({ view }: { view: DiscoveryView }) {
  const tiles = [
    { label: 'IPs scanned', value: `${formatCount(view.ipsScanned)} of ${formatCount(view.ipCount)}` },
    { label: 'Responding', value: formatCount(view.responding) },
    { label: 'Reachable over SNMP', value: formatCount(view.snmpReachable) },
    { label: 'Identified', value: formatCount(view.identified) },
    { label: 'Unrecognized', value: formatCount(view.unrecognized) },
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
      <td style={CELL}>{device.hostname}</td>
      <td style={CELL}>{device.ip}</td>
      <td style={CELL}>{device.vendorModel}</td>
      <td style={building ? { ...CELL, color: 'var(--amber)' } : CELL}>{device.profileName}</td>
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
            {COLUMNS.map((name) => <th key={name} scope="col" style={HEAD_CELL}>{name}</th>)}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => <DeviceRow key={device.hostname} device={device} />)}
        </tbody>
      </table>
    </div>
  )
}

// "Found so far" with the number of devices, then the newest ones. With none to list, one line says
// why: the scan is still looking, or it ended and nothing in the ranges answered.
function LiveList({ view, done }: { view: DiscoveryView; done: boolean }) {
  const devices = `${formatCount(view.found)} ${view.found === 1 ? 'device' : 'devices'}`
  return (
    <>
      <div style={LIST_HEADER}>
        <h3 style={HEADING}>Found so far</h3>
        <span style={MUTED}>{devices}</span>
      </div>
      {view.recent.length > 0 ? (
        <DevicesTable devices={view.recent} />
      ) : (
        <p style={{ ...MUTED, margin: 0 }}>{done ? NOTHING_ANSWERED : NOTHING_YET}</p>
      )}
    </>
  )
}

// Step 3's main panel: the overall bar with its caption, the five running counts, and the live list
// of devices as they are found. Everything on it comes from discoveryView; the status is read only
// to tell a scan that is running from one that is done.
export function DiscoveryProgress() {
  const state = useNetworkAgent()
  const view = discoveryView(state)
  const done = state.discovery.status === 'done'

  return (
    <div style={CARD}>
      <Bar fraction={view.fraction} />
      <p style={CAPTION}>{captionOf(view, done)}</p>
      <Counts view={view} />
      <LiveList view={view} done={done} />
    </div>
  )
}
