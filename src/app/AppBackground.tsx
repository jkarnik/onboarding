import { allBackgrounds, allDemoSections } from './registry'
import { DemoControls } from '../components/DemoControls/DemoControls'

// Mounted once, outside any route: every feature's background component (e.g. a
// simulation ticker) plus the shared Demo controls panel. The background list is
// fixed at load time and never reorders, so the index is a stable key.
export function AppBackground() {
  return (
    <>
      {allBackgrounds.map((Background, i) => (
        <Background key={i} />
      ))}
      <DemoControls sections={allDemoSections} />
    </>
  )
}
