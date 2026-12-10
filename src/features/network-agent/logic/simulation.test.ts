import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type { NetworkAgentState } from '../types'
import {
  CONTAINER_START_TICKS, containerKey, containerStatus, machineShare, startRoles, startRolesLabel,
} from './containers'
import type { ContainerStatus } from './containers'
import { EXTRA_SCAN_TICKS, applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { advanceInstall, markCopied, preflightDone, setInstallRegion } from './install'
import { addEveryMachine, joinMachine } from './joining'
import { setTargetsText } from './monitor'
import { collectorPlan, planUnits } from './plan'
import { MACHINE_ROLES, roleOf } from './roles'
import { addresses } from './routing'
import {
  DISCOVERY_RUN_TICKS, addScheduled, ignoreScheduled, runDiscoveryNow, triggerScheduledDiscovery,
} from './scheduled'
import { startSetup } from './setup'
import { TICK_MS, advance } from './simulation'
import {
  ACME_ROLES, connectInRegion, discovered, filledSample, nameOf, named, pollEvery, sampleReady, settle,
} from './testStates'

test('advance is a no-op when idle and ticks the install otherwise', () => {
  expect(TICK_MS).toBe(500)

  // Idle: an empty demo and a live demo come back as the same object, so the store skips the write.
  const empty = initialState()
  expect(advance(empty)).toBe(empty)
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(advance(live)).toBe(live)

  // During setup each tick is one install tick, once Copy has been pressed and a region is picked. Before
  // it there is nothing to wait for, so a tick has nothing to do and the store skips the write.
  const waiting = setInstallRegion(startSetup(empty), 'US')
  expect(advance(waiting)).toBe(waiting)
  const started = markCopied(waiting)
  const one = advance(started)
  expect(one.install.waitTicks).toBe(1)
  expect(one).toEqual(advanceInstall(started))
  expect(advance(one).install.waitTicks).toBe(2)
})

// Everything that takes time has finished: the preflight has its results, discovery is done and
// the draft of every model it finds is monitoring. The Linkwave is found by a scheduled discovery
// and not by this one, so it keeps waiting and holds nothing up.
const settled = (s: NetworkAgentState): boolean =>
  preflightDone(s) &&
  s.discovery.status === 'done' &&
  DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery').every(({ id }) => s.drafts[id].stage === 'monitoring')

test('advance settles once everything is done', () => {
  // A connected agent and the sample in step 2, with discovery started: the install, discovery and
  // draft steps of the chain all have work to do.
  let s = startDiscovery(filledSample(connectInRegion(startSetup(initialState()))))
  expect(settled(s)).toBe(false)

  // The sample's 60 ticks of discovery are the longest wait. The cap is for a chain that never
  // settles, which fails the test and does not hang it.
  for (let i = 0; i < 500 && !settled(s); i++) s = advance(s)
  expect(settled(s)).toBe(true)

  // With nothing left to tick, the same object comes back, so the store skips the write that the
  // ticker would otherwise make every 500 ms for as long as the app is open.
  expect(advance(s)).toBe(s)
})

test('advance brings the containers up along with everything else that ticks', () => {
  // Discovery is done and a tick has given the first machine its role, so monitoring can start while
  // the drafts still have ticks to make.
  const sample = filledSample(connectInRegion(startSetup(initialState())))
  const started = startRoles(advance(skipDiscovery(startDiscovery(sample))))
  expect(Object.values(started.fleet.containers)).toEqual([0])
  expect(started.drafts['ruckus-icx-8200-48pf'].stage).not.toBe('monitoring')

  // One tick of the chain is a tick of the containers too, and of the drafts, which come before it.
  const one = advance(started)
  expect(Object.values(one.fleet.containers)).toEqual([1])
  expect(one.drafts).not.toEqual(started.drafts)

  // Run on until a tick changes nothing. The drafts have finished, and the container of the first
  // machine is running.
  const s = settle(one)
  expect(DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery').every(({ id }) => s.drafts[id].stage === 'monitoring')).toBe(true)
  expect(containerStatus(s, 'nyc-netagent-01')).toBe('running')
  expect(advance(s)).toBe(s)
})

// What adding the devices a scheduled discovery found does to the plan. The plan is worked out from
// the devices found, so a device that is added is in it and one that is waiting or ignored is not.

// `count` ticks of the whole demo.
function tick(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advance(now)
  return now
}

// The sample with monitoring started on three machines: discovery is done, two more machines have
// joined, each has its role, and everything has come up.
function runningSample(): NetworkAgentState {
  const sample = filledSample(connectInRegion(startSetup(initialState())))
  const joined = joinMachine(joinMachine(settle(skipDiscovery(startDiscovery(sample)))))
  return settle(startRoles(settle(joined)))
}

// Each collector of a plan with the ranges it takes and its devices.
const holdings = (s: NetworkAgentState) =>
  collectorPlan(s).collectors.map(({ name, ranges, devices }) => [name, ranges.map(({ cidr }) => cidr), devices])

// The demo after the scheduled discovery has found its devices and the customer has added all 14.
const added = (running: NetworkAgentState): NetworkAgentState =>
  addScheduled(triggerScheduledDiscovery(running), SCHEDULED_DEVICE_IDS)

// Whether the container of every machine that does work is running.
const allRunning = (s: NetworkAgentState): boolean =>
  Object.values(s.fleet.containers).every((ticks) => ticks >= CONTAINER_START_TICKS)

test('adding the 14 new devices re-sizes the plan: 9,884 devices, still 12 collectors', () => {
  const running = runningSample()
  expect(collectorPlan(running)).toMatchObject({ devices: 9870 })
  expect(collectorPlan(running).collectors).toHaveLength(12)

  const after = added(running)
  expect(collectorPlan(after).devices).toBe(9884)
  expect(collectorPlan(after).collectors).toHaveLength(12)
  // Data center 2's nine new switches join its range, and the new range, in no site's range, goes
  // in beside it. The HQ's three new access points fill Collector 4 to its limit.
  expect(holdings(after)[2]).toEqual(['Collector 3', ['10.10.16.0/21', '10.10.40.0/24'], 871])
  expect(holdings(after)[3]).toEqual(['Collector 4', ['10.10.24.0/22', '10.64.60.0/24'], 875])
  // Collector 3 is data center 2's 869 devices (860 and the nine new switches) and the two Linkwave
  // routers, which have no site, so their range is one the plan knows nothing of, called other.
  const unit = (cidr: string) => planUnits(after).find((u) => u.cidr === cidr)
  expect(unit('10.10.16.0/21')).toMatchObject({ label: 'data center', devices: 869 })
  expect(unit('10.10.40.0/24')).toMatchObject({ label: 'other', devices: 2, load: 2, split: null })
  // The other ten collectors are as they were.
  const others = (s: NetworkAgentState) => holdings(s).filter((_, i) => i !== 2 && i !== 3)
  expect(others(after)).toEqual(others(running))
})

test('devices waiting in the review list, or ignored, are not in the plan', () => {
  const running = runningSample()
  const waiting = triggerScheduledDiscovery(running)
  const ignored = ignoreScheduled(waiting, SCHEDULED_DEVICE_IDS)

  for (const s of [waiting, ignored]) {
    expect(collectorPlan(s).devices).toBe(9870)
    expect(holdings(s)).toEqual(holdings(running))
    expect(allRunning(s)).toBe(true)
  }
})

test('advance ticks the scan of added ranges along with everything else that ticks', () => {
  // The sample live with every container running, and a range with no device in it added to step 2.
  const running = runningSample()
  const s = applyLiveMonitor(setTargetsText(running, `${running.monitor.targetsText}\n10.20.0.0/16`))
  expect(s.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 0 })

  // One tick of the chain is a tick of the scan too.
  expect(advance(s).discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 1 })
  const over = tick(s, EXTRA_SCAN_TICKS)
  expect(over.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: EXTRA_SCAN_TICKS })
  // It found nothing, so every container went on as it was, and the next tick has nothing to do.
  expect(over.fleet.containers).toEqual(running.fleet.containers)
  expect(allRunning(over)).toBe(true)
  expect(advance(over)).toBe(over)
})

