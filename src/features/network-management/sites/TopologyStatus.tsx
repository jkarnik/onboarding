import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { TOPOLOGY_SOURCES_LABEL } from '../logic/topology'
import type { TopologyState } from '../types'

// The job runs on a fixed schedule in these mocks: every 6 hours.
const NEXT_RUN = 'in 6 hours'

const RUNNING = 'Running… combining Network Agent, Cisco Meraki and Juniper Mist'

const stripStyle: CSSProperties = {
  background: 'var(--panel)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '12px 16px',
}

// The topology job at a glance: when it last ran, when it runs next, which sources it combines,
// and a button to run it now. While a run is going the button is off and a status line says so.
export function TopologyStatus({
  topology,
  onRunNow,
}: { topology: TopologyState; onRunNow: () => void }) {
  const running = topology.status === 'running'
  // Only a finished run counts as the last one, and a finished run is "just now" in these mocks.
  const lastRun = topology.runs === 0 ? 'never' : 'just now'

  return (
    <div style={stripStyle}>
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 24px', fontSize: 14 }}>
          <span>{`Last run: ${lastRun}`}</span>
          <span>{`Next run: ${NEXT_RUN}`}</span>
          <span>{`Sources: ${TOPOLOGY_SOURCES_LABEL}`}</span>
        </div>
        <Button disabled={running} onClick={onRunNow}>Run now</Button>
      </div>
      {running && (
        <p role="status" style={{ margin: '10px 0 0', color: 'var(--muted)', fontSize: 13 }}>{RUNNING}</p>
      )}
    </div>
  )
}
