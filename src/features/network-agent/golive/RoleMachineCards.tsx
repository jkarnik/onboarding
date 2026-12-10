import { useId } from 'react'
import type { CSSProperties } from 'react'
import { StatusPill } from '../../../components/ui/StatusPill'
import { useNetworkAgent } from '../data/networkAgentStore'
import { containerStatus, machineShare } from '../logic/containers'
import type { ContainerStatus } from '../logic/containers'
import { machineSizeText } from '../logic/planText'
import { addresses } from '../logic/routing'
import { MACHINE_SIZE, provisionRows, roleNeeds, totalNeeded } from '../logic/sizing'
import type { ProvisionRow } from '../logic/sizing'
import { countOf, formatCount } from '../logic/targets'
import { MUTED } from '../overview/tableStyles'
import type { MachineRole, NetworkAgentState } from '../types'

// Step 6's machine cards, grouped by role: for each role the plan asks for, a group with a card for
// each machine the plan needs of it. A machine that has joined shows its name, that it is
// connected, the share of the work its container takes and, for a flow or syslog machine, the
// address it receives at. Once monitoring has started it also says how far its container has got. A
// machine the plan still needs is a dashed card named by its role, and when the machine joins it
// becomes that machine's card where it stands. The cards keep nothing of their own and work nothing
// out: the roles, the shares, the statuses and the addresses come from the saved demo through the
// logic (containers.ts, routing.ts and sizing.ts), so the cards follow every machine that joins.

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

// One card of a group: the machine that holds the slot, or null while none has joined it, and
// whether that machine is connected.
interface Slot {
  name: string | null
  connected: boolean
}

// One group of cards: a role and its name in the provision table, how many machines the plan needs
// of it and how many of those are connected, its cards in slot order, and how many machines still
// to join have no card (MOST_WAITING).
interface Group {
  role: MachineRole
  label: string
  need: number
  connected: number
  slots: Slot[]
  more: number
}

// The groups: one for each row of the provision table, which is each role the plan asks for, in
// the order roles are given out. A work role has a card for each machine the plan needs of it, the
// machines that hold its slots first and a dashed card for each still to join. For a tick after
// the plan shrinks a role can still hold more than it needs (settleRoles), and the cards go by the
// plan. Failover is the role that can hold more for good, because the machines nothing else needs
// wait there, so it shows every machine it holds. A role with no card at all, say SNMP polling with
// nothing to monitor, is left out. A machine that holds a role is "waiting" (containerStatus) only
// when it is offline, so any other is connected.
function groupsOf(state: NetworkAgentState, rows: ProvisionRow[]): Group[] {
  const needs = roleNeeds(state)
  return rows.flatMap(({ role, label }): Group[] => {
    const need = needs[role]
    const inRole = state.fleet.roles[role]
    const names = role === 'failover' ? inRole : inRole.slice(0, need)
    const waiting = Math.max(0, need - names.length)
    const drawn = Math.min(waiting, MOST_WAITING)
    const slots = Array.from({ length: names.length + drawn }, (_, slot): Slot => {
      const name = names[slot] ?? null
      return { name, connected: name !== null && containerStatus(state, name) !== 'waiting' }
    })
    if (slots.length === 0) return []
    const connected = slots.filter((slot) => slot.connected).length
    return [{ role, label, need, connected, slots, more: waiting - drawn }]
  })
}

// The address each machine holds, by its name. Every flow and syslog machine holds the address of
// its slot, and a machine holds one role, so no machine holds more than one.
function addressesHeld(state: NetworkAgentState): Map<string, string> {
  const holds = new Map<string, string>()
  const { flow, syslog } = addresses(state)
  for (const info of [...flow, ...syslog]) {
    if (info.holder !== null) holds.set(info.holder, info.address)
  }
  return holds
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

// The card of one slot. A machine still to join is a dashed line named by its role. One that has
// joined shows its name, whether it is connected, what it takes of the work, the address it holds
// and, once monitoring has started, the status of its container. A machine that is offline is not
// connected and says so, and it keeps the address it held while it is down (routing.ts). The
// failover machine takes no share, so its card says what it is for.
function Card({ state, label, slot, address }: {
  state: NetworkAgentState
  label: string
  slot: Slot
  address: string | undefined
}) {
  const { name, connected } = slot
  if (name === null) {
    return <li style={{ ...CARD, ...NEEDED }}>{`${label} machine · Waiting · ${NEEDS}`}</li>
  }
  const share = machineShare(state, name)
  const container = CONTAINER_TEXT[containerStatus(state, name)]
  return (
    <li style={CARD}>
      <div style={NAME}>{name}</div>
      {connected
        ? <StatusPill status="connected" />
        : <StatusPill status="error" label="Offline" />}
      {share !== null && (
        <div>{share.role === 'failover' ? `${label} machine · ${STANDS_IN}` : share.text}</div>
      )}
      {address !== undefined && <div>{`holds ${address}`}</div>}
      {container !== undefined && <div style={QUIET}>{container}</div>}
    </li>
  )
}

// A group: its heading with the count of its machines that are connected, over its cards. The
// cards are keyed by their slot, which is their place in the group, so the dashed card of a slot
// turns into the card of the machine that joins it, without being mounted again.
function RoleGroup({ state, group, holds }: {
  state: NetworkAgentState
  group: Group
  holds: Map<string, string>
}) {
  const headingId = useId()
  return (
    <div style={GROUP}>
      <h4 id={headingId} style={GROUP_HEADING}>{`${group.label} · ${groupCount(group)}`}</h4>
      <ul aria-labelledby={headingId} style={CARDS}>
        {group.slots.map((slot, i) => (
          <Card
            key={i}
            state={state}
            label={group.label}
            slot={slot}
            address={slot.name === null ? undefined : holds.get(slot.name)}
          />
        ))}
      </ul>
      {group.more > 0 && (
        <p style={MORE}>{`and ${countOf(group.more, 'more machine')} waiting`}</p>
      )}
    </div>
  )
}

// The heading and the groups of cards, in one block so that the page can place or wrap them as a
// whole. The heading counts the machines that are connected against the machines the plan needs:
// "Machines · 1 of 23 connected", and never with the larger number first (machinesCount). The
// groups are lists named by their headings (h4s, one level under the "Machines" h3), so a screen
// reader says what each list is and how many it holds. Until discovery is done there are no
// groups, and only the line that says so is shown: a count of machines worked out before the
// devices are found would be wrong.
export function RoleMachineCards() {
  const state = useNetworkAgent()
  const rows = provisionRows(state)

  if (rows.length === 0) {
    return (
      <div>
        <h3 style={HEADING}>Machines</h3>
        <p style={{ ...MUTED, margin: 0 }}>{WAITING}</p>
      </div>
    )
  }

  const groups = groupsOf(state, rows)
  const holds = addressesHeld(state)
  const connected = groups.reduce((sum, group) => sum + group.connected, 0)
  return (
    <div>
      <h3 style={HEADING}>{`Machines · ${machinesCount(connected, totalNeeded(state))}`}</h3>
      {groups.map((group) => (
        <RoleGroup key={group.role} state={state} group={group} holds={holds} />
      ))}
    </div>
  )
}
