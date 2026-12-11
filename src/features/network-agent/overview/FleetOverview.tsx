import { useRef } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Link } from 'react-router-dom'
import type { Note } from '../../../components/notes/types'
import { Noted } from '../../../components/notes/Noted'
import { NotesLayout } from '../../../components/notes/NotesLayout'
import { NotesSwitch } from '../../../components/notes/NotesSwitch'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { ClusterDiagrams } from '../golive/ClusterDiagrams'
import { RoutingDiagram } from '../golive/RoutingDiagram'
import { clustersInForce } from '../logic/clusters'
import { fleetMachineRows } from '../logic/machineRows'
import { clusterCapacityAlerts, roleCapacityAlerts } from '../logic/roleCapacity'
import { routing } from '../logic/routing'
import {
  canRunDiscoveryNow, discoveryLine, discoveryRunFraction, runDiscoveryNow,
} from '../logic/scheduled'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { sharedDeviceRows } from '../logic/sharedDevices'
import { agentIntegration } from '../logic/summary'
import { upgradeBanner } from '../logic/upgrade'
import { LIVE_NOTES } from '../notes/liveNotes'
import { SetupPicker } from '../SetupPicker'
import { RerunCommands } from '../setup/RerunCommands'
import type { NetworkAgentState } from '../types'
import { useAlsoMonitoredBy } from '../useAlsoMonitoredBy'
import { CapacityAlerts } from './CapacityAlerts'
import { CredentialAlerts } from './CredentialAlerts'
import { DevicesLine } from './DevicesLine'
import { FleetMachinesTable } from './FleetMachinesTable'
import { ImagePullAlert } from './ImagePullAlert'
import { ProblemList } from './ProblemList'
import { RecoveryPanel } from './RecoveryPanel'
import { SavedSetup } from './SavedSetup'
import { ScheduledAlert } from './ScheduledAlert'
import { SecretAlerts } from './SecretAlerts'
import { SharedDevices } from './SharedDevices'
import { TrapsLine } from './TrapsLine'
import { UpgradeBanner } from './UpgradeBanner'

// The line under the heading, in the grey of the intro on the other pages. The devices line follows it
// closely.
const SUMMARY: CSSProperties = { margin: '0 0 8px', color: 'var(--muted)' }

// The devices line and, while there is one, the Traps line right under it (8 px, the line's own margin),
// with the gap under the two before the alerts.
const STATUS_LINES: CSSProperties = { margin: '0 0 20px' }

// A section's heading stands well clear of what is above it and close to what it names, as on the
// other pages that have sections.
const SECTION_HEADING: CSSProperties = { margin: '32px 0 12px' }

// Edit setup, beside the heading, is a ghost button: the quiet look, for a link that takes the
// customer on. It keeps its size and its words on one line, so the picker's list is what narrows.
const EDIT_LINK: CSSProperties = { ...buttonLinkStyle('ghost'), flex: '0 0 auto', whiteSpace: 'nowrap' }

// The title row: the heading, and at the far end of the row the setup picker (while the account has
// several setups), Edit setup and the Notes switch, side by side in one group that never wraps: where
// there is no room for it beside the heading it drops under the heading as one line, and the name in
// the picker's list is what gives way (SetupPicker). The gap under the row is the heading's own, as it
// was before the link was there.
const HEADING_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  margin: '0 0 8px',
}
const HEADING_ACTIONS: CSSProperties = {
  display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: 12, minWidth: 0,
}

// The two diagrams of Flow and syslog, as step 6 lays them out: a grid of columns counted by what fits
// (auto-fit), each at least 442 px, so they stand side by side where there is room and one under the
// other where there isn't, which is the case with the notes beside the page at 1280 and 1366 px. A
// kind that is off leaves the other the whole row. The `min` keeps a column narrower than 442 px from
// overflowing.
const DIAGRAMS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 442px), 1fr))',
  gap: '24px 16px',
}

// The discovery section's row: the line that says when discovery last ran, and Run discovery now after
// it. They share a text baseline, so the button's words stand on the line's. The row wraps, which puts
// the button under the line where there is no room beside it.
const DISCOVERY_ROW: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '8px 16px', margin: '8px 0 0',
}

