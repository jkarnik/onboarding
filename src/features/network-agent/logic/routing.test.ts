import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { clusterPlans } from './clusterPlan'
import { canStartRoles, machineShare, startRoles } from './containers'
import { applyLiveMonitor } from './discovery'
import { joinMachine } from './joining'
import { setFlow, setFlowRate, setSyslog } from './monitor'
import { clusterMachines } from './places'
import {
  ADDRESS_PORTS, addressIp, addressOfMachine, addressSpan, addresses, clusterAddresses, routing,
} from './routing'
import type { AddressInfo } from './routing'
import { roleNeeds } from './sizing'
import type { DataKind } from './sizing'
import {
  dcJoined, discovered, fleetOf, lastMachine, named, nameOf, raised, sampleReady, savedAs,
  withClustersLive, withDataCenter, withStatus,
} from './testStates'

beforeEach(() => localStorage.clear())

// Step 6's and the Overview's diagrams of flow and syslog, and the addresses they show: each flow
// and syslog machine receives at an address of its own, by the slot it holds, and each device is
// pointed at one of them. What the diagrams draw is worked out from the state. The tests run on the
// presenter's sample with discovery done, whose plan asks for 23 machines: 12 SNMP polling, 8 flow
// (-13 to -20 at 10.20.0.31 to 10.20.0.38 UDP 9995), 2 syslog (-21 and -22 at 10.20.0.41 and
// 10.20.0.42 UDP 514) and 1 failover. Machines join in order, as in the Demo, each given its role
// as it joins. With discovery done an answer of step 2 counts once step 2 is saved, so a test that
// changes one saves it as step 2's button does (applyLiveMonitor), or with savedAs for the one answer
// the button refuses: a Yes with no number.

// A slot's address as the addresses list it, on `holder` and live unless said: the first ten slots
// of flow are 10.20.0.31 to 10.20.0.40 UDP 9995, and syslog's 10.20.0.41 to 10.20.0.50 UDP 514.
function slotAddress(kind: DataKind, slot: number, holder: string, live = true) {
  const ip = `10.20.0.${(kind === 'flow' ? 31 : 41) + slot}`
  const port = kind === 'flow' ? 9995 : 514
  return { kind, slot, address: `${ip} UDP ${port}`, ip, port, holder, live }
}

// A machine of a diagram: its holder, its share, and the address of the slot it holds.
function drawn(kind: DataKind, slot: number, holder: string, share: string, live = true) {
  return { name: holder, share, address: slotAddress(kind, slot, holder, live) }
}

test('each flow machine receives at its own address, by slot', () => {
  // The first 12 machines poll SNMP, so no flow slot is held and there is no flow address yet.
  expect(addresses(fleetOf(12)).flow).toEqual([])
  // -13 is the first flow machine: it holds slot 0 and its address, live once it has connected.
  expect(addresses(fleetOf(13)).flow).toEqual([{
    kind: 'flow', slot: 0, address: '10.20.0.31 UDP 9995', ip: '10.20.0.31', port: 9995,
    holder: nameOf(13), live: true,
  }])
  // Each flow machine that joins takes the next slot and its address: -13 to -20 at .31 to .38.
  const eight = named(13, 20).map((holder, slot) => slotAddress('flow', slot, holder))
  expect(addresses(fleetOf(20)).flow).toEqual(eight)
  expect(addresses(fleetOf(23)).flow).toEqual(eight)
  // A machine that is down keeps its address, which is not live while it is down, and the others
  // keep theirs.
  const down = withStatus(fleetOf(20), 15, 'offline')
  expect(addresses(down).flow).toEqual(
    eight.map((info) => (info.slot === 2 ? { ...info, live: false } : info)),
  )
  expect(addresses(withStatus(down, 15, 'connected')).flow).toEqual(eight)
})

test('an 11th flow machine holds the first address of the overflow block', () => {
  // 18,000 records a second is more than ten machines take, so the plan asks for an 11th. The
  // machines that join take the slots in order, and the 11th, -23, takes slot 10.
  let s = applyLiveMonitor(setFlowRate(discovered(), '18,000'))
  expect(roleNeeds(s).flow).toBe(11)
  for (let n = 1; n < 26; n++) s = joinMachine(s)

  const { flow } = addresses(s)
  expect(flow).toHaveLength(11)
  expect(flow[9]).toEqual(slotAddress('flow', 9, nameOf(22)))
  expect(flow[10]).toEqual({
    kind: 'flow', slot: 10, address: '10.22.0.1 UDP 9995', ip: '10.22.0.1', port: 9995,
    holder: nameOf(23), live: true,
  })
  expect(addressOfMachine(s, nameOf(23))).toEqual(flow[10])
  expect(addressSpan(flow)).toBe('10.20.0.31 to 10.20.0.40, 10.22.0.1 UDP 9995')
})

