import type { FleetState, MachineRole, NetworkAgentState, RecoveryState } from '../types'
import { clusterPlans, tooSmallToShare } from './clusterPlan'
import type { ClusterPlan } from './clusterPlan'
import { heldKindsOf } from './clusters'
import { placeClusters, placesOf } from './places'
import { roleNeeds } from './sizing'

// The roles a machine can hold: SNMP polling, ping only, flow, syslog and failover. They are given
// out in a fixed order, SNMP polling until it has enough machines, then ping only, then flow, then
// syslog, then failover, and the order of the list is that order. The customer never picks a
// machine's role: the control plane gives them as machines join and as the plan changes
// (settleRoles). A machine named for a cluster does only that cluster's work: its SNMP polling, then
// the flow and the syslog it keeps on machines of its own, never ping only or failover. A role's
// list holds the setup's machines and the clusters' together, each at a place, and an owner's slots
// are its places in list order (places.ts). Every function here is pure.

// The list is built from a record keyed by the type, so a role added to the type and left out of
// the record fails to compile. A list typed out by hand would still compile, and a fleet saved
// with the new role would load back without it. The list keeps the order of the record, so a role
// goes in the record where it is to be given out.
const MACHINE_ROLE_MEMBERS: Record<MachineRole, true> = {
  snmp: true, ping: true, flow: true, syslog: true, failover: true,
}

export const MACHINE_ROLES: readonly MachineRole[] =
  Object.keys(MACHINE_ROLE_MEMBERS) as MachineRole[]

// Whether a value is one of the roles. It takes `unknown`, because a saved value can be anything.
export function isMachineRole(v: unknown): v is MachineRole {
  return MACHINE_ROLES.some((role) => role === v)
}

// The roles whose machines do work, which a failover machine can take over. The failover machine
// carries none until it stands in for another.
export type WorkRole = Exclude<MachineRole, 'failover'>

export const isWorkRole = (role: MachineRole): role is WorkRole => role !== 'failover'

// What the work of each role is called in a sentence about a machine ("its SNMP polling pauses", "takes
// on the flow processing"), in the words of the banners about a machine that has stopped responding.
export const WORK_WORDS: Record<WorkRole, string> = {
  snmp: 'SNMP polling', ping: 'ping polling', flow: 'flow processing', syslog: 'syslog processing',
}

// Where a machine stands: the role it holds and its slot in it, counting from 0 in the order the
// machines took the role in. The first failover machine is the one in slot 0. The slot is the
// machine's place in the role's list, the setup's and the clusters' together (places.ts). A machine
// that holds no role, and a name that no role lists, give null.
export function roleOf(
  s: NetworkAgentState,
  name: string,
): { role: MachineRole; slot: number } | null {
  for (const role of MACHINE_ROLES) {
    const slot = s.fleet.roles[role].indexOf(name)
    if (slot !== -1) return { role, slot }
  }
  return null
}

// The failed machines whose work waits, oldest first: the ones that still hold a slot of SNMP
// polling, ping only, flow or syslog. One that holds no slot, the failover machine itself or one
// whose slot the plan dropped, has no work waiting. A failover machine that takes the work
// (takeWaitingWork, failover.ts) or a replacement that joins ends the wait, and so does a connected
// machine of the cluster with no role, at a cluster's place (fillClusters).
export function waitingWork(s: NetworkAgentState): string[] {
  return s.recovery.failed.filter((name) => {
    const held = roleOf(s, name)
    return held !== null && isWorkRole(held.role)
  })
}

// How full one role is: `need` is the machines the plan asks of it (roleNeeds), `held` the machines
// that hold its slots, `connected` those of them that are connected, and `missing` the slots that
// no machine holds yet.
export interface RoleFill {
  need: number
  held: number
  connected: number
  missing: number
}

// A value for each role, built from a function of the role. It is a record keyed by the type, so a
// role added to the type and left out here fails to compile.
const byRole = <T>(f: (role: MachineRole) => T): Record<MachineRole, T> => ({
  snmp: f('snmp'), ping: f('ping'), flow: f('flow'), syslog: f('syslog'), failover: f('failover'),
})

