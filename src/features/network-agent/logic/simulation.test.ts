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
import { collectorKey } from './collectorKeys'
import { STARTING_TICKS, collectorStatuses, startMonitoring } from './golive'
import { advanceInstall, markCopied, preflightDone, setInstallRegion } from './install'
import { addEveryMachine } from './joining'
import { addMachine, collectorsHeld, isMachineAvailable, listenerSize, placement } from './machines'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { collectorPlan, planUnits } from './plan'
import { REPLACE_WAIT_TICKS, failMachine, startReplacement } from './recovery'
import { MACHINE_ROLES, roleOf } from './roles'
import { addresses } from './routing'
import {
  DISCOVERY_RUN_TICKS, addScheduled, ignoreScheduled, runDiscoveryNow, triggerScheduledDiscovery,
} from './scheduled'
import { startSetup } from './setup'
import { TICK_MS, advance } from './simulation'
import {
  ACME_ROLES, connectInRegion, discovered, nameOf, named, pollEvery, running, sampleReady, settle,
} from './testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll, upgradeMachine } from './upgrade'

// A new upgrade's registry fields, which these tests don't change: both images found, no failed pull.
const IMAGES_OK = { imagesFound: 2, pullFailed: null }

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
  let s = startDiscovery(fillSampleMonitor(connectInRegion(startSetup(initialState()))))
  expect(settled(s)).toBe(false)

  // The sample's 60 ticks of discovery are the longest wait. The cap is for a chain that never
  // settles, which fails the test and does not hang it.
  for (let i = 0; i < 500 && !settled(s); i++) s = advance(s)
  expect(settled(s)).toBe(true)

  // With nothing left to tick, the same object comes back, so the store skips the write that the
  // ticker would otherwise make every 500 ms for as long as the app is open.
  expect(advance(s)).toBe(s)
})

