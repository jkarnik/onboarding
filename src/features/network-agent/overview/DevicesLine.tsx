import type { CSSProperties } from 'react'
import { useNetworkAgent } from '../data/networkAgentStore'
import { deviceStatusCounts } from '../logic/deviceStatus'
import { missedPingsWords } from '../logic/polling'
import { countOf, formatCount } from '../logic/targets'
import type { NetworkAgentState } from '../types'

// The Overview's devices line, at the top of the page: how many devices the setup monitors, how many
// of them are online, offline and, while a machine has failed and nobody has taken its work over,
// unknown, and where online or offline comes from, ping, and after how many missed pings in a row
// ("10,412 devices · 10,380 online · 32 offline · online or offline comes from ping, offline after 3
// missed pings in a row"). The count of unknown devices stands after the offline ones and only while
// there are some. The counts are worked out once for each state (deviceStatusCounts), so the line
// costs a lookup on every render, and the count of missed pings is the setup's one number.

// A line of the page's own size. The gap under it is the Overview's (FleetOverview), which holds it and
// the Traps line, so that a note's card can stand between the two lines. The room on the right keeps the
// pins of its notes, on the line's corner, off the last words of its first line.
const LINE: CSSProperties = { margin: 0, paddingRight: 16 }

// The line's words for a state.
function devicesLine(s: NetworkAgentState): string {
  const { monitored, online, offline, unknown } = deviceStatusCounts(s)
  const counts = [
    countOf(monitored, 'device'), `${formatCount(online)} online`, `${formatCount(offline)} offline`,
  ]
  if (unknown > 0) counts.push(`${formatCount(unknown)} unknown`)
  const after = missedPingsWords(s.polling.offlineAfter)
  return [...counts, `online or offline comes from ping, offline after ${after} in a row`].join(' · ')
}

export function DevicesLine() {
  return <p style={LINE}>{devicesLine(useNetworkAgent())}</p>
}
