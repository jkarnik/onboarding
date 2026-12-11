import { beforeEach, expect, test } from 'vitest'
import type { FleetState, Machine, MachineRole, NetworkAgentState } from '../types'
import { setClusterFlow, setClusterFlowRate } from './clusterEdits'
import { clusterPlans } from './clusterPlan'
import { startRoles } from './containers'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { failMachine, failureBanners, failureClusters, putInOtherNetwork, workWaits } from './failover'
import { addEveryMachine, advanceJoining, joinMachine } from './joining'
import { monitoredLoads } from './load'
import { setFlow } from './monitor'
import { clusterMachines, placeClusters, placesOf } from './places'
import { joinReplacement, startReplacement } from './recovery'
import {
  MACHINE_ROLES, clusterRoleFill, isMachineRole, roleFill, roleOf, settleRoles, waitingWork,
} from './roles'
import { clusterAddresses } from './routing'
import { roleNeeds } from './sizing'
import {
  ACME_ROLES, changeCluster, dcFlow, dcJoined, dcLive, discovered, nameOf, named, pollEvery, raised,
  sampleReady, lastMachine, savedAs, settle, smallClusters, startedWithoutFailover, withClustersLive,
  withDataCenter, withFailoverMachine, withStatus, withoutRoles,
} from './testStates'
import { clusterTrapAddress } from './trapAddresses'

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

// A cluster's machines do only its work: its SNMP polling, then the flow and syslog it keeps on
// machines of its own, and never ping only, failover or a place of the setup's. These run on the
// sample with two clusters, West and North, live with the first machine in (withClustersLive), and
// with Data center keeping 4,000 flow records and 800 syslog messages a second and its machines
// joined after the first (dcJoined): k SNMP polling machines, then 3 for flow and 1 for syslog.

test('a machine named for a cluster polls it and does nothing else', () => {
  let s = joinMachine(withClustersLive(), { clusters: ['west'] })
  s = settleRoles(s)
  const name = lastMachine(s).name
  expect(clusterMachines(s, 'west')).toEqual([name])
  expect(roleOf(s, name)?.role).toBe('snmp')
  expect([
    ...s.fleet.roles.ping, ...s.fleet.roles.flow, ...s.fleet.roles.syslog, ...s.fleet.roles.failover,
  ]).not.toContain(name)
  // It fills West's place and none of the setup's.
  expect(clusterRoleFill(s, 'west').snmp).toEqual({ need: 1, held: 1, connected: 1, missing: 0 })
  expect(roleFill(s).snmp.held).toBe(1)
})

test("a cluster's machines take its SNMP polling, then its flow, then its syslog, and never failover", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines
  const fill = clusterRoleFill(s, 'data-center')
  expect([fill.snmp.connected, fill.flow.connected, fill.syslog.connected]).toEqual([k, 3, 1])
  const dc = clusterMachines(s, 'data-center')
  expect(dc).toHaveLength(k + 4)
  expect(s.fleet.roles.flow).toEqual(dc.slice(k, k + 3))
  expect(s.fleet.roles.syslog).toEqual([dc[k + 3]])
  expect(s.fleet.roles.failover.some((name) => dc.includes(name))).toBe(false)
})

test('one machine more than the cluster needs holds no role', () => {
  const s = joinMachine(dcJoined(), { clusters: ['data-center'] })
  expect(roleOf(s, lastMachine(s).name)).toBeNull()
  expect(settleRoles(s)).toBe(s)
})

test('a machine left over takes the first place its cluster is short of', () => {
  // Data center's first flow machine is no longer a machine: its place closes up, and the machine
  // left over takes the gap at the end, never a place of the setup's.
  const s = joinMachine(dcJoined(), { clusters: ['data-center'] })
  const spare = lastMachine(s).name, [gone, ...rest] = s.fleet.roles.flow
  const short = settleRoles({ ...s, machines: s.machines.filter(({ name }) => name !== gone) })
  expect(short.fleet.roles.flow).toEqual([...rest, spare])
  expect(roleFill(short).flow.held).toBe(0)
})

