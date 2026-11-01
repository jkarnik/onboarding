import { useState } from 'react'
import type { ReactNode } from 'react'
import { Tabs } from '../../../components/ui/Tabs'
import { useNetworkAgent } from '../data/networkAgentStore'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { DevicesTab } from './DevicesTab'
import { FlowTab } from './FlowTab'

const EMPTY_MESSAGE = 'Devices appear here after discovery.'

// Devices is always there, and is the tab that opens first and the one the row falls back to when
// the open tab goes. Flow follows it only while flow is being collected, which is step 2's answer
// to "Collect flow?": with flow off there is nothing to keep or drop.
const DEVICES_TAB = { id: 'devices', label: 'Devices' }
const FLOW_TAB = { id: 'flow', label: 'Flow' }

// One tab's panel, named by its tab. Every panel stays in the page and the one not open is hidden,
// so what the customer has searched, selected or opened in a tab is still there when they come back
// to it. The panel sets no display of its own, which would show it again.
function Panel({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={!open}>
      {children}
    </div>
  )
}

// The Devices page, from the Network Agent's left nav: the Devices and Flow tabs of setup step 4,
// without its Profiles tab, as Profiles has a page of its own. The tabs save their own choices on
// the demo, so a choice made here shows in step 4 and the other way round. Until discovery is done
// there is nothing to show and the page is the empty state. Which tab is open is not saved, so a
// visit opens Devices; Devices also takes the place of Flow if flow is turned off while Flow is the
// open tab.
export function DevicesPage() {
  const state = useNetworkAgent()
  const [picked, setPicked] = useState(DEVICES_TAB.id)
  if (state.discovery.status !== 'done') {
    return <AreaEmptyState title="Devices" message={EMPTY_MESSAGE} />
  }

  const flowOn = state.monitor.flow
  const tabs = flowOn ? [DEVICES_TAB, FLOW_TAB] : [DEVICES_TAB]
  // Tabs leaves no tab to focus when the open tab isn't one of its tabs, so only one of them is
  // ever passed as `active`.
  const open = tabs.some(({ id }) => id === picked) ? picked : DEVICES_TAB.id

  return (
    <div>
      <h1 style={{ margin: '0 0 16px' }}>Devices</h1>
      <Tabs label="Devices" tabs={tabs} active={open} onChange={setPicked} />
      <Panel id={DEVICES_TAB.id} open={open === DEVICES_TAB.id}>
        <DevicesTab />
      </Panel>
      {flowOn && (
        <Panel id={FLOW_TAB.id} open={open === FLOW_TAB.id}>
          <FlowTab />
        </Panel>
      )}
    </div>
  )
}
