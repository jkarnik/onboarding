import { useRef } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { deferredReminder } from '../logic/fleetAlerts'
import { SCHEDULE_CHOICES, isDiscoverySchedule, setSchedule } from '../logic/scheduled'
import { SETUP_SUMMARY_PATH, setupPath } from '../logic/setup'
import { agentIntegration } from '../logic/summary'
import { AlertRow } from './AlertRow'
import { CapacityAlerts } from './CapacityAlerts'
import { CollectorsTable } from './CollectorsTable'
import { Listeners } from './Listeners'
import { MachinesTable } from './MachinesTable'
import { ProblemList } from './ProblemList'
import { RecoveryPanel } from './RecoveryPanel'
import { SavedSetup } from './SavedSetup'
import { ScheduledAlert } from './ScheduledAlert'
import { UpgradeBanner } from './UpgradeBanner'

// The words of the reminder's link: the name of the step it leads to, as step 4 is called in the list
// of setup steps.
const REVIEW_LABEL = 'Review and customize'

// The line under the heading, in the grey of the intro on the other pages.
const SUMMARY: CSSProperties = { margin: '0 0 20px', color: 'var(--muted)' }

// A section's heading stands well clear of what is above it and close to what it names, as on the
// other pages that have sections.
const SECTION_HEADING: CSSProperties = { margin: '32px 0 12px' }

// The reminder's link is a ghost button: the quiet look, for a link that takes the customer on. So is
// Edit setup, beside the heading.
const REVIEW_LINK: CSSProperties = buttonLinkStyle('ghost')
const EDIT_LINK: CSSProperties = buttonLinkStyle('ghost')

// The heading and Edit setup stand in a row, the link at the far end, and the link drops under the
// heading where there is no room beside it. The gap under the row is the heading's own, as it was
// before the link was there.
const HEADING_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 8px',
}

// The picker is a narrow box, not the width of the page.
const PICKER: CSSProperties = { maxWidth: 240 }

// What scheduled discovery does, under the picker, in the grey of a hint.
const HINT: CSSProperties = { margin: '8px 0 0', color: 'var(--muted)', fontSize: 13 }

// The schedules as the picker takes them: a copy, because the choices are typed read-only and the
// Select takes a plain array.
const SCHEDULE_OPTIONS = [...SCHEDULE_CHOICES]

// A part of the Overview: its heading, then what it shows. The headings are h2, under the page's h1. A
// section given `headingRef` has a heading that can take the focus by script and is no stop on the Tab
// key (`tabIndex={-1}`), and the ref points to it.
function Section({ title, headingRef, children }: {
  title: string
  headingRef?: RefObject<HTMLHeadingElement>
  children: ReactNode
}) {
  return (
    <section>
      <h2 ref={headingRef} tabIndex={headingRef === undefined ? undefined : -1} style={SECTION_HEADING}>
        {title}
      </h2>
      {children}
    </section>
  )
}

// The reminder that the customer left step 4, "Review and customize", for later, with a link back to
// it. The words come from the logic, which also says when the reminder is due: while the choice
// stands once monitoring has started, and never otherwise.
function Reminder() {
  const reminder = deferredReminder(useNetworkAgent())
  if (reminder === null) return null
  return (
    <AlertRow action={<Link to={setupPath('review')} style={REVIEW_LINK}>{REVIEW_LABEL}</Link>}>
      {reminder}
    </AlertRow>
  )
}

// The alerts, one bordered row (AlertRow) each, in this order: a machine that stopped responding and
// the one that replaces it (RecoveryPanel), the problems, the capacity alerts, the upgrade banner, the
// scheduled-discovery alert and the reminder. A kind with nothing to say adds no row, so a fleet with
// nothing to warn about shows no alerts at all. The upgrade banner hands the focus to `focusGoesTo`
// when it goes with the focus on it.
function Alerts({ focusGoesTo }: { focusGoesTo: RefObject<HTMLElement> }) {
  return (
    <div>
      <RecoveryPanel />
      <ProblemList />
      <CapacityAlerts />
      <UpgradeBanner focusGoesTo={focusGoesTo} />
      <ScheduledAlert />
      <Reminder />
    </div>
  )
}

// Where the customer sets how often scheduled discovery looks for new devices on their ranges: every
// hour, every 6 hours or every day. A choice is saved the moment it is made, and the picker shows the
// saved one. Its name is not shown, because the heading over it says what it is for.
function SchedulePicker() {
  const { scheduled } = useNetworkAgent()
  // The picker offers only schedules, so this check is for the type and never turns a choice away.
  const choose = (value: string) => {
    if (isDiscoverySchedule(value)) updateState((s) => setSchedule(s, value))
  }
  return (
    <>
      <div style={PICKER}>
        <Select
          label="Discovery schedule"
          hideLabel
          value={scheduled.schedule}
          onChange={choose}
          options={SCHEDULE_OPTIONS}
        />
      </div>
      <p style={HINT}>Scheduled discovery checks your ranges for new devices.</p>
    </>
  )
}

// The Network Agent's day-to-day page, once monitoring has started. Top to bottom: the heading, with
// Edit setup beside it (the link to the setup summary, which the Integrations row's Edit opens too),
// and under it a line saying what the agent is monitoring (the Integrations page's line for it, left
// out while there is nothing to say), the alerts, then a section each for the machines, the
// collectors, the listeners, the discovery schedule and, last, the saved setup. The heading of the
// machines takes the focus when the upgrade banner goes with the focus on it, which is when the roll
// that the banner followed ends.
export function FleetOverview() {
  const summary = agentIntegration(useNetworkAgent())?.summary ?? ''
  const machinesHeading = useRef<HTMLHeadingElement>(null)
  return (
    <div>
      <div style={HEADING_ROW}>
        <h1 style={{ margin: 0 }}>Network Agent</h1>
        <Link to={SETUP_SUMMARY_PATH} style={EDIT_LINK}>Edit setup</Link>
      </div>
      {summary !== '' && <p style={SUMMARY}>{summary}</p>}
      <Alerts focusGoesTo={machinesHeading} />
      <Section title="Machines" headingRef={machinesHeading}>
        <MachinesTable />
      </Section>
      <Section title="Collectors">
        <CollectorsTable />
      </Section>
      <Section title="Listeners">
        <Listeners />
      </Section>
      <Section title="Discovery schedule">
        <SchedulePicker />
      </Section>
      <Section title="Saved setup">
        <SavedSetup />
      </Section>
    </div>
  )
}
