import {
  registeredFeatures, allRoutes, assertNoDuplicateRoutes, collectBackgrounds, collectDemoSections,
} from './registry'
import type { DemoSection, FeatureManifest } from './types'

test('features are registered in ascending order (dashboard, network agent, network management, integrations)', () => {
  expect(registeredFeatures.map((f) => f.id)).toEqual([
    'dashboard',
    'network-agent',
    'network-management',
    'integrations',
  ])
})

test('allRoutes includes root and integrations paths', () => {
  const paths = allRoutes.map((r) => r.path)
  expect(paths).toContain('/')
  expect(paths).toContain('/integrations')
})

test('assertNoDuplicateRoutes throws on duplicate path', () => {
  const dup: FeatureManifest[] = [
    { id: 'a', order: 0, routes: [{ path: '/x', element: null }], nav: [] },
    { id: 'b', order: 1, routes: [{ path: '/x', element: null }], nav: [] },
  ]
  expect(() => assertNoDuplicateRoutes(dup)).toThrow(/duplicate route/i)
})

test('collects backgrounds and demo sections from manifests that have them', () => {
  const Bg = () => null
  const section: DemoSection = { label: 'Fake', Controls: () => null, reset: () => {} }
  const list: FeatureManifest[] = [
    { id: 'a', order: 0, routes: [], nav: [], background: Bg, demo: section },
    { id: 'b', order: 1, routes: [], nav: [] },
  ]
  expect(collectBackgrounds(list)).toEqual([Bg])
  expect(collectDemoSections(list)).toEqual([section])
})