test('each syslog machine receives at its own address', () => {
  expect(addresses(fleetOf(20)).syslog).toEqual([])
  // -21 and -22 hold syslog's two slots, at 10.20.0.41 and 10.20.0.42 UDP 514.
  const two = [slotAddress('syslog', 0, nameOf(21)), slotAddress('syslog', 1, nameOf(22))]
  expect(addresses(fleetOf(22)).syslog).toEqual(two)
  // The failover machine, which joins after them, holds none.
  expect(addresses(fleetOf(23)).syslog).toEqual(two)
})

test('no address before roles are given', () => {
  // The first machine has joined, but discovery has not ended, so no role is given.
  const early = sampleReady()

  expect(early.machines).toHaveLength(1)
  expect(addresses(early)).toEqual({ flow: [], syslog: [] })
})

test('addressOfMachine names the address a machine holds', () => {
  const s = fleetOf(23)
  expect(addressOfMachine(s, nameOf(13))).toEqual(slotAddress('flow', 0, nameOf(13)))
  expect(addressOfMachine(s, nameOf(22))).toEqual(slotAddress('syslog', 1, nameOf(22)))
  // An SNMP machine and the failover machine hold none, and nor does a name that is no machine.
  expect(addressOfMachine(s, nameOf(1))).toBeNull()
  expect(addressOfMachine(s, nameOf(23))).toBeNull()
  expect(addressOfMachine(s, nameOf(99))).toBeNull()
})

test("addressSpan says a kind's addresses in runs", () => {
  // The addresses of a kind's slots `from` to `to` in a setup, built by the rule.
  const slots = (kind: DataKind, from: number, to: number, s = discovered()): AddressInfo[] =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const ip = addressIp(s, kind, from + i)
      const port = ADDRESS_PORTS[kind]
      const address = `${ip} UDP ${port}`
      return { kind, slot: from + i, address, ip, port, holder: null, live: false }
    })

  expect(addressSpan(slots('flow', 0, 7))).toBe('10.20.0.31 to 10.20.0.38 UDP 9995')
  expect(addressSpan(slots('flow', 0, 0))).toBe('10.20.0.31 UDP 9995')
  expect(addressSpan(slots('syslog', 0, 0))).toBe('10.20.0.41 UDP 514')
  // Twelve flow machines: the first ten slots, then the two in the setup's block for flow.
  expect(addressSpan(slots('flow', 0, 11))).toBe(
    '10.20.0.31 to 10.20.0.40, 10.22.0.1 to 10.22.0.2 UDP 9995',
  )
  // The IPs go in slot order, whatever the order of the list.
  expect(addressSpan(slots('flow', 0, 7).reverse())).toBe('10.20.0.31 to 10.20.0.38 UDP 9995')
  // A run also needs the same first three numbers: a list no screen makes, of two setups' slots.
  const mixed = [...slots('flow', 0, 0), ...slots('flow', 1, 1, { ...discovered(), id: 'setup-2' })]
  expect(addressSpan(mixed)).toBe('10.20.0.31, 10.20.1.32 UDP 9995')
  expect(addressSpan([])).toBeNull()
})

test('the start and the addresses agree on who is in', () => {
  // With no SNMP machine in, the start goes by a flow or syslog machine being connected, whatever
  // its slot, and its address is live under exactly the same conditions: one rule decides both.
  const base = fleetOf(2)
  for (const kind of ['flow', 'syslog'] as const) {
    const roles = { snmp: [], ping: [], flow: [], syslog: [], failover: [], [kind]: [nameOf(1), nameOf(2)] }
    const holders = { ...base, fleet: { ...base.fleet, roles } }
    const off = applyLiveMonitor(
      kind === 'flow' ? setFlow(holders, false) : setSyslog(holders, false),
    )
    const cases: Array<[what: string, s: NetworkAgentState, starts: boolean]> = [
      ['both connected', holders, true],
      ['the first down', withStatus(holders, 1, 'offline'), true],
      ['the second down', withStatus(holders, 2, 'offline'), true],
      ['both down', withStatus(withStatus(holders, 1, 'offline'), 2, 'offline'), false],
      ['the kind off', off, false],
    ]
    for (const [what, s, starts] of cases) {
      const { flow, syslog } = addresses(s)
      const live = [...flow, ...syslog].some((info) => info.live)
      expect(live, `${kind}, ${what}`).toBe(starts)
      expect(canStartRoles(s), `${kind}, ${what}`).toBe(starts)
    }
  }
})

