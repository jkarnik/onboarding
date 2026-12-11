import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeFleet } from '../data/normalizeFleet'
import type { FleetState, NetworkAgentState } from '../types'
import { setClusterFlow } from './clusterEdits'
import { clusterPlans } from './clusterPlan'
import {
  CONTAINER_START_TICKS, addressHolders, advanceContainers, canStartRoles, containerKey,
  containerStatus, fitsNow, liveShare, machineShare, startRoles, startRolesLabel,
} from './containers'
import {
  applyLiveMonitor, listenersInForce, liveMonitorAction, startDiscovery, takeAnswersInForce,
} from './discovery'
import { joinMachine } from './joining'
import {
  addCredential, removeCredential, replaceCredential, setFlow, setFlowRate, setSyslog,
  setTargetsText,
} from './monitor'
import { clusterMachines, placesOf } from './places'
import { collectorPlan } from './plan'
import { roleFill, roleOf, settleRoles } from './roles'
import { addresses, clusterAddresses, routing } from './routing'
import { advance } from './simulation'
import { provisionHeader, provisionRows, roleNeeds } from './sizing'
import {
  dcJoined, discovered, fleetOf, lastMachine, named, nameOf, pollEvery, raised, sampleReady,
  savedAs, startedPingingFleet, withClustersLive, withDataCenter, withPingOnly, withStatus,
  withoutRoles,
} from './testStates'

beforeEach(() => localStorage.clear())

// Step 6's containers: every machine that does work runs one worker container, and it comes up
// when monitoring starts. The failover machine has none, as it runs nothing until it is needed.
// "Start monitoring" starts the machines that are in, and a machine that joins later starts on its
// own. The tests run on the presenter's sample with discovery done, whose plan asks for 23
// machines: 12 SNMP polling (-01 takes 10.10.0.0/21, 710 devices), 8 flow, 2 syslog and 1
// failover. Machines join in order, as in the Demo, each given its role as it joins. With discovery
// done an answer of step 2 counts once step 2 is saved, so a test that changes one saves it as step
// 2's button does (applyLiveMonitor), or with savedAs for the one answer the button refuses: a Yes
// with no number.

// `count` ticks of the containers alone.
function ticks(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceContainers(now)
  return now
}

// The state with the roles set by hand, every role empty but the ones given, for a state the rules
// alone would not leave.
const holding = (s: NetworkAgentState, roles: Partial<FleetState['roles']>): NetworkAgentState => ({
  ...s, fleet: { ...s.fleet, roles: { snmp: [], ping: [], flow: [], syslog: [], failover: [], ...roles } },
})

test('a container is keyed by its role, its slot and its machine', () => {
  expect(containerKey('snmp', 0, nameOf(1))).toBe('snmp-0@nyc-netagent-01')
  expect(containerKey('flow', 7, nameOf(20))).toBe('flow-7@nyc-netagent-20')
  expect(containerKey('failover', 0, nameOf(23))).toBe('failover-0@nyc-netagent-23')
})

test('only -01 connected fits 710 devices', () => {
  const s = fleetOf(1)

  expect(roleOf(s, nameOf(1))).toEqual({ role: 'snmp', slot: 0 })
  expect(fitsNow(s)).toBe(710)
  expect(canStartRoles(s)).toBe(true)
  expect(startRolesLabel(s)).toBe('Start monitoring what fits now (710 devices)')
  // Two machines take the first two blocks of 710.
  expect(fitsNow(fleetOf(2))).toBe(1420)
  expect(startRolesLabel(fleetOf(2))).toBe('Start monitoring what fits now (1,420 devices)')
})

test('with every machine the plan needs the label counts them all', () => {
  // 22 machines are every one that does work: 12 SNMP polling, 8 flow and 2 syslog. The failover
  // machine stands in for any of them and is not needed to start.
  const all = fleetOf(22)

  expect(all.fleet.roles.failover).toEqual([])
  expect(fitsNow(all)).toBe(9870)
  expect(startRolesLabel(all)).toBe('Start monitoring (9,870 devices)')
  expect(startRolesLabel(fleetOf(23))).toBe('Start monitoring (9,870 devices)')
})

test('the label says what fits now while any machine that does work is missing', () => {
  // With 21 machines every SNMP block has its machine, so all 9,870 devices fit, but syslog's
  // second machine has not joined. The label goes by the machines and not by the devices.
  const short = fleetOf(21)

  expect(fitsNow(short)).toBe(9870)
  expect(startRolesLabel(short)).toBe('Start monitoring what fits now (9,870 devices)')
})

test('the label says what fits now while a machine that does work is offline', () => {
  // All 22 have joined, but -03 is down: its 860 devices wait and the other 9,010 fit.
  const down = withStatus(fleetOf(22), 3, 'offline')

  expect(fitsNow(down)).toBe(9010)
  expect(canStartRoles(down)).toBe(true)
  expect(startRolesLabel(down)).toBe('Start monitoring what fits now (9,010 devices)')
})

