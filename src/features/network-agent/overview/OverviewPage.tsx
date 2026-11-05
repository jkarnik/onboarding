import type { CSSProperties } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { SETUP_STEPS, setupPath, startSetup } from '../logic/setup'
import { FleetOverview } from './FleetOverview'

const STEP_LIST: CSSProperties = {
  margin: '0 0 16px', padding: '12px 16px 12px 44px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

// The Network Agent's front door. A demo that has not started setup and one that has started but is not
// live both get the pitch and the list of steps: the first with a way to start setup, the second with a
// way to resume it at the step it is on, so Back from the first step has somewhere to land. A live
// demo gets the fleet overview.
export function OverviewPage() {
  const state = useNetworkAgent()
  const navigate = useNavigate()

  if (state.status === 'live') return <FleetOverview />

  // Replaces the empty state in the history, so the browser's Back from the first step leaves the area.
  // The Back at the bottom of the step is what opens the Overview again, and then it offers Resume setup.
  const start = () => {
    updateState(startSetup)
    navigate(setupPath(SETUP_STEPS[0].key), { replace: true })
  }

  // Pushes and does not replace, so the browser's Back from the step returns to the Overview. A saved
  // step is repaired when it loads and every updater writes a real step, so this opens a real one.
  const resume = () => navigate(setupPath(state.currentStep))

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
      {state.status === 'setup'
        ? <Button onClick={resume}>Resume setup</Button>
        : <Button onClick={start}>Start setup</Button>}
    </div>
  )
}