test('eight flow machines are drawn as a group', () => {
  // The eight flow machines are -13 to -20, each taking 12,000 over 8: 1,500 records a second.
  const share = '1,500 records a second'
  const eight = Array.from({ length: 8 }, (_, i) => drawn('flow', i, nameOf(13 + i), share))

  expect(routing(fleetOf(20), 'flow')).toEqual({
    total: '12,000 records a second',
    machines: eight,
    span: '10.20.0.31 to 10.20.0.38 UDP 9995',
    group: '8 machines · ~1,500 records a second each',
    missing: 0,
    next: 'joins when volume passes ~13,600 records a second',
  })
})

test('two syslog machines are drawn one by one', () => {
  expect(routing(fleetOf(22), 'syslog')).toEqual({
    total: '3,000 messages a second',
    machines: [
      drawn('syslog', 0, nameOf(21), '1,500 messages a second'),
      drawn('syslog', 1, nameOf(22), '1,500 messages a second'),
    ],
    span: '10.20.0.41 to 10.20.0.42 UDP 514',
    group: null,
    missing: 0,
    next: 'joins when volume passes ~3,400 messages a second',
  })
})

test("the diagram's machines carry their addresses", () => {
  // Each machine drawn comes with the address of the slot it holds, and `span` says them together.
  const syslog = routing(fleetOf(22), 'syslog')
  expect(syslog?.machines.map(({ address }) => address.ip)).toEqual(['10.20.0.41', '10.20.0.42'])
  expect(syslog?.machines.map(({ address }) => address.address)).toEqual([
    '10.20.0.41 UDP 514', '10.20.0.42 UDP 514',
  ])
  expect(syslog?.span).toBe('10.20.0.41 to 10.20.0.42 UDP 514')
  // One machine's span is its address, and with no machine in there is none.
  expect(routing(fleetOf(21), 'syslog')?.span).toBe('10.20.0.41 UDP 514')
  expect(routing(fleetOf(12), 'flow')?.span).toBeNull()
  // A machine that is down keeps its address in the diagram, not live; the span keeps it too.
  const down = routing(withStatus(fleetOf(20), 13, 'offline'), 'flow')
  expect(down?.machines[0].address).toEqual(slotAddress('flow', 0, nameOf(13), false))
  expect(down?.span).toBe('10.20.0.31 to 10.20.0.38 UDP 9995')
  // The diagram has no address of its own: the machines hold them.
  expect(syslog).not.toHaveProperty('address')
})

test('more than three machines make a group, and three do not', () => {
  // 5,100 records a second is three machines' worth at 1,700, and one more record makes four. All
  // 8 flow machines are in, so every slot the plan needs, three or four, is held.
  const three = routing(applyLiveMonitor(setFlowRate(fleetOf(20), '5,100')), 'flow')
  const four = routing(applyLiveMonitor(setFlowRate(fleetOf(20), '5,101')), 'flow')

  expect(three?.group).toBeNull()
  expect(three?.machines).toHaveLength(3)
  expect(three?.next).toBe('joins when volume passes ~5,100 records a second')
  expect(four?.group).toBe('4 machines · ~1,275 records a second each')
  expect(four?.next).toBe('joins when volume passes ~6,800 records a second')
})

test('the next machine is dashed with the volume it joins at', () => {
  // Two syslog machines take 3,400 messages a second, and a third joins when volume passes it.
  expect(routing(fleetOf(22), 'syslog')?.next).toBe(
    'joins when volume passes ~3,400 messages a second',
  )
  expect(routing(fleetOf(20), 'flow')?.next).toBe(
    'joins when volume passes ~13,600 records a second',
  )
  // Raised to 15,000 records a second, flow needs nine machines, so the one after joins past
  // nine machines' worth, 15,300, whether or not the ninth has joined.
  const up = routing(raised(fleetOf(23)), 'flow')
  expect(up?.total).toBe('15,000 records a second')
  expect(up?.next).toBe('joins when volume passes ~15,300 records a second')
  expect(routing(joinMachine(raised(fleetOf(23))), 'flow')?.next).toBe(up?.next)
})

