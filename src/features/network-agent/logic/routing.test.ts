import { beforeEach, expect, test } from 'vitest'
import type { Machine, NetworkAgentState } from '../types'
import { canStartRoles, machineShare, startRoles } from './containers'
import { applyLiveMonitor } from './discovery'
import { joinMachine } from './joining'
import { setFlow, setFlowRate, setSyslog } from './monitor'
import { settleRoles } from './roles'
import { addresses, routing } from './routing'
import { discovered, sampleReady, savedAs } from './testStates'

beforeEach(() => localStorage.clear())

// Step 6's and the Overview's diagrams of flow and syslog: devices send each kind of data to one
// address, held by the first machine of that kind, and what the diagrams draw is worked out from
// the state. The tests run on the presenter's sample with discovery done, whose plan asks for 23
// machines: 12 SNMP polling, 8 flow (-13 holds 10.20.0.21 UDP 9995), 2 syslog (-21 holds
// 10.20.0.22 UDP 514) and 1 failover. Machines join in order, as in the Demo, each given its role
// as it joins. With discovery done an answer of step 2 counts once step 2 is saved, so a test that
// changes one saves it as step 2's button does (applyLiveMonitor), or with savedAs for the one answer
// the button refuses: a Yes with no number.

const nameOf = (n: number): string => `nyc-netagent-${String(n).padStart(2, '0')}`

// The sample with its first `count` machines joined and their roles given.
function joined(count: number): NetworkAgentState {
  let s = settleRoles(discovered())
  for (let i = 1; i < count; i++) s = joinMachine(s)
  return s
}

// The state with machine `n` set to a status, for one that goes offline and comes back.
const withStatus = (
  s: NetworkAgentState, n: number, status: Machine['status'],
): NetworkAgentState => ({
  ...s, machines: s.machines.map((m) => (m.name === nameOf(n) ? { ...m, status } : m)),
})

// The Demo's "Raise flow volume": 15,000 records a second, more than eight flow machines take.
const raised = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, fleet: { ...s.fleet, flowRaised: true },
})

const FLOW_ADDRESS = '10.20.0.21 UDP 9995'
const SYSLOG_ADDRESS = '10.20.0.22 UDP 514'

test('the flow address is on the first flow machine', () => {
  // The first 12 machines poll SNMP, so nothing holds the address yet.
  expect(addresses(joined(12)).flow).toEqual({ address: FLOW_ADDRESS, holder: null, live: false })
  // -13 is the first flow machine, and the address is live as soon as it has connected.
  const first = addresses(joined(13)).flow
  expect(first).toEqual({ address: FLOW_ADDRESS, holder: nameOf(13), live: true })
  // The flow machines that join after it don't take the address.
  expect(addresses(joined(23)).flow).toEqual(first)
  // The machine that holds it keeps it while it is down, and it is live again when it is back.
  const down = withStatus(joined(20), 13, 'offline')
  expect(addresses(down).flow).toEqual({ address: FLOW_ADDRESS, holder: nameOf(13), live: false })
  expect(addresses(withStatus(down, 13, 'connected')).flow).toEqual(first)
  // The diagram says the same of it.
  expect(routing(joined(13), 'flow')?.address).toEqual(first)
})

test('the syslog address is on the first syslog machine', () => {
  expect(addresses(joined(20)).syslog).toEqual({
    address: SYSLOG_ADDRESS, holder: null, live: false,
  })
  const first = addresses(joined(21)).syslog
  expect(first).toEqual({ address: SYSLOG_ADDRESS, holder: nameOf(21), live: true })
  // The second syslog machine, and the failover one after it, leave it where it is.
  expect(addresses(joined(23)).syslog).toEqual(first)
  const down = withStatus(joined(22), 21, 'offline')
  expect(addresses(down).syslog).toEqual({
    address: SYSLOG_ADDRESS, holder: nameOf(21), live: false,
  })
  expect(routing(joined(21), 'syslog')?.address).toEqual(first)
})

test('no machine holds an address before roles are given', () => {
  // The first machine has joined, but discovery has not ended, so no role is given.
  const early = sampleReady()

  expect(early.machines).toHaveLength(1)
  expect(addresses(early)).toEqual({
    flow: { address: FLOW_ADDRESS, holder: null, live: false },
    syslog: { address: SYSLOG_ADDRESS, holder: null, live: false },
  })
})

test('the start and the addresses agree on who holds one', () => {
  // With no SNMP machine in, the start goes by the machine that holds an address being connected,
  // and the address is live under exactly the same conditions: one rule decides both.
  const base = joined(2)
  for (const kind of ['flow', 'syslog'] as const) {
    const roles = { snmp: [], flow: [], syslog: [], failover: [], [kind]: [nameOf(1), nameOf(2)] }
    const holder = { ...base, fleet: { ...base.fleet, roles } }
    const off = applyLiveMonitor(kind === 'flow' ? setFlow(holder, false) : setSyslog(holder, false))
    const cases: Array<[what: string, s: NetworkAgentState, starts: boolean]> = [
      ['connected', holder, true],
      ['the holder down', withStatus(holder, 1, 'offline'), false],
      ['another machine of the kind down', withStatus(holder, 2, 'offline'), true],
      ['the kind off', off, false],
    ]
    for (const [what, s, starts] of cases) {
      const live = addresses(s).flow?.live === true || addresses(s).syslog?.live === true
      expect(live, `${kind}, ${what}`).toBe(starts)
      expect(canStartRoles(s), `${kind}, ${what}`).toBe(starts)
    }
  }
})

