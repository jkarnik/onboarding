import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { setupPath } from '../logic/setup'

// A link that looks like a ghost Button: an outline on the page, in the text colour, with the
// button's padding and corners. It is the ghost look of Button itself, so it follows the button.
// Other pages that want the look ask Button for it, as this one does.
const GHOST_LINK: CSSProperties = buttonLinkStyle('ghost')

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