test("clusterRoleFill counts a cluster's places against its plan, and nothing for an id not in force", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines
  expect(clusterRoleFill(s, 'data-center')).toEqual({
    snmp: { need: k, held: k, connected: k, missing: 0 },
    flow: { need: 3, held: 3, connected: 3, missing: 0 },
    syslog: { need: 1, held: 1, connected: 1, missing: 0 },
  })
  // A machine that is down keeps its place: held, and not connected. Machine 2 is Data center's first.
  expect(clusterRoleFill(withStatus(s, 2, 'offline'), 'data-center').snmp).toEqual({
    need: k, held: k, connected: k - 1, missing: 0,
  })
  expect(clusterRoleFill(withDataCenter(), 'data-center').flow).toEqual({
    need: 3, held: 0, connected: 0, missing: 3,
  })
  const none = { need: 0, held: 0, connected: 0, missing: 0 }
  expect(clusterRoleFill(s, 'mars')).toEqual({ snmp: none, flow: none, syslog: none })
})

test("a machine named for two clusters polls both and takes neither's flow", () => {
  // West keeps 500 flow records a second on a machine of its own. The machine named for West and
  // North is the one SNMP polling machine of each, and West's flow waits for a machine named for
  // West alone. Put in West's flow place by hand, it goes back to polling. West and North take a /25
  // each here, 232 devices together, so the machine they share takes them both (at 23% of what it
  // takes): a machine named for West alone is for its flow, and only one the clusters have outgrown
  // is passed over for it (the next test).
  const keepFlow = (t: NetworkAgentState) => changeCluster(
    t, 'west', { flow: true, flowRate: '500', targetsText: '10.64.60.0/25' },
  )
  const fitting = (t: NetworkAgentState) =>
    changeCluster(keepFlow(t), 'north', { targetsText: '10.64.60.128/25' })
  const shared = joinMachine(withClustersLive(fitting), { clusters: ['west', 'north'] })
  const name = lastMachine(shared).name
  expect(roleOf(shared, name)?.role).toBe('snmp')
  expect(clusterRoleFill(shared, 'west').snmp).toMatchObject({ need: 1, connected: 1 })
  expect(clusterRoleFill(shared, 'north').snmp).toMatchObject({ need: 1, connected: 1 })
  expect(clusterRoleFill(shared, 'west').flow).toMatchObject({ need: 1, connected: 0, missing: 1 })
  const own = joinMachine(shared, { clusters: ['west'] })
  expect(own.fleet.roles.flow).toEqual([lastMachine(own).name])

  const snmp = shared.fleet.roles.snmp.filter((n) => n !== name)
  const back = settleRoles(holding(shared, { snmp, flow: [name] }))
  expect(roleOf(back, name)?.role).toBe('snmp')
  expect(back.fleet.roles.flow).toEqual([])
})

test("a machine named for one of two clusters that outgrew their shared machine polls for it first", () => {
  // West (868 devices) and North (852) on one machine are at 167% of what it takes, the condition
  // that raises "need more than this machine takes" (roleCapacity.ts). Then the machine named for
  // West alone is West's own and takes its SNMP polling, as that alert asks, and the shared machine
  // goes on polling North; West's flow waits for the next machine named for West alone.
  const keepFlow = (t: NetworkAgentState) => changeCluster(t, 'west', { flow: true, flowRate: '500' })
  const shared = joinMachine(withClustersLive(keepFlow), { clusters: ['west', 'north'] })
  const own = joinMachine(shared, { clusters: ['west'] })
  expect(roleOf(own, lastMachine(own).name)?.role).toBe('snmp')
  expect(placesOf(own, 'snmp', 'west')[0]).toBe(roleOf(own, lastMachine(own).name)?.slot)
  expect(own.fleet.roles.flow).toEqual([])
  const flow = joinMachine(own, { clusters: ['west'] })
  expect(flow.fleet.roles.flow).toEqual([lastMachine(flow).name])
})

