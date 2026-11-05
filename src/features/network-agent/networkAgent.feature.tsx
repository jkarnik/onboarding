import { Navigate } from 'react-router-dom'
import type { FeatureManifest } from '../../app/types'
import { resetNetworkAgent } from './data/networkAgentStore'
import { SETUP_SUMMARY_PATH } from './logic/setup'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'
import { ProfileEditorPage } from './editor/ProfileEditorPage'
import { NewDevicesPage } from './overview/NewDevicesPage'
import { OverviewPage } from './overview/OverviewPage'
import { SetupSummaryPage } from './overview/SetupSummaryPage'
import { DevicesPage } from './review/DevicesPage'
import { ProfilesPage } from './review/ProfilesPage'
import { SetupPage } from './setup/SetupPage'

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
    { path: '/network-agent/devices', element: <DevicesPage /> },
    { path: '/network-agent/profiles', element: <ProfilesPage /> },
    // The SNMP profile editor, full width in a page of its own. It has no link of its own in the
    // nav, so Profiles stays lit while the presenter is in it.
    { path: '/network-agent/profiles/:profileId/edit', element: <ProfileEditorPage /> },
  ],
  nav: [
    {
      kind: 'section',
      label: 'Network Agent',
      links: [
        // `end` keeps Overview off the Devices and Profiles pages; setup, the review of new devices and
        // the setup summary have no link of their own, so Overview stays lit while the presenter is in
        // any of them.
        {
          to: '/network-agent', label: 'Overview', end: true,
          alsoActiveOn: ['/network-agent/setup', '/network-agent/new-devices', SETUP_SUMMARY_PATH],
        },
        { to: '/network-agent/devices', label: 'Devices' },
        { to: '/network-agent/profiles', label: 'Profiles' },
      ],
    },
  ],
  background: NetworkAgentRuntime,
  demo: { label: 'Network Agent', Controls: NetworkAgentDemoControls, reset: resetNetworkAgent },
}
