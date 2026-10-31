import { Button } from '../../components/ui/Button'
import { updateState, useNetworkAgent } from './data/networkAgentStore'
import { skipDiscovery } from './logic/discovery'
import { connectAgentNow } from './logic/install'
import { fillSampleMonitor } from './logic/monitor'

// The Network Agent's section of the shared Demo controls panel: one ghost button per jump
// ahead, stacked in a column. Later phases add their buttons below the existing ones.
//
// Each button runs one reducer and is disabled while that reducer would change nothing. A reducer
// with nothing to do returns the very same state (the store relies on that to skip a write), so
// `reducer(state) === state` is the whole check. New buttons do the same and never restate a
// reducer's guard, which would let the two drift apart.
export function NetworkAgentDemoControls() {
  const state = useNetworkAgent()

  // The Button primitive has no size option, but theme.css makes buttons inherit their font, so
  // the column's font size sets how small they look.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
      <Button
        variant="ghost"
        disabled={connectAgentNow(state) === state}
        onClick={() => updateState(connectAgentNow)}
      >
        Connect the agent now
      </Button>
      <Button
        variant="ghost"
        disabled={fillSampleMonitor(state) === state}
        onClick={() => updateState(fillSampleMonitor)}
      >
        Fill in Acme Retail's ranges and credentials
      </Button>
      <Button
        variant="ghost"
        disabled={skipDiscovery(state) === state}
        onClick={() => updateState(skipDiscovery)}
      >
        Skip discovery to the end
      </Button>
    </div>
  )
}
