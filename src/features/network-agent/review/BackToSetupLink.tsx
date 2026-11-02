import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useNetworkAgent } from '../data/networkAgentStore'
import { setupPath } from '../logic/setup'

// A link that looks like a ghost Button: an outline on the page, in the text colour, with the
// button's padding and corners.
export const GHOST_LINK: CSSProperties = {
  display: 'inline-block', padding: '8px 14px', borderRadius: 'var(--radius)',
  background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)',
  textDecoration: 'none',
}

// The way back from the Devices and Profiles pages to the step setup is saved on, which the pages
// have no other way to reach. They put it under their h1, and it leaves a space under itself. It is
// there only while setup is under way: a demo that has not begun setup, or has gone live, has no
// step to lead back to, and then it shows nothing.
export function BackToSetupLink() {
  const { status, currentStep } = useNetworkAgent()
  if (status !== 'setup') return null

  return (
    <div style={{ margin: '0 0 16px' }}>
      <Link to={setupPath(currentStep)} style={GHOST_LINK}>Back to setup</Link>
    </div>
  )
}
