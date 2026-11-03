import { Button } from '../../components/ui/Button'
import { updateState, useNetworkAgent } from './data/networkAgentStore'
import { skipDiscovery } from './logic/discovery'
import { mergeDraftPr, nextMergeable } from './logic/drafts'
import { connectAgentNow } from './logic/install'
import { addMachine } from './logic/machines'
import { fillSampleMonitor } from './logic/monitor'
import { triggerScheduledDiscovery } from './logic/scheduled'
import { offerUpgrade } from './logic/upgrade'
import type { NetworkAgentState } from './types'

// Merges the pull request of the next draft profile: the first model the current scan has found a
// device of, in the order of the catalog, that is monitoring and has not merged. With none to merge
// it hands back the state it was given, which is what turns the button off.
function mergeNextDraftPr(s: NetworkAgentState): NetworkAgentState {
  const id = nextMergeable(s)
  return id === null ? s : mergeDraftPr(s, id)
}

// The Network Agent's section of the shared Demo controls panel: one ghost button per jump
// ahead or event to simulate, stacked in a column. Later phases add their buttons below the
// existing ones.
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
      <Button
        variant="ghost"
        disabled={mergeNextDraftPr(state) === state}
        onClick={() => updateState(mergeNextDraftPr)}
      >
        Merge a draft profile's PR
      </Button>
      <Button
        variant="ghost"
        disabled={addMachine(state) === state}
        onClick={() => updateState(addMachine)}
      >
        Add a machine
      </Button>
      <Button
        variant="ghost"
        disabled={triggerScheduledDiscovery(state) === state}
        onClick={() => updateState(triggerScheduledDiscovery)}
      >
        Trigger a scheduled discovery
      </Button>
      <Button
        variant="ghost"
        disabled={offerUpgrade(state) === state}
        onClick={() => updateState(offerUpgrade)}
      >
        Offer an upgrade
      </Button>
    </div>
  )
}
