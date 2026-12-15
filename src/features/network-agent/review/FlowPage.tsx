import type { CSSProperties } from 'react'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { listenersInForce } from '../logic/discovery'
import { isFlowLive } from '../logic/flowSources'
import { AreaEmptyState } from '../overview/AreaEmptyState'
import { SetupPicker } from '../SetupPicker'
import { FlowTab } from './FlowTab'

const EMPTY_MESSAGE = 'Flow appears here once flow is arriving.'

// What a setup that has started monitoring with flow off says in place of that: flow isn't coming, and
// the way to turn it on, in the words of the setup summary's Edit link and step 2's question. The Lab
// set up by hand has it, as its fill answers No to flow on purpose (fillLabSample), and a setup whose
// flow was turned off and saved has it too.
const NOT_SET_UP =
  "Flow isn't set up for this setup. To add it, go to the Overview, choose Edit setup, then Edit " +
  'under What to monitor, and set "Collect flow from your devices?" to Yes.'

// The title row: the heading at the start and, at the far end, the setup picker (while the account has
// several setups) and the Notes switch, in one group that never wraps, as on the Overview. The row
// wraps, so where there is no room beside the heading the group goes under it as one line and not off
// the page, and the name in the picker's list is what gives way (SetupPicker).
const TITLE_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 16px',
}
const CONTROLS: CSSProperties = {
  display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 12, minWidth: 0,
}

// The Flow page, from the Network Agent's left nav once flow is live: what the Flow tab of the old
// Devices page held, on a page of its own. The customer keeps or drops flow per device and per
// interface, and sees the ingest a month that dropping the rest at the edge saves. The choices are
// saved with the demo, and the setup summary counts the interfaces dropped; they cut the ingest and
// not the machines the plan asks for. Flow is live when monitoring has started with flow on in force
// (isFlowLive), the same test as the nav's link makes. Until then there is nothing to keep or drop,
// and the page is the empty state, which is also where an old link to the Devices page's Flow tab
// lands before flow arrives. A setup that is live with flow off, such as the Lab set up by hand (its fill
// leaves flow off), says that flow isn't set up for it and how to add it, in place of "once flow is
// arriving". The page shows the picked setup, and with several setups its title row
// holds the picker that changes it, as the empty state's does (AreaEmptyState). The picker's note is the
// page's only note, so while the picker shows the notes layout holds the title row and not the list: its
// card stands in the rail beside the title row, and the list under it keeps the whole width, which its
// rows need (in a column of three fifths they are cut off at 1,280 px). The layout is not where the page
// ends, so it keeps no room for the Demo button under its rail (`endsPage`), which would be a gap above the
// list. With one setup there is no
// picker and so no note, and a layout would only reserve an empty rail and cut the title row short,
// which would strand the Notes switch in the middle of the page with the notes on: the title row is
// bare then, and the switch stays at the row's end whether the notes are on or off.
export function FlowPage() {
  const state = useNetworkAgent()
  const several = useNetworkAgentAccount().setups.length > 1
  if (!isFlowLive(state)) {
    // Monitoring has started and flow is not in force: it is not coming, which is not "once it is".
    const off = state.golive.started && !listenersInForce(state).flow
    return <AreaEmptyState title="Flow" message={off ? NOT_SET_UP : EMPTY_MESSAGE} />
  }

  const titleRow = (
    <div style={TITLE_ROW}>
      <h1 style={{ margin: 0 }}>Flow</h1>
      <div style={CONTROLS}>
        <SetupPicker />
        <NotesSwitch />
      </div>
    </div>
  )
  return (
    <div>
      {several ? <NotesLayout endsPage={false}>{titleRow}</NotesLayout> : titleRow}
      <FlowTab />
    </div>
  )
}