test("the group line follows the machines that are in, at §10's Raise flow beat", () => {
  // All 8 flow machines are in, taking 12,000 records a second.
  const before = routing(fleetOf(23), 'flow')
  expect(before).toMatchObject({ group: '8 machines · ~1,500 records a second each', missing: 0 })
  expect(before?.next).toBe('joins when volume passes ~13,600 records a second')

  // Raised to 15,000 the plan needs nine and 8 are in, so each takes 1,875 and one is missing.
  const up = routing(raised(fleetOf(23)), 'flow')
  expect(up).toMatchObject({
    total: '15,000 records a second',
    group: '8 machines · ~1,875 records a second each',
    missing: 1,
  })
  expect(up?.next).toBe('joins when volume passes ~15,300 records a second')

  // The ninth machine joins: nine take 1,667 each and none is missing.
  const ninth = routing(joinMachine(raised(fleetOf(23))), 'flow')
  expect(ninth).toMatchObject({
    group: '9 machines · ~1,667 records a second each',
    missing: 0,
  })
  expect(ninth?.next).toBe('joins when volume passes ~15,300 records a second')
})

test('a kind that is off has no address and no diagram', () => {
  const noFlow = applyLiveMonitor(setFlow(fleetOf(23), false))
  expect(addresses(noFlow).flow).toEqual([])
  expect(routing(noFlow, 'flow')).toBeNull()
  // Syslog is as it was.
  expect(addresses(noFlow).syslog).toEqual(addresses(fleetOf(23)).syslog)
  expect(routing(noFlow, 'syslog')).toEqual(routing(fleetOf(23), 'syslog'))

  // Both off: neither has one, though the roles still list the machines until they are settled.
  const none = applyLiveMonitor(setSyslog(noFlow, false))
  expect(none.fleet.roles.flow).toHaveLength(8)
  expect(addresses(none)).toEqual({ flow: [], syslog: [] })
  expect(routing(none, 'flow')).toBeNull()
  expect(routing(none, 'syslog')).toBeNull()
  // The Demo's raised flow does not turn flow on.
  expect(routing(raised(noFlow), 'flow')).toBeNull()
})

test("another setup's addresses", () => {
  // The first setup is 10.20.0.x. The setups after it take the next 10.20.<N-1>.x, so the second
  // setup's first flow address is 10.20.1.31, and an id that doesn't read as `setup-N` is the
  // first's.
  const fleet = fleetOf(23)
  const table: Array<[id: string, flowIp: string, syslogIp: string]> = [
    ['setup-1', '10.20.0.31', '10.20.0.41'],
    ['setup-2', '10.20.1.31', '10.20.1.41'],
    ['setup-3', '10.20.2.31', '10.20.2.41'],
    ['setup-12', '10.20.11.31', '10.20.11.41'],
    ['not-a-setup', '10.20.0.31', '10.20.0.41'],
  ]
  for (const [id, flowIp, syslogIp] of table) {
    // The text the customer copies, and the IP and the port it is made of.
    const flow = { address: `${flowIp} UDP 9995`, ip: flowIp, port: 9995 }
    const syslog = { address: `${syslogIp} UDP 514`, ip: syslogIp, port: 514 }
    const s = { ...fleet, id }
    expect(addresses(s).flow[0]).toMatchObject(flow)
    expect(addresses(s).syslog[0]).toMatchObject(syslog)
    expect(routing(s, 'flow')?.machines[0].address).toMatchObject(flow)
    expect(routing(s, 'syslog')?.machines[0].address).toMatchObject(syslog)
  }
})

