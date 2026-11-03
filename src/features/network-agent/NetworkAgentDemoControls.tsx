import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { updateState, useNetworkAgent } from './data/networkAgentStore'
import { skipDiscovery } from './logic/discovery'
import { mergeDraftPr, nextMergeable } from './logic/drafts'
import { connectAgentNow } from './logic/install'
import { addMachine, isMachineFailed } from './logic/machines'
import { fillSampleMonitor } from './logic/monitor'
import { failMachine } from './logic/recovery'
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

// The machines the Demo can pick to fail: the ones that are connected and have not failed already,
// in the order they joined.
function failableMachines(s: NetworkAgentState): string[] {
  return s.machines
    .filter(({ name, status }) => status === 'connected' && !isMachineFailed(s, name))
    .map(({ name }) => name)
}

// "Fail a machine" (step 8): a machine stops responding. Unlike the buttons around it this needs a
// choice, so it is a list of the machines that can fail and a button that fails the one picked. The
// list starts on the second machine, the one the story fails (the first holds the listeners), or on
// the first when that is the only one. The pick is this panel's own and is not saved: it stands for
// as long as its machine is in the list, and Fail clears it, so the machine that failed is not picked
// again if a replacement brings it back under the same name. The button follows its reducer like the
// others, so it is off before monitoring has started and when no machine is left that can fail.
function FailAMachine({ state }: { state: NetworkAgentState }) {
  const [picked, setPicked] = useState<string | null>(null)
  const names = failableMachines(state)
  const chosen = picked !== null && names.includes(picked) ? picked : (names[1] ?? names[0] ?? '')
  // A column, like the panel, so the button spreads to the same width as the others.
  return (
    <div role="group" aria-label="Fail a machine" style={{ display: 'flex', flexDirection: 'column' }}>
      <Select
        label="Machine to fail"
        value={chosen}
        onChange={setPicked}
        options={names.map((name) => ({ value: name, label: name }))}
      />
      <Button
        variant="ghost"
        disabled={failMachine(state, chosen) === state}
        onClick={() => {
          updateState((s) => failMachine(s, chosen))
          setPicked(null)
        }}
      >
        Fail
      </Button>
    </div>
  )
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
      <FailAMachine state={state} />
    </div>
  )
}