test("a cluster's machine its polling has too many of fills its flow gap before one with no role", () => {
  // By hand: the machine left over polls past what Data center needs, and the first flow machine has
  // no role. The one given up takes the gap, though it joined last, and the other holds no role,
  // never failover.
  const s = joinMachine(dcJoined(), { clusters: ['data-center'] })
  const spare = lastMachine(s).name, [first, ...rest] = s.fleet.roles.flow
  expect(roleOf(s, spare)).toBeNull()
  expect(clusterMachines(s, 'data-center')).toContain(first)
  const settled = settleRoles(holding(s, { snmp: [...s.fleet.roles.snmp, spare], flow: rest }))
  expect(settled.fleet.roles.snmp).toEqual(s.fleet.roles.snmp)
  expect(settled.fleet.roles.flow).toEqual([...rest, spare])
  expect(roleOf(settled, first)).toBeNull()
  expect(settled.fleet.roles.failover).toEqual([])
})

test("a failed cluster machine's place stays its cluster's while the failover machine stands in", () => {
  // A machine with no cluster joins as the failover machine, monitoring starts, and Data center's
  // first flow machine fails: the failover machine takes its place, and the failed machine waits in
  // no role, as a cluster's machine never waits as failover. The place is Data center's still.
  const live = startRoles(withFailoverMachine(joinMachine(dcJoined())))
  const [standIn] = live.fleet.roles.failover, [failed] = live.fleet.roles.flow
  const settled = settleRoles(failMachine(live, failed))
  expect(settled.fleet.roles.flow[0]).toBe(standIn)
  expect(placeClusters(settled, 'flow', 0)).toEqual(['data-center'])
  expect(roleOf(settled, failed)).toBeNull()
  expect(clusterRoleFill(settled, 'data-center').flow).toMatchObject({ need: 3, held: 3, connected: 3 })
  expect(roleFill(settled).flow.held).toBe(0)
  expect(settleRoles(settled)).toBe(settled)
})

test("the setup's machines settle over its own places, around a cluster's", () => {
  // Machines with no cluster join after Data center's: they fill the setup's SNMP polling, then its
  // flow and syslog, after Data center's places, which keep theirs, and the last one left over waits
  // as the failover machine.
  const dc = dcJoined()
  const setup = Object.values(roleNeeds(dc)).reduce((sum, n) => sum + n, 0)
  let s = dc
  for (let i = 1; i < setup; i++) s = joinMachine(s)
  expect(placesOf(s, 'snmp', 'data-center')).toEqual(placesOf(dc, 'snmp', 'data-center'))
  expect(s.fleet.roles.flow.slice(0, 3)).toEqual(dc.fleet.roles.flow)
  const fill = roleFill(s)
  expect(MACHINE_ROLES.every((role) => fill[role].connected === fill[role].need)).toBe(true)
  expect(clusterRoleFill(s, 'data-center')).toEqual(clusterRoleFill(dc, 'data-center'))
  expect(s.fleet.roles.failover).toEqual([lastMachine(s).name])
  expect(settleRoles(s)).toBe(s)
})

// withDataCenter with every machine its plan needs joined by the Demo's queue, the setup's first and
// then Data center's, and monitoring started: in each role the setup's places come ahead of Data
// center's. Flow is the setup's five machines, then Data center's three. A start that is refused
// fails the test, as a fixture that is quietly not live would pass for the wrong reason. The
// machines join one at a time, which takes seconds on a busy machine, so its tests allow 20 seconds.
function everyMachineLive(): NetworkAgentState {
  let s = addEveryMachine(withDataCenter())
  while (s.fleet.joining > 0) s = advanceJoining(s)
  const live = startRoles(s)
  if (!live.golive.started) throw new Error('the demo with Data center could not start monitoring')
  return live
}

