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
        { to: '/network-agent', label: 'Overview', end: true },
        { to: '/network-agent/devices', label: 'Devices' },
        { to: '/network-agent/profiles', label: 'Profiles' },
      ],
    },
  ],
  background: NetworkAgentRuntime,
  demo: { label: 'Network Agent', Controls: NetworkAgentDemoControls, reset: resetNetworkAgent },
}