// A run of discovery the customer started ticks with the rest. It comes before the drafts, so the
// model that only a scheduled discovery finds, the Linkwave routers', starts its walk on the tick the
// run ends, as the models of the first discovery do.
test('advance ticks a run of discovery along with everything else that ticks', () => {
  const live = runningSample()
  const started = runDiscoveryNow(live)
  expect(live.drafts['linkwave-ax3000'].stage).toBe('waiting')

  expect(advance(started).scheduled.running).toBe(1)
  const last = tick(started, DISCOVERY_RUN_TICKS - 1)
  expect(last.scheduled).toMatchObject({ found: false, running: DISCOVERY_RUN_TICKS - 1 })
  expect(last.drafts['linkwave-ax3000'].stage).toBe('waiting')

  const over = advance(last)
  expect(over.scheduled).toMatchObject({ found: true, running: null })
  expect(over.drafts['linkwave-ax3000']).toEqual({ stage: 'walk', ticksInStage: 0, merged: false })
  // Nothing found is added until the customer says so, so the containers go on as they were.
  expect(over.fleet.containers).toEqual(live.fleet.containers)
})

test('advance settles once a run has ended and the models it found are drafted', () => {
  const done = settle(runDiscoveryNow(runningSample()))

  expect(done.scheduled.running).toBeNull()
  expect(done.scheduled.lastRun).toEqual({ kind: 'manual', time: '10:42', found: 14 })
  expect(done.drafts['linkwave-ax3000'].stage).toBe('monitoring')
  expect(allRunning(done)).toBe(true)
  expect(advance(done)).toBe(done)
})

