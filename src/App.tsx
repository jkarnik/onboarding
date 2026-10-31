import { AppShell } from './components/AppShell/AppShell'
import { AppRoutes } from './app/AppRoutes'
import { AppBackground } from './app/AppBackground'

export default function App() {
  return (
    <AppShell>
      <AppRoutes />
      <AppBackground />
    </AppShell>
  )
}
