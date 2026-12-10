import type { MachineRole, NetworkAgentState } from '../types'
import { roleNeeds } from './sizing'

// The roles a machine can hold: SNMP polling, ping only, flow, syslog and failover. They are given
// out in a fixed order, SNMP polling until it has enough machines, then ping only, then flow, then
// syslog, then failover, and the order of the list is that order. The customer never picks a
// machine's role: the control plane gives them as machines join and as the plan changes
// (settleRoles). Every function here is pure.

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
// machines took the role in. The first failover machine is the one in slot 0. A machine that holds
// no role, and a name that no role lists, give null.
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
// polling, flow or syslog. One that holds no slot, the failover machine itself or one whose slot the
// plan dropped, has no work waiting. A failover machine that takes the work (takeWaitingWork,
// failover.ts) or a replacement that joins ends the wait.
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

// How full each role is. A role's slots are the first `need` places of its list: a machine past
// them, which the next settling gives up, holds none. A machine that is down keeps its slot, so it
// counts as held and not as connected. The needs are the ones roleNeeds gives, so SNMP polling's
// means something only once discovery is done.
export function roleFill(s: NetworkAgentState): Record<MachineRole, RoleFill> {
  const need = roleNeeds(s)
  const up = new Set(
    s.machines.filter(({ status }) => status === 'connected').map(({ name }) => name),
  )
  const fill = (role: MachineRole): RoleFill => {
    const holders = s.fleet.roles[role].slice(0, need[role])
    return {
      need: need[role],
      held: holders.length,
      connected: holders.filter((name) => up.has(name)).length,
      missing: need[role] - holders.length,
    }
  }
  return {
    snmp: fill('snmp'), ping: fill('ping'), flow: fill('flow'), syslog: fill('syslog'),
    failover: fill('failover'),
  }
}

// The roles a number of machines is needed for, in the order they are given. Failover has no number
// of its own: it is where the machines nothing needs wait, and it stands in for any machine.
const WORK_ROLES: readonly MachineRole[] = MACHINE_ROLES.filter((role) => role !== 'failover')

// Whether two lists of names are the same names in the same order.
const sameNames = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((name, i) => name === b[i])

// Gives each machine that has joined one role, in the fixed order, as machines join or the plan
// changes. Nothing is given before discovery is done: until then the devices are not all found, so
// how many machines each role needs is not known. From the roles as they stand, a name that is not
// a machine is dropped and the slots close up behind it. SNMP polling, ping only, flow and syslog,
// in that order, keep the first machines they need and give up the rest, so a role that is off, or
// needs fewer, lets its machines go (ping only needs none until the devices monitored with ping only
// are counted). Each then fills the slots it is short of, the lowest first, from the machines given
// up, then the failover machines beyond the first connected one, then the connected machines with no
// role, each group in the order its machines joined. What is left over joins the failover list after
// the machines already in it.
//
// A role once given sticks: a machine moves only when its role has more machines than it needs,
// and then it fills a gap elsewhere or waits as a failover machine for the next one. The first
// failover machine that is connected stands in for any machine and is never taken to fill a gap,
// so a gap waits for another machine to join; one ahead of it that is down does not count, because
// it could not stand in. A machine that is offline keeps its role and its slot, but while it is
// down it is not put in a gap, because it could not do the work. When no machine moves the same
// state comes back.
export function settleRoles(s: NetworkAgentState): NetworkAgentState {
  if (s.discovery.status !== 'done') return s
  const need = roleNeeds(s)
  // The machines by name in the order they joined, and the ones that are connected.
  const names = [...new Set(s.machines.map(({ name }) => name))]
  const joinedAt = new Map(names.map((name, i): [string, number] => [name, i]))
  const byJoin = (a: string, b: string): number => (joinedAt.get(a) ?? 0) - (joinedAt.get(b) ?? 0)
  const connected = new Set(
    s.machines.filter(({ status }) => status === 'connected').map(({ name }) => name),
  )

  // What each role keeps: its machines, and for the roles with a need, the first ones that fill it.
  // The rest are given up.
  const roles = { ...s.fleet.roles }
  for (const role of MACHINE_ROLES) roles[role] = roles[role].filter((name) => joinedAt.has(name))
  const givenUp: string[] = []
  for (const role of WORK_ROLES) {
    givenUp.push(...roles[role].slice(need[role]))
    roles[role] = roles[role].slice(0, need[role])
  }
  givenUp.sort(byJoin)

  // Who can fill a gap, best first. The first failover machine that is connected is not one: it is
  // the one that stands in, and a machine ahead of it that is down could not. Only a machine that
  // is connected can take on work.
  const listed = new Set([...MACHINE_ROLES.flatMap((role) => roles[role]), ...givenUp])
  const idle = names.filter((name) => connected.has(name) && !listed.has(name))
  const standIn = roles.failover.find((name) => connected.has(name))
  const spare = roles.failover.filter((name) => name !== standIn).sort(byJoin)
  const fillers = [...givenUp, ...spare, ...idle].filter((name) => connected.has(name))
  let used = 0
  for (const role of WORK_ROLES) {
    const filling = fillers.slice(used, used + need[role] - roles[role].length)
    roles[role] = [...roles[role], ...filling]
    used += filling.length
  }

  // Whoever is left over waits as a failover machine, behind the ones already there.
  const taken = new Set(fillers.slice(0, used))
  roles.failover = [
    ...roles.failover.filter((name) => !taken.has(name)),
    ...[...givenUp, ...idle].filter((name) => !taken.has(name)),
  ]
  if (MACHINE_ROLES.every((role) => sameNames(roles[role], s.fleet.roles[role]))) return s
  return { ...s, fleet: { ...s.fleet, roles } }
}
