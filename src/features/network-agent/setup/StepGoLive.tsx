import { useId, useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { AllowList } from '../golive/AllowList'
import { ClusterCommands } from '../golive/ClusterCommands'
import { ClusterDiagrams } from '../golive/ClusterDiagrams'
import { ProvisionTable } from '../golive/ProvisionTable'
import { RoleMachineCards } from '../golive/RoleMachineCards'
import { RoutingDiagram, TrapAddress } from '../golive/RoutingDiagram'
import { clustersInForce } from '../logic/clusters'
import { canStartRoles, startRoles, startRolesLabel } from '../logic/containers'
import { routing } from '../logic/routing'
import { trapAddress } from '../logic/trapAddresses'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { NetworkAgentState } from '../types'
import { InstallCommand } from './InstallCommand'
import type { StepProps } from './SetupPage'
import { StepFooter } from './StepFooter'

const STILL_RUNNING = 'Discovery is still running.'
// The footer turns Continue off only with a reason, so even this has one: the plan is known and no
// machine that is in can take any of it yet.
const NO_MACHINE = 'Connect a machine first.'
const STARTED = 'Monitoring has started. Machines that join later start on their own.'
const DASHBOARD_LABEL = 'Go to the network dashboard'
const COMMAND_HEADING = 'Run this on each machine'
// With clusters the command is for the machines that take no cluster's work: each cluster has its own
// below it (ClusterCommands).
const COMMAND_HEADING_CLUSTERS = 'Run this on each machine for devices in no cluster'
const SAME_COMMAND = "It's the same command for all of them."

// The network dashboard is the app's home page, the Summary page of the Network section.
const DASHBOARD_PATH = '/'

// As wide as the Discover and Unrecognized steps: the table has the room it asks for and the cards
// wrap in as many columns as fit.
const PAGE: CSSProperties = { maxWidth: 1040 }

const SUBHEADING: CSSProperties = { margin: '24px 0 8px', fontSize: 15 }

// The line under the command's heading, with room before the command.
const SAME: CSSProperties = { margin: '0 0 12px' }

// The two diagrams in a row of columns counted by what fits (auto-fit): each takes at least 442 px,
// so two of them and the 16 px between them make 900, the content width from which they stand side
// by side, and under it they stand one under the other, 24 px apart. A kind that is off leaves the
// other the whole row. The `min` keeps a column narrower than 442 px from overflowing.
const DIAGRAMS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 442px), 1fr))',
  gap: '24px 16px', marginTop: 24,
}

// The link to the dashboard is the way on once monitoring has started, so it takes the look of the
// solid button that the start had before it: the primary look of Button itself.
const PRIMARY_LINK: CSSProperties = buttonLinkStyle('primary')

// Room above the line and the link that follow the machines, once there are any.
const STARTED_BOX: CSSProperties = { marginTop: 24 }

const STARTED_LINE: CSSProperties = { margin: '0 0 12px' }

// Why the start is off, as the words for the footer to give beside it, or nothing when it is on.
// While discovery is not done the plan is still being found. Once it is done the start is off only
// when nothing fits: no machine that is in can take any of the work, say because the only one is
// down, and the way out is to connect one.
function whyOff(state: NetworkAgentState): string | null {
  if (state.discovery.status !== 'done') return STILL_RUNNING
  return canStartRoles(state) ? null : NO_MACHINE
}

// What the page says under the machines once monitoring has started, in place of the start, which is
// the footer's Continue and goes. A line says that monitoring has started and that machines that join
// later start on their own, and a link leads to the dashboard. The line goes in a status region that
// is on the page from the start, because a screen reader announces what is written into a region and
// not a region that arrives already filled. Start takes itself off the page when it is used, and the
// focus with it, so when monitoring starts with the page open the focus moves to the link that takes
// its place, and a keyboard user keeps their place on the page. A page opened after the start leaves
// the focus alone.
function Started() {
  const { golive } = useNetworkAgent()
  const dashboardLink = useRef<HTMLAnchorElement>(null)
  const wasStarted = useRef(golive.started)

  // A layout effect, so the focus moves as soon as the link is on the page, before the browser can
  // drop it. It acts only on the change from not started to started, and the ref holds what it was
  // before, so the page the step opens with does not count.
  useLayoutEffect(() => {
    if (golive.started && !wasStarted.current) dashboardLink.current?.focus()
    wasStarted.current = golive.started
  }, [golive.started])

  return (
    <div style={golive.started ? STARTED_BOX : undefined}>
      <div role="status">
        {golive.started && <p style={STARTED_LINE}>{STARTED}</p>}
      </div>
      {golive.started && (
        <Link ref={dashboardLink} to={DASHBOARD_PATH} style={PRIMARY_LINK}>{DASHBOARD_LABEL}</Link>
      )}
    </div>
  )
}

