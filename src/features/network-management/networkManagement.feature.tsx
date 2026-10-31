import type { FeatureManifest } from '../../app/types'
import { SitesPlaceholder } from './sites/SitesPlaceholder'
import { TaggingRulesPage } from './tagging/TaggingRulesPage'

// No `background` or `demo` yet: phase 11b adds both with the topology job.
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
}