// The machines at an owner's places of the role, in list order (placesOf, places.ts).
const holdersAt = (s: NetworkAgentState, role: MachineRole, owner: string | null): string[] =>
  placesOf(s, role, owner).map((place) => s.fleet.roles[role][place])

// How full a role is over an owner's machines, in list order: its slots are the first `need` of them.
function fillOver(s: NetworkAgentState, holders: readonly string[], need: number): RoleFill {
  const up = new Set(
    s.machines.filter(({ status }) => status === 'connected').map(({ name }) => name),
  )
  const held = holders.slice(0, need)
  return {
    need,
    held: held.length,
    connected: held.filter((name) => up.has(name)).length,
    missing: need - held.length,
  }
}

// A failover machine's takeover, as the recovery state saves it (failover.ts).
type Takeover = RecoveryState['takeovers'][number]

// The takeovers whose failover machine stands in at a cluster's place now, oldest first: it holds the
// place the takeover names, which works for the clusters of the machine that failed there
// (placeClusters, places.ts). A cluster's machine never takes failover, so the failover machine
// stands in only until the cluster has a machine again: the failed one, whose replacement takes the
// place back (joinReplacement, recovery.ts), or another of the cluster's, which settling gives it
// (settleRoles). Meanwhile it is still the setup's failover machine (roleFill).
export function clusterStandIns(s: NetworkAgentState): Takeover[] {
  return s.recovery.takeovers.filter(({ by, role, slot }) =>
    s.fleet.roles[role][slot] === by && placeClusters(s, role, slot).length > 0)
}

// The roles once a stand-in's place (clusterStandIns) goes to `name`, a machine of the place's
// cluster: the failover machine that stood in goes back to the end of the failover list. `name` leaves
// that list too, where a save from before this rule may have put a cluster's failed machine.
export function handPlace(
  roles: FleetState['roles'], { by, role, slot }: Takeover, name: string,
): FleetState['roles'] {
  return {
    ...roles,
    [role]: roles[role].map((held, i) => (i === slot ? name : held)),
    failover: [...roles.failover.filter((held) => held !== by && held !== name), by],
  }
}

// How full each role of the setup's own is. A role's slots are the first `need` of the setup's
// places in its list (placesOf, places.ts): a machine past them, which the next settling gives up,
// holds none, and a cluster's machine never fills or holds one. A machine that is down keeps its
// slot, so it counts as held and not as connected. The needs are the ones roleNeeds gives, so SNMP
// polling's means something only once discovery is done. A failover machine that stands in at a
// cluster's place (clusterStandIns) is still the setup's failover machine, counted after the failover
// list, until it goes back to the list when the cluster has a machine again.
export function roleFill(s: NetworkAgentState): Record<MachineRole, RoleFill> {
  const need = roleNeeds(s)
  return byRole((role) => {
    const standing = role === 'failover' ? clusterStandIns(s).map(({ by }) => by) : []
    return fillOver(s, [...holdersAt(s, role, null), ...standing], need[role])
  })
}

// The roles a cluster's machines take, in the order they take them.
export type ClusterRole = Extract<MachineRole, 'snmp' | 'flow' | 'syslog'>
const CLUSTER_ROLES: readonly ClusterRole[] = ['snmp', 'flow', 'syslog']

// What a cluster's plan needs of each of its roles (clusterPlans): its SNMP polling machines and the
// ones for the flow and the syslog it keeps.
const needsOf = (plan: ClusterPlan | undefined): Record<ClusterRole, number> => ({
  snmp: plan?.machines ?? 0, flow: plan?.flowMachines ?? 0, syslog: plan?.syslogMachines ?? 0,
})

