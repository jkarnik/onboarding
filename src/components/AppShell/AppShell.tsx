import { useEffect, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { AppNav } from '../../app/AppNav'

// The page scrolls in here. A footer that sticks to the bottom of this area, as step 4's does,
// covers its last 90 px or so (the footer, and the shadow that fills the padding under it), and a
// browser scrolls a control that takes focus only until it is in view. The scroll padding keeps
// that much room clear below a focused control, so it comes to rest above the footer.
const MAIN: CSSProperties = { flex: 1, overflow: 'auto', padding: 24, scrollPaddingBottom: 96 }

export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const main = useRef<HTMLElement>(null)

  // The page scrolls inside <main>, which stays on screen from one route to the next, so a new
  // page would open wherever the last one was scrolled to. Moving to another path puts it back at
  // the top. A change of the query string alone leaves the place as it is.
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0
  }, [pathname])

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <AppNav />
      <main ref={main} style={MAIN}>{children}</main>
    </div>
  )
}
