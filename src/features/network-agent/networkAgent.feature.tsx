import { Navigate } from 'react-router-dom'
import type { FeatureManifest } from '../../app/types'
import { resetNetworkAgent } from './data/networkAgentStore'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'
import { AreaEmptyState } from './overview/AreaEmptyState'
import { OverviewPage } from './overview/OverviewPage'
import { SetupPage } from './setup/SetupPage'

export const networkAgentFeature: FeatureManifest = {
  id: 'network-agent',
  // Between the Network section (0) and the Integrate section (20).
  order: 10,
  routes: [
    { path: '/network-agent', element: <OverviewPage /> },
    // Setup has no page of its own without a step. The overview shows the empty state, or
    // resumes the step the customer is on.
    { path: '/network-agent/setup', element: <Navigate to="/network-agent" replace /> },
    { path: '/network-agent/setup/:step', element: <SetupPage /> },
    {
      path: '/network-agent/devices',
      element: <AreaEmptyState title="Devices" message="Devices appear here after discovery." />,
    },
    {
      path: '/network-agent/profiles',
      element: (
        <AreaEmptyState
          title="Profiles"
          message="Profiles appear here after discovery matches your devices."
        />
      ),
    },
  ],
  nav: [
    {
      kind: 'section',
      label: 'Network Agent',
      links: [
        // `end` keeps Overview off the Devices and Profiles pages; setup has no link of its own, so
        // Overview stays lit while the presenter is in it.
        { to: '/network-agent', label: 'Overview', end: true, alsoActiveOn: ['/network-agent/setup'] },
        { to: '/network-agent/devices', label: 'Devices' },
        { to: '/network-agent/profiles', label: 'Profiles' },
      ],
    },
  ],
  background: NetworkAgentRuntime,
  demo: { label: 'Network Agent', Controls: NetworkAgentDemoControls, reset: resetNetworkAgent },
}