// How full each of a cluster's roles is, as roleFill has the setup's: its needs from its plan, held
// and connected over the places that work for it (placesOf), so a machine named for several
// clusters counts toward each one's SNMP polling, behind the cluster's own machines when it is too
// small for the clusters that share it. An id that is no cluster in force needs nothing.
export function clusterRoleFill(
  s: NetworkAgentState, clusterId: string,
): Record<ClusterRole, RoleFill> {
  const need = needsOf(clusterPlans(s).find(({ cluster }) => cluster.id === clusterId))
  const fill = (role: ClusterRole): RoleFill =>
    fillOver(s, holdersAt(s, role, clusterId), need[role])
  return { snmp: fill('snmp'), flow: fill('flow'), syslog: fill('syslog') }
}

// The roles a number of machines is needed for, in the order they are given. Failover has no number
// of its own: it is where the machines nothing needs wait, and it stands in for any machine.
const WORK_ROLES: readonly MachineRole[] = MACHINE_ROLES.filter((role) => role !== 'failover')

// Whether two lists of names are the same names in the same order.
const sameNames = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((name, i) => name === b[i])

// A place as settling sees it: the machine that holds it and the clusters it works for
// (placeClusters, places.ts), none for the setup's own.
interface Place {
  readonly name: string
  readonly clusters: readonly string[]
}

// The machines as settling reads them: their names in the order they joined, which are connected,
// and the clusters each is named for.
interface Joined {
  readonly names: readonly string[]
  readonly byJoin: (a: string, b: string) => number
  readonly connected: ReadonlySet<string>
  readonly clustersOf: (name: string) => readonly string[]
  readonly isMachine: (name: string) => boolean
}

function joinedOf(s: NetworkAgentState): Joined {
  const names = [...new Set(s.machines.map(({ name }) => name))]
  const joinedAt = new Map(names.map((name, i): [string, number] => [name, i]))
  const named = new Map<string, readonly string[]>()
  for (const { name, clusters } of s.machines) if (!named.has(name)) named.set(name, clusters)
  return {
    names,
    byJoin: (a, b) => (joinedAt.get(a) ?? 0) - (joinedAt.get(b) ?? 0),
    connected: new Set(
      s.machines.filter(({ status }) => status === 'connected').map(({ name }) => name),
    ),
    clustersOf: (name) => named.get(name) ?? [],
    isMachine: (name) => joinedAt.has(name),
  }
}

// Whether a place that works for these clusters, or a machine named for them, does this role of the
// cluster's: SNMP polling for any named for it, and flow and syslog only for one named for it alone.
const doesFor = (clusters: readonly string[], clusterId: string, role: ClusterRole): boolean =>
  role === 'snmp'
    ? clusters.includes(clusterId)
    : clusters.length > 0 && clusters.every((id) => id === clusterId)

// Whether a place, or a machine named for these clusters, comes after the cluster's own machines
// (Q25): it is shared with other clusters and too small for them together (tooSmallToShare), which
// is when the alert says "Set up another machine for one of them", so that machine, named for one
// of them, takes its SNMP polling slot ahead of it. A machine shared by clusters it can take, or
// named for one alone, comes in the order it stands in, which is how its clusters share it. Read
// from the plans' loads, and not from the settled roles.
const isBehind = (plans: readonly ClusterPlan[], clusters: readonly string[]): boolean =>
  clusters.length > 1 && tooSmallToShare(plans, clusters)

// The places that do the role for a cluster (doesFor), those behind the cluster's own machines
// (isBehind) last, the rest as they stand.
const behindLast = (plans: readonly ClusterPlan[], its: readonly Place[]): Place[] => [
  ...its.filter(({ clusters }) => !isBehind(plans, clusters)),
  ...its.filter(({ clusters }) => isBehind(plans, clusters)),
]

