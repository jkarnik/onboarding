import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { scheduledAlert } from '../logic/scheduled'
import { AlertRow } from './AlertRow'

// The Overview's scheduled-discovery alert (step 7): what the scheduled discovery found, such as
// "Scheduled discovery found 14 new devices in 3 ranges", with a link to review those devices on the
// page of their own. The words come from the logic, which counts the devices still waiting, so the
// alert falls as the customer adds or ignores devices. With nothing to review, before the discovery
// has found anything and once every device is decided about, there is no row, and no room is taken.

// The words of the link, and the page it leads to.
const REVIEW_LABEL = 'Review new devices'
const REVIEW_PATH = '/network-agent/new-devices'

// The link is a primary button, the look of "Upgrade all" in the banner above: it is the one thing
// to do about this alert, and it takes the customer on to the review.
const REVIEW_LINK: CSSProperties = buttonLinkStyle('primary')

// The alert's row: the sentence, and the link beside it. Nothing at all when there is no sentence.
export function ScheduledAlert() {
  const text = scheduledAlert(useNetworkAgent())
  if (text === null) return null
  return (
    <AlertRow action={<Link to={REVIEW_PATH} style={REVIEW_LINK}>{REVIEW_LABEL}</Link>}>
      {text}
    </AlertRow>
  )
}
