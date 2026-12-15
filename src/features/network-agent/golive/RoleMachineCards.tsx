import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { clustersInForce, possessive } from '../logic/clusters'
import { containerStatus, machineShare } from '../logic/containers'
import type { ContainerStatus, MachineShare } from '../logic/containers'
import { machineGroups } from '../logic/machineGroups'
import { machineSizeText } from '../logic/planText'
import { placesOf } from '../logic/places'
import { clusterRoleFill, clusterStandIns, roleFill } from '../logic/roles'
import type { RoleFill } from '../logic/roles'
import { MACHINE_SIZE, ROLE_LABELS, totalNeeded } from '../logic/sizing'
import { countOf, formatCount } from '../logic/targets'
import { clusterTrapAddress, trapAddress } from '../logic/trapAddresses'
import { MUTED } from '../overview/tableStyles'
import type { MachineRole, NetworkAgentState } from '../types'

// Step 6's machine cards, grouped as the provision table is: for each row of it, a group with a card
// for each machine the plan needs there. With no cluster that is each role the plan asks for. With
// clusters, SNMP polling has a group for each cluster (or clusters that share machines) and one for the
// devices in no cluster, and flow and syslog a group for each cluster that keeps them, ahead of the
// setup's own. A machine that has joined shows its name, that it is connected, the share of the work
// its container takes, the clusters it is named for and, for a flow or syslog machine, the address it
// receives at and, for an SNMP polling machine that holds one, the trap address of the setup or of a
// cluster (trapAddresses.ts). Once monitoring has started it also says how far its container has got.
// A machine the plan still needs is a dashed card named by its role (and its cluster), and when the
// machine joins it becomes that machine's card where it stands. A failed machine of a cluster, while the
// failover machine stands in at its place, holds no role, and has an Offline card in its cluster's group
// after the card of the machine standing in, as a failed machine of the setup has in failover. The
// cards keep nothing of their own and
// work nothing out: the groups, the shares, the statuses and the addresses come from the saved demo
// through the logic (machineGroups.ts, containers.ts, roles.ts, sizing.ts and trapAddresses.ts), so the
// cards follow every machine that joins.

// What stands in place of the groups until discovery is done. The devices are not all found before
// then, so the machines the plan needs are not known, and the logic gives no rows (provisionRows),
// as the table over the cards says too.
const WAITING = 'Machines appear here after discovery.'

// What a machine still to join needs. Every machine is the same small host (MACHINE_SIZE), whatever
// role it takes.
const NEEDS = `needs ${machineSizeText(MACHINE_SIZE)}`

// The most dashed cards a group draws. A plan can be far bigger than any real fleet: a volume typed
// with a few zeros too many needs tens of thousands of flow machines, and a card for each would
// freeze the page. A group draws this many machines still to join, twice the biggest group of the
// sample (12), and says how many more there are. Machines that have joined are always drawn.
const MOST_WAITING = 24

// What the failover machine's card says in place of a share: it takes none of the work, and stands
// in for any machine that is lost.
const STANDS_IN = 'stands in for any machine'

// What a card says of its container once monitoring has started. Before the start a container is
// only ready and says nothing. The failover machine's never starts, and an offline machine runs
// nothing while it is down, so neither of them says anything either.
const CONTAINER_TEXT: Partial<Record<ContainerStatus, string>> = {
  starting: 'Starting…',
  running: 'Running · first data received',
}

// A heading comes with margins of its own in the browser, and these set theirs. A group's heading
// is a step smaller than the "Machines" heading over it.
const HEADING: CSSProperties = { margin: '24px 0 8px', fontSize: 15 }
const GROUP_HEADING: CSSProperties = { margin: '0 0 8px', fontSize: 13, fontWeight: 600 }

const GROUP: CSSProperties = { marginTop: 12 }

// The cards of a group sit in a grid that wraps: as many columns as fit at 200 px each, sharing the
// width of the row, so 23 cards take a few rows and not one long column. The columns are counted by
// what fits (auto-fill) and not by how many cards there are, so a group of one machine, like
// failover, is a card wide and does not stretch across the page.
const CARDS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8,
  listStyle: 'none', margin: 0, padding: 0,
}