// The places that stay, the rest being given up. The setup's work roles keep the first of their own
// places that their need asks for (roleNeeds), and its failover list stays as it is, as revision 2's
// do. A cluster's place stays while a cluster in force keeps it: the first of the places that do a
// role for it (doesFor), those behind its own machines last (behindLast), as many as its plan needs,
// so a machine named for several clusters stays for any of them, and one too small for them goes
// when each has machines of its own enough. A place of no cluster held by a machine named for one,
// which no settling gives, goes too: a cluster's machine never holds a slot of the setup's.
function keptPlaces(
  need: Record<MachineRole, number>, plans: readonly ClusterPlan[],
  places: Record<MachineRole, Place[]>, joined: Joined,
): Set<Place> {
  const kept = new Set<Place>()
  for (const role of MACHINE_ROLES) {
    const own = places[role].filter(
      ({ name, clusters }) => clusters.length === 0 && joined.clustersOf(name).length === 0,
    )
    for (const p of role === 'failover' ? own : own.slice(0, need[role])) kept.add(p)
  }
  for (const plan of plans) {
    const needs = needsOf(plan)
    for (const role of CLUSTER_ROLES) {
      const its = places[role].filter(({ clusters }) => doesFor(clusters, plan.cluster.id, role))
      for (const p of behindLast(plans, its).slice(0, needs[role])) kept.add(p)
    }
  }
  return kept
}

// Whether a place waits for a machine of the cluster: its machine, named for clusters, is down with its
// work waiting (waitingWork), and the cluster is one the place works for. A place of the setup's, whose
// machine is named for none, never does, as revision 2 has it, nor one the failover machine stands in
// at: the failover machine is named for none, and handBack gives that place away first.
const waitsFor = (
  joined: Joined, waiting: ReadonlySet<string>, { name, clusters }: Place, clusterId: string,
): boolean => waiting.has(name) && joined.clustersOf(name).length > 0 && clusters.includes(clusterId)

// The setup's gaps, filled as revision 2 fills them. Each work role fills the slots it is short of,
// the lowest first, from the setup's machines given up, then the failover machines beyond the first
// connected one, then the connected machines of no cluster with no role, each group in the order its
// machines joined. What is left over joins the failover list after the machines already in it.
function fillSetup(
  need: Record<MachineRole, number>, joined: Joined,
  kept: Record<MachineRole, Place[]>, givenUp: readonly string[],
): Record<MachineRole, Place[]> {
  const ofSetup = (name: string): boolean => joined.clustersOf(name).length === 0
  const up = givenUp.filter(ofSetup).sort(joined.byJoin)
  const listed = new Set([
    ...MACHINE_ROLES.flatMap((role) => kept[role].map(({ name }) => name)), ...givenUp,
  ])
  const idle = joined.names.filter(
    (name) => ofSetup(name) && joined.connected.has(name) && !listed.has(name),
  )
  // Who can fill a gap, best first. The first failover machine that is connected is not one: it is
  // the one that stands in, and a machine ahead of it that is down could not. Only a machine that
  // is connected can take on work.
  const failover = kept.failover.map(({ name }) => name)
  const standIn = failover.find((name) => joined.connected.has(name))
  const spare = failover.filter((name) => name !== standIn).sort(joined.byJoin)
  const fillers = [...up, ...spare, ...idle].filter((name) => joined.connected.has(name))
  const roles = { ...kept }
  let used = 0
  for (const role of WORK_ROLES) {
    const short = need[role] - roles[role].filter(({ clusters }) => clusters.length === 0).length
    const filling = fillers.slice(used, used + short)
    roles[role] = [...roles[role], ...filling.map((name): Place => ({ name, clusters: [] }))]
    used += filling.length
  }
  const taken = new Set(fillers.slice(0, used))
  const left = [...up, ...idle].filter((name) => !taken.has(name))
  roles.failover = [
    ...kept.failover.filter(({ name }) => !taken.has(name)),
    ...left.map((name): Place => ({ name, clusters: [] })),
  ]
  return roles
}

