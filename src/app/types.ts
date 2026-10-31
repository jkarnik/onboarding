import type { ComponentType, ReactNode } from 'react'

export type RouteDef = {
  path: string
  element: ReactNode
  index?: boolean
}

// A link in the left nav. Top-level links and links inside a section take the same fields.
export type NavLinkDef = {
  to: string
  label: string
  end?: boolean
  // Extra path prefixes (e.g. '/network-agent/setup') on which the link also looks active. NavLink
  // still decides for `to` and `end` on its own; these only add to that.
  alsoActiveOn?: string[]
}

export type NavLinkItem = { kind: 'link' } & NavLinkDef

export type NavSection = {
  kind: 'section'
  label: string
  links: NavLinkDef[]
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
