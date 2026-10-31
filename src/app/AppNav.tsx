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

export function AppNav() {
  const { pathname } = useLocation()
  return (
    <nav style={{ width: 240, padding: 16, borderRight: '1px solid var(--border)', height: '100%' }}>
      {allNav.map((item, i) => {
        if (item.kind === 'link') {
          return <AppNavLink key={i} link={item} pathname={pathname} />
        }
        return (
          <div key={i}>
            <SectionLabel>{item.label}</SectionLabel>
            {item.links.map((l, j) => (
              <AppNavLink key={j} link={l} pathname={pathname} />
            ))}
          </div>
        )
      })}
    </nav>
  )
}