test('the address rule, by kind and slot', () => {
  // A kind's first ten machines each get an address of their own, by the slot they hold, at the
  // kind's own numbers; past the tenth slot the setup's addresses go on in a block per kind, so
  // the overflow of one kind never meets another kind's: flow in 10.22.<r>.x, syslog in 10.23.<r>.x.
  const s = discovered()
  expect([0, 7, 8, 9].map((slot) => addressIp(s, 'flow', slot))).toEqual([
    '10.20.0.31', '10.20.0.38', '10.20.0.39', '10.20.0.40',
  ])
  expect([0, 1, 9].map((slot) => addressIp(s, 'syslog', slot))).toEqual([
    '10.20.0.41', '10.20.0.42', '10.20.0.50',
  ])
  // Slot 10 starts each kind's block, at .1, and the slots after count up from there.
  expect([9, 10, 11, 60].map((slot) => addressIp(s, 'flow', slot))).toEqual([
    '10.20.0.40', '10.22.0.1', '10.22.0.2', '10.22.0.51',
  ])
  expect([9, 10, 11, 60].map((slot) => addressIp(s, 'syslog', slot))).toEqual([
    '10.20.0.50', '10.23.0.1', '10.23.0.2', '10.23.0.51',
  ])
  // Traps go to one address whatever the slot.
  expect(addressIp(s, 'traps', 0)).toBe('10.20.0.23')
  expect(addressIp(s, 'traps', 4)).toBe('10.20.0.23')
  expect(ADDRESS_PORTS).toEqual({ flow: 9995, syslog: 514, traps: 162 })
})

test("another setup's range, and a cluster's", () => {
  // A setup is 10.20.<N-1>.x; a cluster of it is 10.<30 + N-1>.<seq>.x, with the same host numbers.
  const two = { ...discovered(), id: 'setup-2' }
  expect(addressIp(two, 'flow', 0)).toBe('10.20.1.31')
  const cluster = { seq: 1 }
  const one = discovered()
  expect(addressIp(one, 'flow', 0, cluster)).toBe('10.30.1.31')
  expect(addressIp(one, 'syslog', 0, cluster)).toBe('10.30.1.41')
  expect(addressIp(one, 'traps', 0, cluster)).toBe('10.30.1.23')
  expect(addressIp(two, 'flow', 2, { seq: 3 })).toBe('10.31.3.33')
  // The second setup's blocks past the tenth slot are its own: 10.22.1.x and 10.23.1.x.
  expect(addressIp(two, 'flow', 10)).toBe('10.22.1.1')
  expect(addressIp(two, 'syslog', 10)).toBe('10.23.1.1')
  // A cluster's slots past the tenth go on in a block per kind of its own: flow in
  // 10.<30 + r>.<100 + seq>.x, syslog in 10.<30 + r>.<200 + seq>.x.
  expect(addressIp(one, 'flow', 10, cluster)).toBe('10.30.101.1')
  expect(addressIp(one, 'syslog', 10, cluster)).toBe('10.30.201.1')
  expect(addressIp(two, 'flow', 10, { seq: 3 })).toBe('10.31.103.1')
})

test("a cluster's address rule, by kind and slot", () => {
  // The first ten slots of the first cluster are 10.30.1.31 to .40 for flow and .41 to .50 for
  // syslog; from slot 10 each kind counts up from .1 in a block of its own.
  const s = discovered()
  const cluster = { seq: 1 }
  expect([9, 10, 60].map((slot) => addressIp(s, 'flow', slot, cluster))).toEqual([
    '10.30.1.40', '10.30.101.1', '10.30.101.51',
  ])
  expect([9, 10, 60].map((slot) => addressIp(s, 'syslog', slot, cluster))).toEqual([
    '10.30.1.50', '10.30.201.1', '10.30.201.51',
  ])
})

test("no two of the setup's and its clusters' addresses match", () => {
  // The setup's addresses, its first two clusters' and the second setup's first cluster's, up to
  // slot 200 of each kind, with each one's trap address: a slot past a cluster's tenth used to take
  // the same address as one of the other kind's.
  const one = discovered()
  const two = { ...one, id: 'setup-2' }
  const owners: Array<[NetworkAgentState, { seq: number } | null]> = [
    [one, null], [one, { seq: 1 }], [one, { seq: 2 }], [two, { seq: 1 }],
  ]
  const ips = new Set<string>()
  for (const [s, cluster] of owners) {
    ips.add(addressIp(s, 'traps', 0, cluster))
    for (let slot = 0; slot <= 200; slot += 1) {
      ips.add(addressIp(s, 'flow', slot, cluster))
      ips.add(addressIp(s, 'syslog', slot, cluster))
    }
  }
  expect(ips.size).toBe(owners.length * (1 + 2 * 201))
  for (const ip of ips) {
    expect(ip.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255), ip).toBe(true)
  }
})

