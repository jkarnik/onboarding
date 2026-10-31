import { useLocation } from 'react-router-dom'
import { AppShell } from './components/AppShell/AppShell'
import { AppRoutes } from './app/AppRoutes'
import { AppBackground } from './app/AppBackground'
import { AppErrorBoundary } from './app/AppErrorBoundary'

// Keyed on the path, so moving to another page starts the boundary afresh and a crashed screen
// does not keep its fallback up.
function GuardedRoutes() {
  const { pathname } = useLocation()
  return (
    <AppErrorBoundary key={pathname}>
      <AppRoutes />
    </AppErrorBoundary>
  )
}

export default function App() {
  return (
    <AppShell>
      <GuardedRoutes />
      {/* Outside the boundary, so the Demo controls survive a crashed screen. */}
      <AppBackground />
    </AppShell>
  )
}