// The line in the grey of a hint, and under it, while a run is in progress, the bar.
const LINE: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }
const BAR_TRACK: CSSProperties = {
  width: 240, maxWidth: '100%', height: 8, marginTop: 8, overflow: 'hidden',
  background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 999,
}
const BAR_FILL: CSSProperties = { height: '100%', background: 'var(--blue)', transition: 'width 0.4s' }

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
// the one that replaces it (RecoveryPanel), the devices whose credential stopped working
// (CredentialAlerts), the secrets that machines can't read (SecretAlerts), the machines that must run
// the install command again for the secret manager's access settings (RerunCommands, the list step 1
// shows too, a row for each group with its command to copy), the problems, the capacity alerts, the
// upgrade banner, the machine that can't get an image (ImagePullAlert) and the scheduled-discovery
// alert. A kind with nothing to say adds no row, so a fleet with nothing to warn about shows no alerts
// at all. The upgrade banner hands the focus to `focusGoesTo` when it goes with the focus on it, and
// the image alert does when "Try again" takes the focus off the page with it.
//
// The credential alerts have a note, pinned to the first of them, and the problems have the access
// lists' note, pinned to the first problem of devices that don't accept the failover machine. The
// capacity alerts, the setup's and the clusters' together, and the upgrade banner each have a note,
// pinned to them while they show, so a fleet with neither has no pin for them; the clusters' own rows
// carry the clusters' note inside the capacity note's box (CapacityAlerts). The upgrade banner is
// mounted anew when its note comes or goes, with the offer. That loses nothing: the count of machines
// that can be upgraded, which it keeps to move the focus when a press takes one away, starts from the
// count it finds, and a focus on its text when it goes is moved by the row's cleanup (BannerRow).
function Alerts({ focusGoesTo }: { focusGoesTo: RefObject<HTMLElement> }) {
  const state = useNetworkAgent()
  const banner = <UpgradeBanner focusGoesTo={focusGoesTo} />
  return (
    <div>
      <RecoveryPanel />
      <CredentialAlerts />
      <SecretAlerts />
      <RerunCommands />
      <ProblemList />
      {roleCapacityAlerts(state).length + clusterCapacityAlerts(state).length > 0 && (
        <Noted note={LIVE_NOTES.overviewCapacity}>
          <CapacityAlerts />
        </Noted>
      )}
      {upgradeBanner(state) === null
        ? banner
        : <Noted note={LIVE_NOTES.overviewUpgrade}>{banner}</Noted>}
      <ImagePullAlert focusGoesTo={focusGoesTo} />
      <ScheduledAlert />
    </div>
  )
}

// The devices line, with the note about where online or offline comes from round it and the devices
// line's own inside that, and under it the Traps line (TrapsLine, which has its own note while it
// shows). The two notes are on one line and so at one corner: their pins are in one column there.
function StatusLines() {
  return (
    <div style={STATUS_LINES}>
      <Noted note={LIVE_NOTES.liveDeviceStatus}>
        <Noted note={LIVE_NOTES.liveDevicesLine} stacked>
          <DevicesLine />
        </Noted>
      </Noted>
      <TrapsLine />
    </div>
  )
}

// The table of machines, with the failover note pinned to it. With no machine the table is one line
// saying so, and the note has no table to pin to. A table with a line that names the clusters a machine
// works for, under the machine's name, has the clusters' note pinned to it too, inside the failover
// note's box and in a column with its pin, unless a cluster has a capacity alert, which carries that note
// (CapacityAlerts): a note is pinned once. A pin can't stand in a cell, so the table is where the lines are.
// The table is mounted anew when that note moves to it or from it, which loses nothing but how far it
// has scrolled.
function Machines() {
  const state = useNetworkAgent()
  const table = <FleetMachinesTable />
  const rows = fleetMachineRows(state)
  if (rows.length === 0) return table
  const clusterLines =
    rows.some(({ clusters }) => clusters.length > 0) && clusterCapacityAlerts(state).length === 0
  return (
    <Noted note={LIVE_NOTES.overviewFailover}>
      {clusterLines ? <Noted note={LIVE_NOTES.liveClusters} stacked>{table}</Noted> : table}
    </Noted>
  )
}

// Whether the setup, or with an id a cluster, has a diagram of flow or of syslog to draw: it has machines
// planned for the kind, which is what a kind that is on has (routing, routing.ts).
const hasDiagram = (s: NetworkAgentState, clusterId: string | null): boolean =>
  (['flow', 'syslog'] as const).some((kind) => routing(s, kind, clusterId) !== null)

// The diagrams of flow and of syslog, as step 6 draws them, with each machine at its own address, its
// share as it is now, and the addresses listed with Copy: the setup's two, then those of each cluster
// that keeps flow or syslog on machines of its own, at its own addresses (ClusterDiagrams). The section is
// left out when neither the setup nor a cluster has either kind, as step 6's row of diagrams is, because
// it would have nothing to show under its heading. A cluster that keeps all of a kind leaves the setup no
// machine for it, so the setup's own diagram is left out then and the cluster's stands alone.
function FlowAndSyslog() {
  const state = useNetworkAgent()
  const setupHas = hasDiagram(state, null)
  if (!setupHas && !clustersInForce(state).some(({ id }) => hasDiagram(state, id))) return null
  return (
    <Section title="Flow and syslog">
      {setupHas && (
        <div style={DIAGRAMS}>
          <RoutingDiagram kind="flow" />
          <RoutingDiagram kind="syslog" />
        </div>
      )}
      <ClusterDiagrams />
    </Section>
  )
}