test('advance brings the collectors up along with everything else that ticks', () => {
  // Discovery is done, so monitoring can start while the drafts still have ticks to make.
  const sample = fillSampleMonitor(connectInRegion(startSetup(initialState())))
  const started = startMonitoring(skipDiscovery(startDiscovery(sample)))
  expect(Object.values(started.golive.collectors)).toEqual([0, 0, 0])
  expect(started.drafts['ruckus-icx-8200-48pf'].stage).toBe('waiting')

  // One tick of the chain is a tick of the go-live part too, and of the drafts, which come before
  // it.
  const one = advance(started)
  expect(Object.values(one.golive.collectors)).toEqual([1, 1, 1])
  expect(one.drafts['ruckus-icx-8200-48pf'].stage).not.toBe('waiting')

  // Run on until a tick changes nothing. The drafts have finished, and the three collectors on the
  // first machine are running.
  const s = settle(one)
  expect(DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery').every(({ id }) => s.drafts[id].stage === 'monitoring')).toBe(true)
  expect(Object.values(collectorStatuses(s)).slice(0, 3)).toEqual(['running', 'running', 'running'])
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

// The sample with monitoring started on all twelve collectors: discovery is done, two more machines
// have joined so that every collector has one, and everything has come up.
function runningSample(): NetworkAgentState {
  const sample = fillSampleMonitor(connectInRegion(startSetup(initialState())))
  const joined = addMachine(addMachine(skipDiscovery(startDiscovery(sample))))
  return settle(startMonitoring(joined))
}

// Each collector of a plan with the ranges it takes and its devices.
const holdings = (s: NetworkAgentState) =>
  collectorPlan(s).collectors.map(({ name, ranges, devices }) => [name, ranges.map(({ cidr }) => cidr), devices])

// The demo after the scheduled discovery has found its devices and the customer has added all 14.
const added = (running: NetworkAgentState): NetworkAgentState =>
  addScheduled(triggerScheduledDiscovery(running), SCHEDULED_DEVICE_IDS)

// The key a collector of the plan is saved under in the go-live part: its ranges and its machine.
function keyOf(s: NetworkAgentState, collectorId: string): string {
  const collector = collectorPlan(s).collectors.find(({ id }) => id === collectorId)
  const machine = placement(s).machineOf[collectorId]
  if (collector === undefined || typeof machine !== 'string') throw new Error(`${collectorId} has no key`)
  return collectorKey(collector, machine)
}

const allRunning = (s: NetworkAgentState): boolean =>
  Object.values(collectorStatuses(s)).every((status) => status === 'running')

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

test('the collector whose ranges changed starts again, and the others stay running', () => {
  const running = runningSample()
  const s = added(running)
  expect(allRunning(running)).toBe(true)

  // Collector 3 has another range now, so it is another collector to the go-live part. Collector 4
  // has the ranges it had, with three more devices, and carries on.
  expect(collectorStatuses(s)).toMatchObject({ 'collector-3': 'starting', 'collector-4': 'running' })
  expect(Object.values(collectorStatuses(s)).filter((status) => status === 'running')).toHaveLength(11)

  // It is up again after STARTING_TICKS ticks, and what it was saved under before goes.
  expect(collectorStatuses(tick(s, STARTING_TICKS - 1))['collector-3']).toBe('starting')
  const up = tick(s, STARTING_TICKS)
  expect(allRunning(up)).toBe(true)
  const keys = Object.keys(up.golive.collectors)
  expect(keys).toHaveLength(12)
  expect(Object.keys(running.golive.collectors)).toContain(keyOf(running, 'collector-3')) // it was saved so
  expect(keys).toContain(keyOf(up, 'collector-3'))
  expect(keys).not.toContain(keyOf(running, 'collector-3'))
})

// The names of the three machines of the running sample.
const FLEET = ['nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03']

// How many collectors each machine runs, in the order the machines joined.
const sizesOf = (s: NetworkAgentState): number[] =>
  placement(s).machines.map(({ collectorIds }) => collectorIds.length)

// Whether each machine runs within one of the collectors it ran before, and the twelve are all
// placed. A collector that was lent to another machine while its own upgraded stays where it was
// lent when both are within one of their count, so a roll does not always end where it began.
function expectWithinOne(after: ReadonlyArray<number>, before: ReadonlyArray<number>): void {
  after.forEach((size, i) => expect(Math.abs(size - before[i])).toBeLessThanOrEqual(1))
  expect(after.reduce((sum, n) => sum + n, 0)).toBe(before.reduce((sum, n) => sum + n, 0))
}

// The keys that are saved in the go-live part for the collectors that run on a machine.
const keysOn = (s: NetworkAgentState, machine: string): string[] =>
  Object.keys(s.golive.collectors).filter((key) => key.endsWith(`@${machine}`))

test('advance rolls an upgrade along with everything else that ticks', () => {
  // The new version is offered and "Upgrade all" is pressed: the first machine is upgrading.
  const sample = runningSample()
  const all = upgradeAll(offerUpgrade(sample))
  expect(all.upgrade).toMatchObject({ current: 'nyc-netagent-01', ticks: 0, queue: FLEET.slice(1) })

  // One tick of the chain is a tick of the upgrade too, and after UPGRADE_TICKS the first machine
  // is on the new version and the second is upgrading.
  expect(advance(all).upgrade).toMatchObject({ current: 'nyc-netagent-01', ticks: 1 })
  expect(tick(all, UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [FLEET[2]], current: FLEET[1], ticks: 0, done: [FLEET[0]], ...IMAGES_OK,
  })

  // Run on until a tick changes nothing: the upgrade is over, and the collectors that waited have
  // come up, so every one of the twelve is running. A collector that was lent to another machine
  // may stay where it was lent, so each machine has within one of the collectors it had.
  const over = settle(all)
  expect(over.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: FLEET, ...IMAGES_OK })
  expect(allRunning(over)).toBe(true)
  expect(Object.values(placement(over).machineOf)).not.toContain(null)
  expectWithinOne(sizesOf(over), sizesOf(sample))
  expect(advance(over)).toBe(over)
})

test('the upgrade ticks last: collectors that move are saved on the tick after it', () => {
  // While the first machine upgrades its collectors have none of its keys: Collector 1 runs on the
  // third machine, which has room for it, and Collectors 2 and 3 wait.
  const all = upgradeAll(offerUpgrade(runningSample()))
  const during = tick(all, UPGRADE_TICKS - 1)
  expect(placement(during).machineOf).toMatchObject({
    'collector-1': 'nyc-netagent-03', 'collector-2': null, 'collector-3': null,
  })
  expect(keysOn(during, 'nyc-netagent-01')).toEqual([])

  // The tick that ends the upgrade ticks the collectors first, then the upgrade. The first machine
  // has its waiting collectors back as this tick leaves the state, so Collectors 2 and 3 show as
  // starting at no ticks, and are saved by the next tick, which starts them at 1. Collector 1 ran
  // on the third machine for the whole upgrade, which is one above its four while the first machine
  // is one below its three, so it stays there and keeps running.
  const over = advance(during)
  expect(over.upgrade.done).toEqual(['nyc-netagent-01'])
  expect(keysOn(over, 'nyc-netagent-01')).toEqual([])
  expect(collectorStatuses(over)).toMatchObject({
    'collector-1': 'running', 'collector-2': 'starting', 'collector-3': 'starting',
  })
  // The second machine starts upgrading on that same tick, and the one place the first machine has
  // left takes Collector 4, so the keys saved on the first machine are for 2, 3 and 4.
  const next = advance(over)
  expect(over.upgrade.current).toBe('nyc-netagent-02')
  expect(keysOn(next, 'nyc-netagent-01')).toEqual(
    [2, 3, 4].map((n) => keyOf(next, `collector-${n}`)),
  )
  expect(placement(next).machineOf['collector-4']).toBe('nyc-netagent-01')
  const ticksOnFirst = keysOn(next, 'nyc-netagent-01').map((key) => next.golive.collectors[key])
  expect(ticksOnFirst).toEqual([1, 1, 1])
})

// The second of the three machines has stopped responding, a tick has gone by, and its replacement has
// been asked for. Collector 4 found room on the third machine and Collectors 5 to 8 wait.
const askedForReplacement = (): NetworkAgentState =>
  startReplacement(advance(failMachine(runningSample(), FLEET[1])), FLEET[1])

test('advance counts a replacement along with everything else that ticks', () => {
  const asked = askedForReplacement()
  expect(asked.recovery.replacing).toMatchObject({ name: FLEET[1], ticks: 0 })

  // One tick of the chain is a tick of the replacement too, and of the collectors that came up.
  const one = advance(asked)
  expect(one.recovery.replacing).toMatchObject({ ticks: 1 })
  expect(keyOf(one, 'collector-4')).toBe(keyOf(asked, 'collector-4'))
  expect(one.golive.collectors[keyOf(one, 'collector-4')]).toBe(
    asked.golive.collectors[keyOf(asked, 'collector-4')] + 1,
  )

  // After REPLACE_WAIT_TICKS the machine has joined.
  expect(tick(asked, REPLACE_WAIT_TICKS - 1).recovery.replacing).toMatchObject({ ticks: 5 })
  const back = tick(asked, REPLACE_WAIT_TICKS)
  expect(back.recovery).toMatchObject({ failed: [], replacing: null })
  expect(back.recovery.restored).toEqual({ version: 9, machine: FLEET[1] })
})

test('the replacement ticks last: collectors it takes over are saved on the tick after it', () => {
  // While it waits, Collectors 5 to 8 have no machine and so none of its keys are saved. Collector 4
  // has run on the third machine since the second stopped responding.
  const waiting = tick(askedForReplacement(), REPLACE_WAIT_TICKS - 1)
  expect(placement(waiting).machineOf).toMatchObject({ 'collector-4': FLEET[2], 'collector-5': null })
  expect(keysOn(waiting, FLEET[1])).toEqual([])
  expect(collectorStatuses(waiting)['collector-4']).toBe('running')

  // The tick that joins it ticks the collectors first, then the replacement. The second machine has
  // the collectors that waited for it, 5 to 8, back as this tick leaves the state, so they show as
  // starting at no ticks, and the next tick saves them, starting at 1. Collector 4 stays on the third
  // machine, which is one above its four while the second is one below its five: it keeps its key and
  // keeps running, with its ticks counting on, and so is not among the second machine's.
  const back = advance(waiting)
  expect(back.recovery.replacing).toBeNull()
  expect(keysOn(back, FLEET[1])).toEqual([])
  expect(placement(back).machineOf).toMatchObject({
    'collector-4': FLEET[2], 'collector-5': FLEET[1], 'collector-8': FLEET[1],
  })
  expect(collectorStatuses(back)).toMatchObject({
    'collector-4': 'running', 'collector-5': 'starting', 'collector-8': 'starting',
  })
  expect(keyOf(back, 'collector-4')).toBe(keyOf(waiting, 'collector-4'))
  expect(back.golive.collectors[keyOf(back, 'collector-4')]).toBe(STARTING_TICKS)
  const next = advance(back)
  expect(keysOn(next, FLEET[1]).map((key) => next.golive.collectors[key])).toEqual([1, 1, 1, 1])
  expect(keyOf(next, 'collector-4')).toBe(keyOf(waiting, 'collector-4'))
})

test('advance settles once the replacement has joined and its collectors are running', () => {
  const end = settle(askedForReplacement())

  expect(end.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 9, machine: FLEET[1] },
    replaced: [FLEET[1]],
  })
  expect(allRunning(end)).toBe(true)
  // The replacement has the 4 collectors that waited for it. Collector 4 found room on the third
  // machine and stays there, so the machines share the twelve 3 / 4 / 5 and not 3 / 5 / 4: each is
  // within one of its count.
  expect(sizesOf(end)).toEqual([3, 4, 5])
  expectWithinOne(sizesOf(end), [3, 5, 4])
  expect(placement(end).machineOf['collector-4']).toBe(FLEET[2])
  // With nothing left to tick, the same object comes back, so the store skips the write.
  expect(advance(end)).toBe(end)
})

