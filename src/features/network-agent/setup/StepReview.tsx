import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Button } from '../../../components/ui/Button'
import { Tabs } from '../../../components/ui/Tabs'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { setReviewDeferred } from '../logic/devices'
import { DevicesTab } from '../review/DevicesTab'
import { FlowTab } from '../review/FlowTab'
import type { StepProps } from './SetupPage'

const LEAD =
  'Check what discovery found and choose how each device is monitored. Every rule you set here also applies to future discoveries.'
const LATER_NOTE = 'Nothing here blocks go live. You can come back from Devices and Profiles.'
const PROFILES_NOTE = 'Profiles in use and the profile editor open here.'

// The tab that opens first, and the one the row falls back to when the open tab goes.
const FIRST_TAB = 'devices'

// The tabs that are always there. Flow follows them only while flow is being collected, which is
// step 2's answer to "Collect flow?": with flow off there is nothing to keep or drop.
const TABS = [
  { id: FIRST_TAB, label: 'Devices' },
  { id: 'profiles', label: 'Profiles' },
]
const FLOW_TAB = { id: 'flow', label: 'Flow' }

// The lead stops at a line length that reads well, while the tabs under it use the whole width.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// The way on: the two buttons and the note, side by side and wrapping on a narrow screen.
const FOOTER: CSSProperties = {
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12,
  marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)',
}

const NOTE: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// One tab's panel, named by its tab. Every panel stays in the page and the ones not open are
// hidden, so what the customer has searched, selected or opened in a tab is still there when they
// come back to it. The panel sets no display of its own, which would show it again.
function Panel({ id, open, children }: { id: string; open: boolean; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={!open}>
      {children}
    </div>
  )
}

// Step 4: check what discovery found and choose how each device is monitored, in three tabs. Devices
// has the exclusion rules and the table, Flow has the keep-or-drop choices for the flow senders, and
// Profiles is a note until the profile editor is built. The tabs do the work and save their own
// choices, so this view only lays them out and leaves the step. Continue and "Do this later" both go
// on to step 5: "Do this later" saves that the customer chose it, and Continue clears that again.
// Nothing here blocks going live. Which tab is open is not saved, so a reload opens Devices. Devices
// also takes the place of Flow if flow is turned off while Flow is the open tab.
export function StepReview({ onContinue }: StepProps) {
  const state = useNetworkAgent()
  const [picked, setPicked] = useState(FIRST_TAB)
  const flowOn = state.monitor.flow
  const tabs = flowOn ? [...TABS, FLOW_TAB] : TABS
  // Tabs leaves no tab to focus when the open tab isn't one of its tabs, so only one of them is
  // ever passed as `active`.
  const open = tabs.some(({ id }) => id === picked) ? picked : FIRST_TAB

  const leave = (deferred: boolean) => {
    updateState((s) => setReviewDeferred(s, deferred))
    onContinue()
  }

  return (
    <section>
      <h2 style={{ margin: '0 0 8px' }}>Review and customize</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <Tabs label="Review and customize" tabs={tabs} active={open} onChange={setPicked} />
      <Panel id="devices" open={open === 'devices'}>
        <DevicesTab />
      </Panel>
      <Panel id="profiles" open={open === 'profiles'}>
        <p style={{ margin: 0, color: 'var(--muted)' }}>{PROFILES_NOTE}</p>
      </Panel>
      {flowOn && (
        <Panel id="flow" open={open === 'flow'}>
          <FlowTab />
        </Panel>
      )}
      <div style={FOOTER}>
        <Button onClick={() => leave(false)}>Continue</Button>
        <Button variant="ghost" onClick={() => leave(true)}>Do this later</Button>
        <span style={NOTE}>{LATER_NOTE}</span>
      </div>
    </section>
  )
}
