import type { ComponentType, ReactNode } from 'react'

export type RouteDef = {
  path: string
  element: ReactNode
  index?: boolean
}

export type NavLinkItem = {
  kind: 'link'
  to: string
  label: string
  end?: boolean
}

export type NavSection = {
  kind: 'section'
  label: string
  links: Array<{ to: string; label: string; end?: boolean }>
}

export type NavItem = NavLinkItem | NavSection

// A feature's contribution to the shared "Demo controls" panel.
export type DemoSection = {
  label: string
  Controls: ComponentType
  reset: () => void
}

export type FeatureManifest = {
  id: string
  order: number
  routes: RouteDef[]
  nav: NavItem[]
  // Mounted once on every page, outside any route (e.g. a simulation ticker).
  background?: ComponentType
  // Adds a section to the Demo controls panel.
  demo?: DemoSection
}
