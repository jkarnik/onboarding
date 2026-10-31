import type { FeatureManifest } from '../../app/types'
import { resetNetworkManagement } from './data/networkManagementStore'
import { NetworkManagementDemoControls } from './NetworkManagementDemoControls'
import { NetworkManagementRuntime } from './NetworkManagementRuntime'
import { SitesPlaceholder } from './sites/SitesPlaceholder'
import { TaggingRulesPage } from './tagging/TaggingRulesPage'

export const networkManagementFeature: FeatureManifest = {
  id: 'network-management',
  // Between the Network Agent section (10) and the Integrate section (20).
  order: 15,
  routes: [
    { path: '/network-management/tagging-rules', element: <TaggingRulesPage /> },
    { path: '/network-management/sites', element: <SitesPlaceholder /> },
  ],
  nav: [
    {
      kind: 'section',
      label: 'Network management',
      links: [
        { to: '/network-management/tagging-rules', label: 'Tagging rules' },
        { to: '/network-management/sites', label: 'Sites & topology' },
      ],
    },
  ],
  // The topology job's clock, and its section of the shared Demo controls panel.
  background: NetworkManagementRuntime,
  demo: {
    label: 'Network management',
    Controls: NetworkManagementDemoControls,
    reset: resetNetworkManagement,
  },
}