test('a collector that moves off an upgrading machine runs on another before it goes back', () => {
  // While the first machine upgrades, Collector 1 runs on the third. It starts there at no ticks,
  // is running STARTING_TICKS ticks later, and the upgrade lasts longer than that, so it runs there
  // for the rest of the upgrade.
  const all = upgradeAll(offerUpgrade(runningSample()))
  expect(placement(all).machineOf['collector-1']).toBe('nyc-netagent-03')
  expect(collectorStatuses(tick(all, STARTING_TICKS - 1))['collector-1']).toBe('starting')
  expect(collectorStatuses(tick(all, STARTING_TICKS))['collector-1']).toBe('running')
  expect(collectorStatuses(tick(all, UPGRADE_TICKS - 1))['collector-1']).toBe('running')
})

// A roll with a machine joining part-way: the running sample on `count` machines, the new version
// offered and "Upgrade all" pressed, ticked `ticks` times, and then the next machine joins.
const rollWithJoin = (count: number, ticks: number): NetworkAgentState =>
  addMachine(tick(upgradeAll(offerUpgrade(running(count))), ticks))

// One tick of the demo as the state before it and the state after it.
type Tick = [NetworkAgentState, NetworkAgentState]

// The first `count` ticks of the demo from a state, or fewer if a tick changes nothing: the demo has
// settled. Working out where the collectors run takes a pass over the devices for every state, so a
// test that looks at every tick keeps `count` low.
function ticksFrom(s: NetworkAgentState, count: number): Tick[] {
  const ticks: Tick[] = []
  let now = s
  while (ticks.length < count) {
    const next = advance(now)
    if (next === now) break
    ticks.push([now, next])
    now = next
  }
  return ticks
}

