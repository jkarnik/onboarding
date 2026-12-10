import { useSyncExternalStore } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import type { FeatureManifest } from '../../app/types'
import { getState, resetNetworkAgent, subscribe } from './data/networkAgentStore'
import { isFlowLive } from './logic/flowSources'
import { OVERVIEW_PATH, SETUP_SUMMARY_PATH } from './logic/setup'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'
import { ProfileEditorPage } from './editor/ProfileEditorPage'
import { NewDevicesPage } from './overview/NewDevicesPage'
import { OverviewPage } from './overview/OverviewPage'
import { SetupSummaryPage } from './overview/SetupSummaryPage'
import { DraftedProfilePage } from './review/DraftedProfilePage'
import { FlowPage } from './review/FlowPage'
import { ProfilesPage } from './review/ProfilesPage'
import { SetupPage } from './setup/SetupPage'

const FLOW_PATH = '/network-agent/flow'

// The Devices page is gone, and its address stays for the links that still point at it: a bookmark,
// or an entry of the browser's history. A link that asked for the page's Flow tab (`?tab=flow`) opens
// the Flow page, which holds what that tab did, and any other opens the Overview. It replaces the
// entry, so the browser's Back does not come back to this address and bounce again.
function DevicesRedirect() {
  const [query] = useSearchParams()
  return <Navigate to={query.get('tab') === 'flow' ? FLOW_PATH : OVERVIEW_PATH} replace />
}

// The nav's Flow link is in the nav while flow is live (isFlowLive): it comes in the moment monitoring
// starts with flow on, and goes when flow is turned off and saved. It reads the one fact and not the
// whole state, so the link renders again only when that fact changes and not on every tick.
function useFlowLive(): boolean {
  return useSyncExternalStore(subscribe, () => isFlowLive(getState()))
}

export const networkAgentFeature: FeatureManifest = {
  id: 'network-agent',
  // Between the Network section (0) and the Integrate section (20).
  order: 10,
  routes: [
    { path: '/network-agent', element: <OverviewPage /> },
    // Setup has no page of its own without a step. The overview shows the empty state, with
    // Resume setup once setup has started.
    { path: '/network-agent/setup', element: <Navigate to="/network-agent" replace /> },
    { path: '/network-agent/setup/:step', element: <SetupPage /> },
    // The review of the devices a scheduled discovery found, opened from the overview's alert. It has
    // no link of its own in the nav, so Overview stays lit while the presenter is in it.
    { path: '/network-agent/new-devices', element: <NewDevicesPage /> },
    // The setup summary, the page behind Edit once the agent is live. It has no link of its own in the
    // nav either, so Overview stays lit while the presenter is in it. Before go live it redirects.
    { path: SETUP_SUMMARY_PATH, element: <SetupSummaryPage /> },
    { path: '/network-agent/devices', element: <DevicesRedirect /> },
    // The Flow page, behind a link in the nav that is there once flow is live. Until flow arrives the
    // page is its empty state, so an address typed or bookmarked is never a blank page.
    { path: FLOW_PATH, element: <FlowPage /> },
    { path: '/network-agent/profiles', element: <ProfilesPage /> },
    // The SNMP profile editor, full width in a page of its own. It has no link of its own in the
    // nav, so Profiles stays lit while the presenter is in it.
    { path: '/network-agent/profiles/:profileId/edit', element: <ProfileEditorPage /> },
    // The screen of a profile drafted for a device model that had none, with its pull request. It is
    // opened from step 3, step 5 and the Profiles table, and has no link of its own in the nav either,
    // so Profiles stays lit while the presenter is in it. Its address is draftedProfilePath's, which
    // the editor's Back names by the same shape (backLabelFor).
    { path: '/network-agent/profiles/:profileId/draft', element: <DraftedProfilePage /> },
  ],
  nav: [
    {
      kind: 'section',
      label: 'Network Agent',
      links: [
        // `end` keeps Overview off the Profiles and Flow pages; setup, the review of new devices and
        // the setup summary have no link of their own, so Overview stays lit while the presenter is in
        // any of them.
        {
          to: '/network-agent', label: 'Overview', end: true,
          alsoActiveOn: ['/network-agent/setup', '/network-agent/new-devices', SETUP_SUMMARY_PATH],
        },
        { to: '/network-agent/profiles', label: 'Profiles' },
        { to: FLOW_PATH, label: 'Flow', useShown: useFlowLive },
      ],
    },
  ],
  background: NetworkAgentRuntime,
  demo: { label: 'Network Agent', Controls: NetworkAgentDemoControls, reset: resetNetworkAgent },
}
