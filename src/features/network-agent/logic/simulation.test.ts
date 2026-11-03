import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import { SCHEDULED_DEVICE_IDS } from '../data/scheduled'
import type { NetworkAgentState } from '../types'
import { EXTRA_SCAN_TICKS, applyLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { collectorKey } from './collectorKeys'
import { STARTING_TICKS, collectorStatuses, startMonitoring } from './golive'
import { advanceInstall, connectAgentNow, preflightDone } from './install'
import { addMachine, placement } from './machines'
import { fillSampleMonitor, setTargetsText } from './monitor'
import { collectorPlan, planUnits } from './plan'
import { addScheduled, ignoreScheduled, triggerScheduledDiscovery } from './scheduled'
import { startSetup } from './setup'
import { TICK_MS, advance } from './simulation'
import { settle } from './testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll } from './upgrade'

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

// The keys that are saved in the go-live part for the collectors that run on a machine.
const keysOn = (s: NetworkAgentState, machine: string): string[] =>
  Object.keys(s.golive.collectors).filter((key) => key.endsWith(`@${machine}`))

test('advance rolls an upgrade along with everything else that ticks', () => {
  // The new version is offered and "Upgrade all" is pressed: the first machine is upgrading.
  const all = upgradeAll(offerUpgrade(runningSample()))
  expect(all.upgrade).toMatchObject({ current: 'nyc-netagent-01', ticks: 0, queue: FLEET.slice(1) })

  // One tick of the chain is a tick of the upgrade too, and after UPGRADE_TICKS the first machine
  // is on the new version and the second is upgrading.
  expect(advance(all).upgrade).toMatchObject({ current: 'nyc-netagent-01', ticks: 1 })
  expect(tick(all, UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [FLEET[2]], current: FLEET[1], ticks: 0, done: [FLEET[0]],
  })

  // Run on until a tick changes nothing: the upgrade is over, and the collectors that moved off a
  // machine and back have come up again, so every one of the twelve is running.
  const over = settle(all)
  expect(over.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: FLEET })
  expect(allRunning(over)).toBe(true)
  expect(placement(over).machines.map(({ collectorIds }) => collectorIds.length)).toEqual([3, 5, 4])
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
  // has its collectors back as this tick leaves the state, so they show as starting at no ticks,
  // and are saved by the next tick, which starts them at 1.
  const over = advance(during)
  expect(over.upgrade.done).toEqual(['nyc-netagent-01'])
  expect(keysOn(over, 'nyc-netagent-01')).toEqual([])
  expect(collectorStatuses(over)).toMatchObject({
    'collector-1': 'starting', 'collector-2': 'starting',
  })
  const next = advance(over)
  const ticksOnFirst = keysOn(next, 'nyc-netagent-01').map((key) => next.golive.collectors[key])
  expect(ticksOnFirst).toEqual([1, 1, 1])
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
