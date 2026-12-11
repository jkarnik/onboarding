import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { useNetworkAgent } from '../data/networkAgentStore'
import { clusterPlans, keepsKind } from '../logic/clusterPlan'
import type { ClusterPlan } from '../logic/clusterPlan'
import { possessive } from '../logic/clusters'
import { COLLECTOR_LIMIT } from '../logic/load'
import type { DataKind } from '../logic/sizing'
import { InstallCommand } from '../setup/InstallCommand'
import type { NetworkAgentState } from '../types'

// Step 6's "Machines for clusters", under the command for devices in no cluster: a row for each cluster
// in force, with the machines it needs and the command that sets one of them up for it, which is the
// setup's command with the cluster's id in NR_CLUSTERS (InstallCommand, so the data region, the
// company's registry and the token are its own). The component works nothing out on its own: the
// machines are the cluster's plan (clusterPlans) and which kinds it keeps is keepsKind. It draws
// nothing when no cluster is in force.
// With `note` (step 6 gives it) the whole block has the note. With `headingNote` the heading has this one
// too, but only while no cluster keeps flow or syslog on machines of its own: with one that does, that
// cluster's diagrams carry it (ClusterDiagrams), and the engineering note on the clusters' machines is
// pinned once. The heading's pin follows its words (`inline`), since the block's pin is at the block's
// top right corner and the heading's, as a block, would be on the very same spot.

const HEADING = 'Machines for clusters'

// The kinds a cluster may keep on its own machines, in the order its machines take them after SNMP
// polling: flow, then syslog.
const KINDS: readonly DataKind[] = ['flow', 'syslog']

const SUBHEADING: CSSProperties = { margin: '24px 0 8px', fontSize: 15 }

const ROWS: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

const ROW: CSSProperties = { margin: '0 0 20px' }

// The cluster's name and its machines on one line, with room before its command.
const HEAD: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 12, margin: '0 0 8px' }

const NAME: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600 }

const QUIET: CSSProperties = { color: 'var(--muted)', fontSize: 13 }

// The line under a command, with room after the Copy button above it. It stops at a line length that
// reads well.
const LINE: CSSProperties = { margin: '8px 0 0', maxWidth: 720, fontSize: 14 }

// How many machines, in words: "1 machine", "4 machines".
const machinesText = (count: number): string => `${count} ${count === 1 ? 'machine' : 'machines'}`

// Whether a cluster is small enough to share a machine with another small one: its load is at most
// half of what one machine takes, and it keeps neither flow nor syslog on machines of its own (those
// machines are its alone). The Demo's "Connect a cluster's machine" offers the small clusters together by
// the same measure.
export function canShare(s: NetworkAgentState, plan: ClusterPlan): boolean {
  return plan.load <= COLLECTOR_LIMIT / 2 && KINDS.every((kind) => !keepsKind(s, plan.cluster, kind))
}

// The id of the small cluster a small one is told to name beside its own: the next small cluster in
// order, the first for the last, and none when there is no other.
function sharesWith(s: NetworkAgentState, plans: readonly ClusterPlan[], plan: ClusterPlan): string | null {
  const small = plans.filter((other) => canShare(s, other))
  const at = small.findIndex((other) => other.cluster.id === plan.cluster.id)
  if (at < 0 || small.length < 2) return null
  return small[(at + 1) % small.length].cluster.id
}

// What a row says under its command, if anything. A small cluster is told it can share a machine and
// how to name the two together, and a cluster that keeps flow or syslog is told its machines take
// their roles as they connect, in the order SNMP polling, flow, syslog, naming only what it keeps. A
// cluster that takes most of a machine has no line. Whether a cluster is small is known only once
// discovery is done (`planned`), so before that there is no line about sharing.
function lineFor(
  s: NetworkAgentState, plans: readonly ClusterPlan[], plan: ClusterPlan, planned: boolean,
): string | null {
  const { id, name } = plan.cluster
  const partner = planned ? sharesWith(s, plans, plan) : null
  if (partner !== null) {
    return 'Small enough to share a machine with another small cluster: name them together in one ' +
      `command, like -e NR_CLUSTERS=${id},${partner}.`
  }
  const kept = KINDS.filter((kind) => keepsKind(s, plan.cluster, kind))
  if (kept.length === 0) return null
  return `Run it on each of ${possessive(name)} machines. Each takes its role as it connects: ` +
    `${['SNMP polling', ...kept].join(', then ')}.`
}

// One cluster: its name, the machines it needs and its command with Copy, then its line. Before
// discovery is done the plan is not known (the devices are not all found), so a row has its command
// and nothing worked out from the load: no count, and no line about sharing.
function ClusterRow({ plans, plan, planned }: {
  plans: readonly ClusterPlan[]; plan: ClusterPlan; planned: boolean
}) {
  const state = useNetworkAgent()
  const { cluster } = plan
  const line = lineFor(state, plans, plan, planned)
  return (
    <li style={ROW}>
      <div style={HEAD}>
        <h4 style={NAME}>{cluster.name}</h4>
        {planned && (
          <span style={QUIET}>{machinesText(plan.machines + plan.flowMachines + plan.syslogMachines)}</span>
        )}
      </div>
      <InstallCommand clusters={[cluster.id]} />
      {line !== null && <p style={LINE}>{line}</p>}
    </li>
  )
}

// The block of rows, one for each cluster in force and in the order of step 2's list, under a heading of
// its own.
export function ClusterCommands({ note, headingNote }: { note?: Note; headingNote?: Note }) {
  const state = useNetworkAgent()
  const headingId = useId()
  const plans = clusterPlans(state)
  if (plans.length === 0) return null
  const planned = state.discovery.status === 'done'
  const keeping = plans.some(({ cluster }) => KINDS.some((kind) => keepsKind(state, cluster, kind)))
  const heading = <h3 id={headingId} style={SUBHEADING}>{HEADING}</h3>
  const block = (
    <section aria-labelledby={headingId}>
      {headingNote && !keeping ? <Noted note={headingNote} inline>{heading}</Noted> : heading}
      <ul style={ROWS}>
        {plans.map((plan) => <ClusterRow key={plan.cluster.id} plans={plans} plan={plan} planned={planned} />)}
      </ul>
    </section>
  )
  return note ? <Noted note={note}>{block}</Noted> : block
}