// Each cluster's gaps, cluster by cluster in the order of the clusters in force, its roles in the
// order SNMP polling, flow, syslog. Each fills the slots it is short of, the lowest first, from the
// cluster's machines given up, then its connected machines with no role, each group in the order its
// machines joined, and only with a machine that does that role for it (doesFor). A machine behind
// the cluster's own (isBehind: shared with other clusters and too small for them) takes a slot only
// while the cluster has fewer machines in all than it needs, and any other takes one while it has
// fewer that are not behind, so a machine named for the cluster alone takes its SNMP polling slot
// from a machine too small for the clusters that share it (Q25), and does not from one that takes
// them. A machine named for several clusters that fills one's SNMP polling fills the others' too,
// while they are short. A machine left over holds no role, never failover and never a slot of the
// setup's, until its cluster needs it, and takes the cluster's flow or syslog before that. Before any
// gap, a role's waiting places go first (waitsFor): one its cluster's machine holds while it is down,
// with no failover machine to take its work, goes to the first of the cluster's connected machines
// with no role that does its work, at the same index, as a replacement takes it (Q26). Its work no
// longer waits, so the banner's "set up another machine for <cluster>" does what it says. A machine
// named for more clusters than the place worked for widens it to them (`widened`), which the places
// kept before it (keptPlaces) did not see, so the roles are settled once more (settleRoles).
function fillClusters(
  plans: readonly ClusterPlan[], joined: Joined,
  roles: Record<MachineRole, Place[]>, givenUp: readonly string[], waiting: ReadonlySet<string>,
): { roles: Record<MachineRole, Place[]>; widened: boolean } {
  const now = { ...roles }
  let widened = false
  const placed = new Set(MACHINE_ROLES.flatMap((role) => now[role].map(({ name }) => name)))
  for (const plan of plans) {
    const id = plan.cluster.id
    const needs = needsOf(plan)
    const isIts = (name: string): boolean => joined.clustersOf(name).includes(id)
    const up = new Set(givenUp.filter(isIts).sort(joined.byJoin))
    const fillers = [...up, ...joined.names.filter((name) => isIts(name) && !up.has(name))]
      .filter((name) => joined.connected.has(name))
    const behind = (name: string): boolean => isBehind(plans, joined.clustersOf(name))
    const candidates = [...fillers.filter((name) => !behind(name)), ...fillers.filter(behind)]
    for (const role of CLUSTER_ROLES) {
      now[role] = now[role].map((place) => {
        if (!waitsFor(joined, waiting, place, id)) return place
        const name = candidates.find((candidate) => !placed.has(candidate) &&
          place.clusters.every((owner) => doesFor(joined.clustersOf(candidate), owner, role)))
        if (name === undefined) return place
        placed.add(name)
        const clusters = joined.clustersOf(name)
        widened ||= clusters.length > place.clusters.length
        return { name, clusters }
      })
      const its = now[role].filter(({ clusters }) => doesFor(clusters, id, role))
      let [ahead, inAll] = [its.filter(({ clusters }) => !isBehind(plans, clusters)).length, its.length]
      for (const name of candidates) {
        const clusters = joined.clustersOf(name)
        if (placed.has(name) || !doesFor(clusters, id, role)) continue
        const last = isBehind(plans, clusters)
        if ((last ? inAll : ahead) >= needs[role]) continue
        now[role] = [...now[role], { name, clusters }]
        placed.add(name)
        inAll += 1
        if (!last) ahead += 1
      }
    }
  }
  return { roles: now, widened }
}

// The takeovers once the places have settled. A failover machine stands in at its takeover's place,
// the place of the role at the slot, while it holds it (`by`), and the takeover follows that place.
// When the place stays, the slot goes to its new index, so a place that closes up behind one given
// up stays the failed machine's cluster's (placeClusters, places.ts), and the banner names the slot
// the failover machine holds. When the place is given up, the plan no longer needs that work: the
// takeover goes, so the failed machine has no work waiting, as one whose slot the plan drops, and
// the failover machine, wherever it is put, no longer stands in. A takeover whose place no machine
// of that name holds stays as it is. When none changes, the same list comes back.
function takeoversAfter(
  takeovers: RecoveryState['takeovers'],
  before: Record<MachineRole, ReadonlyArray<Place | null>>,
  settled: Record<MachineRole, readonly Place[]>,
): RecoveryState['takeovers'] {
  let changed = false
  const after = takeovers.flatMap((takeover) => {
    const place = before[takeover.role][takeover.slot]
    if (place === undefined || place === null || place.name !== takeover.by) return [takeover]
    const slot = settled[takeover.role].indexOf(place)
    if (slot === takeover.slot) return [takeover]
    changed = true
    return slot === -1 ? [] : [{ ...takeover, slot }]
  })
  return changed ? after : takeovers
}