test("a stand-in's place stays its cluster's when a place ahead of it closes up", () => {
  // Data center's second flow machine fails and the failover machine takes its place, the seventh.
  // Step 2 then expects 10,000 flow records a second, of which Data center keeps 4,000, so the
  // setup's own machines carry 6,000 and need four: its fifth place is given up, and the places behind
  // it close up. The stand-in moves to the sixth, its takeover with it, so the place is still Data
  // center's, on the next settling too.
  const live = everyMachineLive()
  expect(placesOf(live, 'flow', 'data-center')).toEqual([5, 6, 7])
  const [standIn] = live.fleet.roles.failover, failed = live.fleet.roles.flow[6]
  const down = failMachine(live, failed)
  expect(down.fleet.roles.flow[6]).toBe(standIn)
  const fewer = savedAs(down, { flowRate: '10000' })
  expect(roleNeeds(fewer).flow).toBe(4)
  const once = settleRoles(fewer)
  expect(once.fleet.roles.flow[5]).toBe(standIn)
  expect(placeClusters(once, 'flow', 5)).toEqual(['data-center'])
  expect(once.recovery.takeovers).toMatchObject([{ failed, by: standIn, role: 'flow', slot: 5 }])
  expect(clusterRoleFill(once, 'data-center').flow).toMatchObject({ need: 3, held: 3, connected: 3 })
  expect(roleFill(once).flow).toMatchObject({ need: 4, held: 4 })
  expect(settleRoles(once)).toBe(once)
}, 20_000)

test("a stand-in's takeover moves with its place when a name ahead of it is dropped", () => {
  // By hand: a machine of no cluster stands in for Data center's third flow machine, which is down,
  // and a name that is no machine heads the flow list. The name is dropped and the places close up:
  // the stand-in's place, and its takeover, go from the fourth to the third, still Data center's.
  const dc = joinMachine(dcJoined())
  const standIn = lastMachine(dc).name, [f1, f2, f3] = dc.fleet.roles.flow
  const snmp = dc.fleet.roles.snmp.filter((name) => name !== standIn)
  const held = holding(dc, { snmp, flow: ['no-such-machine', f1, f2, standIn], failover: [f3] })
  const s: NetworkAgentState = {
    ...held,
    machines: held.machines.map((m) => (m.name === f3 ? { ...m, status: 'offline' as const } : m)),
    recovery: {
      ...held.recovery, failed: [f3],
      takeovers: [{ failed: f3, by: standIn, role: 'flow', slot: 3, version: null, when: null }],
    },
  }
  expect(placeClusters(s, 'flow', 3)).toEqual(['data-center'])
  const once = settleRoles(s)
  expect(once.fleet.roles.flow).toEqual([f1, f2, standIn])
  expect(placeClusters(once, 'flow', 2)).toEqual(['data-center'])
  expect(once.recovery.takeovers).toMatchObject([{ failed: f3, by: standIn, role: 'flow', slot: 2 }])
  expect(clusterRoleFill(once, 'data-center').flow).toMatchObject({ need: 3, held: 3, connected: 3 })
  expect(settleRoles(once)).toBe(once)
})

test("a stand-in whose place is given up stands in no more, and the place it fills is the setup's", () => {
  // Data center's third flow machine fails and the failover machine takes its place, the eighth.
  // Data center then keeps 3,000 flow records a second and needs two flow machines, so that place is
  // given up, and the setup's own machines, which now carry the other 1,000 too, need a sixth. The
  // failover machine fills it at the end of the list, the eighth place again: its takeover is over,
  // so the place is the setup's and the failed machine has no work that waits. Data center's own
  // machines carry its flow now, and its banner says so, as for a place another of them took.
  const live = everyMachineLive()
  const [standIn] = live.fleet.roles.failover, failed = live.fleet.roles.flow[7]
  const down = failMachine(live, failed)
  expect(down.fleet.roles.flow[7]).toBe(standIn)
  const fewer = applyLiveMonitor(setClusterFlowRate(down, 'data-center', '3000'))
  expect(clusterPlans(fewer)[0].flowMachines).toBe(2)
  expect(roleNeeds(fewer).flow).toBe(6)
  const once = settleRoles(fewer)
  expect(once.fleet.roles.flow[7]).toBe(standIn)
  expect(placeClusters(once, 'flow', 7)).toEqual([])
  expect(once.recovery.takeovers).toEqual([])
  expect(roleOf(once, failed)).toBeNull()
  expect(failureBanners(once)).toEqual([
    `Data center's machine ${failed} is down. Another of Data center's machines took over its work.`,
  ])
  expect(roleFill(once).flow).toMatchObject({ need: 6, held: 6, connected: 6 })
  expect(clusterRoleFill(once, 'data-center').flow).toMatchObject({ need: 2, held: 2, connected: 2 })
  expect(settleRoles(once)).toBe(once)
}, 20_000)