// Step 6's orchestration on the ticker. The machines that the Demo's "Add every machine the plan
// needs" queues join one a tick, each given its role as it joins, and once monitoring has started
// the container of each comes up. The tests run on the presenter's sample with discovery done and
// only the first machine in, whose plan asks for 23 machines: 12 SNMP polling, 8 flow, 2 syslog and
// 1 failover.

// How far the containers of the 23 machines have come, in the order of the machines: the 22 that do
// work are all at one status, and the failover machine stands by.
const containersAt = (status: ContainerStatus): ContainerStatus[] =>
  [...Array<ContainerStatus>(22).fill(status), 'standby']
const statusesOf = (s: NetworkAgentState): ContainerStatus[] =>
  s.machines.map(({ name }) => containerStatus(s, name))

test('the tick joins queued machines, settles roles and starts containers', () => {
  // The ticks that took the sample through discovery gave the first machine its role: SNMP polling.
  expect(roleOf(discovered(), nameOf(1))).toEqual({ role: 'snmp', slot: 0 })

  // 22 machines are queued. One joins on each tick and is given its role in the same tick, the one
  // the table gives it by its place in the order.
  let s = addEveryMachine(discovered())
  expect(s.fleet.joining).toBe(22)
  for (let n = 2; n <= 23; n++) {
    s = advance(s)
    expect(s.machines).toHaveLength(n)
    expect(s.fleet.joining).toBe(23 - n)
    const expected = MACHINE_ROLES.find((role) => ACME_ROLES[role].includes(nameOf(n)))
    expect(roleOf(s, nameOf(n))?.role).toBe(expected)
  }
  expect(advance(s).machines).toHaveLength(23)

  // The roles are the table's, the first SNMP machine has the first block of ranges and each flow
  // and syslog machine holds its slot's address: -13 to -20 at 10.20.0.31 to 10.20.0.38, -21 and
  // -22 at 10.20.0.41 and 10.20.0.42.
  expect(s.fleet.roles).toEqual(ACME_ROLES)
  expect(machineShare(s, nameOf(1))).toMatchObject({ devices: 710, ranges: ['10.10.0.0/21'] })
  expect(machineShare(s, nameOf(13))).toMatchObject({ perSecond: 1500 })
  expect(machineShare(s, nameOf(21))).toMatchObject({ perSecond: 1500 })
  const { flow, syslog } = addresses(s)
  expect(flow.map(({ ip, holder }) => [ip, holder])).toEqual(
    named(13, 20).map((holder, i) => [`10.20.0.${31 + i}`, holder]),
  )
  expect(syslog.map(({ ip, holder }) => [ip, holder])).toEqual([
    ['10.20.0.41', nameOf(21)], ['10.20.0.42', nameOf(22)],
  ])

  // Nothing runs before the start: the machines that do work are ready, and the ticks start
  // nothing.
  expect(statusesOf(s)).toEqual(containersAt('ready'))
  expect(s.fleet.containers).toEqual({})

  // Starting puts the container of each machine that does work at no ticks. It is Starting for
  // CONTAINER_START_TICKS ticks and then Running, and the failover machine, which has none, stands
  // by.
  expect(startRolesLabel(s)).toBe('Start monitoring (9,870 devices)')
  const started = startRoles(s)
  expect(Object.keys(started.fleet.containers)).toHaveLength(22)
  expect(statusesOf(started)).toEqual(containersAt('starting'))
  expect(statusesOf(tick(started, CONTAINER_START_TICKS - 1))).toEqual(containersAt('starting'))
  const up = tick(started, CONTAINER_START_TICKS)
  expect(statusesOf(up)).toEqual(containersAt('running'))
  expect(Object.values(up.fleet.containers)).toEqual(Array(22).fill(CONTAINER_START_TICKS))
})