// The ids of the collectors that are running, in the order of the plan.
const runningIn = (s: NetworkAgentState): string[] =>
  Object.entries(collectorStatuses(s)).flatMap(([id, status]) => (status === 'running' ? [id] : []))

test('a machine that joins during the second upgrade does not make two collectors swap machines', () => {
  // Three machines running, "Upgrade all" pressed, and the second machine has been upgrading for
  // one tick when "Add a machine" is pressed. The first machine is back with Collectors 2 and 3,
  // Collector 1 stayed on the third, and Collector 4 runs on the first, which has room for it. The
  // fourth machine runs nothing and is three below its share, and the third runs five against
  // three, so the join re-balances the collectors, once.
  const joined = rollWithJoin(3, UPGRADE_TICKS + 1)
  expect(joined.upgrade).toMatchObject({ current: 'nyc-netagent-02', ticks: 1 })
  const machines = (s: NetworkAgentState): string[] =>
    Array.from({ length: 12 }, (_, i) =>
      String(placement(s).machineOf[`collector-${i + 1}`]).slice(-2))
  expect(machines(joined)).toEqual('03 01 01 01 03 03 04 04 03 03 04 04'.split(' '))

  // One tick later, with nothing pressed, every collector is where it was. Collectors 8 and 10 used
  // to change places, and both started again, though 10 had run on the third machine all along.
  const next = advance(joined)
  expect(machines(next)).toEqual(machines(joined))
  expect(machines(advance(next))).toEqual(machines(next))
  expect(runningIn(joined)).toContain('collector-10')
  for (const id of runningIn(joined)) expect(collectorStatuses(next)[id], id).toBe('running')
})

