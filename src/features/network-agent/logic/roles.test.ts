import { beforeEach, expect, test } from 'vitest'
import type { FleetState, Machine, MachineRole, NetworkAgentState } from '../types'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { monitoredLoads } from './load'
import { setFlow } from './monitor'
import { MACHINE_ROLES, isMachineRole, roleFill, roleOf, settleRoles } from './roles'
import { roleNeeds } from './sizing'
import {
  ACME_ROLES, discovered, nameOf, named, pollEvery, raised, sampleReady, withStatus, withoutRoles,
} from './testStates'

beforeEach(() => localStorage.clear())

// A machine does one kind of work, its role, and the roles are given in a fixed order: SNMP polling
// until it has enough machines, then ping only, then flow, then syslog, then failover. The list is
// built from a record keyed by the type, so a role added to the type and left out of the record
// fails to compile. This pins what it holds and the order.
test('roles are given in the order SNMP polling, ping only, flow, syslog, failover', () => {
  expect(MACHINE_ROLES).toEqual(['snmp', 'ping', 'flow', 'syslog', 'failover'])
})

test.each(MACHINE_ROLES)('isMachineRole is true for %s', (role) => {
  expect(isMachineRole(role)).toBe(true)
})

// A saved value can be anything, so it takes `unknown`. The names that objects inherit are here
// because a check made with `in`, or by indexing a record, would let them through.
test.each<[what: string, v: unknown]>([
  ['another case', 'SNMP'],
  ['a space before', ' snmp'],
  ['a space after', 'flow '],
  ['no text', ''],
  ['another role', 'poller'],
  ['a name an object inherits', 'constructor'],
  ['__proto__', '__proto__'],
  ['a number', 1],
  ['null', null],
  ['nothing', undefined],
  ['a list', ['snmp']],
  ['an object', { role: 'snmp' }],
])('isMachineRole is false for %s', (_what, v) => {
  expect(isMachineRole(v)).toBe(false)
})

// Settling roles: the control plane gives each machine that has joined one role, SNMP polling,
// flow, syslog or failover, as machines join or the plan changes. The tests run on the presenter's
// sample with discovery done, whose plan asks for 12 SNMP machines, 8 flow, 2 syslog and 1
// failover, and give it machines of their own: plain 1 vCPU / 1 GB ones, named as the first is
// (nyc-netagent-01, -02, …) and in the order they joined. Nothing but the logic gives them a role.

const machine = (n: number, status: Machine['status'] = 'connected'): Machine => ({
  name: nameOf(n), vcpu: 1, memoryGb: 1, dockerVersion: '26.1', status, clusters: [],
})

// The sample with machines 1 to `count` joined and no role given yet.
const sampleWith = (count: number): NetworkAgentState => ({
  ...withoutRoles(discovered()),
  machines: Array.from({ length: count }, (_, i) => machine(i + 1)),
})

// The sample with all 23 machines joined and the roles given.
const acme = (): NetworkAgentState => settleRoles(sampleWith(23))

// The state with the next machine joined, before the roles are settled.
const joinOne = (
  s: NetworkAgentState, status: Machine['status'] = 'connected',
): NetworkAgentState => ({
  ...s, machines: [...s.machines, machine(s.machines.length + 1, status)],
})

// The state with some roles set by hand, for a state the rules alone would not leave.
const holding = (s: NetworkAgentState, roles: Partial<FleetState['roles']>): NetworkAgentState => ({
  ...s, fleet: { ...s.fleet, roles: { ...s.fleet.roles, ...roles } },
})

// Where machine `n` lands when machines join in order.
const landing = (n: number): { role: MachineRole; slot: number } => {
  if (n <= 12) return { role: 'snmp', slot: n - 1 }
  if (n <= 20) return { role: 'flow', slot: n - 13 }
  if (n <= 22) return { role: 'syslog', slot: n - 21 }
  return { role: 'failover', slot: 0 }
}

test('machines that join take roles in order', () => {
  // One machine at a time, with the roles settled after each: SNMP polling until it has its 12,
  // then flow's 8, then syslog's 2, then the failover machine. A role once given is not taken back.
  let s = sampleWith(0)
  for (let n = 1; n <= 23; n++) {
    s = settleRoles({ ...s, machines: [...s.machines, machine(n)] })
    for (let earlier = 1; earlier <= n; earlier++) {
      expect(roleOf(s, nameOf(earlier))).toEqual(landing(earlier))
    }
  }
  expect(s.fleet.roles).toEqual(ACME_ROLES)
  // All 23 at once give the same roles, since the machines are taken in the order they joined.
  expect(acme().fleet.roles).toEqual(ACME_ROLES)
})

