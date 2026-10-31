import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { discoveryView } from '../logic/discovery'
import type { SenderCount } from '../logic/discovery'
import { formatCount } from '../logic/targets'

const OFF = 'Off — turned off in step 2'
const MATCH_NOTE = "A matched sender's flow and syslog land on the same device as its SNMP data."

const CARD: CSSProperties = {
  padding: '16px 20px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const HEADING: CSSProperties = { margin: '0 0 12px', fontSize: 15 }

// One row for each listener, one under the other.
const ROWS: CSSProperties = { margin: 0, display: 'grid', gap: 12 }

// A step lighter than the card, like the running counts beside it.
const ROW: CSSProperties = {
  padding: '10px 12px',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const ROW_LABEL: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// Every digit the same width, so a count that changes every tick does not shift what is beside it.
const TABULAR: CSSProperties = { fontVariantNumeric: 'tabular-nums' }

const ROW_LINE: CSSProperties = { margin: '2px 0 0', ...TABULAR }

const NOTE: CSSProperties = { margin: '12px 0 0', color: 'var(--muted)', fontSize: 13 }

// "37 senders arriving · 8 matched to discovered devices", with a single sender in the singular.
function sendersLine({ total, matched }: SenderCount): string {
  const senders = `${formatCount(total)} ${total === 1 ? 'sender' : 'senders'} arriving`
  return `${senders} · ${formatCount(matched)} matched to discovered devices`
}

// One listener's row: its name over the senders it has and how many are matched, or over a line
// saying it is off. That line is muted: a listener that is off has no senders to count.
function SenderRow({ label, off, count }: { label: string; off: boolean; count: SenderCount }) {
  return (
    <div style={ROW}>
      <dt style={ROW_LABEL}>{label}</dt>
      <dd style={off ? { ...ROW_LINE, color: 'var(--muted)' } : ROW_LINE}>
        {off ? OFF : sendersLine(count)}
      </dd>
    </div>
  )
}

// Step 3's side panel: the flow and syslog senders arriving, and how many are matched to the devices
// discovery has found. The counts come from discoveryView. Whether a listener is on is what step 2
// said when discovery started, from the snapshot, so editing step 2 afterwards changes nothing
// here. With no snapshot yet nothing has been turned off, so no listener is said to be.
export function SendersPanel() {
  const state = useNetworkAgent()
  const { senders } = discoveryView(state)
  const snapshot = state.discovery.snapshot

  return (
    <div style={CARD}>
      <h3 style={HEADING}>Flow and syslog senders</h3>
      <dl style={ROWS}>
        <SenderRow label="Flow" off={snapshot?.flow === false} count={senders.flow} />
        <SenderRow label="Syslog" off={snapshot?.syslog === false} count={senders.syslog} />
      </dl>
      <p style={NOTE}>{MATCH_NOTE}</p>
    </div>
  )
}