test("no two of a setup's addresses match", () => {
  const s = discovered()
  const ips = new Set<string>([addressIp(s, 'traps', 0)])
  // Up to slot 200, far past the tenth, where the two kinds' overflow used to meet at .161.
  for (let slot = 0; slot <= 200; slot += 1) {
    ips.add(addressIp(s, 'flow', slot))
    ips.add(addressIp(s, 'syslog', slot))
  }
  expect(ips.size).toBe(1 + 2 * 201)
  // Every address is a real one: four numbers, each of 0 to 255.
  for (const ip of ips) {
    expect(ip.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255), ip).toBe(true)
  }
})

test('a slot no machine holds is no box and has no share, and only missing counts it', () => {
  // The machines are the ones that hold a slot, for a plan of up to three machines as for a bigger
  // one. With -13 the only flow machine in, none of the 2 syslog machines has joined: no box, and
  // 2 missing.
  const syslog = (count: number) => routing(fleetOf(count), 'syslog')
  expect(syslog(13)?.machines).toEqual([])
  expect(syslog(13)?.missing).toBe(2)
  // -21 joins and takes the first slot, and all 3,000 messages a second until the second joins.
  // The slot still to come is not a box with a share of its own, it is one missing.
  expect(syslog(21)?.machines).toEqual([drawn('syslog', 0, nameOf(21), '3,000 messages a second')])
  expect(syslog(21)?.missing).toBe(1)
  // Both are in: each takes 1,500 and none is missing.
  expect(syslog(22)?.machines).toEqual([
    drawn('syslog', 0, nameOf(21), '1,500 messages a second'),
    drawn('syslog', 1, nameOf(22), '1,500 messages a second'),
  ])
  expect(syslog(22)?.missing).toBe(0)
  // A plan of three, with one machine in, is the same: one box and two missing, and no group.
  const three = routing(applyLiveMonitor(setFlowRate(fleetOf(13), '5,100')), 'flow')
  expect(three?.machines).toEqual([drawn('flow', 0, nameOf(13), '5,100 records a second')])
  expect(three).toMatchObject({ group: null, missing: 2 })
})

test('a group has a box for each machine that has joined, and none for those to come', () => {
  // Flow needs 8 machines, so it is a group however many are in. The group line counts the
  // machines that are in, with the load split among them, and the machines are those same ones.
  // The ones still to come are not in the list, they are counted as missing.
  const flow = (count: number) => routing(fleetOf(count), 'flow')
  expect(flow(13)?.group).toBe('1 machine · ~12,000 records a second each')
  expect(flow(13)?.machines).toEqual([drawn('flow', 0, nameOf(13), '12,000 records a second')])
  expect(flow(15)?.group).toBe('3 machines · ~4,000 records a second each')
  expect(flow(15)?.missing).toBe(5)
  expect(flow(15)?.machines.map(({ name }) => name)).toEqual([nameOf(13), nameOf(14), nameOf(15)])
  // With none in there is nothing to group.
  expect(flow(12)).toMatchObject({ group: null, machines: [], span: null, missing: 8 })
  // A machine that is down keeps its place, and the group still counts it.
  const down = routing(withStatus(fleetOf(20), 15, 'offline'), 'flow')
  expect(down?.machines.map(({ name }) => name)).toEqual(
    Array.from({ length: 8 }, (_, i) => nameOf(13 + i)),
  )
  expect(down).toMatchObject({ group: '8 machines · ~1,500 records a second each', missing: 0 })
  // Raised, the ninth is still to come, and when it joins it is the ninth in the list.
  expect(routing(raised(fleetOf(23)), 'flow')?.machines).toHaveLength(8)
  const ninth = routing(joinMachine(raised(fleetOf(23))), 'flow')
  expect(ninth?.machines).toHaveLength(9)
  expect(ninth?.machines[8].name).toBe(nameOf(24))
})

test('a Yes whose volume cannot be read says so and still has its address', () => {
  // -13 holds its address, but there is no number to split among machines. Step 2 does not
  // save such a Yes, so it is put in force as a save from before volumes were asked for left it.
  const unread = savedAs(fleetOf(13), { flowRate: '' })

  expect(routing(unread, 'flow')).toEqual({
    total: 'volume not entered',
    machines: [drawn('flow', 0, nameOf(13), 'volume not entered')],
    span: '10.20.0.31 UDP 9995',
    group: null,
    missing: 0,
    next: 'joins when volume passes ~1,700 records a second',
  })
  // With no machine in yet there is no box, only the one that is missing.
  expect(routing(savedAs(fleetOf(12), { flowRate: '' }), 'flow')).toMatchObject({
    total: 'volume not entered', machines: [], group: null, missing: 1,
  })
})

