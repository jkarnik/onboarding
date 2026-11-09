import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { listenersInForce } from '../logic/discovery'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { BackToSetupLink } from './BackToSetupLink'
import { FlowTab } from './FlowTab'
import { ReviewTabs } from './ReviewTabs'

const EMPTY_MESSAGE = 'Devices appear here after discovery.'
const FLOW_OFF_MESSAGE = 'Flow is turned off, so there is no flow to keep or drop.'

const NOTE: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// The Devices page, from the Network Agent's left nav: the Flow tab of setup step 5 on a page of its
// own, as a device has no other choice to make now and Profiles has a page of its own. The tab saves
// its own choices on the demo, so a choice made here shows in step 5 and the other way round. Until
// discovery is done there is nothing to show and the page is the empty state. While setup is still
// under way, the BackToSetupLink under the h1 leads back to the step setup is saved on, as the page
// has no other way back to it. The tab is in ReviewTabs, so it shares its rules: the open tab is in
// the address (`?tab=`) and a visit with none opens Flow. Flow is there only while flow is turned on,
// which is the flow answer in force (listenersInForce): the saved one once the first discovery is
// done, live or not. With flow off there is nothing to keep or drop, and a line says so in place of
// the tab.
export function DevicesPage() {
  const state = useNetworkAgent()
  if (state.discovery.status !== 'done') {
    return <AreaEmptyState title="Devices" message={EMPTY_MESSAGE} />
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 16px' }}>Devices</h1>
      <BackToSetupLink />
      {listenersInForce(state).flow ? (
        <ReviewTabs
          idPrefix="devices"
          label="Devices"
          tabs={[{ id: 'flow', label: 'Flow' }]}
          panels={{ flow: <FlowTab /> }}
        />
      ) : (
        <p style={NOTE}>{FLOW_OFF_MESSAGE}</p>
      )}
    </div>
  )
}