test('eight flow machines are drawn as a group', () => {
  // The eight flow machines are -13 to -20, each taking 12,000 over 8: 1,500 records a second.
  const share = '1,500 records a second'
  const eight = Array.from({ length: 8 }, (_, i) => ({ name: nameOf(13 + i), share }))

  expect(routing(joined(20), 'flow')).toEqual({
    total: '12,000 records a second',
    address: { address: FLOW_ADDRESS, holder: nameOf(13), live: true },
    machines: eight,
    group: '8 machines · ~1,500 records a second each',
    next: 'joins when volume passes ~13,600 records a second',
  })
})

test('two syslog machines are drawn one by one', () => {
  expect(routing(joined(22), 'syslog')).toEqual({
    total: '3,000 messages a second',
    address: { address: SYSLOG_ADDRESS, holder: nameOf(21), live: true },
    machines: [
      { name: nameOf(21), share: '1,500 messages a second' },
      { name: nameOf(22), share: '1,500 messages a second' },
    ],
    group: null,
    next: 'joins when volume passes ~3,400 messages a second',
  })
})

test('more than three machines make a group, and three do not', () => {
  // 5,100 records a second is three machines' worth at 1,700, and one more record makes four.
  const three = routing(applyLiveMonitor(setFlowRate(joined(13), '5,100')), 'flow')
  const four = routing(applyLiveMonitor(setFlowRate(joined(13), '5,101')), 'flow')

  expect(three?.group).toBeNull()
  expect(three?.machines).toHaveLength(3)
  expect(three?.next).toBe('joins when volume passes ~5,100 records a second')
  expect(four?.group).toBe('4 machines · ~1,275 records a second each')
  expect(four?.next).toBe('joins when volume passes ~6,800 records a second')
})

test('the next machine is dashed with the volume it joins at', () => {
  // Two syslog machines take 3,400 messages a second, and a third joins when volume passes it.
  expect(routing(joined(22), 'syslog')?.next).toBe(
    'joins when volume passes ~3,400 messages a second',
  )
  expect(routing(joined(20), 'flow')?.next).toBe(
    'joins when volume passes ~13,600 records a second',
  )
  // Raised to 15,000 records a second, flow needs nine machines, so the one after joins past
  // nine machines' worth, 15,300, and each machine takes 1,667.
  const up = routing(raised(joined(23)), 'flow')
  expect(up?.total).toBe('15,000 records a second')
  expect(up?.group).toBe('9 machines · ~1,667 records a second each')
  expect(up?.next).toBe('joins when volume passes ~15,300 records a second')
})

test('a kind that is off has no address and no diagram', () => {
  const noFlow = applyLiveMonitor(setFlow(joined(23), false))
  expect(addresses(noFlow).flow).toBeNull()
  expect(routing(noFlow, 'flow')).toBeNull()
  // Syslog is as it was.
  expect(addresses(noFlow).syslog).toEqual(addresses(joined(23)).syslog)
  expect(routing(noFlow, 'syslog')).toEqual(routing(joined(23), 'syslog'))

  // Both off: neither has one, though the roles still list the machines until they are settled.
  const none = applyLiveMonitor(setSyslog(noFlow, false))
  expect(none.fleet.roles.flow).toHaveLength(8)
  expect(addresses(none)).toEqual({ flow: null, syslog: null })
  expect(routing(none, 'flow')).toBeNull()
  expect(routing(none, 'syslog')).toBeNull()
  // The Demo's raised flow does not turn flow on.
  expect(routing(raised(noFlow), 'flow')).toBeNull()
})

test("another setup's addresses", () => {
  // The first setup is 10.20.0.x. The setups after it take the next 10.20.<N-1>.x, so the second
  // setup's flow address is 10.20.1.21, and an id that doesn't read as `setup-N` is the first's.
  const table: Array<[id: string, flow: string, syslog: string]> = [
    ['setup-1', '10.20.0.21 UDP 9995', '10.20.0.22 UDP 514'],
    ['setup-2', '10.20.1.21 UDP 9995', '10.20.1.22 UDP 514'],
    ['setup-3', '10.20.2.21 UDP 9995', '10.20.2.22 UDP 514'],
    ['setup-12', '10.20.11.21 UDP 9995', '10.20.11.22 UDP 514'],
    ['not-a-setup', '10.20.0.21 UDP 9995', '10.20.0.22 UDP 514'],
  ]
  for (const [id, flow, syslog] of table) {
    const s = { ...discovered(), id }
    expect(addresses(s).flow?.address).toBe(flow)
    expect(addresses(s).syslog?.address).toBe(syslog)
    expect(routing(s, 'flow')?.address.address).toBe(flow)
    expect(routing(s, 'syslog')?.address.address).toBe(syslog)
  }
})