// The press that starts a roll: "Upgrade all", or the "Upgrade" of one machine.
const pressUpgrade = (s: NetworkAgentState, who: string): NetworkAgentState =>
  who === 'all' ? upgradeAll(s) : upgradeMachine(s, who)

// Whether no machine runs more collectors than it holds. The first one also runs the listeners.
function withinWhatMachinesHold(s: NetworkAgentState): boolean {
  const on = Object.values(placement(s).machineOf)
  return s.machines.every((machine, i) => {
    const listeners = i === 0 ? listenerSize(s.monitor) : { vcpu: 0, memoryGb: 0 }
    return on.filter((name) => name === machine.name).length <= collectorsHeld(machine, listeners)
  })
}

// What holds at every tick of a roll. Nothing runs on the machine that is upgrading, and no machine
// runs more than it holds. A tick that neither starts nor ends an upgrade leaves every collector on
// the machine it runs on, so the ones that are running keep running. `where` says which roll it is,
// for the message of a test that fails.
function expectSteadyRoll(ticks: ReadonlyArray<Tick>, where: string): void {
  for (const [before, after] of ticks) {
    const at = `${where}; ${after.upgrade.current} upgrading at tick ${after.upgrade.ticks}`
    for (const s of [before, after]) {
      expect(withinWhatMachinesHold(s), at).toBe(true)
      if (s.upgrade.current !== null) {
        expect(Object.values(placement(s).machineOf), at).not.toContain(s.upgrade.current)
      }
    }
    if (after.upgrade.current !== before.upgrade.current) continue

    expect(placement(after).machineOf, at).toEqual(placement(before).machineOf)
    for (const id of runningIn(before)) {
      expect(collectorStatuses(after)[id], `${id}, ${at}`).toBe('running')
    }
  }
}

// The moments of a roll at which a machine is made to join, in ticks since the press of "Upgrade":
// the first three ticks of each upgrade, its last two, and the end of the roll. The ticks between
// are like the third, because by then what is saved says where every collector runs, and the
// placement reads only which collectors are saved and which machine is upgrading, not how far each
// collector or the upgrade has come.
function joinMoments(upgrades: number): number[] {
  const moments = new Set([upgrades * UPGRADE_TICKS])
  for (let i = 0; i < upgrades; i++) {
    for (const inside of [0, 1, 2, UPGRADE_TICKS - 2, UPGRADE_TICKS - 1]) {
      moments.add(i * UPGRADE_TICKS + inside)
    }
  }
  return [...moments].sort((a, b) => a - b)
}

test.each([
  [3, 'all'], [4, 'all'], [3, 'nyc-netagent-01'], [3, 'nyc-netagent-02'], [3, 'nyc-netagent-03'],
])(
  'a machine that joins during an upgrade on %s machines (%s) moves no collector twice',
  (count, who) => {
    // The join re-balances the collectors, once, and that is all it does. Each join is followed for
    // as long as an upgrade takes and three ticks more: past the start of the next upgrade.
    const moments = joinMoments(who === 'all' ? count : 1)
    let roll = pressUpgrade(offerUpgrade(running(count)), who)
    for (let ticks = 0; ticks <= moments[moments.length - 1]; ticks++) {
      if (moments.includes(ticks)) {
        const window = ticksFrom(addMachine(roll), UPGRADE_TICKS + 3)
        expectSteadyRoll(window, `joined after ${ticks} ticks`)
      }
      roll = advance(roll)
    }
  },
)

test.each([
  [3, 2],
  [4, 0],
])('a roll on %s machines keeps to what each holds, and %s collectors end on another machine', (count, elsewhere) => {
  const before = running(count)
  const ticks = ticksFrom(upgradeAll(offerUpgrade(before)), 500)
  expectSteadyRoll(ticks, 'no join')

  // The roll ends with every machine on the new version and every collector running, and each
  // machine has within one of the collectors it had. With four machines each one that comes back is
  // far below its share, so every collector comes home. With three, a machine that comes back is one
  // below its share when only one collector found room, so that one stays where it was lent: the
  // first machine's Collector 1 and the second machine's Collector 4 end on the machine of the other.
  const over = ticks[ticks.length - 1][1]
  expect(over.upgrade)
    .toMatchObject({ current: null, queue: [], done: before.machines.map(({ name }) => name) })
  expect(allRunning(over)).toBe(true)
  expect(placement(over).moved).toEqual({})
  expectWithinOne(sizesOf(over), sizesOf(before))
  const ran = placement(before).machineOf
  const runs = placement(over).machineOf
  expect(Object.keys(runs).filter((id) => runs[id] !== ran[id])).toHaveLength(elsewhere)
})