test("the setup's failover machine whose place the plan drops stands in no more", () => {
  // By hand, with no cluster and monitoring started: the failover machine stands in for the flow
  // machine, which is down. While the place stays, nothing changes. Step 2 then turns flow off, so
  // the plan drops the place: the takeover ends, the failover machine fills the gap in SNMP polling,
  // and the failed machine's banner says it had no work to move, as it says for a slot the plan drops.
  const s0 = joinMachine(joinMachine(discovered()))
  const failed = nameOf(2), standIn = nameOf(3)
  const held = holding(s0, { snmp: [nameOf(1)], flow: [standIn], failover: [failed] })
  const s: NetworkAgentState = {
    ...held,
    machines: held.machines.map((m) => (m.name === failed ? { ...m, status: 'offline' as const } : m)),
    golive: { ...held.golive, started: true },
    recovery: {
      ...held.recovery, failed: [failed],
      takeovers: [{ failed, by: standIn, role: 'flow', slot: 0, version: null, when: null }],
    },
  }
  expect(settleRoles(s)).toBe(s)
  const once = settleRoles(savedAs(s, { flow: false }))
  expect(once.fleet.roles.flow).toEqual([])
  expect(once.fleet.roles.snmp).toEqual([nameOf(1), standIn])
  expect(once.recovery.takeovers).toEqual([])
  expect(failureBanners(once)).toEqual([`${failed} stopped responding. It had no work to move.`])
  expect(settleRoles(once)).toBe(once)
})

// The failover machine stands in at a cluster's place only until the cluster has a machine again
// (spec §4 Failover). Settling gives the place to a connected machine of the cluster with no role
// before anything else, and the failover machine goes back to the end of the failover list. While it
// stands in it is still the setup's failover machine, so the setup's failover reads full and Add every
// machine queues none for it. On Data center's setup, live (dcLive), built once and shared: building
// it ticks through discovery and 24 joins, and no test changes it.
let dcBuilt: NetworkAgentState | undefined
function dc(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}

