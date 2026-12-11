import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { useNetworkAgent } from '../data/networkAgentStore'
import { excludeLineCounts, excludeShowCounts } from '../logic/excludeRows'
import { alsoMonitoredLine } from '../logic/sharedDevices'
import type { AlsoBy } from '../logic/sharedDevices'
import { answerCounts, countOf, formatCount } from '../logic/targets'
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

// The count line is the first thing about the devices, so it is set in heavier type than the lead, and
// the line under it, of what is monitored and excluded, in the weight of the text.
const COUNT_STYLE: CSSProperties = { margin: '0 0 12px', fontWeight: 600 }

// The count line is about 600px long in type this heavy, a little over the step's column with the notes
// on, so it goes on to a second line, which is balanced against the first and not left with a word. Each
// of its three counts keeps its words together, so the line breaks only at a " · ": no number is parted
// from what it counts.
const COUNT_LINE: CSSProperties = { display: 'block', textWrap: 'balance' }

const COUNT: CSSProperties = { whiteSpace: 'nowrap' }

const MONITORED_LINE: CSSProperties = { display: 'block', fontWeight: 400 }

// The line under the count line is amber, as a warning is, and keeps the count line's gap under it.
const SHARED_STYLE: CSSProperties = { margin: '0 0 12px', color: 'var(--amber)' }

// The heading over the table, at the size of the rules card's heading above it.
const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

// The count line: "Discovery found 10,756 devices · 10,214 answer SNMP · 542 answer ping only", the devices
// found, those that answer SNMP and those that answer only ping, which add up to the first. The last two
// are worded as step 3's banner words them (answerCounts). Under it,
// "9,870 to monitor · 344 excluded", what stays monitored and what a rule or the customer takes out, with
// "· 3 ping only" after them when any monitored device is monitored with ping only (one of the
// 9,870, so it adds nothing). They are the numbers beside the choices of Show, which count the devices
// the same way, and they are worked out from the same rows (excludeLineCounts). A device that another
// agent monitors too is monitored here, so it is one of those to monitor. A device that answers only
// ping is monitored only once the customer chooses it, so it is none of the two until then, and when a
// rule excludes one it is one of the excluded.
function countLines(s: NetworkAgentState, alsoBy: AlsoBy): [found: ReactNode, monitored: string] {
  const counts = excludeLineCounts(s, alsoBy)
  const [snmp, pingOnlyFound] = answerCounts(counts.answerSnmp, counts.answerPingOnly)
  const found = (
    <>
      <span style={COUNT}>{`Discovery found ${countOf(counts.found, 'device')}`}</span>
      {' · '}
      <span style={COUNT}>{snmp}</span>
      {' · '}
      <span style={COUNT}>{pingOnlyFound}</span>
    </>
  )
  const pingOnly = counts.pingOnly === 0 ? '' : ` · ${formatCount(counts.pingOnly)} ping only`
  const monitored =
    `${formatCount(counts.monitored)} to monitor · ${formatCount(counts.excluded)} excluded${pingOnly}`
  return [found, monitored]
}

// Step 4: taking devices out of monitoring, by rule and one at a time. It lays out the pieces and works
// nothing out itself: the lines of counts come from excludeLineCounts, the rules are the card of MAC
// vendor and hostname rules, with its line for step 2's IP exclusions (one saved list), and the table
// keeps its own search, selection and page. What is excluded, included or moved to ping only is saved
// with the setup, so the profiles and the plan follow it at once. Who else monitors a device is asked of
// the account, as the table asks (useAlsoMonitoredBy), so the count lines are the table's.
// The count line and the line under it are one polite live region, read whole. Exclude, Include and the
// moves to ping only put the focus on to another control, which says nothing of what was done, so the
// new numbers are what confirm it to a screen reader. It is one element throughout, even when its words
// change from the devices not yet found to the counts, because a change is only announced in a region
// that was on the page before it. The same holds for the box its note makes round it, so the note is on
// it from the start, and not only once the counts are there.
// Until discovery is done the line says so in place of the counts, and the table and its heading are
// left off: the devices found so far are only some of them, and a list that grows under the customer's
// hand is no list to choose from. The rules stay, since a rule can be written before the devices are
// found, and says it applies as they are.
// While discovery is done and the setup shares a device, a line of its own under the count line says how
// many another agent monitors too (alsoMonitoredLine), in amber, with its note. It is a live region as
// well, so a new number is read out; it is on the page only while there is something to say, and its
// number is the table's Show count (excludeShowCounts), so the two agree.
// Each note has an element of its own. The engineering note on the credential each device is polled with
// is pinned on the count line, the line that says what discovery found, so it is Note 1. The rules card's
// note is pinned on the card, a block of its own, and not on the table, because a card shown under the
// table's element would land between the table's rows. The rules card stands before discovery is done, so
// its note shows then too, after the count line's, and is the step's only other note until the line under
// the count line comes: that line waits for discovery. The notes of the table's columns and choices are
// pinned on what is over it and never in it, since a pin in a cell would stand inside a row: the heading
// carries the one on the credential a device answered to, and the table's toolbar carries Show's and the
// Ping only button's (ExcludeTable). Nothing here is required, so Continue is always on, with no reason
// beside it.
// The heading also names the table: the table is labelled by it and not by words of its own, so a
// screen reader does not come across two landmarks called "Devices found".
export function StepExclude({ onBack, onContinue }: StepProps) {
  const state = useNetworkAgent()
  const alsoBy = useAlsoMonitoredBy()
  const done = state.discovery.status === 'done'
  const shared = done ? excludeShowCounts(state, alsoBy).shared : 0
  const [found, monitored] = done ? countLines(state, alsoBy) : [null, '']
  const headingId = useId()

  return (
    <section style={{ maxWidth: 1040 }}>
      <h2 style={{ margin: '0 0 8px' }}>Exclude devices</h2>
      <p style={LEAD_STYLE}>{LEAD}</p>
      <Noted note={SETUP_NOTES.excludeCredentialScope}>
        <p aria-live="polite" aria-atomic="true" style={COUNT_STYLE}>
          {done ? (
            <>
              <span style={COUNT_LINE}>{found}</span>
              <span style={MONITORED_LINE}>{monitored}</span>
            </>
          ) : NOT_FOUND}
        </p>
      </Noted>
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
          <Noted note={SETUP_NOTES.excludeAnsweredTo}>
            <h3 id={headingId} style={SUBHEADING}>Devices found</h3>
          </Noted>
          <ExcludeTable labelledBy={headingId} />
        </>
      )}
      <StepFooter onBack={onBack} onContinue={onContinue} />
    </section>
  )
}