// When an upgrade ends the collectors that waited for the machine start on it, and no collector that
// was running starts again: one that was lent to another machine stays there, as each machine is
// within one of its share.
test.each(FLEET)('the end of the upgrade of %s on three machines starts only the collectors that waited', (name) => {
  const ticks = ticksFrom(upgradeMachine(offerUpgrade(running(3)), name), 500)
  const end = ticks.find(([before, after]) =>
    before.upgrade.current === name && after.upgrade.current === null)
  if (end === undefined) throw new Error('the upgrade never ended')
  const [before, after] = end

  const withStatus = (s: NetworkAgentState, status: string): string[] =>
    Object.entries(collectorStatuses(s)).flatMap(([id, is]) => (is === status ? [id] : []))
  expect(withStatus(before, 'waiting').length).toBeGreaterThan(0)
  expect(withStatus(after, 'starting')).toEqual(withStatus(before, 'waiting'))
  expect(withStatus(after, 'waiting')).toEqual([])
  expect(withStatus(after, 'running')).toEqual(withStatus(before, 'running'))
})

test('advance ticks the scan of added ranges along with everything else that ticks', () => {
  // The sample live with every collector running, and a range with no device in it added to step 2.
  const running = runningSample()
  const s = applyLiveMonitor(setTargetsText(running, `${running.monitor.targetsText}\n10.20.0.0/16`))
  expect(s.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 0 })

  // One tick of the chain is a tick of the scan too.
  expect(advance(s).discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: 1 })
  const over = tick(s, EXTRA_SCAN_TICKS)
  expect(over.discovery.extraScan).toEqual({ ranges: ['10.20.0.0/16'], ticks: EXTRA_SCAN_TICKS })
  // It found nothing, so every collector went on as it was, and the next tick has nothing to do.
  expect(over.golive.collectors).toEqual(running.golive.collectors)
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
  // Nothing found is added until the customer says so, so the collectors go on as they were.
  expect(over.golive.collectors).toEqual(live.golive.collectors)
})

test('advance settles once a run has ended and the models it found are drafted', () => {
  const done = settle(runDiscoveryNow(runningSample()))

  expect(done.scheduled.running).toBeNull()
  expect(done.scheduled.lastRun).toEqual({ kind: 'manual', time: '10:42', found: 14 })
  expect(done.drafts['linkwave-ax3000'].stage).toBe('monitoring')
  expect(allRunning(done)).toBe(true)
  expect(advance(done)).toBe(done)
})

// Machines that stop responding (step 8) and are replaced, on the presenter's sample: four machines
// share its 12 collectors 3 / 3 / 3 / 3, and three share them 3 / 5 / 4. Where a collector that
// moved off a machine settles when the machine is back is for the placement to say, so these ask
// what matters: every collector runs, none restarts that has no need to, and each machine runs
// about as many as it did.
const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)

// The machines that can run collectors right now, in the order they joined.
const availableIn = (s: NetworkAgentState): string[] =>
  s.machines.map(({ name }) => name).filter((name) => isMachineAvailable(s, name))

// How many collectors run on each machine, in the order the machines joined.
const loadOf = (s: NetworkAgentState): number[] => {
  const on = Object.values(placement(s).machineOf)
  return s.machines.map(({ name }) => on.filter((machine) => machine === name).length)
}

// Whether each machine runs within one collector of the number it was asked for.
const withinOne = (have: number[], want: number[]): boolean =>
  have.length === want.length && have.every((n, i) => Math.abs(n - want[i]) <= 1)

// What holds at every tick while machines go down and come back: only a tick that changes which
// machines can run collectors moves a collector, and the ones that are running keep running.
// `where` says which run it is, for the message of a test that fails.
function expectNoNeedlessRestart(ticks: ReadonlyArray<Tick>, where: string): void {
  for (const [before, after] of ticks) {
    if (availableIn(before).join() !== availableIn(after).join()) continue
    expect(placement(after).machineOf, where).toEqual(placement(before).machineOf)
    for (const id of runningIn(before)) {
      expect(collectorStatuses(after)[id], `${id}, ${where}`).toBe('running')
    }
  }
}