test("a role's surplus becomes failover and comes back", () => {
  // Polling every device every 120 s halves the load, so SNMP polling needs 6 machines and not 12.
  // The other six wait as failover machines, behind -23, which stays the first. They go back to
  // their slots when polling is back to 60 s, and -23 is still the first failover machine.
  const slow = settleRoles(pollEvery(acme(), 120))

  expect(roleNeeds(slow).snmp).toBe(6)
  expect(slow.fleet.roles).toEqual({
    ...ACME_ROLES, snmp: named(1, 6), failover: [nameOf(23), ...named(7, 12)],
  })
  expect(settleRoles(pollEvery(slow, 60)).fleet.roles).toEqual(ACME_ROLES)
})

test('the first failover machine never fills a gap', () => {
  // Raising flow to 15,000 records a second needs a ninth flow machine. Nobody moves: -23 stands in
  // for any machine and so is not taken for a slot, which waits for a machine to join.
  const up = raised(acme())

  expect(roleNeeds(up).flow).toBe(9)
  expect(settleRoles(up)).toBe(up)
  expect(up.fleet.roles.flow).toEqual(named(13, 20))
  expect(up.fleet.roles.failover).toEqual(named(23))
})

test('a machine with no role fills the first gap', () => {
  // -24 joins when flow needs a ninth machine: it takes flow slot 8, and -23 stays failover.
  const joined = settleRoles(joinOne(raised(acme())))

  expect(roleOf(joined, nameOf(24))).toEqual({ role: 'flow', slot: 8 })
  expect(joined.fleet.roles).toEqual({ ...ACME_ROLES, flow: named(13, 20).concat(nameOf(24)) })
})

test('the first gap is the first in the order the roles are given', () => {
  // -05 has left, so SNMP polling is a machine short as flow is. The machine that joins goes to
  // SNMP polling, which is given first, and flow keeps waiting for the next. The slots close up
  // behind -05: -06 moves from slot 5 to slot 4, and the new machine takes the last.
  const start = raised(acme())
  const short = { ...start, machines: start.machines.filter(({ name }) => name !== nameOf(5)) }
  const joined = settleRoles({ ...short, machines: [...short.machines, machine(24)] })

  expect(roleOf(joined, nameOf(24))).toEqual({ role: 'snmp', slot: 11 })
  expect(roleOf(joined, nameOf(6))).toEqual({ role: 'snmp', slot: 4 })
  expect(joined.fleet.roles.flow).toEqual(named(13, 20))
})

// A machine that stops responding keeps its role: it is only down, and its slot is not given to
// another. A machine with no role is different, because a role given to a machine that is down
// would leave the work undone.
test('an offline machine keeps its slot', () => {
  const down = withStatus(acme(), 3, 'offline')

  expect(settleRoles(down)).toBe(down)
  expect(roleOf(down, nameOf(3))).toEqual({ role: 'snmp', slot: 2 })
})

test('a machine with no role takes a gap only while it is connected', () => {
  // -24 joins offline when flow needs a ninth machine, so the gap waits, and -24 has no role and is
  // not made a failover machine. It takes the flow slot once it connects.
  const waiting = settleRoles(joinOne(raised(acme()), 'offline'))

  expect(roleOf(waiting, nameOf(24))).toBeNull()
  expect(waiting.fleet.roles).toEqual(ACME_ROLES)
  const connected = settleRoles(withStatus(waiting, 24, 'connected'))
  expect(roleOf(connected, nameOf(24))).toEqual({ role: 'flow', slot: 8 })
})

test('a failover machine that is offline is passed over for a gap and stays failover', () => {
  // Flow needs a ninth machine. -24 is next in line but is down, so -25 takes the slot.
  const s = withStatus(holding(raised(sampleWith(25)), {
    ...ACME_ROLES, failover: [nameOf(23), nameOf(24), nameOf(25)],
  }), 24, 'offline')

  expect(settleRoles(s).fleet.roles).toEqual({
    ...ACME_ROLES, flow: [...named(13, 20), nameOf(25)], failover: [nameOf(23), nameOf(24)],
  })
})