// The command that joins a machine, whole and with Copy: step 1's command, shown with its token
// masked and copied with the token whole (InstallCommand), and always the same one for every machine.
// It stays once monitoring has started, for the machines still to join. It is a region named by its
// heading, which says what its Copy copies: the button says only "Copy", as step 1's does, while the
// diagrams' Copy buttons name the address they copy. When the setup has clusters the heading says this
// command is for the devices in no cluster, and the commands of the clusters come under it.
function Command() {
  const state = useNetworkAgent()
  const headingId = useId()
  const heading = clustersInForce(state).length > 0 ? COMMAND_HEADING_CLUSTERS : COMMAND_HEADING
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} style={SUBHEADING}>{heading}</h3>
      <p style={SAME}>{SAME_COMMAND}</p>
      <InstallCommand />
    </section>
  )
}

// The diagrams of flow and of syslog, in one row so that one note covers both and each keeps its
// place in the row (a note on each would make its box the grid's item). A kind that is off draws
// nothing, and with neither on there is no row at all, because the note would have no diagram to
// pin to.
function Diagrams() {
  const state = useNetworkAgent()
  if (routing(state, 'flow') === null && routing(state, 'syslog') === null) return null
  return (
    <Noted note={SETUP_NOTES.goLiveEndpoints}>
      <div style={DIAGRAMS}>
        <RoutingDiagram kind="flow" />
        <RoutingDiagram kind="syslog" />
      </div>
    </Noted>
  )
}

// The notes of the setup's trap address: the block, and the row that gives the address inside it.
const TRAP_NOTES = { block: SETUP_NOTES.goLiveTrapAddresses, row: SETUP_NOTES.goLiveTraps }

// Where the setup's devices send their SNMP traps, under its diagrams, or in their place when flow and
// syslog are both off. It is there once the machine that holds the address is connected, and not at all
// while traps are off or no device is polled over SNMP (trapAddress), and its notes with it. A cluster's
// trap address has no note of its own: the note on its rows of diagrams covers it.
function SetupTraps() {
  return <TrapAddress whose="your devices'" address={trapAddress(useNetworkAgent())} notes={TRAP_NOTES} />
}

// Step 6, the last one: what to provision, how the plan reaches New Relic, the command that joins a
// machine and the machines as they join. From the top: the table by role with how it was sized, the
// two diagrams, the trap address, a row of diagrams for each cluster that keeps flow or syslog on
// machines of its own with its own trap address under it, the command, each cluster's command when the
// setup has clusters, the addresses the devices must allow, the cards of the machines grouped by role,
// what is said once monitoring has started, and the footer. The plan is not saved. The step works
// nothing out: the logic works the plan out from the devices, how they are monitored and the machines
// that have joined, and the step lays out what the logic says. So the page follows a machine that joins
// (its card turns Connected where it stands, and its address joins the lists to allow), the start and
// the ticks that bring the containers up, and a new polling interval or profile from step 5, which
// re-size the plan.
// The footer's Continue is the start, worded by the plan: what fits now while a machine that does work
// is still to join, the whole plan once every one is in. It is off until something fits, with the
// reason beside it (see `whyOff`). Pressing it starts monitoring and the step stays, and what the plan
// still needs starts as its machines join. Nothing comes after this step, so once monitoring has
// started the footer is Back alone. The notes are pinned in page order: the table, the diagrams, the
// setup's trap address and the row of its address, the clusters' diagrams, the command, the clusters'
// commands, the lists of addresses to allow, the Ping only cards' heading and the start. A note on a
// block that comes and goes (the trap address, the clusters' diagrams and commands, the Ping only
// cards) is pinned inside that block's component, so it is never pinned to nothing.
export function StepGoLive({ onBack }: StepProps) {
  const state = useNetworkAgent()
  const started = state.golive.started

  return (
    <section style={PAGE}>
      <h2 style={{ margin: '0 0 8px' }}>Go live</h2>
      <Noted note={SETUP_NOTES.goLiveSizing}>
        <ProvisionTable />
      </Noted>
      <Diagrams />
      <SetupTraps />
      <ClusterDiagrams withTraps note={SETUP_NOTES.goLiveClusterMachines} />
      <Noted note={SETUP_NOTES.goLiveCommand}>
        <Command />
      </Noted>
      <ClusterCommands
        note={SETUP_NOTES.goLiveClusters} headingNote={SETUP_NOTES.goLiveClusterMachines}
      />
      <Noted note={SETUP_NOTES.goLiveAllowList}>
        <AllowList />
      </Noted>
      <RoleMachineCards pingNote={SETUP_NOTES.goLivePingOnly} />
      <Started />
      <StepFooter
        onBack={onBack}
        onContinue={started ? undefined : () => updateState(startRoles)}
        continueLabel={startRolesLabel(state)}
        continueNote={SETUP_NOTES.goLiveStart}
        reason={started ? null : whyOff(state)}
      />
    </section>
  )
}
