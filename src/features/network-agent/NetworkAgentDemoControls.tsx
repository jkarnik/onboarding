import { Button } from '../../components/ui/Button'
import { updateState, useNetworkAgent } from './data/networkAgentStore'
import { connectAgentNow, isAgentConnected } from './logic/install'

// The Network Agent's section of the shared Demo controls panel: one ghost button per jump
// ahead, stacked in a column. Later phases add their buttons below the existing ones.
export function NetworkAgentDemoControls() {
  const state = useNetworkAgent()
  const canConnect = state.status === 'setup' && !isAgentConnected(state)

  // The Button primitive has no size option, but theme.css makes buttons inherit their font, so
  // the column's font size sets how small they look.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
      <Button variant="ghost" disabled={!canConnect} onClick={() => updateState(connectAgentNow)}>
        Connect the agent now
      </Button>
    </div>
  )
}
