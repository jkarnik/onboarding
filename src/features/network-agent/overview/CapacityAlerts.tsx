import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { clustersInForce } from '../logic/clusters'
import { clustersNotePin } from '../logic/clustersNote'
import { listOf } from '../logic/planText'
import {
  clusterCapacityAlerts, fillOrderLine, roleCapacityAlerts, takesNextMachine,
} from '../logic/roleCapacity'
import type { RoleCapacityAlert } from '../logic/roleCapacity'
import { WORK_WORDS } from '../logic/roles'
import type { WorkRole } from '../logic/roles'
import { useNetworkAgent } from '../data/networkAgentStore'
import { LIVE_NOTES } from '../notes/liveNotes'
import { InstallCommand } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'
import { namesKept } from './namesKept'

// The Overview's capacity alerts (step 7): a role that is nearly full, each as an alert row (AlertRow)
// of its own. A row says how full the role is ("Flow is at 94% of what its 8 machines take"). For flow
// and syslog, where the customer decides which devices send to which machine, a line of its own under
// that names the machines that are near what one machine takes and tells the customer to point some of
// their devices at the machine they add. For SNMP polling, the plan gives the devices out itself, so
// the line under the text is what polling every device half as often would do. Beside the message are
// the ways out: "Add a machine", which opens the install command, and, for SNMP polling only, "Poll
// every 2 min", which goes to the Profiles page, where the polling interval is set. The machine that
// joins fills the first role that is short of a machine (SNMP polling, then ping only, then flow,
// then syslog), so the command's lead-in says the machine takes the role's work only for that role;
// with more than one role alerting, a row of its own under them says the order. The rows are in the
// order the roles are given out, and with no role near its limit there is no row, so no room is
// taken. The alerts work nothing out: every sentence comes from the logic (roleCapacityAlerts,
// clusterCapacityAlerts, takesNextMachine and fillOrderLine in roleCapacity.ts), so they follow a
// machine that joins.
//
// A cluster that keeps its own machines has alerts of its own, after the setup's: its SNMP polling, as
// a group when clusters share a machine, and the flow and syslog it keeps. A row of one is the same
// row, but its "Add a machine" gives the command of the cluster (its id in NR_CLUSTERS), as the
// machine that joins is named for it and takes its roles in its own order, so the lead-in makes no claim
// about which one. Clusters that share a machine are told to set up another for one of them, so each
// has its command, under its name, to pick from. The line about the order the setup's roles fill in
// is about the setup's roles and doesn't count the clusters' rows. The clusters' note is pinned to the
// clusters' rows together while there are any, inside the capacity note's box that holds every row; with
// none of the setup's rows above them they start that box, so its pin joins the capacity note's, in a
// column at the corner (`stacked`), and not on it.

// The words of the two ways out. The button that adds a machine says its role to a screen reader, as
// more than one role can be alerting and the buttons would otherwise all have the same name.
const ADD_LABEL = 'Add a machine'
const ROLE_FOR: Record<WorkRole, string> = {
  snmp: 'SNMP polling', ping: 'ping only', flow: 'flow', syslog: 'syslog',
}

// What the button says to a screen reader: the role, and for a cluster's alert its name too, since the
// setup's flow and a cluster's flow can both alert ("Add a machine for Data center flow").
const addFor = (role: WorkRole, clusterNames: readonly string[]): string =>
  `${ADD_LABEL} for ${clusterNames.length > 0 ? `${listOf(clusterNames)} ` : ''}${ROLE_FOR[role]}`

const POLL_LABEL = 'Poll every 2 min'

// The Profiles page, where the customer sets how often devices are polled.
const PROFILES_PATH = '/network-agent/profiles'

// The lead-in over the command: the machine that joins takes on part of the role's work when this role
// is the one it fills (`takesNext`), all of it when the role has no machine at all (`first`), and the
// lead-in says no more than to run the command when another role comes first.
const RUN_IT = 'Run this command on the new machine.'
const leadInOf = (role: WorkRole, takesNext: boolean, first: boolean): string => {
  if (!takesNext) return RUN_IT
  const share = first ? 'the' : 'part of the'
  return `Run this command on the new machine: it joins and takes on ${share} ${WORK_WORDS[role]}.`
}