test('a machine still to join has no name', () => {
  // A plan of up to three machines is drawn a box to a machine, the ones still to come included.
  // With -13 the only flow machine in, none of the 2 syslog machines has joined.
  const waiting = { name: null, share: '1,500 messages a second' }
  expect(routing(joined(13), 'syslog')?.machines).toEqual([waiting, waiting])
  // -21 joins and takes the first, and the second stays to come.
  expect(routing(joined(21), 'syslog')?.machines).toEqual([
    { name: nameOf(21), share: '1,500 messages a second' }, waiting,
  ])
})

test('a group has a box for each machine that has joined, and none for those to come', () => {
  // Flow needs 8 machines, so it is a group however many are in. The group line stands for all
  // 8, and the machines are the ones that have joined.
  const flow = (count: number) => routing(joined(count), 'flow')
  expect(flow(12)?.group).toBe('8 machines · ~1,500 records a second each')
  expect(flow(12)?.machines).toEqual([])
  expect(flow(15)?.group).toBe('8 machines · ~1,500 records a second each')
  expect(flow(15)?.machines.map(({ name }) => name)).toEqual([nameOf(13), nameOf(14), nameOf(15)])
  // A machine that is down keeps its place.
  const down = routing(withStatus(joined(20), 15, 'offline'), 'flow')
  expect(down?.machines.map(({ name }) => name)).toEqual(
    Array.from({ length: 8 }, (_, i) => nameOf(13 + i)),
  )
  // Raised, the ninth is still to come, and when it joins it is the ninth in the list.
  expect(routing(raised(joined(23)), 'flow')?.machines).toHaveLength(8)
  const ninth = routing(joinMachine(raised(joined(23))), 'flow')
  expect(ninth?.machines).toHaveLength(9)
  expect(ninth?.machines[8].name).toBe(nameOf(24))
})

test('a Yes whose volume cannot be read says so and still has its address', () => {
  // One machine holds the address, but there is no number to split among machines. Step 2 does not
  // save such a Yes, so it is put in force as a save from before volumes were asked for left it.
  const unread = savedAs(joined(13), { flowRate: '' })

  expect(routing(unread, 'flow')).toEqual({
    total: 'volume not entered',
    address: { address: FLOW_ADDRESS, holder: nameOf(13), live: true },
    machines: [{ name: nameOf(13), share: 'volume not entered' }],
    group: null,
    next: 'joins when volume passes ~1,700 records a second',
  })
})

test("each machine's share is the one its card gives", () => {
  // The same text as machineShare, for the volumes as entered and for the raised flow, once the
  // ninth flow machine (-24) has joined.
  for (const s of [joined(23), joinMachine(raised(joined(23)))]) {
    for (const kind of ['flow', 'syslog'] as const) {
      const machines = routing(s, kind)?.machines ?? []
      expect(machines.length).toBeGreaterThan(0)
      for (const { name, share } of machines) {
        expect(machineShare(s, name ?? '')?.text).toBe(share)
      }
    }
  }
})

test('the diagrams do not wait for a discovery', () => {
  // Flow and syslog are sized by the volumes entered and not by the devices found, so a discovery
  // that runs again after go live does not take the diagrams away.
  const done = joined(20)
  const scanning = { ...done, discovery: { ...done.discovery, status: 'running' as const } }
  expect(routing(scanning, 'flow')).toEqual(routing(done, 'flow'))
  expect(routing(scanning, 'syslog')).toEqual(routing(done, 'syslog'))
  // And before the first one is done, the plan is drawn with no machine named.
  expect(routing(sampleReady(), 'flow')).toMatchObject({
    total: '12,000 records a second',
    address: { address: FLOW_ADDRESS, holder: null, live: false },
    machines: [],
    group: '8 machines · ~1,500 records a second each',
  })
})

test('an answer of step 2 that is not saved yet moves nothing once live', () => {
  // After the start the listeners in force are the saved ones. Turning flow off in step 2 stops
  // nothing until it is saved, so flow keeps its address and its diagram.
  const live = startRoles(joined(23))
  const edited = setFlow(live, false)

  expect(addresses(edited)).toEqual(addresses(live))
  expect(routing(edited, 'flow')).toEqual(routing(live, 'flow'))
  expect(routing(edited, 'flow')).not.toBeNull()
})

test('a volume far past any fleet does not list its machines', () => {
  // 17 million records a second plans 10,000 machines. The group line says so, and the machines
  // are only the 8 that have joined, so a mistyped volume can't make the list as long as the plan.
  const huge = routing(applyLiveMonitor(setFlowRate(joined(20), '17,000,000')), 'flow')

  expect(huge?.total).toBe('17,000,000 records a second')
  expect(huge?.group).toBe('10,000 machines · ~1,700 records a second each')
  expect(huge?.next).toBe('joins when volume passes ~17,000,000 records a second')
  expect(huge?.machines).toHaveLength(8)
})