test('the first failover machine that is connected never fills a gap, though one is down', () => {
  // Flow needs a ninth machine. -23 is first in the failover list but is down and could not stand
  // in for anything, so -24 is the failover machine that stands in: it stays, and the slot waits
  // for a machine to join.
  const s = withStatus(holding(raised(sampleWith(24)), {
    ...ACME_ROLES, failover: [nameOf(23), nameOf(24)],
  }), 23, 'offline')
  const settled = settleRoles(s)

  expect(settled.fleet.roles.flow).toEqual(named(13, 20))
  expect(roleOf(settled, nameOf(24))).toEqual({ role: 'failover', slot: 1 })
})

test('an offline machine its role has too many of waits as failover', () => {
  // SNMP polling needs 6 machines and not 12, and -09 is down when the other six are given up. It
  // is not lost: it joins the failover list with the rest, in the order they joined.
  const start = withStatus(acme(), 9, 'offline')
  const slow = settleRoles(pollEvery(start, 120))

  expect(slow.fleet.roles.failover).toEqual([nameOf(23), ...named(7, 12)])
  expect(roleOf(slow, nameOf(9))).toEqual({ role: 'failover', slot: 3 })
})

test('nothing settles before discovery is done', () => {
  // The first machine connects before discovery has run, and while it runs: not all the devices are
  // found, so what the plan needs is not known and the machine has no role. When discovery ends it
  // takes SNMP slot 0.
  const idle = sampleReady()
  const running = startDiscovery(idle)

  expect(idle.machines.map(({ name }) => name)).toEqual([nameOf(1)])
  expect(settleRoles(idle)).toBe(idle)
  expect(settleRoles(running)).toBe(running)
  expect(roleOf(running, nameOf(1))).toBeNull()
  const done = settleRoles(skipDiscovery(running))
  expect(roleOf(done, nameOf(1))).toEqual({ role: 'snmp', slot: 0 })
})

test('a settled state settles to itself', () => {
  const settled = acme()
  const none = sampleWith(0)

  expect(settleRoles(settled)).toBe(settled)
  expect(settleRoles(none)).toBe(none)
})

test('roleOf gives the role and slot of a machine, or null when it has none', () => {
  const s = acme()

  expect(roleOf(s, nameOf(1))).toEqual({ role: 'snmp', slot: 0 })
  expect(roleOf(s, nameOf(12))).toEqual({ role: 'snmp', slot: 11 })
  expect(roleOf(s, nameOf(13))).toEqual({ role: 'flow', slot: 0 })
  expect(roleOf(s, nameOf(22))).toEqual({ role: 'syslog', slot: 1 })
  expect(roleOf(s, nameOf(23))).toEqual({ role: 'failover', slot: 0 })
  expect(roleOf(s, nameOf(24))).toBeNull()
  // Machines that have joined but not been settled have none yet.
  expect(roleOf(sampleWith(3), nameOf(1))).toBeNull()
})

test('turning flow off releases its machines to failover, and on takes them back', () => {
  // The flow machines wait behind -23 as failover machines, so no machine holds a flow address. With
  // flow on again they go back to their slots, in the order they had. Discovery is done, so each
  // answer counts once step 2 is saved (applyLiveMonitor).
  const off = settleRoles(applyLiveMonitor(setFlow(acme(), false)))

  expect(roleNeeds(off).flow).toBe(0)
  expect(off.fleet.roles).toEqual({
    ...ACME_ROLES, flow: [], failover: [nameOf(23), ...named(13, 20)],
  })
  expect(settleRoles(applyLiveMonitor(setFlow(off, true))).fleet.roles).toEqual(ACME_ROLES)
})

test('a machine nothing needs waits as failover, and fills a gap when one opens', () => {
  const waiting = settleRoles(joinOne(acme()))
  expect(waiting.fleet.roles.failover).toEqual(named(23, 24))

  const up = settleRoles(raised(waiting))
  expect(roleOf(up, nameOf(24))).toEqual({ role: 'flow', slot: 8 })
  expect(up.fleet.roles.failover).toEqual(named(23))
})