test("each machine's share is the one its card gives", () => {
  // The same text as machineShare, for the volumes as entered, for machines that are only some of
  // those the plan needs, for the raised flow with 8 of the 9 in, and once the ninth flow machine
  // (-24) has joined. Every machine listed holds a slot, so every one has a card.
  const states = [fleetOf(23), fleetOf(15), raised(fleetOf(23)), joinMachine(raised(fleetOf(23)))]
  for (const s of states) {
    for (const kind of ['flow', 'syslog'] as const) {
      for (const { name, share } of routing(s, kind)?.machines ?? []) {
        expect(machineShare(s, name)?.text).toBe(share)
      }
    }
  }
  // Each of those states draws a machine of flow at least, so the loop checks something.
  for (const s of states) expect(routing(s, 'flow')?.machines.length).toBeGreaterThan(0)
})

test('the diagrams do not wait for a discovery', () => {
  // Flow and syslog are sized by the volumes entered and not by the devices found, so a discovery
  // that runs again after go live does not take the diagrams away.
  const done = fleetOf(20)
  const scanning = { ...done, discovery: { ...done.discovery, status: 'running' as const } }
  expect(routing(scanning, 'flow')).toEqual(routing(done, 'flow'))
  expect(routing(scanning, 'syslog')).toEqual(routing(done, 'syslog'))
  // And before the first one is done, no machine holds a slot: the 8 the plan needs are missing,
  // and there is no group of machines to draw.
  expect(routing(sampleReady(), 'flow')).toMatchObject({
    total: '12,000 records a second',
    machines: [],
    span: null,
    group: null,
    missing: 8,
    next: 'joins when volume passes ~13,600 records a second',
  })
})

test('an answer of step 2 that is not saved yet moves nothing once live', () => {
  // After the start the listeners in force are the saved ones. Turning flow off in step 2 stops
  // nothing until it is saved, so flow keeps its addresses and its diagram.
  const live = startRoles(fleetOf(23))
  const edited = setFlow(live, false)

  expect(addresses(edited)).toEqual(addresses(live))
  expect(routing(edited, 'flow')).toEqual(routing(live, 'flow'))
  expect(routing(edited, 'flow')).not.toBeNull()
})

test('a volume far past any fleet does not list its machines', () => {
  // 17 million records a second plans 10,000 machines. The machines are only the 8 that have
  // joined, so a mistyped volume can't make the list as long as the plan. The group line counts
  // those 8, and the rest are missing.
  const huge = routing(applyLiveMonitor(setFlowRate(fleetOf(20), '17,000,000')), 'flow')

  expect(huge?.total).toBe('17,000,000 records a second')
  expect(huge?.group).toBe('8 machines · ~2,125,000 records a second each')
  expect(huge?.missing).toBe(9992)
  expect(huge?.next).toBe('joins when volume passes ~17,000,000 records a second')
  expect(huge?.machines).toHaveLength(8)
})

test('missing is the slots the plan needs that no machine holds, and never below none', () => {
  // Flow's 8 machines are -13 to -20; with -13 and -14 in, 6 are missing.
  expect(routing(fleetOf(14), 'flow')?.missing).toBe(6)
  expect(routing(fleetOf(20), 'flow')?.missing).toBe(0)
  // Syslog needs 2 and the first has joined, so one is missing; no box is listed for it.
  expect(routing(fleetOf(21), 'syslog')?.missing).toBe(1)
  expect(routing(fleetOf(22), 'syslog')?.missing).toBe(0)
  // A plan that needs fewer than the roles hold, until the roles are settled, misses none: 3 flow
  // machines are needed and 8 are listed.
  expect(routing(applyLiveMonitor(setFlowRate(fleetOf(20), '5,100')), 'flow')?.missing).toBe(0)
  // A machine that is down still holds its slot, so it is not missing.
  expect(routing(withStatus(fleetOf(20), 15, 'offline'), 'flow')?.missing).toBe(0)
})

// A cluster that keeps flow or syslog on machines of its own: Data center (seq 1) keeps 4,000 flow
// records and 800 syslog messages a second, on 3 flow machines and 1 syslog machine of its own. The
// roles' lists hold its machines and the setup's together; each counts its slots over its own
// places, so its machines receive at 10.30.1.x and the setup's at 10.20.0.x. In dcJoined, Data
// center's machines joined right after the first, so they come first in the flow and syslog lists.

