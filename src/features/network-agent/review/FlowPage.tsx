import type { CSSProperties } from 'react'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { useNetworkAgent } from '../data/networkAgentStore'
import { isFlowLive } from '../logic/flowSources'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { FlowTab } from './FlowTab'

const EMPTY_MESSAGE = 'Flow appears here once flow is arriving.'

// The title row: the heading, and the Notes switch at its right. Like the Profiles page's it wraps, so
// on a narrow window the switch goes under the heading and not off the page.
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 16px',
}

// The Flow page, from the Network Agent's left nav once flow is live: what the Flow tab of the old
// Devices page held, on a page of its own. The customer keeps or drops flow per device and per
// interface, and sees the ingest a month that dropping the rest at the edge saves. The choices are
// saved with the demo, and the setup summary counts the interfaces dropped; they cut the ingest and
// not the machines the plan asks for. Flow is live when monitoring has started with flow on in force
// (isFlowLive), the same test as the nav's link makes. Until then there is nothing to keep or drop,
// and the page is the empty state, which is also where an old link to the Devices page's Flow tab
// lands before flow arrives. The page has no notes of its own, but the switch sits in its title row
// as on the other pages of the section, and hides or shows the notes of the others.
export function FlowPage() {
  const state = useNetworkAgent()
  if (!isFlowLive(state)) return <AreaEmptyState title="Flow" message={EMPTY_MESSAGE} />

  return (
    <div>
      <div style={TITLE_ROW}>
        <h1 style={{ margin: 0 }}>Flow</h1>
        <NotesSwitch />
      </div>
      <FlowTab />
    </div>
  )
}