// A gap can be filled from three places, tried in this order: machines given up by a role that has
// too many, failover machines beyond the first, and machines with no role. Each group goes in the
// order its machines joined.
test('a gap goes to a machine given up, then a failover one, then one with no role', () => {
  // Flow needs a ninth machine. -25 is one syslog has too many of, -24 is a failover machine beyond
  // the first and -26 has no role. -25 takes the slot, -24 stays, and -26 joins the failover list.
  const s = holding(raised(sampleWith(26)), {
    ...ACME_ROLES, syslog: [...named(21, 22), nameOf(25)], failover: [nameOf(23), nameOf(24)],
  })

  expect(settleRoles(s).fleet.roles).toEqual({
    ...ACME_ROLES,
    flow: [...named(13, 20), nameOf(25)],
    failover: [nameOf(23), nameOf(24), nameOf(26)],
  })
})

test('a failover machine beyond the first fills a gap before a machine with no role does', () => {
  const s = holding(raised(sampleWith(25)), {
    ...ACME_ROLES, failover: [nameOf(23), nameOf(24)],
  })

  expect(settleRoles(s).fleet.roles).toEqual({
    ...ACME_ROLES, flow: [...named(13, 20), nameOf(24)], failover: [nameOf(23), nameOf(25)],
  })
})

test('a name that is not a machine is dropped from its role, and the slots close up', () => {
  // -05 is no longer a machine. Its slot closes up, so -06 is in slot 4 now. Nobody takes the slot
  // at the end: the first failover machine is not taken for a gap, and no machine is free.
  const start = acme()
  const gone = { ...start, machines: start.machines.filter(({ name }) => name !== nameOf(5)) }
  const settled = settleRoles(gone)

  expect(settled.fleet.roles).toEqual({ ...ACME_ROLES, snmp: [...named(1, 4), ...named(6, 12)] })
  expect(roleOf(settled, nameOf(5))).toBeNull()
  expect(roleOf(settled, nameOf(6))).toEqual({ role: 'snmp', slot: 4 })
})

test('machines go to a gap in the order they joined, whatever role they come from', () => {
  // Flow needs a ninth machine. SNMP polling has -30 too many and syslog has -25, so by the order
  // of the roles -30 comes first, but -25 joined first and takes the slot. Likewise -24 joined
  // before -30, the failover machine that is not the first, and takes a slot before it.
  const snmpTooMany = holding(raised(sampleWith(30)), {
    ...ACME_ROLES, snmp: [...named(1, 12), nameOf(30)], syslog: [...named(21, 22), nameOf(25)],
  })
  expect(settleRoles(snmpTooMany).fleet.roles.flow).toEqual([...named(13, 20), nameOf(25)])

  const failoverTooMany = holding(raised(sampleWith(30)), {
    ...ACME_ROLES, failover: [nameOf(23), nameOf(30), nameOf(24)],
  })
  expect(settleRoles(failoverTooMany).fleet.roles).toEqual({
    ...ACME_ROLES,
    flow: [...named(13, 20), nameOf(24)],
    failover: [nameOf(23), nameOf(30), ...named(25, 29)],
  })
})

// How full each role is: what the plan needs of it, the machines that hold its slots, those of them
// that are connected, and the slots no machine holds yet.
test('roleFill counts the machines of each role against what the plan needs', () => {
  expect(roleFill(acme())).toEqual({
    snmp: { need: 12, held: 12, connected: 12, missing: 0 },
    ping: { need: 0, held: 0, connected: 0, missing: 0 },
    flow: { need: 8, held: 8, connected: 8, missing: 0 },
    syslog: { need: 2, held: 2, connected: 2, missing: 0 },
    failover: { need: 1, held: 1, connected: 1, missing: 0 },
  })
  // Only the first machine is in: it holds the first SNMP slot, and every other slot is missing.
  expect(roleFill(settleRoles(sampleWith(1)))).toEqual({
    snmp: { need: 12, held: 1, connected: 1, missing: 11 },
    ping: { need: 0, held: 0, connected: 0, missing: 0 },
    flow: { need: 8, held: 0, connected: 0, missing: 8 },
    syslog: { need: 2, held: 0, connected: 0, missing: 2 },
    failover: { need: 1, held: 0, connected: 0, missing: 1 },
  })
})

test('roleFill counts a machine that is down as holding its slot but not as connected', () => {
  // -15 keeps its flow slot while it is offline, so the slot is held and none is missing.
  expect(roleFill(withStatus(acme(), 15, 'offline')).flow).toEqual({
    need: 8, held: 8, connected: 7, missing: 0,
  })
})