// Whether a role is one that a cluster's machines take (CLUSTER_ROLES).
const isClusterRole = (role: MachineRole): role is ClusterRole =>
  CLUSTER_ROLES.some((clusterRole) => clusterRole === role)

// Settling's first move: the failover machine stands in at a cluster's place only until the cluster
// has a machine again (spec §4 Failover). Each place it stands in at (clusterStandIns), oldest first,
// goes to the first connected machine with no role that does the place's work for each cluster the
// place works for (doesFor), in the order the machines joined. The failover machine goes back to the
// end of the failover list (handPlace), free, and its takeover goes. A machine of no cluster never
// takes such a place. With no place to give, the same state comes back.
function handBack(s: NetworkAgentState, joined: Joined): NetworkAgentState {
  const placed = new Set(MACHINE_ROLES.flatMap((role) => s.fleet.roles[role]))
  let roles = s.fleet.roles
  const ended = new Set<Takeover>()
  for (const takeover of clusterStandIns(s)) {
    const { role, slot } = takeover
    if (!isClusterRole(role)) continue
    const owners = placeClusters(s, role, slot)
    const next = joined.names.find((name) => joined.connected.has(name) && !placed.has(name) &&
      owners.every((id) => doesFor(joined.clustersOf(name), id, role)))
    if (next === undefined) continue
    placed.add(next)
    ended.add(takeover)
    roles = handPlace(roles, takeover, next)
  }
  if (ended.size === 0) return s
  const takeovers = s.recovery.takeovers.filter((takeover) => !ended.has(takeover))
  return { ...s, fleet: { ...s.fleet, roles }, recovery: { ...s.recovery, takeovers } }
}

// The kinds of data the machines of each cluster in force have held since monitoring started
// (`fleet.heldKinds`): those already recorded, with the kinds a place of the cluster's own holds, as the
// roles stood before settling and as they stand settled, so a kind is recorded by the settling that gives
// its places up as well. A place is a cluster's own for flow or syslog when it works for that cluster
// alone (doesFor). Nothing is recorded before monitoring has started, and when nothing is added the same
// record comes back.
function heldKindsAfter(
  s: NetworkAgentState, plans: readonly ClusterPlan[],
  before: Record<MachineRole, readonly Place[]>, after: Record<MachineRole, readonly Place[]>,
): FleetState['heldKinds'] {
  if (!s.golive.started) return s.fleet.heldKinds
  let held = s.fleet.heldKinds
  for (const { cluster } of plans) {
    const had = heldKindsOf(s, cluster.id)
    const kinds = (['flow', 'syslog'] as const).filter((kind) => had.includes(kind) ||
      [...before[kind], ...after[kind]].some(({ clusters }) => doesFor(clusters, cluster.id, kind)))
    if (kinds.length > had.length) held = { ...held, [cluster.id]: kinds }
  }
  return held
}

