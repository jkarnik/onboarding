import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { StatusPill } from '../../../components/ui/StatusPill'
import { SETUP_SUMMARY_PATH, setupPath } from '../../network-agent/logic/setup'
import type { AgentIntegration, AgentIntegrationStatus } from '../../network-agent/logic/summary'
import type { IntegrationStatus } from '../types'
import { ProtocolIcon } from '../catalog/ProtocolIcon'
import { ACTIONS_CELL, PILL_CELL, ROW_STYLE } from './IntegrationRow'

// The pill has the three looks the other rows use: grey while the setup is going, green while it
// runs and red when it needs a look.
const PILL: Record<AgentIntegrationStatus, IntegrationStatus> = {
  setup: 'syncing',
  running: 'connected',
  attention: 'error',
}

// The Network Agent as a row of the Integrations page, in the layout of IntegrationRow (the same
// columns, so they line up with the other rows'). The page works `agent` out from the saved setup
// once and gives it to this row and to the delete dialog, so the two say the same thing. Resume
// (only during setup) opens the step setup got to. Edit opens the setup summary once the setup is live,
// and the Overview, which resumes the step setup is on, while it is still going. Delete only tells the
// page, which asks for confirmation before it deletes anything.
export function NetworkAgentRow({ agent, onDelete }: { agent: AgentIntegration; onDelete: () => void }) {
  const navigate = useNavigate()
  const { name, resumeStep } = agent
  const editPath = agent.status === 'setup' ? '/network-agent' : SETUP_SUMMARY_PATH
  return (
    <div style={ROW_STYLE}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        {/* The catalog tile's glyph, on the same neutral 32px badge as the other rows' icons. */}
        <span style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 32, height: 32, flexShrink: 0, borderRadius: 8, background: 'var(--panel-2)',
        }}>
          <ProtocolIcon type="network-agent" size={20} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Network Agent</div>
        </div>
      </div>
      <div style={PILL_CELL}><StatusPill status={PILL[agent.status]} label={agent.statusLabel} /></div>
      {/* Empty before there is anything to say, but the cell stays so the columns line up. */}
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>{agent.summary}</div>
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>2 min ago</div>
      <div style={ACTIONS_CELL}>
        {resumeStep !== null && (
          <Button variant="ghost" onClick={() => navigate(setupPath(resumeStep))} aria-label={`Resume ${name}`}>Resume</Button>
        )}
        <Button variant="ghost" onClick={() => navigate(editPath)} aria-label={`Edit ${name}`}>Edit</Button>
        <Button variant="ghost" onClick={() => onDelete()} aria-label={`Delete ${name}`}>Delete</Button>
      </div>
    </div>
  )
}
