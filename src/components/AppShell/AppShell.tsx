import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { AppNav } from '../../app/AppNav'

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
      <main ref={main} style={{ flex: 1, overflow: 'auto', padding: 24 }}>{children}</main>
    </div>
  )
}
