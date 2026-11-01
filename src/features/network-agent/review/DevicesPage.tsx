import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useNetworkAgent } from '../data/networkAgentStore'
import { setupPath } from '../logic/setup'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { DevicesTab } from './DevicesTab'
import { FlowTab } from './FlowTab'
import { ReviewTabs } from './ReviewTabs'

const EMPTY_MESSAGE = 'Devices appear here after discovery.'

// A link that looks like a ghost Button: an outline on the page, in the text colour, with the
// button's padding and corners.
const BACK_LINK: CSSProperties = {
  display: 'inline-block', padding: '8px 14px', borderRadius: 'var(--radius)',
  background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)',
  textDecoration: 'none',
}

// The Devices page, from the Network Agent's left nav: the Devices and Flow tabs of setup step 4,
// without its Profiles tab, as Profiles has a page of its own. The tabs save their own choices on
// the demo, so a choice made here shows in step 4 and the other way round. Until discovery is done
// there is nothing to show and the page is the empty state. While setup is still under way, a link
// under the h1 leads back to the step setup is saved on, as the page has no other way back to it.
// The tabs are ReviewTabs, so they share its rules: the open tab is in the address (`?tab=`) and a
// visit with none opens Devices. Flow is there only while flow is turned on, which is step 2's
// answer to "Collect flow?": with flow off there is nothing to keep or drop.
export function DevicesPage() {
  const state = useNetworkAgent()
  if (state.discovery.status !== 'done') {
    return <AreaEmptyState title="Devices" message={EMPTY_MESSAGE} />
  }

  return (
    <div>
      <h1 style={{ margin: '0 0 16px' }}>Devices</h1>
      {state.status === 'setup' && (
        <div style={{ margin: '0 0 16px' }}>
          <Link to={setupPath(state.currentStep)} style={BACK_LINK}>Back to setup</Link>
        </div>
      )}
      <ReviewTabs
        idPrefix="devices"
        label="Devices"
        tabs={[
          { id: 'devices', label: 'Devices' },
          { id: 'flow', label: 'Flow', show: state.monitor.flow },
        ]}
        panels={{ devices: <DevicesTab />, flow: <FlowTab /> }}
      />
    </div>
  )
}