// The state with the machine called `name` offline.
const offline = (s: NetworkAgentState, name: string): NetworkAgentState => ({
  ...s,
  machines: s.machines.map((m) => (m.name === name ? { ...m, status: 'offline' as const } : m)),
})

test("Data center's flow and syslog machines receive at its own addresses, slot by slot", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines, dc = clusterMachines(s, 'data-center')
  const { flow, syslog } = clusterAddresses(s, 'data-center')
  expect(flow.map((a) => [a.address, a.holder])).toEqual([
    ['10.30.1.31 UDP 9995', dc[k]], ['10.30.1.32 UDP 9995', dc[k + 1]], ['10.30.1.33 UDP 9995', dc[k + 2]],
  ])
  expect(syslog.map((a) => a.address)).toEqual(['10.30.1.41 UDP 514'])
  expect(addressOfMachine(s, dc[k])?.ip).toBe('10.30.1.31')
})

test("the setup's addresses count the setup's machines only", () => {
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  const ips = addresses(s).flow.map((a) => a.ip)
  expect(ips[0]).toBe('10.20.0.31')
  expect(addresses(s).flow.some((a) => clusterMachines(s, 'data-center').includes(a.holder!))).toBe(false)
})

test("a cluster's addresses are built as the setup's, and kept while a machine is down", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines, dc = clusterMachines(s, 'data-center')
  expect(clusterAddresses(s, 'data-center').flow[0]).toEqual({
    kind: 'flow', slot: 0, address: '10.30.1.31 UDP 9995', ip: '10.30.1.31', port: 9995,
    holder: dc[k], live: true,
  })
  // Its syslog machine's address is found too; its SNMP polling machines hold none.
  expect(addressOfMachine(s, dc[k + 3])).toMatchObject({
    kind: 'syslog', slot: 0, ip: '10.30.1.41', holder: dc[k + 3],
  })
  expect(addressOfMachine(s, dc[0])).toBeNull()
  // A flow machine that is down keeps its slot and its address, which is not live while it is down.
  const down = clusterAddresses(offline(s, dc[k + 1]), 'data-center').flow
  expect(down.map(({ holder, live }) => [holder, live])).toEqual([
    [dc[k], true], [dc[k + 1], false], [dc[k + 2], true],
  ])
})

test("a cluster has no address before its machines join, nor for a kind it doesn't keep", () => {
  // Data center keeps both, but none of its machines has joined yet.
  expect(clusterAddresses(withDataCenter(), 'data-center')).toEqual({ flow: [], syslog: [] })
  // West keeps neither, and no cluster in force is called South.
  expect(clusterAddresses(withClustersLive(), 'west')).toEqual({ flow: [], syslog: [] })
  expect(clusterAddresses(dcJoined(), 'south')).toEqual({ flow: [], syslog: [] })
})

test("Data center's diagram draws its own machines, its missing ones and the next", () => {
  // Its SNMP polling machines and its first flow machine have joined: that one takes all 4,000
  // records a second at 10.30.1.31, two more are missing, and the next would join past 5,100.
  let s = withDataCenter()
  const own = { clusters: ['data-center'] }
  for (let i = 0; i <= clusterPlans(s)[0].machines; i++) s = joinMachine(s, own)
  const [address] = clusterAddresses(s, 'data-center').flow
  expect(routing(s, 'flow', 'data-center')).toEqual({
    total: '4,000 records a second',
    machines: [{ name: lastMachine(s).name, share: '4,000 records a second', address }],
    span: '10.30.1.31 UDP 9995',
    group: null,
    missing: 2,
    next: 'joins when volume passes ~5,100 records a second',
  })
  expect(routing(s, 'syslog', 'data-center')).toMatchObject({
    total: '800 messages a second', machines: [], span: null, missing: 1,
    next: 'joins when volume passes ~1,700 messages a second',
  })
  // The setup's diagram is of its own load: 8,000 records a second for 5 machines, none in yet.
  expect(routing(s, 'flow')).toMatchObject({
    total: '8,000 records a second', machines: [], missing: 5,
  })
  // An id that is no cluster in force draws nothing.
  expect(routing(s, 'flow', 'south')).toBeNull()
})