test('roleFill shows the ninth flow machine missing until it joins', () => {
  // Raised to 15,000 records a second, flow needs 9. The failover machine is not taken for the
  // slot, so 8 hold slots and one is missing, until a machine joins and takes it.
  expect(roleFill(raised(acme())).flow).toEqual({ need: 9, held: 8, connected: 8, missing: 1 })
  const ninth = settleRoles(raised(joinOne(acme())))
  expect(roleFill(ninth).flow).toEqual({ need: 9, held: 9, connected: 9, missing: 0 })
})

test('roleFill counts only the slots the plan needs, and never a negative number missing', () => {
  // Flow turned off needs none, though the roles list its 8 machines until they are settled.
  // Discovery is done, so the answer counts once step 2 is saved (applyLiveMonitor).
  const off = applyLiveMonitor(setFlow(acme(), false))
  expect(off.fleet.roles.flow).toHaveLength(8)
  expect(roleFill(off).flow).toEqual({ need: 0, held: 0, connected: 0, missing: 0 })
  // Polling half as often needs 6 SNMP machines. The 6 after them hold no slot of the plan.
  const slow = pollEvery(acme(), 120)
  expect(slow.fleet.roles.snmp).toHaveLength(12)
  expect(roleFill(slow).snmp).toEqual({ need: 6, held: 6, connected: 6, missing: 0 })
})

// The Ping only role: 58 of the sample's PDUs moved to ping only, so the plan asks for a Ping only
// machine after the 12 SNMP ones: 12 + 1 + 8 + 2 + 1, which is 24 machines.
const pinging = (s: NetworkAgentState, devices = 58): NetworkAgentState => {
  const pdus = monitoredLoads(s).filter((l) => l.device.category === 'pdu').slice(0, devices)
  return { ...s, review: { ...s.review, pingOnly: pdus.map((l) => l.device.id) } }
}

test('the machine after the SNMP ones takes the ping role, and flow, syslog and failover follow', () => {
  let s = pinging(withoutRoles(discovered()))
  expect(roleNeeds(s)).toMatchObject({ snmp: 12, ping: 1, flow: 8, syslog: 2, failover: 1 })
  for (let n = 1; n <= 24; n++) s = settleRoles({ ...s, machines: [...s.machines, machine(n)] })
  expect(s.fleet.roles).toEqual({
    snmp: named(1, 12), ping: named(13), flow: named(14, 21), syslog: named(22, 23), failover: named(24),
  })
  expect(roleOf(s, nameOf(13))).toEqual({ role: 'ping', slot: 0 })
})

test('the Ping only gap waits for a machine to join, as the first failover machine is not taken', () => {
  // The 23 machines of the plan with no ping-only devices are all in, then 58 devices go ping only:
  // -23 stands in for any machine, so nobody moves and the Ping only slot is missing until -24 joins.
  const short = pinging(acme())
  expect(roleFill(short).ping).toEqual({ need: 1, held: 0, connected: 0, missing: 1 })
  expect(settleRoles(short)).toBe(short)
  const joined = settleRoles(joinOne(short))
  expect(roleFill(joined).ping).toEqual({ need: 1, held: 1, connected: 1, missing: 0 })
  expect(joined.fleet.roles).toEqual({ ...ACME_ROLES, ping: named(24) })
})

test('Ping only is given before flow when one machine joins to fill both gaps', () => {
  const both = pinging(raised(acme()))
  expect(roleNeeds(both)).toMatchObject({ ping: 1, flow: 9 })
  const joined = settleRoles(joinOne(both))
  expect(joined.fleet.roles.ping).toEqual(named(24))
  expect(joined.fleet.roles.flow).toEqual(named(13, 20))
})

test('a Ping only machine whose devices are pinged no more waits as failover', () => {
  let s = pinging(withoutRoles(discovered()))
  for (let n = 1; n <= 24; n++) s = settleRoles({ ...s, machines: [...s.machines, machine(n)] })
  const back = settleRoles(pinging(s, 0))
  expect(back.fleet.roles.ping).toEqual([])
  expect(back.fleet.roles.failover).toEqual(named(24).concat(nameOf(13)))
})

test('roleFill counts an offline Ping only machine as held and not connected', () => {
  let s = pinging(withoutRoles(discovered()))
  for (let n = 1; n <= 24; n++) s = settleRoles({ ...s, machines: [...s.machines, machine(n)] })
  expect(roleFill(withStatus(s, 13, 'offline')).ping).toEqual({
    need: 1, held: 1, connected: 0, missing: 0,
  })
})