// A card is compact, as there are 23 of them: little padding, 13 px text and a column of short
// lines. A line that is too long for it, say a machine's name, wraps in the card and never makes it
// wider (minWidth). The border is set in its three parts, so a dashed card changes only the style.
const CARD: CSSProperties = {
  minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 10px', fontSize: 13,
  background: 'var(--panel)', borderRadius: 'var(--radius)', overflowWrap: 'anywhere',
  borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--border)',
}

// A machine still to join is not there yet: a dashed border, no fill and quiet words.
const NEEDED: CSSProperties = {
  background: 'transparent', borderStyle: 'dashed', color: 'var(--muted)',
}

const NAME: CSSProperties = { fontWeight: 600 }

const QUIET: CSSProperties = { color: 'var(--muted)' }

// The line under a group that draws fewer cards than it needs machines.
const MORE: CSSProperties = { ...MUTED, margin: '8px 0 0' }

// The line under a cluster's flow or syslog heading, with room before its cards.
const POINT: CSSProperties = { ...MUTED, margin: '0 0 8px' }

// One card of a group: the machine that holds the slot, or null while none has joined it, whether
// that machine is connected, the address it holds, if it holds one, the trap addresses it also holds,
// one line each, the clusters it is named for ("West and North"), if any, and, on a card of failover,
// the machine of a cluster it stands in for (clusterStandIns, roles.ts), if it does. The card of a
// machine of a cluster that failed, while the failover machine stands in for it, has `stoodInBy`, the
// name of that failover machine: the failed machine holds no role, so the group gives it a card of its
// own next to the one standing in.
interface Slot {
  name: string | null
  connected: boolean
  address: string | null
  traps: string[]
  named: string | null
  standsInFor: string | null
  stoodInBy: string | null
}

// One group of cards: a row of the provision table by its label, which is also the group's key. The
// role says what its machines do. `card` is what a card still to join is named, "SNMP polling
// machine" or, for a cluster's group, "SNMP polling machine for West". `cluster` is the name of the
// cluster the group is for, or the clusters' joined, and null for the setup's own. Then how many
// machines the plan needs of it and how many of those are connected, its cards in slot order, and how
// many machines still to join have no card (MOST_WAITING).
interface Group {
  role: MachineRole
  label: string
  card: string
  cluster: string | null
  need: number
  connected: number
  slots: Slot[]
  more: number
}

// The ids of the clusters in force and their names, for the groups and the machines named for them.
const clusterNamesOf = (state: NetworkAgentState): Map<string, string> =>
  new Map(clustersInForce(state).map(({ id, name }) => [id, name]))

