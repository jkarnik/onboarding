import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { discoveryView } from '../logic/discovery'
import type { DiscoveryView } from '../logic/discovery'
import { discoverySplitLine } from '../logic/discoverySplit'
import { noProfileModels } from '../logic/modelRows'
import { countOf, formatCount } from '../logic/targets'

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

// Step 3's progress panel: the line that says how discovery is split, the overall bar with the time
// left under it, and the five running counts. Everything on it comes from discoveryView and the split
// and model logic. The devices found are listed under it by model (ModelsFound).
export function DiscoveryProgress() {
  const state = useNetworkAgent()
  const view = discoveryView(state)
  const splitLine = discoverySplitLine(state)

  return (
    <div style={CARD}>
      {splitLine !== null && <p style={SPLIT}>{splitLine}</p>}
      <Bar fraction={view.fraction} />
      <p style={CAPTION}>{view.timeLeft}</p>
      <Counts view={view} noProfile={noProfileModels(state)} />
    </div>
  )
}