test('a machine in a slot the plan has dropped does not stand in for one that is missing', () => {
  // Polling every device every 120 s needs 6 SNMP machines and not 12. Until the roles are settled
  // 12 hold slots, and the 6 beyond the plan's are not counted: with -02 down, one the plan needs
  // is missing though 11 SNMP machines are connected.
  const slow = pollEvery(fleetOf(22), 120)

  expect(startRolesLabel(slow)).toBe('Start monitoring (9,870 devices)')
  const down = withStatus(slow, 2, 'offline')
  expect(startRolesLabel(down)).toMatch(/^Start monitoring what fits now \(/)
  expect(fitsNow(down)).toBeLessThan(9870)
})

test('the start sets live and starts each machine with a role', () => {
  const ready = fleetOf(3)
  const started = startRoles(ready)

  expect(ready.status).toBe('setup')
  expect(started.status).toBe('live')
  expect(started.golive.started).toBe(true)
  expect(started.golive.baseline).toEqual(ready.discovery.snapshot)
  // Each machine with a role has a container, at no ticks.
  expect(started.fleet.containers).toEqual({
    'snmp-0@nyc-netagent-01': 0, 'snmp-1@nyc-netagent-02': 0, 'snmp-2@nyc-netagent-03': 0,
  })
  expect(started.fleet.roles).toBe(ready.fleet.roles)
  expect(started.machines).toBe(ready.machines)
  // The go-live part keeps the start and its baseline only: round 1's collectors are gone, and no tick
  // brings any back.
  const kept = { started: true, baseline: started.discovery.snapshot }
  expect(started.golive).toEqual(kept)
  expect(advance(started).golive).toEqual(kept)
})

test('the start gives the failover machine no container, as it runs nothing until needed', () => {
  const started = startRoles(fleetOf(23))
  const keys = Object.keys(started.fleet.containers)

  expect(keys).toHaveLength(22)
  expect(keys).not.toContain(containerKey('failover', 0, nameOf(23)))
  expect(Object.values(started.fleet.containers).every((count) => count === 0)).toBe(true)
  // It stands by all the same.
  expect(containerStatus(started, nameOf(23))).toBe('standby')
})

test('the start takes no step 2 answer that is not saved, unlike round 1', () => {
  // Syslog was turned off in step 2 after discovery and not saved. Step 6 sizes by the saved answers,
  // so it still shows syslog, and syslog is what starts: the snapshot and the baseline keep it on, and
  // the edit waits for step 2's own button. Round 1's start took it.
  const edited = setSyslog(fleetOf(3), false)
  expect(edited.discovery.snapshot).toMatchObject({ flow: true, syslog: true })
  const started = startRoles(edited)

  expect(started.golive.baseline).toMatchObject({ flow: true, syslog: true })
  expect(started.discovery.snapshot).toEqual(started.golive.baseline)
  expect(liveMonitorAction(started)).toBe('save')
})

// The start must start what step 6 showed: the stepper opens step 6 from a step 2 that was edited and
// not saved, and the press must neither re-size the plan nor start a kind of data the screen did not
// show. Step 6 sizes by the listener answers and volumes in force, the saved ones once discovery is
// done, before go live too (listenersInForce, expectedVolumes), and by the ranges the snapshot
// scanned, so these are the things it draws.
const shown = (s: NetworkAgentState) => ({
  header: provisionHeader(s),
  rows: provisionRows(s),
  needs: roleNeeds(s),
  listeners: listenersInForce(s),
  addresses: addresses(s),
})

// A range added to step 2 that nobody scanned. Only step 2's own button scans it.
const withRangeAdded = (s: NetworkAgentState): NetworkAgentState =>
  setTargetsText(s, `${s.monitor.targetsText}\n10.20.0.0/16`)

test.each([
  ['syslog is saved off', (s: NetworkAgentState) => setSyslog(s, false), 21, { syslog: false }],
  [
    'the flow volume is saved as 30,000',
    (s: NetworkAgentState) => setFlowRate(s, '30,000'), 33, { flowRate: '30,000' },
  ],
])('the start starts what step 6 showed when a range is added and %s', (_what, edit, machines, taken) => {
  // The answer is saved as step 2's button saves it, and the range is added after, not saved.
  const ready = fleetOf(3)
  const edited = withRangeAdded(applyLiveMonitor(edit(ready)))
  const before = shown(edited)
  expect(before.header).toBe(`Provision ${machines} machines · 1 vCPU / 1 GB each`)

  const started = startRoles(edited)

  expect(started.status).toBe('live')
  expect(shown(started)).toEqual(before)
  // The answer step 6 showed is the one that starts, and the scan is as it was.
  expect(started.golive.baseline).toEqual({ ...ready.discovery.snapshot, ...taken })
  // The range was never in the plan, so it is still waiting for step 2's own button, and step 2 is
  // as the customer left it.
  expect(liveMonitorAction(started)).toBe('discover')
  expect(started.monitor).toBe(edited.monitor)
})

test('the start leaves a volume typed in step 2 and not saved waiting, as step 6 did not show it', () => {
  // Step 6 sizes by the saved 12,000 records a second, so the press must not re-size the plan to the
  // 30,000 typed since: what starts is the saved volume, and the edit waits for step 2's own button.
  const ready = fleetOf(3)
  const edited = setFlowRate(ready, '30,000')
  const before = shown(edited)
  expect(before.header).toBe('Provision 23 machines · 1 vCPU / 1 GB each')

  const started = startRoles(edited)

  expect(shown(started)).toEqual(before)
  expect(started.golive.baseline).toEqual(ready.discovery.snapshot)
  expect(liveMonitorAction(started)).toBe('save')
})

test('the start starts the listeners step 6 showed when step 2 can no longer start a discovery', () => {
  // Syslog was saved off, and step 6 drew no syslog. The ranges were cleared after, so step 2 can't
  // be saved or start a discovery, but the plan never read them: it reads the ranges the snapshot
  // scanned.
  const ready = fleetOf(3)
  const edited = setTargetsText(applyLiveMonitor(setSyslog(ready, false)), '')
  const before = shown(edited)
  expect(before.header).toBe('Provision 21 machines · 1 vCPU / 1 GB each')
  expect(before.addresses.syslog).toEqual([])

  const started = startRoles(edited)

  expect(shown(started)).toEqual(before)
  expect(started.golive.baseline).toEqual({ ...ready.discovery.snapshot, syslog: false })
})

test('the start leaves the credentials fingerprint with the credentials the snapshot lists', () => {
  // Syslog was saved off, then a complete credential was added and not saved, so step 2 lists other
  // credentials than the ones that were tried. The saved answer is started, and the fingerprint stays
  // that of the credentials listed, or taking the new credential back out would still read as a
  // change to save.
  const ready = fleetOf(3)
  const added = addCredential(applyLiveMonitor(setSyslog(ready, false)), 'v2c')
  const edited = replaceCredential(added, {
    id: `cred-${ready.monitor.nextCredentialSeq}`, version: 'v2c', community: 'a-third-community',
  })
  expect(edited.monitor.credentials).toHaveLength(ready.monitor.credentials.length + 1)

  const started = startRoles(edited)

  expect(started.golive.baseline).toEqual({ ...ready.discovery.snapshot, syslog: false })
  expect(liveMonitorAction(started)).toBe('save')
  const taken = removeCredential(started, `cred-${ready.monitor.nextCredentialSeq}`)
  expect(liveMonitorAction(taken)).toBe('none')
})

test('a step 2 edit waiting to be saved is not taken, as the answers in force are the saved ones', () => {
  // Once live the snapshot's answers are the ones in force (savedMonitor), so nothing is taken from
  // step 2: only its own button applies an edit, and a press of any other must not use it up.
  const live = startRoles(fleetOf(3))
  const edited = setSyslog(setFlowRate(live, '30,000'), false)

  expect(liveMonitorAction(edited)).toBe('save')
  expect(takeAnswersInForce(edited)).toBe(edited)
  expect(shown(edited)).toEqual(shown(live))
})

test('a credential edited in place and not saved is not taken either: step 2 still offers to save it', () => {
  // savedMonitor lays an edit in place over the credentials the snapshot lists, so the ids still match and
  // only the fingerprint tells the edit from the credential that was tried. It waits for step 2's own
  // button like any other edit.
  const live = startRoles(fleetOf(3))
  const edited = replaceCredential(live, { id: 'cred-1', version: 'v2c', community: 'a-new-community' })

  expect(liveMonitorAction(edited)).toBe('save')
  const after = takeAnswersInForce(edited)
  expect(liveMonitorAction(after)).toBe('save')
  expect(after).toBe(edited)
})

test('pressing start again changes nothing', () => {
  const started = startRoles(fleetOf(3))

  expect(canStartRoles(started)).toBe(false)
  expect(startRoles(started)).toBe(started)
  // Not when the containers are up, or when a machine has joined since: they start on their own.
  const up = ticks(started, CONTAINER_START_TICKS)
  expect(startRoles(up)).toBe(up)
  const more = joinMachine(up)
  expect(startRoles(more)).toBe(more)
})

test('the start is off before discovery is done', () => {
  // Before the first discovery has ended no machine holds a role. A wider scan runs the discovery
  // again: it is not done, and the roles given before stay but the devices that fit are not known.
  const early = sampleReady()
  const ready = fleetOf(3)
  const wider = setTargetsText(ready, `${ready.monitor.targetsText}\n10.20.0.0/16`)
  const scanning = startDiscovery(wider)

  expect(canStartRoles(early)).toBe(false)
  expect(startRoles(early)).toBe(early)
  expect(scanning.discovery.status).toBe('running')
  expect(scanning.fleet.roles.snmp).toHaveLength(3)
  expect(canStartRoles(scanning)).toBe(false)
  expect(startRoles(scanning)).toBe(scanning)

  // On its last tick a discovery has found every device, so the devices that fit are known, and it
  // is not done until that tick ends. That alone keeps the start off.
  const last = { ...ready, discovery: { ...ready.discovery, status: 'running' as const } }
  expect(fitsNow(last)).toBe(fitsNow(ready))
  expect(fitsNow(last)).toBeGreaterThan(0)
  expect(canStartRoles(last)).toBe(false)
  expect(startRoles(last)).toBe(last)
})

test('the start is off with nothing that fits', () => {
  // The first machine has joined and holds no role yet.
  const bare = withoutRoles(discovered())
  expect(fitsNow(bare)).toBe(0)
  expect(canStartRoles(bare)).toBe(false)
  expect(startRoles(bare)).toBe(bare)

  // It holds the role, but it is offline and can't do the work.
  const down = withStatus(fleetOf(1), 1, 'offline')
  expect(fitsNow(down)).toBe(0)
  expect(canStartRoles(down)).toBe(false)
  expect(startRolesLabel(down)).toBe('Start monitoring what fits now (0 devices)')
  expect(canStartRoles(withStatus(down, 1, 'connected'))).toBe(true)
})

test.each(['flow', 'syslog'] as const)('one %s machine in is enough, whatever its slot', (kind) => {
  // No machine polls SNMP, but -13 and -14 hold the first two slots of this kind, each at an
  // address of its own, and both are connected.
  const holders = holding(fleetOf(14), { [kind]: named(13, 14) })

  expect(fitsNow(holders)).toBe(0)
  expect(canStartRoles(holders)).toBe(true)
  expect(startRoles(holders).status).toBe('live')
  // With -13 offline, -14 is still in at its own address, and the start goes by it.
  const first = withStatus(holders, 13, 'offline')
  expect(canStartRoles(first)).toBe(true)
  expect(startRoles(first).status).toBe('live')
  // With both down no machine of the kind is in.
  expect(canStartRoles(withStatus(first, 14, 'offline'))).toBe(false)
  // And a kind that is turned off has no addresses, so its machines are no reason to start.
  const off = applyLiveMonitor(
    kind === 'flow' ? setFlow(holders, false) : setSyslog(holders, false),
  )
  expect(canStartRoles(off)).toBe(false)
})

test("addressHolders lists the machines of a kind's slots", () => {
  // No flow slot is held until a flow machine joins.
  expect(addressHolders(fleetOf(12), 'flow')).toEqual([])
  // The eight flow machines hold the eight slots in the order they joined, -13 first.
  const eight = named(13, 20).map((name) => ({ name, connected: true }))
  expect(addressHolders(fleetOf(20), 'flow')).toEqual(eight)
  // A holder that is down keeps its slot, and is not connected.
  expect(addressHolders(withStatus(fleetOf(20), 13, 'offline'), 'flow')).toEqual([
    { name: nameOf(13), connected: false }, ...eight.slice(1),
  ])
  // Only the slots the plan needs are held: at 5,100 records a second it needs three, while the
  // roles list all eight until they are settled.
  const three = applyLiveMonitor(setFlowRate(fleetOf(20), '5,100'))
  expect(three.fleet.roles.flow).toHaveLength(8)
  expect(addressHolders(three, 'flow')).toEqual(eight.slice(0, 3))
  // Syslog's two slots are -21's and -22's.
  expect(addressHolders(fleetOf(22), 'syslog')).toEqual([
    { name: nameOf(21), connected: true }, { name: nameOf(22), connected: true },
  ])
  // A kind saved off has no slots, and so no holders, whatever its roles still list.
  const off = applyLiveMonitor(setFlow(fleetOf(13), false))
  expect(off.fleet.roles.flow).toEqual([nameOf(13)])
  expect(addressHolders(off, 'flow')).toBeNull()
  expect(addressHolders(off, 'syslog')).toEqual([])
})

test('before the start a container is ready, waiting or on standby', () => {
  const s = fleetOf(23)

  expect(containerStatus(s, nameOf(1))).toBe('ready')
  expect(containerStatus(s, nameOf(13))).toBe('ready')
  expect(containerStatus(s, nameOf(23))).toBe('standby')
  // A machine with no role waits, and so does a name that is no machine.
  expect(containerStatus(withoutRoles(discovered()), nameOf(1))).toBe('waiting')
  expect(containerStatus(s, 'nyc-netagent-99')).toBe('waiting')
  // An offline machine waits, whatever role it holds.
  expect(containerStatus(withStatus(s, 1, 'offline'), nameOf(1))).toBe('waiting')
  expect(containerStatus(withStatus(s, 23, 'offline'), nameOf(23))).toBe('waiting')
})

test('containers run after CONTAINER_START_TICKS ticks', () => {
  expect(CONTAINER_START_TICKS).toBe(6)
  let s = startRoles(fleetOf(3))
  for (let tick = 0; tick < CONTAINER_START_TICKS; tick++) {
    // From no ticks to the one before the last, the container is starting.
    expect(containerStatus(s, nameOf(1))).toBe('starting')
    s = advanceContainers(s)
    expect(s.fleet.containers[containerKey('snmp', 0, nameOf(1))]).toBe(tick + 1)
  }

  expect(containerStatus(s, nameOf(1))).toBe('running')
  expect(containerStatus(s, nameOf(3))).toBe('running')
  // It stays there: the count goes no further, and with nothing to change the state comes back.
  expect(advanceContainers(s)).toBe(s)
})

test('the containers do not tick before the start', () => {
  const ready = fleetOf(3)

  expect(advanceContainers(ready)).toBe(ready)
  expect(ready.fleet.containers).toEqual({})
})

test('the failover machine stays on standby through the start', () => {
  const started = startRoles(fleetOf(23))

  expect(containerStatus(started, nameOf(23))).toBe('standby')
  expect(containerStatus(started, nameOf(22))).toBe('starting')
  const up = ticks(started, CONTAINER_START_TICKS)
  expect(containerStatus(up, nameOf(23))).toBe('standby')
  expect(containerStatus(up, nameOf(22))).toBe('running')
})

test('a machine that joins after the start starts on its own', () => {
  const up = ticks(startRoles(fleetOf(3)), CONTAINER_START_TICKS)
  const more = joinMachine(up)
  const name = nameOf(4)

  expect(roleOf(more, name)).toEqual({ role: 'snmp', slot: 3 })
  // It is starting as soon as it has its role, before a tick has seen it, and nothing is saved yet.
  expect(containerStatus(more, name)).toBe('starting')
  expect(more.fleet.containers).toBe(up.fleet.containers)
  // The first tick saves it at one tick, and the machines that were up stay up.
  const first = advanceContainers(more)
  expect(first.fleet.containers[containerKey('snmp', 3, name)]).toBe(1)
  expect(containerStatus(first, nameOf(1))).toBe('running')
  // It runs after ticks of its own.
  expect(containerStatus(ticks(more, CONTAINER_START_TICKS - 1), name)).toBe('starting')
  expect(containerStatus(ticks(more, CONTAINER_START_TICKS), name)).toBe('running')
})

test('a container whose slot changes starts again', () => {
  const up = ticks(startRoles(fleetOf(3)), CONTAINER_START_TICKS)
  // -02 drops out of the list, as in a save edited by hand, and -03 moves up from slot 2 to 1.
  const moved = holding(up, { snmp: [nameOf(1), nameOf(3)] })

  expect(containerStatus(moved, nameOf(1))).toBe('running')
  expect(containerStatus(moved, nameOf(3))).toBe('starting')
  // The old keys go with the tick, so no entry is left for a container that is not there.
  expect(advanceContainers(moved).fleet.containers).toEqual({
    [containerKey('snmp', 0, nameOf(1))]: CONTAINER_START_TICKS,
    [containerKey('snmp', 1, nameOf(3))]: 1,
  })
})

test('a machine that gives up its role and gets it back starts again', () => {
  // Polling every device every 120 s needs 6 SNMP machines and not 12, so -07 to -12 wait as
  // failover machines. At 60 s again they return to their slots, and their containers start anew.
  const up = ticks(startRoles(fleetOf(23)), CONTAINER_START_TICKS)
  const slow = advanceContainers(settleRoles(pollEvery(up, 120)))

  expect(roleOf(slow, nameOf(7))).toEqual({ role: 'failover', slot: 1 })
  expect(containerStatus(slow, nameOf(7))).toBe('standby')
  expect(slow.fleet.containers[containerKey('snmp', 6, nameOf(7))]).toBeUndefined()
  expect(containerStatus(slow, nameOf(6))).toBe('running')

  const back = advanceContainers(settleRoles(pollEvery(slow, 60)))
  expect(roleOf(back, nameOf(7))).toEqual({ role: 'snmp', slot: 6 })
  expect(containerStatus(back, nameOf(7))).toBe('starting')
  expect(back.fleet.containers[containerKey('snmp', 6, nameOf(7))]).toBe(1)
  expect(containerStatus(ticks(back, CONTAINER_START_TICKS), nameOf(7))).toBe('running')
})

test('a machine that is offline runs no container, and starts one when it is back', () => {
  const up = ticks(startRoles(fleetOf(3)), CONTAINER_START_TICKS)
  const down = advanceContainers(withStatus(up, 2, 'offline'))

  expect(containerStatus(down, nameOf(2))).toBe('waiting')
  expect(Object.keys(down.fleet.containers).sort()).toEqual([
    containerKey('snmp', 0, nameOf(1)), containerKey('snmp', 2, nameOf(3)),
  ])
  // Its replacement joins under its name and is a new machine, so its container starts as new.
  const back = withStatus(down, 2, 'connected')
  expect(containerStatus(back, nameOf(2))).toBe('starting')
  expect(containerStatus(ticks(back, CONTAINER_START_TICKS), nameOf(2))).toBe('running')
})

test('the keys the containers are saved under are the ones a save loads back', () => {
  const up = ticks(startRoles(fleetOf(23)), 3)
  const saved: unknown = JSON.parse(JSON.stringify(up.fleet))

  expect(normalizeFleet(saved, initialState().fleet).containers).toEqual(up.fleet.containers)
})

test('shares follow the plan', () => {
  const s = fleetOf(23)

  expect(machineShare(s, nameOf(1))).toEqual({
    role: 'snmp', slot: 0, devices: 710, ranges: ['10.10.0.0/21'], text: '710 devices',
  })
  // A machine can take several ranges, and the share names them all.
  expect(machineShare(s, nameOf(4))).toEqual({
    role: 'snmp', slot: 3, devices: 872, ranges: ['10.10.24.0/22', '10.64.60.0/24'],
    text: '872 devices',
  })
  expect(machineShare(s, nameOf(13))).toEqual({
    role: 'flow', slot: 0, perSecond: 1500, text: '1,500 records a second',
  })
  expect(machineShare(s, nameOf(20))).toMatchObject({ role: 'flow', slot: 7, perSecond: 1500 })
  expect(machineShare(s, nameOf(21))).toEqual({
    role: 'syslog', slot: 0, perSecond: 1500, text: '1,500 messages a second',
  })
  expect(machineShare(s, nameOf(23))).toEqual({
    role: 'failover', slot: 0, text: 'none; stands in for any machine',
  })
  // The SNMP machines take every device between them.
  const devices = Array.from({ length: 12 }, (_, i) => machineShare(s, nameOf(i + 1))?.devices ?? 0)
  expect(devices.reduce((sum, count) => sum + count, 0)).toBe(9870)
})

test('a flow or syslog machine takes the load over the machines that hold its role', () => {
  // Only -13 of the 8 flow machines is in, so it takes all 12,000 records a second. Each machine
  // that joins takes a share off the others, down to 1,500 with all 8 in.
  expect(machineShare(fleetOf(13), nameOf(13))).toMatchObject({
    perSecond: 12000, text: '12,000 records a second',
  })
  expect(machineShare(fleetOf(14), nameOf(14))).toMatchObject({ perSecond: 6000 })
  expect(machineShare(fleetOf(20), nameOf(13))).toMatchObject({
    perSecond: 1500, text: '1,500 records a second',
  })
  // Syslog is 3,000 over the 2 syslog machines, or all of it for the first while it is alone.
  expect(machineShare(fleetOf(21), nameOf(21))).toMatchObject({ perSecond: 3000 })
  expect(machineShare(fleetOf(22), nameOf(21))).toMatchObject({ perSecond: 1500 })
})

test('raised flow is 1,875 a machine until the ninth flow machine joins, then 1,667', () => {
  // Raised to 15,000 the plan needs 9 flow machines and 8 are in, so each of the 8 takes 1,875.
  const up = raised(fleetOf(23))
  expect(machineShare(up, nameOf(13))).toMatchObject({
    perSecond: 1875, text: '1,875 records a second',
  })
  // When the ninth (-24) joins, the load is split 9 ways, and it takes its share too.
  const ninth = joinMachine(up)
  expect(machineShare(ninth, nameOf(13))).toMatchObject({
    perSecond: 1667, text: '1,667 records a second',
  })
  expect(machineShare(ninth, nameOf(24))).toMatchObject({ role: 'flow', slot: 8, perSecond: 1667 })
  // Syslog is as it was.
  expect(machineShare(up, nameOf(22))).toMatchObject({ perSecond: 1500 })
})

test("a machine that is down keeps its slot, and the others don't take up its share", () => {
  // -15 is offline but still holds its flow slot, so the load is split 8 ways as before and its
  // share waits for it, until another machine takes over or replaces it.
  const down = withStatus(fleetOf(20), 15, 'offline')

  expect(machineShare(down, nameOf(13))).toMatchObject({ perSecond: 1500 })
  expect(machineShare(down, nameOf(15))).toMatchObject({ perSecond: 1500 })
})

test('a flow machine has no share to give while the volume is not entered', () => {
  // A Yes whose number can't be read still needs one machine for the address, but has no load to
  // split. Step 2 does not save such a Yes, so it is put in force as a save from before volumes were
  // asked for left it.
  const cleared = savedAs(fleetOf(13), { flowRate: '' })

  expect(machineShare(cleared, nameOf(13))).toEqual({
    role: 'flow', slot: 0, text: 'volume not entered',
  })
})

test('the live share of a kind is its load over the machines that hold its slots', () => {
  const full = fleetOf(23)

  expect(liveShare(full, 'flow')).toEqual({ perSecond: 1500, text: '1,500 records a second' })
  expect(liveShare(full, 'syslog')).toEqual({ perSecond: 1500, text: '1,500 messages a second' })
  expect(liveShare(raised(full), 'flow')).toEqual({
    perSecond: 1875, text: '1,875 records a second',
  })
  // The first 12 machines poll SNMP, so no machine holds a flow slot yet and there is no one to
  // split the load over. A volume that can't be read has no number to split, and a No has no load.
  // Both are saved; step 2 does not save a Yes with no number, so savedAs puts that one in force.
  const none = { perSecond: null, text: 'volume not entered' }
  expect(liveShare(fleetOf(12), 'flow')).toEqual(none)
  expect(liveShare(savedAs(fleetOf(13), { flowRate: '' }), 'flow')).toEqual(none)
  expect(liveShare(applyLiveMonitor(setFlow(full, false)), 'flow')).toEqual(none)
})

test('an SNMP machine the plan has no block for has nothing to poll', () => {
  // Polling slowed to 120 s needs 6 blocks, and until the roles are settled 12 machines hold slots.
  const slow = pollEvery(fleetOf(12), 120)

  expect(machineShare(slow, nameOf(12))).toEqual({
    role: 'snmp', slot: 11, devices: 0, ranges: [], text: '0 devices',
  })
  expect(fitsNow(slow)).toBe(9870)
})

test('a machine with no role has no share', () => {
  expect(machineShare(withoutRoles(discovered()), nameOf(1))).toBeNull()
  expect(machineShare(fleetOf(3), 'nyc-netagent-99')).toBeNull()
})

// The Ping only role's machines run like any role's. A Ping only machine takes devices as an SNMP one
// does, but they are the ones that are only pinged, with no ranges of their own; the 58 PDUs moved to
// ping only (withPingOnly) are on -13 in the fleet of 24 (startedPingingFleet).

// The sample with `devices` of its devices ping only and `count` machines joined.
function joinedPinging(devices: number, count: number): NetworkAgentState {
  let s = withPingOnly(discovered(), devices)
  for (let i = 1; i < count; i++) s = joinMachine(s)
  return s
}

// The same with machines joined until `holders` of them hold the Ping only role: the SNMP machines
// the rest need come first.
function pingingWith(devices: number, holders: number): NetworkAgentState {
  let s = withPingOnly(discovered(), devices)
  while (s.fleet.roles.ping.length < holders) s = joinMachine(s)
  return s
}

test('a Ping only machine takes the devices that are only pinged', () => {
  const s = startedPingingFleet()

  expect(roleOf(s, nameOf(13))).toEqual({ role: 'ping', slot: 0 })
  expect(machineShare(s, nameOf(13))).toEqual({
    role: 'ping', slot: 0, devices: 58, ranges: [], text: '58 devices',
  })
  // The SNMP machines poll the rest: 9,870 devices, and these 58 are not polled with SNMP.
  const polled = named(1, 12).map((name) => machineShare(s, name)?.devices ?? 0)
  expect(polled.reduce((sum, devices) => sum + devices, 0)).toBe(9870 - 58)
})

test('Ping only machines share the devices out, and the one that is in takes them all', () => {
  // 8,751 devices need two Ping only machines. Until the second joins the first takes them all, as
  // the other roles' machines that are in take their role's load.
  const one = pingingWith(8751, 1)
  const [first] = one.fleet.roles.ping
  expect(machineShare(one, first)).toMatchObject({ role: 'ping', slot: 0, devices: 8751 })

  // With both in, they split the devices, the first taking the odd one, so none is lost.
  const two = pingingWith(8751, 2)
  expect(two.fleet.roles.ping[0]).toBe(first)
  expect(machineShare(two, first)?.devices).toBe(4376)
  expect(machineShare(two, two.fleet.roles.ping[1])).toMatchObject({
    slot: 1, devices: 4375, text: '4,375 devices',
  })
  // One device is "1 device".
  const single = pingingWith(1, 1)
  expect(machineShare(single, single.fleet.roles.ping[0])?.text).toBe('1 device')
  // A Ping only machine the plan has no slot for any more, as no device is only pinged until the
  // roles are settled, has none.
  const dropped = withPingOnly(one, 0)
  expect(roleOf(dropped, first)?.role).toBe('ping')
  expect(machineShare(dropped, first)?.devices).toBe(0)
})

test('the containers key a Ping only machine as ping-0@ its name', () => {
  const s = startedPingingFleet()

  expect(containerKey('ping', 0, nameOf(13))).toBe('ping-0@nyc-netagent-13')
  expect(Object.keys(s.fleet.containers)).toContain('ping-0@nyc-netagent-13')
  expect(containerStatus(s, nameOf(13))).toBe('running')
  expect(Object.keys(s.fleet.containers)).toHaveLength(23)
})

test('the start label counts the devices that are only pinged with the polled ones', () => {
  // 12 SNMP machines poll 9,812 devices, and the 58 that are only pinged wait for -13.
  const polling = joinedPinging(58, 12)
  expect(startRolesLabel(polling)).toBe('Start monitoring what fits now (9,812 devices)')
  // -13 joins the Ping only role: its 58 fit now, though flow and syslog still have no machine.
  const pinging = joinMachine(polling)
  expect(fitsNow(pinging)).toBe(9870)
  expect(startRolesLabel(pinging)).toBe('Start monitoring what fits now (9,870 devices)')
  // With every machine that does work in (12, 1, 8 and 2) it says all 9,870, as without them.
  expect(startRolesLabel(joinedPinging(58, 23))).toBe('Start monitoring (9,870 devices)')
  // A Ping only machine that is down fits nothing.
  expect(fitsNow(withStatus(pinging, 13, 'offline'))).toBe(9812)
})

test('a Ping only machine with devices is enough to start, with every device pinged and no data', () => {
  // SNMP is off for every profile and flow and syslog are answered No: no SNMP machine has anything
  // to poll, and the only work is the 9,870 devices on the Ping only machines.
  const bare = applyLiveMonitor(setSyslog(setFlow(withPingOnly(discovered(), 9870), false), false))
  expect(roleNeeds(bare)).toMatchObject({ snmp: 0, ping: 2, flow: 0, syslog: 0 })
  const first = settleRoles(bare)
  expect(roleOf(first, nameOf(1))).toEqual({ role: 'ping', slot: 0 })

  expect(fitsNow(first)).toBe(9870)
  expect(canStartRoles(first)).toBe(true)
  expect(startRolesLabel(first)).toBe('Start monitoring what fits now (9,870 devices)')
  expect(startRoles(first).status).toBe('live')
  // It has to be in: with that machine down nothing fits.
  expect(canStartRoles(withStatus(first, 1, 'offline'))).toBe(false)
})

// With a cluster that keeps flow and syslog on machines of its own, Data center (dcJoined: its 3
// SNMP polling, 3 flow and 1 syslog machines, -02 to -08, joined right after -01), the roles' lists
// hold its machines and the setup's together. Each counts its slots over its own places: the
// setup's slot k is the k-th of its own places in a list, and a cluster's machines take its own
// volume.

test("a cluster's flow machine takes its cluster's share", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines
  expect(machineShare(s, clusterMachines(s, 'data-center')[k])?.text).toBe('1,333 records a second')
  expect(routing(s, 'flow', 'data-center')?.total).toBe('4,000 records a second')
  expect(routing(withClustersLive(), 'flow', 'west')).toBeNull()
})