test('another machine for the cluster takes the place from the failover machine', () => {
  const s = dc(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const joined = joinMachine(failMachine(s, f0), { clusters: ['data-center'] })
  expect(clusterAddresses(joined, 'data-center').flow[0].holder).toBe(lastMachine(joined).name)
  expect(joined.fleet.roles.failover).toContain(standIn)
  // The failed machine's banner keeps Data center's name and says its work is taken. Nothing waits,
  // so no command goes under it (failureClusters), and it goes once the machine is back.
  expect(failureBanners(joined)).toEqual([
    `Data center's machine ${f0} is down. Another of Data center's machines took over its work.`,
  ])
  expect(failureClusters(joined, f0)).toEqual([])
  expect(roleOf(joinReplacement(startReplacement(joined, f0)), f0)).toBeNull()
  expect(failureBanners(joinReplacement(startReplacement(joined, f0)))).toEqual([])
})

test("the takeover ends when the cluster's machine takes the place, and a machine of no cluster never does", () => {
  const s = dc(), [f0] = dcFlow(s), standIn = s.fleet.roles.failover[0]
  const failed = failMachine(s, f0)
  // A machine of no cluster is the setup's: it waits as a second failover machine, and the failover
  // machine still stands in at Data center's place.
  const setupJoins = joinMachine(failed)
  expect(setupJoins.fleet.roles.failover).toEqual([lastMachine(setupJoins).name])
  expect(clusterAddresses(setupJoins, 'data-center').flow[0].holder).toBe(standIn)
  expect(setupJoins.recovery.takeovers).toMatchObject([{ failed: f0, by: standIn }])
  // Data center's machine takes the place: the failover machine stands in no more, so the takeover goes.
  const dcJoins = joinMachine(failed, { clusters: ['data-center'] })
  expect(dcJoins.fleet.roles.failover).toEqual([standIn])
  expect(dcJoins.recovery.takeovers).toEqual([])
  expect(settleRoles(dcJoins)).toBe(dcJoins)
})

test("roleFill counts the failover machine standing in at a cluster's place as the setup's failover machine", () => {
  const s = dc(), [f0] = dcFlow(s)
  const failed = failMachine(s, f0)
  expect(failed.fleet.roles.failover).toEqual([])
  const full = { need: 1, held: 1, connected: 1, missing: 0 }
  expect(roleFill(failed).failover).toEqual(full)
  expect(addEveryMachine(failed)).toBe(failed)
  // Back on the list once Data center's machine has the place, it counts there, and once.
  expect(roleFill(joinReplacement(startReplacement(failed, f0))).failover).toEqual(full)
})

// A cluster's machine fails and its work waits, because no failover machine took it over: a flow or
// syslog place of a cluster in another network, which the failover machine can't take, or no failover
// machine free. The banner says "set up another machine for <cluster>", and that works (spec §4
// Failover, Ruling Q26): a connected machine named for the cluster that holds no role takes the
// waiting place at its index, as a replacement does, whether it joined after the failure or was
// there already. The setup's own machines keep revision 2's rule. On Data center's setup, live
// (dc), with Data center put in another network.
const away = (): NetworkAgentState => putInOtherNetwork(dc(), 'data-center')

const SPARE_TOOK = (name: string): string =>
  `Data center's machine ${name} is down. Another of Data center's machines took over its work.`

test("a machine set up for the cluster takes the place of its flow machine in another network", () => {
  const s = away(), [f0, f1] = dcFlow(s)
  const failed = failMachine(s, f0)
  expect(waitingWork(failed)).toEqual([f0])
  const joined = joinMachine(failed, { clusters: ['data-center'] })
  const spare = lastMachine(joined).name
  // It holds the place at the same index, so the address stays with the slot, and now it is live.
  expect(joined.fleet.roles.flow.slice(0, 2)).toEqual([spare, f1])
  expect(clusterAddresses(joined, 'data-center').flow[0]).toMatchObject({ ip: '10.30.1.31', holder: spare, live: true })
  expect(roleOf(joined, f0)).toBeNull()
  expect(waitingWork(joined)).toEqual([])
  expect(workWaits(joined)).toBe(false)
  expect(failureBanners(joined)).toEqual([SPARE_TOOK(f0)])
  expect(failureClusters(joined, f0)).toEqual([])
  expect(joined.fleet.roles.failover).toEqual(s.fleet.roles.failover)
  expect(settleRoles(joined)).toBe(joined)
})

test('a connected spare of the cluster takes the place at the next settling', () => {
  const spared = joinMachine(away(), { clusters: ['data-center'] })
  const spare = lastMachine(spared).name, [f0] = dcFlow(spared)
  expect(roleOf(spared, spare)).toBeNull()
  const failed = failMachine(spared, f0)
  expect(roleOf(failed, f0)?.role).toBe('flow')
  const settled = settleRoles(failed)
  expect(roleOf(settled, spare)).toEqual({ role: 'flow', slot: roleOf(failed, f0)!.slot })
  expect(waitingWork(settled)).toEqual([])
  expect(settleRoles(settled)).toBe(settled)
})

test('a connected spare takes a waiting SNMP polling place, and the trap address with it', () => {
  // With the failover machine down, Data center's first machine, which holds its trap address, fails
  // and its polling waits. The spare takes the place, so the traps are received again.
  const spared = joinMachine(dc(), { clusters: ['data-center'] })
  const spare = lastMachine(spared).name
  const [first] = clusterMachines(spared, 'data-center')
  const failed = failMachine(failMachine(spared, spared.fleet.roles.failover[0]), first)
  expect(waitingWork(failed)).toEqual([first])
  expect(clusterTrapAddress(failed, 'data-center')).toMatchObject({ holder: first, live: false })
  const settled = settleRoles(failed)
  expect(settled.fleet.roles.snmp[roleOf(failed, first)!.slot]).toBe(spare)
  expect(clusterTrapAddress(settled, 'data-center')).toMatchObject({ holder: spare, live: true })
  expect(roleOf(settled, first)).toBeNull()
  expect(waitingWork(settled)).toEqual([])
  expect(failureBanners(settled)[1]).toBe(SPARE_TOOK(first))
  expect(settleRoles(settled)).toBe(settled)
})

test("a spare setup machine doesn't take a failed setup machine's place, and a cluster's spare doesn't either", () => {
  // Acme as a simple setup, with no failover machine, loses -01. A machine that joins goes to the
  // failover list and leaves the place to its replacement.
  const failed = failMachine(startedWithoutFailover(), nameOf(1))
  const spare = settleRoles(joinOne(failed))
  expect(roleOf(spare, nameOf(1))).toEqual({ role: 'snmp', slot: 0 })
  expect(spare.fleet.roles.failover).toEqual([lastMachine(spare).name])
  expect(waitingWork(spare)).toEqual([nameOf(1)])
  expect(failureBanners(spare)[0]).toContain('waits for a replacement')
  // Data center's spare takes no place of the setup's either.
  const dcSpare = joinMachine(dc(), { clusters: ['data-center'] })
  const setupSnmp = dcSpare.fleet.roles.snmp.find((n) => !clusterMachines(dcSpare, 'data-center').includes(n))!
  const down = failMachine(failMachine(dcSpare, dcSpare.fleet.roles.failover[0]), setupSnmp)
  const settled = settleRoles(down)
  expect(roleOf(settled, lastMachine(settled).name)).toBeNull()
  expect(waitingWork(settled)).toEqual([setupSnmp])
})

test('the failed machine that comes back after its place was taken holds no role', () => {
  const joined = joinMachine(failMachine(away(), dcFlow(away())[0]), { clusters: ['data-center'] })
  const [f0] = joined.recovery.failed
  const back = joinReplacement(startReplacement(joined, f0))
  expect(back.recovery.failed).toEqual([])
  expect(back.machines.find(({ name }) => name === f0)?.status).toBe('connected')
  expect(roleOf(back, f0)).toBeNull()
  expect(failureBanners(back)).toEqual([])
  expect(settleRoles(back)).toBe(back)
})

test('a machine named for one of two sharing clusters leaves their place waiting, and one named for both takes it', () => {
  // Two small clusters one machine takes together. Their shared machine fails, with no failover
  // machine: a spare for one of them can't do the place's work for the other, so it waits on.
  const live = settle(startRoles(smallClusters()))
  const [one, other] = clusterPlans(live).map(({ cluster }) => cluster.id)
  const shared = joinMachine(live, { clusters: [one, other] })
  const [name] = clusterMachines(shared, one)
  const failed = failMachine(shared, name)
  const alone = joinMachine(joinMachine(failed, { clusters: [one] }), { clusters: [other] })
  expect(waitingWork(alone)).toEqual([name])
  expect(roleOf(alone, lastMachine(alone).name)).toBeNull()
  const both = joinMachine(alone, { clusters: [one, other] })
  expect(roleOf(both, name)).toBeNull()
  expect(roleOf(both, lastMachine(both).name)?.role).toBe('snmp')
  expect(waitingWork(both)).toEqual([])
  expect(settleRoles(both)).toBe(both)
})

// A spare named for both of two small clusters takes the waiting place of one cluster's own machine,
// which widens the place to both. The other cluster's own machine is then more than it needs, and the
// same settling gives it up, so the state settles to itself (Q26). On Stores north and Stores south,
// which one machine takes together (smallClusters), with no failover machine.
function storesOf(): { live: NetworkAgentState; one: string; other: string } {
  const live = settle(startRoles(smallClusters()))
  const [one, other] = clusterPlans(live).map(({ cluster }) => cluster.id)
  return { live, one, other }
}

test("a spare named for both clusters takes one cluster's waiting place, and the other's own machine is given up at once", () => {
  const { live, one, other } = storesOf()
  const [first] = live.fleet.roles.snmp
  const withOwn = joinMachine(joinMachine(live, { clusters: [one] }), { clusters: [other] })
  const [ownOne, ownOther] = [one, other].map((id) => clusterMachines(withOwn, id)[0])
  const spared = joinMachine(withOwn, { clusters: [one, other] })
  const spare = lastMachine(spared).name
  expect(roleOf(spared, spare)).toBeNull()
  const settled = settleRoles(failMachine(spared, ownOne))
  expect(settled.fleet.roles.snmp).toEqual([first, spare])
  expect([ownOne, ownOther].map((name) => roleOf(settled, name))).toEqual([null, null])
  expect(waitingWork(settled)).toEqual([])
  expect(settleRoles(settled)).toBe(settled)
})

test("a machine named for both clusters that joins after the failure leaves the roles settled", () => {
  const { live, one, other } = storesOf()
  const [first] = live.fleet.roles.snmp
  const withOwn = joinMachine(joinMachine(live, { clusters: [one] }), { clusters: [other] })
  const [ownOne, ownOther] = [one, other].map((id) => clusterMachines(withOwn, id)[0])
  const failed = failMachine(withOwn, ownOne)
  expect(waitingWork(failed)).toEqual([ownOne])
  const joined = joinMachine(failed, { clusters: [one, other] })
  expect(joined.fleet.roles.snmp).toEqual([first, lastMachine(joined).name])
  expect([ownOne, ownOther].map((name) => roleOf(joined, name))).toEqual([null, null])
  expect(waitingWork(joined)).toEqual([])
  expect(settleRoles(joined)).toBe(joined)
})

// The kinds a cluster's own machines have held since go live (`fleet.heldKinds`): the Overview and a
// removal say from it where the cluster's devices point once a kind moves back, as the baseline can't
// say it for a cluster added after go live.
test("a cluster's own flow and syslog machines are recorded once monitoring has started, and not before", () => {
  const joined = settle(dcJoined())
  expect(joined.golive.started).toBe(false)
  expect(joined.fleet.heldKinds).toEqual({})
  expect(dcLive().fleet.heldKinds).toEqual({ 'data-center': ['flow', 'syslog'] })
})

test('a cluster with no flow or syslog of its own, and the setup, have nothing recorded', () => {
  const s = settle(joinMachine(withClustersLive(), { clusters: ['west'] }))
  expect(s.fleet.heldKinds).toEqual({})
})

test('the kinds stay recorded when the cluster gives the places up, even in the settling that does it', () => {
  // Started and not yet settled, so nothing is recorded; the one settling that gives the flow machines
  // up still sees them hold their places.
  const started = startRoles(settle(dcJoined()))
  expect(started.fleet.heldKinds).toEqual({})
  const moved = applyLiveMonitor(setClusterFlow(started, 'data-center', false))
  const after = settleRoles(moved)
  expect(after.fleet.roles.flow).toEqual([])
  expect(after.fleet.heldKinds).toEqual({ 'data-center': ['flow', 'syslog'] })
  // Another settling, and one with its flow back on, change nothing of it.
  expect(settleRoles(after)).toBe(after)
  expect(settle(applyLiveMonitor(setClusterFlow(after, 'data-center', true))).fleet.heldKinds)
    .toEqual({ 'data-center': ['flow', 'syslog'] })
})
