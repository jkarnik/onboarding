import { NavLink, matchPath, useLocation } from 'react-router-dom'
import { allNav } from './registry'
import type { NavLinkDef } from './types'

const linkStyle = ({ isActive }: { isActive: boolean }) => ({
  display: 'block', padding: '8px 12px', borderRadius: 6,
  color: isActive ? 'var(--text)' : 'var(--muted)',
  background: isActive ? 'var(--panel-2)' : 'transparent',
  textDecoration: 'none', fontSize: 14,
})

function SectionLabel({ children }: { children: string }) {
  return <div style={{ fontSize: 11, letterSpacing: 1, color: 'var(--muted)', textTransform: 'uppercase', margin: '16px 0 6px' }}>{children}</div>
}

// NavLink decides for `to` and `end` on its own. `alsoActiveOn` adds path prefixes on top of that.
// They match by whole path segment, so '/a/setup' covers '/a/setup/2' but not '/a/setup-guide'.
function AppNavLink({ link, pathname }: { link: NavLinkDef; pathname: string }) {
  const onExtraPath = (link.alsoActiveOn ?? []).some((path) => matchPath({ path, end: false }, pathname))
  return (
    <NavLink
      to={link.to}
      end={link.end}
      style={({ isActive }) => linkStyle({ isActive: isActive || onExtraPath })}
    >
      {link.label}
    </NavLink>
  )
}

// A link that has a `useShown` is shown while the hook says so. NavEntry puts this component on the
// page for a link that has one, and a plain AppNavLink for a link that hasn't, so the hook is called
// on every render of this component and never conditionally, and the order of the hooks never
// changes. The hook lives in the link's own component, so a store that changes renders this link
// again and not the whole nav.
function GatedNavLink({ link, pathname, useShown }: {
  link: NavLinkDef
  pathname: string
  useShown: () => boolean
}) {
  return useShown() ? <AppNavLink link={link} pathname={pathname} /> : null
}

function NavEntry({ link, pathname }: { link: NavLinkDef; pathname: string }) {
  const { useShown } = link
  return useShown
    ? <GatedNavLink link={link} pathname={pathname} useShown={useShown} />
    : <AppNavLink link={link} pathname={pathname} />
}

export function AppNav() {
  const { pathname } = useLocation()
  return (
    <nav style={{ width: 240, padding: 16, borderRight: '1px solid var(--border)', height: '100%' }}>
      {allNav.map((item, i) => {
        if (item.kind === 'link') {
          return <NavEntry key={i} link={item} pathname={pathname} />
        }
        return (
          <div key={i}>
            <SectionLabel>{item.label}</SectionLabel>
            {item.links.map((l, j) => (
              <NavEntry key={j} link={l} pathname={pathname} />
            ))}
          </div>
        )
      })}
    </nav>
  )
}
