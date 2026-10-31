import { Button } from '../../components/ui/Button'
import { nmStore, useNetworkManagement } from './data/networkManagementStore'
import { runTopologyNow } from './logic/topology'

// Network management's section of the shared Demo controls panel: one ghost button per jump
// ahead, stacked in a column, like the Network Agent's section.
//
// A button runs one reducer and is disabled while that reducer would change nothing. A reducer
// with nothing to do returns the very same state (the store relies on that to skip a write), so
// `reducer(state) === state` is the whole check, and the button never restates the reducer's own
// guard, which would let the two drift apart.
export function NetworkManagementDemoControls() {
  const state = useNetworkManagement()

  // The Button primitive has no size option, but theme.css makes buttons inherit their font, so
  // the column's font size sets how small they look.
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
      <Button
        variant="ghost"
        disabled={runTopologyNow(state) === state}
        onClick={() => nmStore.update(runTopologyNow)}
      >
        Run the topology job
      </Button>
    </div>
  )
}