// The devices the picked setup monitors that another agent monitors too, as a line that says how many
// with the list behind a button (SharedDevices). The section is on the page only while the setup has
// such a device, and its note is pinned to its heading, as the machines' is.
function SharedDevicesSection() {
  const rows = sharedDeviceRows(useNetworkAgent(), useAlsoMonitoredBy())
  if (rows.length === 0) return null
  return (
    <Section title="Devices more than one agent monitors" note={LIVE_NOTES.overviewShared}>
      <SharedDevices rows={rows} />
    </Section>
  )
}

// When discovery last ran, what it found and when the next one is (the logic's line), with Run discovery
// now after it. While a run the customer started is in progress the line is its progress, "Discovering…
// 40%", with a bar under it, and the button is off: one discovery runs at a time. The button is marked
// aria-disabled and not disabled, so that the focus the press gave it stays on it through the run (a
// disabled button gives the focus up), and a press while it is off changes nothing, because the
// reducer hands the same state back. The discovery note is pinned to the line, `inline`: its pin stands
// after the line, since a pin on the corner of a block with no padding covers the line's last characters.
function DiscoveryRow() {
  const state = useNetworkAgent()
  const fraction = discoveryRunFraction(state)
  const percent = fraction === null ? null : Math.round(fraction * 100)
  const off = !canRunDiscoveryNow(state)
  return (
    <div style={DISCOVERY_ROW}>
      <Noted note={LIVE_NOTES.overviewDiscovery} inline>
        <div>
          <p style={LINE}>{discoveryLine(state)}</p>
          {percent !== null && (
            <div
              role="progressbar"
              aria-label="Discovery run progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              style={BAR_TRACK}
            >
              <div style={{ ...BAR_FILL, width: `${percent}%` }} />
            </div>
          )}
        </div>
      </Noted>
      <Button
        variant="ghost"
        aria-disabled={off ? true : undefined}
        onClick={() => updateState(runDiscoveryNow)}
      >
        Run discovery now
      </Button>
    </div>
  )
}

// The Network Agent's day-to-day page, once monitoring has started. Top to bottom, in a notes layout
// that holds the whole page, the title row too: the heading, with the setup picker (there while the
// account has several setups, and the page shows the picked one), Edit setup (the link to the setup
// summary, which the Integrations row's Edit opens too) and the Notes switch beside it, and under it
// a line saying what the agent is monitoring (the Integrations page's line for it, left out while
// there is nothing to say), the devices line (how many devices are online and offline) and, right
// under it while traps are in force, the Traps line, the alerts, then the sections: the machines, in
// one table by role; flow and syslog, the two diagrams from step 6; the devices more than one agent
// monitors (while the setup has any: a line that says how many, and the list behind a button); the
// discovery (it runs every 24 hours on its own, so there is no schedule to choose: the line that says
// when it last ran, and Run discovery now) and, last, the saved setup.
//
// The notes are numbered down the page, each while its element shows: the picker's note first, while it
// shows, then the devices line's two (where online or offline comes from, round the line, and the
// devices line's own, inside it, with its pin in a column with the first's), the Traps line's, the credential
// alerts' on the first of them, the access lists' on the problem of devices that refuse the failover
// machine, the capacity and upgrade notes on their alerts (with the clusters' note on the clusters'
// capacity alerts, after the capacity note), the machines' heading, the failover note on their table
// (with the clusters' note on the same table, after it, when no cluster has a capacity alert), the
// shared devices' note on their heading and the discovery note on its line. The heading of the machines
// takes the focus when the upgrade banner goes with the focus on it, which is when the roll that the
// banner followed ends.
export function FleetOverview() {
  const summary = agentIntegration(useNetworkAgent())?.summary ?? ''
  const machinesHeading = useRef<HTMLHeadingElement>(null)
  return (
    <NotesLayout>
      <div style={HEADING_ROW}>
        <h1 style={{ margin: 0 }}>Network Agent</h1>
        <div style={HEADING_ACTIONS}>
          <SetupPicker />
          <Link to={SETUP_SUMMARY_PATH} style={EDIT_LINK}>Edit setup</Link>
          <NotesSwitch />
        </div>
      </div>
      {summary !== '' && <p style={SUMMARY}>{summary}</p>}
      <StatusLines />
      <Alerts focusGoesTo={machinesHeading} />
      <Section title="Machines" headingRef={machinesHeading} note={LIVE_NOTES.overviewMachines}>
        <Machines />
      </Section>
      <FlowAndSyslog />
      <SharedDevicesSection />
      <Section title="Discovery">
        <DiscoveryRow />
      </Section>
      <Section title="Saved setup">
        <SavedSetup />
      </Section>
    </NotesLayout>
  )
}
