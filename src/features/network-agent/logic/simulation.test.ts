import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type { NetworkAgentState } from '../types'
import { EXTRA_SCAN_TICKS, applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { collectorKey } from './collectorKeys'
import { STARTING_TICKS, collectorStatuses, startMonitoring } from './golive'
import { advanceInstall, connectAgentNow, preflightDone } from './install'
import { addMachine, collectorsHeld, listenerSize, placement } from './machines'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { collectorPlan, planUnits } from './plan'
import { addScheduled, ignoreScheduled, triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import { TICK_MS, advance } from './simulation'
import { running, settle } from './testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll, upgradeMachine } from './upgrade'

test('advance is a no-op when idle and ticks the install otherwise', () => {
  expect(TICK_MS).toBe(500)

  // Idle: an empty demo and a live demo come back as the same object, so the store skips the write.
  const empty = initialState()
  expect(advance(empty)).toBe(empty)
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(advance(live)).toBe(live)

  // During setup each tick is one install tick.
  const started = startSetup(empty)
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
  let s = startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(initialState()))))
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
  const sample = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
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
  const sample = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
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
    offered: true, queue: [FLEET[2]], current: FLEET[1], ticks: 0, done: [FLEET[0]],
  })

  // Run on until a tick changes nothing: the upgrade is over, and the collectors that waited have
  // come up, so every one of the twelve is running. A collector that was lent to another machine
  // may stay where it was lent, so each machine has within one of the collectors it had.
  const over = settle(all)
  expect(over.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: FLEET })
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
