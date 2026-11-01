import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../../network-agent/data/networkAgentStore'
import { setupPath } from '../../network-agent/logic/setup'
import { agentIntegration } from '../../network-agent/logic/summary'
import type { AgentIntegrationStatus } from '../../network-agent/logic/summary'
import type { IntegrationStatus } from '../types'
import { ProtocolIcon } from '../catalog/ProtocolIcon'

// The pill has the three looks the other rows use: grey while the setup is going, green while it
// runs and red when it needs a look.
const PILL: Record<AgentIntegrationStatus, IntegrationStatus> = {
  setup: 'syncing',
  running: 'connected',
  attention: 'error',
}

// The Network Agent as a row of the Integrations page, in the grid and look of IntegrationRow. The
// row reads the saved setup itself, so it follows a discovery that is running, and it renders
// nothing while there is no setup. Resume (only during setup) opens the step setup got to. Edit
// opens the Overview until the setup summary exists. Delete only tells the page, which asks for
// confirmation before it deletes anything.
export function NetworkAgentRow({ onDelete }: { onDelete: () => void }) {
  const agent = agentIntegration(useNetworkAgent())
  const navigate = useNavigate()
  if (agent === null) return null

  const { name, resumeStep } = agent
  return (
    <div style={{
      display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr auto',
      alignItems: 'center', gap: 12, padding: 14,
      borderBottom: '1px solid var(--border)',
    }}>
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
      <StatusPill status={PILL[agent.status]} label={agent.statusLabel} />
      {/* Empty before there is anything to say, but the cell stays so the columns line up. */}
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>{agent.summary}</div>
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>2 min ago</div>
      <div style={{ display: 'flex', gap: 8 }}>
        {resumeStep !== null && (
          <Button variant="ghost" onClick={() => navigate(setupPath(resumeStep))} aria-label={`Resume ${name}`}>Resume</Button>
        )}
        <Button variant="ghost" onClick={() => navigate('/network-agent')} aria-label={`Edit ${name}`}>Edit</Button>
        <Button variant="ghost" onClick={() => onDelete()} aria-label={`Delete ${name}`}>Delete</Button>
      </div>
    </div>
  )
}