test("the setup's SNMP polling slots take its plan's blocks in order, behind Data center's", () => {
  // Data center's 3 SNMP polling machines joined after -01, so the setup's second, -09, is fifth in
  // the list: it holds the setup's slot 1 and takes its plan's second block, 10.64.0.0/22.
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  const { collectors } = collectorPlan(s)
  expect(s.fleet.roles.snmp.indexOf(nameOf(9))).toBe(4)
  expect(machineShare(s, nameOf(9))).toMatchObject({
    role: 'snmp', devices: 868, ranges: ['10.64.0.0/22'], text: '868 devices',
  })
  expect(collectors[1]).toMatchObject({ devices: 868 })
  // The setup's 9 SNMP polling machines take every device of its plan between them.
  const own = placesOf(s, 'snmp', null).map((place) => s.fleet.roles.snmp[place])
  expect(own).toHaveLength(9)
  const polled = own.map((name) => machineShare(s, name)?.devices ?? 0)
  expect(polled.reduce((sum, n) => sum + n, 0)).toBe(7590)
  expect(collectorPlan(s).devices).toBe(7590)
  // With -09 down, what fits now loses the block of its slot.
  expect(fitsNow(s) - fitsNow(withStatus(s, 9, 'offline'))).toBe(868)
})

test("every machine is in only once each cluster's are in too", () => {
  // The setup's 17 machines are in, and none of Data center's 7: the label says what fits now.
  let s = withDataCenter()
  for (let i = 1; i < 17; i++) s = joinMachine(s)
  expect(Object.values(roleFill(s)).map(({ need, connected }) => need - connected)).toEqual([
    0, 0, 0, 0, 0,
  ])
  expect(startRolesLabel(s)).toMatch(/^Start monitoring what fits now \(/)
  // Once Data center's are in too, every machine is; with its first flow machine (-21) down, the
  // label says what fits now again.
  const [dc] = clusterPlans(s)
  for (let i = 0; i < dc.machines + dc.flowMachines + dc.syslogMachines; i++) {
    s = joinMachine(s, { clusters: ['data-center'] })
  }
  expect(startRolesLabel(s)).toMatch(/^Start monitoring \(/)
  expect(clusterAddresses(s, 'data-center').flow[0].holder).toBe(nameOf(21))
  const down = withStatus(s, 21, 'offline')
  expect(startRolesLabel(down)).toMatch(/^Start monitoring what fits now \(/)
})

test("a cluster's flow or syslog machine that is in is enough to start, as the setup's is", () => {
  // Every SNMP polling machine is down, the setup's -01 and Data center's -02 to -04, so no device
  // fits; Data center's flow machines are in.
  const snmpDown = [1, 2, 3, 4].reduce((t, n) => withStatus(t, n, 'offline'), dcJoined())
  expect(fitsNow(snmpDown)).toBe(0)
  expect(canStartRoles(snmpDown)).toBe(true)
  // Its syslog machine alone is enough too; with it down as well, nothing is in.
  const syslogOnly = [5, 6, 7].reduce((t, n) => withStatus(t, n, 'offline'), snmpDown)
  expect(canStartRoles(syslogOnly)).toBe(true)
  expect(canStartRoles(withStatus(syslogOnly, 8, 'offline'))).toBe(false)
})

test("a cluster's live share is its kept volume over its machines that hold its slots", () => {
  const s = dcJoined(), k = clusterPlans(s)[0].machines, dc = clusterMachines(s, 'data-center')
  expect(liveShare(s, 'flow', 'data-center')).toEqual({
    perSecond: 1333, text: '1,333 records a second',
  })
  expect(liveShare(s, 'syslog', 'data-center')).toEqual({
    perSecond: 800, text: '800 messages a second',
  })
  expect(machineShare(s, dc[k + 3])).toMatchObject({ role: 'syslog', perSecond: 800 })
  // Its second flow machine, -06, is down and keeps its slot, so the others don't take its share.
  expect(dc[k + 1]).toBe(nameOf(6))
  const down = withStatus(s, 6, 'offline')
  expect(liveShare(down, 'flow', 'data-center')).toMatchObject({ perSecond: 1333 })
  // The setup's own 8,000 has no machine of the setup's to go to yet.
  const none = { perSecond: null, text: 'volume not entered' }
  expect(liveShare(s, 'flow')).toEqual(none)
  // A kind a cluster doesn't keep, and an id that is no cluster in force, have no share.
  expect(liveShare(withClustersLive(), 'flow', 'west')).toEqual(none)
  expect(liveShare(s, 'flow', 'south')).toEqual(none)
})

test("a cluster's Yes whose volume can't be read has no share, and still has its address", () => {
  // West keeps its flow, with no number: it needs one flow machine, for the address. Its first
  // machine takes its SNMP polling and the second its flow.
  const own = { clusters: ['west'] }
  const live = withClustersLive((t) => setClusterFlow(t, 'west', true))
  const s = joinMachine(joinMachine(live, own), own)
  const west = lastMachine(s).name
  expect(s.fleet.roles.flow).toEqual([west])
  expect(machineShare(s, west)).toEqual({ role: 'flow', slot: 0, text: 'volume not entered' })
  expect(routing(s, 'flow', 'west')).toMatchObject({
    total: 'volume not entered',
    machines: [{ name: west, share: 'volume not entered' }],
    missing: 0,
  })
  expect(clusterAddresses(s, 'west').flow.map(({ ip }) => ip)).toEqual(['10.30.1.31'])
})

// A cluster's devices wait for its machines: each of its SNMP polling machines that is in takes the
// block of its slot of the cluster's plan, as the setup's take theirs, and a machine clusters share
// takes a block of each. Data center's 2,280 devices are three blocks: 10.10.0.0/21 (710),
// 10.10.8.0/21 (710) and 10.10.16.0/21 (860).

test("a cluster's devices wait for its machine", () => {
  const s = withClustersLive()
  expect(fitsNow(s)).toBeLessThanOrEqual(9870 - 868 - 852)
  const joined = settleRoles(joinMachine(s, { clusters: ['west'] }))
  expect(fitsNow(joined) - fitsNow(s)).toBe(868)
})

test("with one of Data center's machines in, only its block fits", () => {
  const dc = { clusters: ['data-center'] }
  const s = withDataCenter()
  const one = joinMachine(s, dc)
  expect(fitsNow(one) - fitsNow(s)).toBe(710)
  expect(machineShare(one, lastMachine(one).name)).toMatchObject({
    role: 'snmp', devices: 710, ranges: ['10.10.0.0/21'], text: '710 devices',
  })
  // With its three in, all 2,280 fit; with the second, -03, down, its block waits for it.
  const all = joinMachine(joinMachine(one, dc), dc)
  expect(fitsNow(all) - fitsNow(s)).toBe(2280)
  expect(fitsNow(all) - fitsNow(withStatus(all, 3, 'offline'))).toBe(710)
})

test("a cluster's SNMP machine takes its block, and a shared one a block of each cluster", () => {
  const live = withClustersLive()
  const west = joinMachine(live, { clusters: ['west'] })
  expect(machineShare(west, lastMachine(west).name)).toEqual({
    role: 'snmp', slot: 1, devices: 868, ranges: ['10.64.0.0/22'], text: '868 devices',
  })
  const both = joinMachine(live, { clusters: ['west', 'north'] })
  expect(machineShare(both, lastMachine(both).name)).toMatchObject({
    devices: 1720, ranges: ['10.64.0.0/22', '10.64.4.0/22'], text: '1,720 devices',
  })
  expect(fitsNow(both) - fitsNow(live)).toBe(1720)
})

test("the whole count adds the clusters' devices once every machine is in", () => {
  let s = dcJoined()
  for (let i = 0; i < 20; i++) s = joinMachine(s)
  expect(startRolesLabel(s)).toBe('Start monitoring (9,870 devices)')
})
