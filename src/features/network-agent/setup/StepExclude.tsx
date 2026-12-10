import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { useNetworkAgent } from '../data/networkAgentStore'
import { excludeShowCounts } from '../logic/excludeRows'
import { alsoMonitoredLine } from '../logic/sharedDevices'
import type { AlsoBy } from '../logic/sharedDevices'
import { countOf, formatCount } from '../logic/targets'
import { SETUP_NOTES } from '../notes/setupNotes'
import { ExclusionRules } from '../review/ExclusionRules'
import type { NetworkAgentState } from '../types'
import { useAlsoMonitoredBy } from '../useAlsoMonitoredBy'
import { ExcludeTable } from './ExcludeTable'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

const LEAD =
  "Exclude what you don't want monitored. Excluded devices stay excluded in later discoveries."
const NOT_FOUND = "Discovery hasn't found any devices yet."

// The lead stops at a line length that reads well, as the other steps' leads do.
const LEAD_STYLE: CSSProperties = { margin: '0 0 16px', color: 'var(--muted)', maxWidth: 720 }

// The count line is the first thing about the devices, so it is set in heavier type than the lead.
const COUNT_STYLE: CSSProperties = { margin: '0 0 12px', fontWeight: 600 }

// The line under the count line is amber, as a warning is, and keeps the count line's gap under it.
const SHARED_STYLE: CSSProperties = { margin: '0 0 12px', color: 'var(--amber)' }

// The heading over the table, at the size of the rules card's heading above it.
const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// "Discovery found 10,214 devices · 9,870 to monitor · 344 excluded": the devices found, the ones that
// stay monitored, and the ones a rule or the customer takes out. The last two add up to the first.
// They are the numbers beside the choices of Show, which count the devices the same way. A device
// that another agent monitors too is monitored here, so it is one of those to monitor.
// The devices found here are those that answer SNMP: All also counts the devices that answer only ping,
// which Answer only ping counts, and the line says nothing of them yet.
function countLine(s: NetworkAgentState, alsoBy: AlsoBy) {
  const { all, monitored, excluded, 'ping-only': pingOnly } = excludeShowCounts(s, alsoBy)
  return (
    `Discovery found ${countOf(all - pingOnly, 'device')} · ${formatCount(monitored)} to monitor · ` +
    `${formatCount(excluded)} excluded`
  )
}

// Step 4: taking devices out of monitoring, by rule and one at a time. It lays out the pieces and works nothing
// out itself: the line of counts comes from excludeShowCounts, the rules are the card of MAC vendor and
// hostname rules, with its line for step 2's IP exclusions (one saved list), and the table keeps its own
// search, selection and page. What is excluded or included is saved with the setup, so the profiles and
// the plan follow it at once. Who else monitors a device is asked of the account, as the table asks
// (useAlsoMonitoredBy), so the count line is the table's.
// The count line is a polite live region, read whole. Exclude and Include move the focus on to another
// control, which says nothing of what was done, so the new numbers are what confirm it to a screen
// reader. It is one element throughout, even when its words change from the devices not yet found to
// the counts, because a change is only announced in a region that was on the page before it.
// Until discovery is done the line says so in place of the counts, and the table and its heading are
// left off: the devices found so far are only some of them, and a list that grows under the customer's
// hand is no list to choose from. The rules stay, since a rule can be written before the devices are
// found, and says it applies as they are.
// While discovery is done and the setup shares a device, a line of its own under the count line says how
// many another agent monitors too (alsoMonitoredLine), in amber, with its note. It is a live region as
// well, so a new number is read out; it is on the page only while there is something to say, and its
// number is the table's Show count (excludeShowCounts), so the two agree.
// The step's note is pinned on the rules card, a block of its own, and not on the table or the heading
// over it, because a card shown under the table's element would land between the table's rows. The rules
// card stands before discovery is done, so the note shows then too, and is the step's only note until the
// line under the count line comes: that line waits for discovery. Nothing here is required, so Continue is
// always on, with no reason beside it.
// The heading also names the table: the table is labelled by it and not by words of its own, so a
// screen reader does not come across two landmarks called "Devices found".
export function StepExclude({ onBack, onContinue }: StepProps) {
  const state = useNetworkAgent()
  const alsoBy = useAlsoMonitoredBy()
  const done = state.discovery.status === 'done'
  const shared = done ? excludeShowCounts(state, alsoBy).shared : 0
  const headingId = useId()

  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Exclude devices</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <p aria-live="polite" aria-atomic="true" style={COUNT_STYLE}>
        {done ? countLine(state, alsoBy) : NOT_FOUND}
      </p>
      {shared > 0 && (
        <Noted note={SETUP_NOTES.excludeShared}>
          <p aria-live="polite" aria-atomic="true" style={SHARED_STYLE}>{alsoMonitoredLine(shared)}</p>
        </Noted>
      )}
      <Noted note={SETUP_NOTES.excludeDevices}>
        <ExclusionRules />
      </Noted>
      {done && (
        <>
          <h3 id={headingId} style={SUBHEADING}>Devices found</h3>
          <ExcludeTable labelledBy={headingId} />
        </>
      )}
      <StepFooter onBack={onBack} onContinue={onContinue} />
    </section>
  )
}