test("an idle setup's tick still returns the same state", () => {
  // The first machine in, discovery done, its role given and nothing queued: nothing is left to
  // tick, so the store skips the write.
  const idle = discovered()
  expect(advance(idle)).toBe(idle)

  // A queue waits while the plan isn't known, because discovery isn't done, and the tick changes
  // nothing: no machine joins and the queue keeps its count. The install has to be over first, or
  // its own ticks would be the change.
  const waiting = settle(sampleReady())
  const queued = { ...waiting, fleet: { ...waiting.fleet, joining: 5 } }
  expect(advance(queued)).toBe(queued)

  // The whole fleet, started with every container running, has nothing left to tick either. The cap
  // of settle is for a fleet that never settles, which fails the test and does not hang it.
  const up = settle(startRoles(settle(addEveryMachine(idle))))
  expect(statusesOf(up)).toEqual(containersAt('running'))
  expect(advance(up)).toBe(up)
})

test('a machine that joins after the start starts its container on its own', () => {
  // Monitoring starts with what fits now, the first machine, and the others join afterwards.
  const first = discovered()
  expect(startRolesLabel(first)).toBe('Start monitoring what fits now (710 devices)')
  const started = startRoles(first)
  expect(statusesOf(started)).toEqual(['starting'])

  // One joins on each tick and its container is Starting from that tick on, while the first has
  // long run. Within CONTAINER_START_TICKS ticks of the last to join every container runs.
  const joined = tick(addEveryMachine(started), 22)
  expect(joined.machines).toHaveLength(23)
  expect(containerStatus(joined, nameOf(1))).toBe('running')
  expect(containerStatus(joined, nameOf(22))).toBe('starting')
  expect(statusesOf(tick(joined, CONTAINER_START_TICKS))).toEqual(containersAt('running'))
})

test('a tick that changes the plan gives the containers their new roles in the same tick', () => {
  // The whole fleet runs. Polling every device every 120 s halves the SNMP machines the plan needs,
  // 12 to 6, so the six it no longer needs wait as failover machines behind -23. The roles are
  // settled before the containers are counted, so no container is saved under a role its machine
  // has given up, and none lacks the one it has been given.
  const up = settle(startRoles(settle(addEveryMachine(discovered()))))
  // The keys the roles ask for. The failover machines run nothing, so they have none.
  const keysOf = (s: NetworkAgentState): string[] =>
    MACHINE_ROLES.filter((role) => role !== 'failover').flatMap((role) =>
      s.fleet.roles[role].map((name, slot) => containerKey(role, slot, name)),
    ).sort()

  const slowed = advance(pollEvery(up, 120))
  expect(slowed.fleet.roles.snmp).toEqual(named(1, 6))
  expect(slowed.fleet.roles.failover).toEqual([nameOf(23), ...named(7, 12)])
  expect(Object.keys(slowed.fleet.containers).sort()).toEqual(keysOf(slowed))
  expect(containerStatus(slowed, nameOf(1))).toBe('running')

  // At 60 s again the six return to their SNMP slots, and their containers start again.
  const back = advance(pollEvery(slowed, 60))
  expect(back.fleet.roles).toEqual(ACME_ROLES)
  expect(Object.keys(back.fleet.containers).sort()).toEqual(keysOf(back))
  expect(containerStatus(back, nameOf(1))).toBe('running')
  expect(containerStatus(back, nameOf(7))).toBe('starting')
})
