import type { ComponentType } from 'react'
import type { FeatureManifest, RouteDef, NavItem, DemoSection } from './types'
import { dashboardFeature } from '../features/dashboard/dashboard.feature'
import { integrationsFeature } from '../features/integrations/integrations.feature'
import { networkAgentFeature } from '../features/network-agent/networkAgent.feature'
import { networkManagementFeature } from '../features/network-management/networkManagement.feature'

const features: FeatureManifest[] = [
  dashboardFeature, networkAgentFeature, networkManagementFeature, integrationsFeature,
]

export function assertNoDuplicateRoutes(list: FeatureManifest[]): void {
  const seen = new Set<string>()
  for (const f of list) {
    for (const r of f.routes) {
      if (seen.has(r.path)) throw new Error(`Duplicate route path: ${r.path}`)
      seen.add(r.path)
    }
  }
}

assertNoDuplicateRoutes(features)

export function collectBackgrounds(list: FeatureManifest[]): ComponentType[] {
  return list.flatMap((f) => (f.background ? [f.background] : []))
}

export function collectDemoSections(list: FeatureManifest[]): DemoSection[] {
  return list.flatMap((f) => (f.demo ? [f.demo] : []))
}

export const registeredFeatures: FeatureManifest[] = [...features].sort((a, b) => a.order - b.order)
export const allRoutes: RouteDef[] = registeredFeatures.flatMap((f) => f.routes)
export const allNav: NavItem[] = registeredFeatures.flatMap((f) => f.nav)
export const allBackgrounds: ComponentType[] = collectBackgrounds(registeredFeatures)
export const allDemoSections: DemoSection[] = collectDemoSections(registeredFeatures)