// The state a run of ticks ends in: the one the last tick left.
const endOf = (ticks: ReadonlyArray<Tick>): NetworkAgentState => ticks[ticks.length - 1][1]

// The final review's case: with four machines the second stops responding and the demo settles, and
// then the third stops responding. The first machine is full and the fourth has room for little,
// so most of their collectors wait; but every collector that runs on the first or the fourth
// machine goes on running there, without a restart, from the moment the third fails to the end.
test('two failures, settled between: no collector on a machine that stays up restarts', () => {
  const four = running(4)
  const first = settle(failMachine(four, TWO))
  expect(allRunning(first)).toBe(true)
  const machineOf = placement(first).machineOf
  const stays = runningIn(first).filter((id) => [ONE, FOUR].includes(String(machineOf[id])))
  expect(stays.length).toBeGreaterThanOrEqual(6) // at least the first's three and the fourth's

  const ticks = ticksFrom(failMachine(first, THREE), 500)
  for (const state of [ticks[0][0], ...ticks.map(([, after]) => after)]) {
    for (const id of stays) {
      expect(placement(state).machineOf[id], id).toBe(machineOf[id])
      expect(collectorStatuses(state)[id], id).toBe('running')
    }
  }
  expect(endOf(ticks).recovery.failed).toEqual([TWO, THREE])
  expect(runningIn(endOf(ticks)).length).toBeLessThan(12)

  // Both are replaced, one after the other, and the demo settles each time. Nothing that has no
  // need to restarts, and in the end every collector runs, about as many on each machine as before.
  const second = ticksFrom(startReplacement(endOf(ticks), TWO), 500)
  expectNoNeedlessRestart(second, 'the second machine replaced')
  const third = ticksFrom(startReplacement(endOf(second), THREE), 500)
  expectNoNeedlessRestart(third, 'the third machine replaced')
  const end = endOf(third)
  expect(end.recovery.failed).toEqual([])
  expect(allRunning(end)).toBe(true)
  expect(withinOne(loadOf(end), loadOf(four))).toBe(true)
})

test('the roll waits while a failure is uncovered, and every collector runs once replaced', () => {
  // Three machines share the collectors 3 / 5 / 4. The first has had four ticks of its upgrade when
  // it stops responding, and the others have no room for what it ran. The roll waits with the
  // second and third machines queued, and they go on running: only the first's collectors lack one.
  const before = running()
  const failed = failMachine(tick(upgradeAll(offerUpgrade(before)), 4), ONE)
  const waiting = settle(failed)
  expect(waiting.upgrade).toEqual({
    offered: true, queue: [TWO, THREE], current: null, ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(runningIn(waiting)).toHaveLength(10)

  // The new machine joins on the new version, and the roll goes on by itself to the end.
  const ticks = ticksFrom(startReplacement(waiting, ONE), 500)
  expectNoNeedlessRestart(ticks, 'replaced during a roll')
  const end = endOf(ticks)
  expect(end.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [ONE, TWO, THREE], ...IMAGES_OK,
  })
  expect(end.recovery.failed).toEqual([])
  expect(allRunning(end)).toBe(true)
  expect(withinOne(loadOf(end), loadOf(before))).toBe(true)
  expect(advance(end)).toBe(end)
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

  // The roles are the table's, the first SNMP machine has the first block of ranges and the first
  // flow and syslog machines hold their addresses.
  expect(s.fleet.roles).toEqual(ACME_ROLES)
  expect(machineShare(s, nameOf(1))).toMatchObject({ devices: 710, ranges: ['10.10.0.0/21'] })
  expect(machineShare(s, nameOf(13))).toMatchObject({ perSecond: 1500 })
  expect(machineShare(s, nameOf(21))).toMatchObject({ perSecond: 1500 })
  expect(addresses(s)).toEqual({
    flow: {
      address: '10.20.0.21 UDP 9995', ip: '10.20.0.21', port: 9995, holder: nameOf(13), live: true,
    },
    syslog: {
      address: '10.20.0.22 UDP 514', ip: '10.20.0.22', port: 514, holder: nameOf(21), live: true,
    },
  })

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
