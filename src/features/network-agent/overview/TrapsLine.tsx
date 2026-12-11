import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent, useNetworkAgentAccount } from '../data/networkAgentStore'
import { trapsLine } from '../logic/traps'

// The Overview's line for traps, in the devices line's own size, right under it ("Traps · 1,204 today,
// each tied to its device · 3 devices sent traps but aren't monitored · Review"). The words come from
// the logic (trapsLine), joined with " · ", and Review, which is no part of them, is a link to New
// devices, where the senders are listed to add or ignore. The second part and Review are there only
// while some sender that sent traps is not yet monitored, so a setup with none has the line end after
// "each tied to its device". With traps not in force, and before monitoring has started, there is no
// line and no room is taken. The line is asked of the account, as New devices is, because a device
// another setup monitors is no sender to list.

// The devices line leaves 20 px under itself, the gap before the alerts. This line stands as close to
// it as the line above that does (8 px), and has the gap under it instead.
const LINE: CSSProperties = { margin: '-12px 0 20px' }

// The separator and the link go together: where the line has no room for them at its end they move to
// the next line as one, and do not leave the dot behind.
const TOGETHER: CSSProperties = { whiteSpace: 'nowrap' }

// Review is a small ghost link, the look of the button that ends the shared devices' line.
const REVIEW_LINK: CSSProperties = { ...buttonLinkStyle('ghost'), padding: '2px 8px', fontSize: 12 }
const REVIEW_LABEL = 'Review'
const REVIEW_PATH = '/network-agent/new-devices'

export function TrapsLine() {
  const line = trapsLine(useNetworkAgentAccount(), useNetworkAgent())
  if (line === null) return null
  const { traps, unmonitored } = line
  return (
    <p style={LINE}>
      {unmonitored === null ? traps : `${traps} · ${unmonitored}`}
      {unmonitored !== null && (
        <span style={TOGETHER}>
          {' · '}
          <Link to={REVIEW_PATH} style={REVIEW_LINK}>{REVIEW_LABEL}</Link>
        </span>
      )}
    </p>
  )
}