// How full the role is: the alert's first line, with no gap under it. The lines under it, the machines
// that are near full and the effect of polling less often, have a little room above them; the effect
// is in the grey of a hint, and the machines are in the text's own colour, as they are what to act on.
const TEXT: CSSProperties = { margin: 0 }
const NEAR: CSSProperties = { margin: '4px 0 0' }
const EFFECT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The command, under the whole row of the alert (AlertRow's `below`, which has the row's gap above it,
// so it has no margin), when "Add a machine" has opened it: the lead-in, then the
// command with its token masked and a Copy button (InstallCommand), which puts the whole command on the
// clipboard. The token is the one that works now: the first install's until a replacement has been
// asked for, and the replacement's from then on. The command carries the setup's proxy and registry,
// as step 1's does; with the company's registry and no address, InstallCommand puts its words in the
// box and there is nothing to copy.
const COMMAND: CSSProperties = { margin: 0 }
const LEAD: CSSProperties = { margin: '0 0 10px' }

// The name of a cluster over its own command, when the alert is of clusters that share a machine and
// has one command for each: in the text's own colour and bold, with a little room under it, and the
// commands after the first have room above them.
const CLUSTER_NAME: CSSProperties = { margin: '0 0 6px', fontWeight: 600 }
const NEXT_CLUSTER: CSSProperties = { marginTop: 16 }

// The Profiles link is a ghost button, the look of the one beside it: the two ways out are equal
// choices, and neither is the one to press.
const POLL_LINK: CSSProperties = buttonLinkStyle('ghost')

// The line about the order the roles fill in, in the row under the alerts: a hint, in the grey of the
// other secondary lines.
const ORDER: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// What polling less often would do, as a sentence. The logic words it either as what the polling would
// need ("would need 6 machines") or, when polling less would save nothing, as a whole sentence of its
// own ("Polling every 2 min would still need 2 machines"), so the first gets the interval put in front.
const POLLING = 'Polling every 2 min'
const effectOf = (pollLessText: string): string =>
  pollLessText.startsWith(POLLING) ? pollLessText : `${POLLING} ${pollLessText}`

// The command under a cluster's alert: its own (its id in NR_CLUSTERS) when the alert is of one cluster,
// and for clusters that share a machine one for each, under its name, since the way out is a machine
// for one of them and a command naming both would share again.
function CommandsOfClusters({ clusters }: { clusters: ReadonlyArray<{ id: string; name: string }> }) {
  if (clusters.length === 1) {
    return (
      <>
        <p style={LEAD}>{RUN_IT}</p>
        <InstallCommand clusters={[clusters[0].id]} />
      </>
    )
  }
  return (
    <>
      <p style={LEAD}>Run one of these commands on the new machine.</p>
      {clusters.map(({ id, name }, i) => (
        <div key={id} style={i === 0 ? undefined : NEXT_CLUSTER}>
          <p style={CLUSTER_NAME}>{name}</p>
          <InstallCommand clusters={[id]} />
        </div>
      ))}
    </>
  )
}

// One alert: its lines, the ways out beside them, and under them the command once "Add a machine" has
// opened it. Whether the command is open is the row's own, and goes with the row when the machine
// joins and the alert with it. `clusters` are the clusters of a cluster's alert, with their names.
function CapacityAlertRow({ alert, takesNext, machines, clusters }: {
  alert: RoleCapacityAlert; takesNext: boolean; machines: string[]
  clusters: ReadonlyArray<{ id: string; name: string }>
}) {
  const [open, setOpen] = useState(false)
  const options = (
    <>
      <Button
        variant="ghost" aria-label={addFor(alert.role, clusters.map(({ name }) => name))}
        aria-expanded={open} onClick={() => setOpen(!open)}
      >
        {ADD_LABEL}
      </Button>
      {alert.actions.includes('poll-less') && (
        <Link to={PROFILES_PATH} style={POLL_LINK}>{POLL_LABEL}</Link>
      )}
    </>
  )
  // The command goes under the whole row (AlertRow's `below`), not in the message's column: that
  // column shares its line with the button and, with the notes open at 1280 px, a command in it is
  // cut off.
  const command = !open ? undefined : (
    <div style={COMMAND}>
      {clusters.length > 0
        ? <CommandsOfClusters clusters={clusters} />
        : (
          <>
            <p style={LEAD}>{leadInOf(alert.role, takesNext, machines.length === 0)}</p>
            <InstallCommand />
          </>
        )}
    </div>
  )
  return (
    <AlertRow action={options} below={command}>
      <p style={TEXT}>{alert.text}</p>
      {alert.nearText !== undefined && <p style={NEAR}>{namesKept(alert.nearText, machines)}</p>}
      {alert.pollLessText !== undefined && <p style={EFFECT}>{effectOf(alert.pollLessText)}</p>}
    </AlertRow>
  )
}

// The rows of the alerts, one after the other, to stand among the other alerts: first those of the
// roles of the setup that are nearly full, then those of the clusters, and after them, when more than
// one of the setup's roles alerts, the row that says the order those roles fill in. A fragment, not a
// box of its own, so that its rows keep the same gap between them as the others do. A cluster's alert
// can have a role the setup's has too, so a row is keyed by its role and its clusters together.
export function CapacityAlerts() {
  const state = useNetworkAgent()
  const order = fillOrderLine(state)
  const inForce = clustersInForce(state)
  const row = (alert: RoleCapacityAlert) => (
    <CapacityAlertRow
      key={`${alert.role} ${(alert.clusters ?? []).join(',')}`} alert={alert}
      takesNext={takesNextMachine(state, alert.role)} machines={state.fleet.roles[alert.role]}
      clusters={(alert.clusters ?? []).flatMap((id) => inForce.filter((c) => c.id === id))}
    />
  )
  const ofSetup = roleCapacityAlerts(state), ofClusters = clusterCapacityAlerts(state)
  // The clusters' note is pinned here while the logic says so (clustersNotePin), which is while a cluster
  // has an alert: the Machines table and the problems keep it off the page otherwise.
  const noted = clustersNotePin(state)?.at === 'capacity'
  return (
    <>
      {ofSetup.map(row)}
      {ofClusters.length > 0 && (noted ? (
        <Noted note={LIVE_NOTES.liveClusters} stacked={ofSetup.length === 0}>
          {ofClusters.map(row)}
        </Noted>
      ) : ofClusters.map(row))}
      {order !== null && (
        <AlertRow>
          <p style={ORDER}>{order}</p>
        </AlertRow>
      )}
    </>
  )
}
