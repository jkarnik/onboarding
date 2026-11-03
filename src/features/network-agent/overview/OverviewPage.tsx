import type { CSSProperties } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { SETUP_STEPS, setupPath, startSetup } from '../logic/setup'
import { FleetOverview } from './FleetOverview'

const STEP_LIST: CSSProperties = {
  margin: '0 0 16px', padding: '12px 16px 12px 44px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The Network Agent's front door. An empty demo gets the pitch and a way to start setup; a demo
// in setup is sent on to the step it is on; a live demo gets the fleet overview.
export function OverviewPage() {
  const state = useNetworkAgent()
  const navigate = useNavigate()

  // A saved step is repaired when it loads and every updater writes a real step, so this redirect
  // and the setup page's can't loop.
  if (state.status === 'setup') return <Navigate to={setupPath(state.currentStep)} replace />
  if (state.status === 'live') return <FleetOverview />

  // Replaces the overview in the history: once setup has started the overview only redirects, so
  // Back from the first step should leave the area rather than bounce off it.
  const start = () => {
    updateState(startSetup)
    navigate(setupPath(SETUP_STEPS[0].key), { replace: true })
  }

  return (
    <div style={{ maxWidth: 640 }}>
      <h1 style={{ margin: '0 0 8px' }}>Deploy the Network Agent</h1>
      <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>
        SNMP polling, NetFlow and syslog from one agent. Run one command on a machine with Docker,
        tell us what to monitor, and do everything else here.
      </p>
      <ol style={STEP_LIST}>
        {SETUP_STEPS.map((step) => (
          <li key={step.key} style={{ padding: '6px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span>{step.label}</span>
              <span style={{ color: 'var(--muted)', textAlign: 'right' }}>{step.target}</span>
            </div>
          </li>
        ))}
      </ol>
      <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>
        Hands-on time to first data: about 30 minutes. Discovery runs in the background.
      </p>
      <Button onClick={start}>Start setup</Button>
    </div>
  )
}