// One settling of the roles, and whether a waiting place went to a machine named for more clusters
// than it worked for (fillClusters), after which the places that stay are to be read again.
function settleOnce(state: NetworkAgentState): { settled: NetworkAgentState; widened: boolean } {
  if (state.discovery.status !== 'done') return { settled: state, widened: false }
  const joined = joinedOf(state)
  const s = handBack(state, joined)
  const need = roleNeeds(s)
  const plans = clusterPlans(s)
  // Each place as the roles stand, at its index, with the clusters it works for, read before
  // anything moves, and null for a name that is not a machine.
  const before = byRole((role) => s.fleet.roles[role].map((name, place): Place | null =>
    joined.isMachine(name) ? { name, clusters: placeClusters(s, role, place) } : null))
  const places = byRole((role) => before[role].filter((p): p is Place => p !== null))
  const keep = keptPlaces(need, plans, places, joined)
  const kept = byRole((role) => places[role].filter((p) => keep.has(p)))
  const givenUp = MACHINE_ROLES.flatMap(
    (role) => places[role].filter((p) => !keep.has(p)).map(({ name }) => name),
  )
  const { roles: filled, widened } = fillClusters(
    plans, joined, fillSetup(need, joined, kept, givenUp), givenUp, new Set(waitingWork(s)),
  )
  const roles: FleetState['roles'] = byRole((role) => filled[role].map(({ name }) => name))
  const takeovers = takeoversAfter(s.recovery.takeovers, before, filled)
  const heldKinds = heldKindsAfter(s, plans, places, filled)
  const sameRoles = MACHINE_ROLES.every((role) => sameNames(roles[role], s.fleet.roles[role]))
  const sameHeld = heldKinds === s.fleet.heldKinds
  const sameTakeovers = takeovers === s.recovery.takeovers
  if (sameRoles && sameHeld && sameTakeovers) return { settled: s, widened }
  return {
    settled: {
      ...s,
      fleet: sameRoles && sameHeld ? s.fleet : {
        ...s.fleet, roles: sameRoles ? s.fleet.roles : roles, heldKinds,
      },
      recovery: sameTakeovers ? s.recovery : { ...s.recovery, takeovers },
    },
    widened,
  }
}

// Gives each machine that has joined one role, in the fixed order, as machines join or the plan
// changes. Nothing is given before discovery is done: until then the devices are not all found, so
// how many machines each role needs is not known. Before anything else, a place the failover machine
// stands in at for a cluster's machine goes to a connected machine of that cluster with no role, when
// one has joined (handBack). From the roles as they stand then, a name that is not a machine is
// dropped and the places close up behind it. The setup's machines settle over the
// setup's places and what its roles need (roleNeeds): SNMP polling, ping only, flow and syslog, in
// that order, keep the first machines they need and give up the rest, so a role that is off, or
// needs fewer, lets its machines go (ping only needs none once no device is only pinged). Each then
// fills the slots it is short of, the lowest first, from the machines given up, then the failover
// machines beyond the first connected one, then the connected machines with no role, each group in
// the order its machines joined. What is left over joins the failover list after the machines
// already in it. Each cluster's machines settle apart, over its places and its plan, in the order
// SNMP polling, flow, syslog (keptPlaces, fillClusters): the index's "A cluster's machines do only
// its work". A place a failover machine holds while it stands in for a cluster's machine stays the
// cluster's (placeClusters, places.ts), and its takeover moves with it as the places close up, or
// goes with the place when it is given up (takeoversAfter). A place whose cluster's machine is down,
// its work waiting, goes to a connected machine of the cluster with no role, as handBack gives a
// stand-in's (fillClusters, Q26); the setup's own waiting places wait for a replacement, as in
// revision 2.
//
// A role once given sticks: a machine moves only when its role has more machines than it needs,
// and then it fills a gap elsewhere or waits as a failover machine for the next one. The first
// failover machine that is connected stands in for any machine and is never taken to fill a gap,
// so a gap waits for another machine to join; one ahead of it that is down does not count, because
// it could not stand in. A setup machine that is offline keeps its role and its slot, but while it is
// down it is not put in a gap, because it could not do the work. A cluster's machine that is offline
// keeps its place only until a connected machine of the cluster with no role takes it (handBack,
// fillClusters). A machine keeps its place while nothing moves it: the places that stay keep their
// order, and a gap is filled at the end of the list. When no machine moves and no takeover changes,
// the same state comes back.
//
// A waiting place that goes to a machine named for more clusters than it worked for (fillClusters)
// widens to them, and the places that stay were read before it did: a machine of one of the added
// clusters may be one more than it needs now. So the roles are settled once more in the same call,
// and only once, which is when the failed machine, no longer in the place, has none waiting.
export function settleRoles(state: NetworkAgentState): NetworkAgentState {
  const first = settleOnce(state)
  return first.widened ? settleOnce(first.settled).settled : first.settled
}