// Names as a list in a sentence: "West", "West and North", "West, North and East".
function listOf(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// The names of the clusters in force that a machine is named for, in the order of its command. An id
// that is no cluster in force has no name to give.
const namedFor = (clusterNames: ReadonlyMap<string, string>, ids: readonly string[]): string[] =>
  ids.flatMap((id) => clusterNames.get(id) ?? [])

// How full one owner's role is: the setup's own (null) or one cluster's. A cluster has groups of SNMP
// polling, flow and syslog and no other, so any other role of a cluster has nothing to fill.
function fillOf(
  state: NetworkAgentState, setup: Record<MachineRole, RoleFill>, role: MachineRole, owner: string | null,
): RoleFill {
  if (owner === null) return setup[role]
  const fill = clusterRoleFill(state, owner)
  return role === 'snmp' || role === 'flow' || role === 'syslog'
    ? fill[role]
    : { need: 0, held: 0, connected: 0, missing: 0 }
}

// The machines a group holds, in the order of its places, and how many it needs. A work role's places
// are those that work for the group's clusters (placesOf), or for the setup's own with none, the first
// as many as each needs (roleFill and clusterRoleFill), so a machine named for several of the clusters
// is one card, and a machine past what the plan needs, which settling gives up on the next tick, has
// none. The group needs what it holds and what is missing, which for clusters that share a machine is
// fewer than their needs added up. Failover is the role that can hold more than it needs for good,
// because the machines nothing else needs wait there, so it holds every machine in its list.
function heldBy(
  state: NetworkAgentState, setup: Record<MachineRole, RoleFill>, role: MachineRole,
  clusters: readonly string[], listed: readonly string[],
): { names: string[]; need: number; missing: number } {
  const owners = clusters.length === 0 ? [null] : clusters
  const places = new Set<number>()
  let missing = 0
  for (const owner of owners) {
    const fill = fillOf(state, setup, role, owner)
    placesOf(state, role, owner).slice(0, fill.need).forEach((place) => places.add(place))
    missing += fill.missing
  }
  if (role === 'failover') return { names: [...listed], need: setup.failover.need, missing }
  const names = [...places].sort((a, b) => a - b).map((place) => state.fleet.roles[role][place])
  return { names, need: names.length + missing, missing }
}

// The lines saying which machines also hold a trap address, by machine name: "Also holds the trap
// address" for the setup's and "Also holds Data center's trap address" for a cluster's, the setup's
// first, then the clusters' in step 2's order. A machine that holds none has no entry, and neither has
// any machine while traps are not in force.
function trapLinesOf(state: NetworkAgentState): Map<string, string[]> {
  const lines = new Map<string, string[]>()
  const add = (holder: string | null | undefined, text: string) => {
    if (holder != null) lines.set(holder, [...(lines.get(holder) ?? []), text])
  }
  add(trapAddress(state)?.holder, 'Also holds the trap address')
  for (const { id, name } of clustersInForce(state)) {
    add(clusterTrapAddress(state, id)?.holder, `Also holds ${possessive(name)} trap address`)
  }
  return lines
}

// The groups: one for each row of the provision table (machineGroups), in its order. A work role has
// a card for each machine the plan needs there, the machines that hold its places first and a dashed
// card for each still to join. A group with no card at all, say SNMP polling with nothing to
// monitor, is left out. A machine that holds a role is "waiting" (containerStatus) only when it is
// offline, so any other is connected. A flow or syslog machine holds the address of its slot, which
// the group lists by holder.
function groupsOf(state: NetworkAgentState): Group[] {
  const setup = roleFill(state)
  const clusterNames = clusterNamesOf(state)
  const trapLines = trapLinesOf(state)
  const named = new Map(state.machines.map(({ name, clusters }) =>
    [name, namedFor(clusterNames, clusters)] as const))
  const standIns = clusterStandIns(state)
  const standing = new Map(standIns.map(({ by, failed }) => [by, failed] as const))
  return machineGroups(state).flatMap(({ role, label, clusters, names: listed, addresses }): Group[] => {
    const { names, need, missing } = heldBy(state, setup, role, clusters, listed)
    const holds = new Map(addresses.flatMap(({ holder, address }) =>
      holder === null ? [] : [[holder, address] as const]))
    const drawn = Math.min(missing, MOST_WAITING)
    const slotAt = (slot: number): Slot => {
      const name = names[slot] ?? null
      const connected = name !== null && containerStatus(state, name) !== 'waiting'
      const clusterNamed = name === null ? [] : named.get(name) ?? []
      return {
        name,
        connected,
        address: name === null ? null : holds.get(name) ?? null,
        traps: name === null ? [] : trapLines.get(name) ?? [],
        named: clusterNamed.length === 0 ? null : listOf(clusterNamed),
        standsInFor: role === 'failover' && name !== null ? standing.get(name) ?? null : null,
        stoodInBy: null,
      }
    }
    // The machine that failed where a failover machine stands in at a place of this group, as its own
    // card after the one that stands in. It is not connected, takes no part of the count, and holds
    // no address or container, which went with the place. It keeps a trap address the machine standing
    // in can't take, because the cluster is in another network (clusterHolder), so its trap line stays.
    const failedCard = (by: string | null): Slot[] => standIns.flatMap((takeover) => {
      if (takeover.role !== role || takeover.by !== by || role === 'failover') return []
      const clusterNamed = named.get(takeover.failed) ?? []
      return [{
        name: takeover.failed,
        connected: false,
        address: null,
        traps: trapLines.get(takeover.failed) ?? [],
        named: clusterNamed.length === 0 ? null : listOf(clusterNamed),
        standsInFor: null,
        stoodInBy: by,
      }]
    })
    const slots = Array.from({ length: names.length + drawn }, (_, slot) => slotAt(slot))
      .flatMap((slot) => [slot, ...failedCard(slot.name)])
    if (slots.length === 0) return []
    const cluster = clusters.length === 0
      ? null : clusters.map((id) => clusterNames.get(id) ?? id).join(' + ')
    return [{
      role,
      label,
      card: `${ROLE_LABELS[role]} machine${cluster === null ? '' : ` for ${cluster}`}`,
      cluster,
      need,
      connected: slots.filter((slot) => slot.connected).length,
      slots,
      more: missing - drawn,
    }]
  })
}

// How a group counts its connected machines: "1 of 12", up to what the plan gives the role. Past
// it, say a 24th machine that waits as a second failover machine, "2 of 1" would put more machines
// than the plan gives over the plan's own number, so the group says its count alone: "2 machines".
function groupCount({ connected, need }: Group): string {
  if (connected > need) return countOf(connected, 'machine')
  return `${formatCount(connected)} of ${formatCount(need)}`
}

// The same for the heading over the groups: "1 of 23 connected", and past the plan's number "24
// connected · the plan needs 23".
function machinesCount(connected: number, needed: number): string {
  if (connected > needed) {
    return `${formatCount(connected)} connected · the plan needs ${formatCount(needed)}`
  }
  return `${formatCount(connected)} of ${formatCount(needed)} connected`
}

// What a card says its machine takes: the share of its slot, or, for the failover machine, what it is
// for, "Failover machine · stands in for any machine". In the failover group, a failover machine that
// stands in at a cluster's place says for whom instead, "Failover machine · stands in for
// nyc-netagent-05", as its card at that place has the share. The card of the machine that failed there,
// which holds no role, says who stands in for it, "SNMP polling machine for West · nyc-netagent-24
// stands in". Nothing for any other machine that holds no role.
function shareLineOf(
  card: string, share: MachineShare | null, standsInFor: string | null, stoodInBy: string | null,
): string | null {
  if (stoodInBy !== null) return `${card} · ${stoodInBy} stands in`
  if (standsInFor !== null) return `${card} · stands in for ${standsInFor}`
  if (share === null) return null
  return share.role === 'failover' ? `${card} · ${STANDS_IN}` : share.text
}

// The card of one slot. A machine still to join is a dashed line named by its role, and by its cluster
// when the group is a cluster's. One that has joined shows its name, whether it is connected, what it
// takes of the work, the clusters it is named for, the address it holds and, once monitoring has
// started, the status of its container. A machine that is offline is not connected and says so, and
// it keeps the address it held while it is down (routing.ts). The failover machine takes no share, so
// its card says what it is for (shareLineOf).
function Card({ state, card, slot }: { state: NetworkAgentState; card: string; slot: Slot }) {
  const { name, connected, address, traps, named, standsInFor, stoodInBy } = slot
  if (name === null) {
    return <li style={{ ...CARD, ...NEEDED }}>{`${card} · Waiting · ${NEEDS}`}</li>
  }
  const shareLine = shareLineOf(card, machineShare(state, name), standsInFor, stoodInBy)
  const container = CONTAINER_TEXT[containerStatus(state, name)]
  return (
    <li style={CARD}>
      <div style={NAME}>{name}</div>
      {connected
        ? <StatusPill status="connected" />
        : <StatusPill status="error" label="Offline" />}
      {shareLine !== null && <div>{shareLine}</div>}
      {named !== null && <div>{`For ${named}`}</div>}
      {address !== null && <div>{`holds ${address}`}</div>}
      {traps.map((line) => <div key={line}>{line}</div>)}
      {container !== undefined && <div style={QUIET}>{container}</div>}
    </li>
  )
}

// A group: its heading with the count of its machines that are connected, over its cards. A cluster's
// flow or syslog group says where to point the cluster's devices. The cards are keyed by their slot,
// which is their place in the group, so the dashed card of a slot turns into the card of the machine
// that joins it, without being mounted again. A group given a `note` has it on its heading.
function RoleGroup({ state, group, note }: { state: NetworkAgentState; group: Group; note?: Note }) {
  const headingId = useId()
  const pointAt = group.role === 'flow' || group.role === 'syslog' ? group.cluster : null
  const heading = <h4 id={headingId} style={GROUP_HEADING}>{`${group.label} · ${groupCount(group)}`}</h4>
  return (
    <div style={GROUP}>
      {note ? <Noted note={note}>{heading}</Noted> : heading}
      {pointAt !== null && <p style={POINT}>{`Point ${possessive(pointAt)} devices here`}</p>}
      <ul aria-labelledby={headingId} style={CARDS}>
        {group.slots.map((slot, i) => <Card key={i} state={state} card={group.card} slot={slot} />)}
      </ul>
      {group.more > 0 && (
        <p style={MORE}>{`and ${countOf(group.more, 'more machine')} waiting`}</p>
      )}
    </div>
  )
}

// The clauses after the count in the heading, one for each set of clusters in force that a machine that
// has joined is named for together: "West and North share a machine", or "West and North share 2
// machines" when several are named for the same set. The plan counts a machine for each of the clusters that share
// it, so the machines that are in are one fewer than it asks for, and the clause says why. It follows
// the joining and not the connection: a shared machine that is down still makes the count one short.
// The sets come in the order their first machine joined, and clusters named in another order are the
// same set.
function sharedClauses(state: NetworkAgentState): string[] {
  const clusterNames = clusterNamesOf(state)
  const sets = new Map<string, { names: string[]; machines: number }>()
  for (const { clusters } of state.machines) {
    const names = namedFor(clusterNames, clusters)
    if (names.length < 2) continue
    const key = [...names].sort().join('\n')
    const set = sets.get(key) ?? { names, machines: 0 }
    set.machines += 1
    sets.set(key, set)
  }
  return [...sets.values()].map(({ names, machines }) =>
    `${listOf(names)} share ${machines === 1 ? 'a machine' : `${machines} machines`}`)
}

// How many machines the groups show connected, each once: a failover machine that stands in at a
// cluster's place has a card there and one in failover.
function connectedMachines(groups: readonly Group[]): number {
  const names = groups.flatMap(({ slots }) =>
    slots.flatMap(({ name, connected }) => (connected && name !== null ? [name] : [])))
  return new Set(names).size
}

// The heading and the groups of cards, in one block so that the page can place or wrap them as a
// whole. The heading counts the machines that are connected, each once (connectedMachines), against
// the machines the plan needs: "Machines · 1 of 23 connected", and never with the larger number
// first (machinesCount), and says which clusters share a machine when any do (sharedClauses). The
// groups are lists named by their headings (h4s, one level under the "Machines" h3), so a screen
// reader says what each list is and how many it holds. Until discovery is done there are no groups,
// and only the line that says so is shown: a count of machines worked out before the devices are
// found would be wrong. With `pingNote` (step 6 gives it) the heading of the Ping only group has the
// note, and the group is there only while devices in no cluster are monitored with ping only (a
// cluster's are on its own machines).
export function RoleMachineCards({ pingNote }: { pingNote?: Note }) {
  const state = useNetworkAgent()

  if (state.discovery.status !== 'done') {
    return (
      <div>
        <h3 style={HEADING}>Machines</h3>
        <p style={{ ...MUTED, margin: 0 }}>{WAITING}</p>
      </div>
    )
  }

  const groups = groupsOf(state)
  const count = machinesCount(connectedMachines(groups), totalNeeded(state))
  return (
    <div>
      <h3 style={HEADING}>{['Machines', count, ...sharedClauses(state)].join(' · ')}</h3>
      {groups.map((group) => (
        <RoleGroup
          key={group.label} state={state} group={group}
          note={group.role === 'ping' ? pingNote : undefined}
        />
      ))}
    </div>
  )
}
