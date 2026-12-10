import { useRef } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import type { Note } from '../../../components/notes/types'
import { Noted } from '../../../components/notes/Noted'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { RoutingDiagram } from '../golive/RoutingDiagram'
import { fleetMachineRows } from '../logic/machineRows'
import { roleCapacityAlerts } from '../logic/roleCapacity'
import { routing } from '../logic/routing'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { agentIntegration } from '../logic/summary'
import { upgradeBanner } from '../logic/upgrade'
import { LIVE_NOTES } from '../notes/liveNotes'
import { CapacityAlerts } from './CapacityAlerts'
import { FleetMachinesTable } from './FleetMachinesTable'
import { ProblemList } from './ProblemList'
import { RecoveryPanel } from './RecoveryPanel'
import { SavedSetup } from './SavedSetup'
import { ScheduledAlert } from './ScheduledAlert'
import { UpgradeBanner } from './UpgradeBanner'

// The line under the heading, in the grey of the intro on the other pages.
const SUMMARY: CSSProperties = { margin: '0 0 20px', color: 'var(--muted)' }

// A section's heading stands well clear of what is above it and close to what it names, as on the
// other pages that have sections.
const SECTION_HEADING: CSSProperties = { margin: '32px 0 12px' }

// Edit setup, beside the heading, is a ghost button: the quiet look, for a link that takes the
// customer on.
const EDIT_LINK: CSSProperties = buttonLinkStyle('ghost')

// The title row: the heading, and at the far end of the row Edit setup and the Notes switch, side by
// side. The two drop under the heading where there is no room beside it. The gap under the row is the
// heading's own, as it was before the link was there.
const HEADING_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 8px',
}
const HEADING_ACTIONS: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }

// The two diagrams of Flow and syslog, as step 6 lays them out: a grid of columns counted by what fits
// (auto-fit), each at least 442 px, so they stand side by side where there is room and one under the
// other where there isn't, which is the case with the notes beside the page at 1280 and 1366 px. A
// kind that is off leaves the other the whole row. The `min` keeps a column narrower than 442 px from
// overflowing.
const DIAGRAMS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 442px), 1fr))',
  gap: '24px 16px',
}

// What scheduled discovery does, under the section's heading, in the grey of a hint.
const HINT: CSSProperties = { margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }

// A part of the Overview: its heading, then what it shows. The headings are h2, under the page's h1. A
// section given `headingRef` has a heading that can take the focus by script and is no stop on the Tab
// key (`tabIndex={-1}`), and the ref points to it. A section given a `note` has it pinned to its
// heading.
function Section({ title, headingRef, note, children }: {
  title: string
  headingRef?: RefObject<HTMLHeadingElement>
  note?: Note
  children: ReactNode
}) {
  const heading = (
    <h2 ref={headingRef} tabIndex={headingRef === undefined ? undefined : -1} style={SECTION_HEADING}>
      {title}
    </h2>
  )
  return (
    <section>
      {note === undefined ? heading : <Noted note={note}>{heading}</Noted>}
      {children}
    </section>
  )
}

// The alerts, one bordered row (AlertRow) each, in this order: a machine that stopped responding and
// the one that replaces it (RecoveryPanel), the problems, the capacity alerts, the upgrade banner and
// the scheduled-discovery alert. A kind with nothing to say adds no row, so a fleet with nothing to
// warn about shows no alerts at all. The upgrade banner hands the focus to `focusGoesTo` when it goes
// with the focus on it.
//
// The capacity alerts and the upgrade banner each have a note, pinned to them while they show, so a
// fleet with neither has no pin for them. The upgrade banner is mounted anew when its note comes or
// goes, with the offer. That loses nothing: the count of machines that can be upgraded, which it
// keeps to move the focus when a press takes one away, starts from the count it finds, and a focus
// on its text when it goes is moved by the row's cleanup (BannerRow).
function Alerts({ focusGoesTo }: { focusGoesTo: RefObject<HTMLElement> }) {
  const state = useNetworkAgent()
  const banner = <UpgradeBanner focusGoesTo={focusGoesTo} />
  return (
    <div>
      <RecoveryPanel />
      <ProblemList />
      {roleCapacityAlerts(state).length > 0 && (
        <Noted note={LIVE_NOTES.overviewCapacity}>
          <CapacityAlerts />
        </Noted>
      )}
      {upgradeBanner(state) === null
        ? banner
        : <Noted note={LIVE_NOTES.overviewUpgrade}>{banner}</Noted>}
      <ScheduledAlert />
    </div>
  )
}

// The table of machines, with the failover note pinned to it. With no machine the table is one line
// saying so, and the note has no table to pin to.
function Machines() {
  const table = <FleetMachinesTable />
  if (fleetMachineRows(useNetworkAgent()).length === 0) return table
  return <Noted note={LIVE_NOTES.overviewFailover}>{table}</Noted>
}

// The diagrams of flow and of syslog, as step 6 draws them, with each machine at its own address, its
// share as it is now, and the addresses listed with Copy. The section is left out when neither kind is
// on, as step 6's row of diagrams is, because it would have nothing to show under its heading.
function FlowAndSyslog() {
  const state = useNetworkAgent()
  if (routing(state, 'flow') === null && routing(state, 'syslog') === null) return null
  return (
    <Section title="Flow and syslog">
      <div style={DIAGRAMS}>
        <RoutingDiagram kind="flow" />
        <RoutingDiagram kind="syslog" />
      </div>
    </Section>
  )
}

// The Network Agent's day-to-day page, once monitoring has started. Top to bottom, in a notes layout
// that holds the whole page, the title row too: the heading, with Edit setup (the link to the setup
// summary, which the Integrations row's Edit opens too) and the Notes switch beside it, and under it
// a line saying what the agent is monitoring (the Integrations page's line for it, left out while
// there is nothing to say), the alerts, then the sections: the machines, in one table by role; flow
// and syslog, the two diagrams from step 6; the discovery (it runs every 24 hours on its own, so
// there is no schedule to choose) and, last, the saved setup. The notes are numbered down the page:
// the machines' heading, the failover note on their table, and the capacity and upgrade notes on
// their alerts, above the machines, while those show. The heading of the machines takes the focus
// when the upgrade banner goes with the focus on it, which is when the roll that the banner followed
// ends.
export function FleetOverview() {
  const summary = agentIntegration(useNetworkAgent())?.summary ?? ''
  const machinesHeading = useRef<HTMLHeadingElement>(null)
  return (
    <NotesLayout>
      <div style={HEADING_ROW}>
        <h1 style={{ margin: 0 }}>Network Agent</h1>
        <div style={HEADING_ACTIONS}>
          <Link to={SETUP_SUMMARY_PATH} style={EDIT_LINK}>Edit setup</Link>
          <NotesSwitch />
        </div>
      </div>
      {summary !== '' && <p style={SUMMARY}>{summary}</p>}
      <Alerts focusGoesTo={machinesHeading} />
      <Section title="Machines" headingRef={machinesHeading} note={LIVE_NOTES.overviewMachines}>
        <Machines />
      </Section>
      <FlowAndSyslog />
      <Section title="Discovery">
        <p style={HINT}>Scheduled discovery checks your ranges for new devices.</p>
      </Section>
      <Section title="Saved setup">
        <SavedSetup />
      </Section>
    </NotesLayout>
  )
}
