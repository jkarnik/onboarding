import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeUpgrade } from '../data/normalizeUpgrade'
import type { NetworkAgentState, UpgradeState } from '../types'
import { CONTAINER_START_TICKS } from './containers'
import { failMachine } from './failover'
import { joinMachine } from './joining'
import { joinReplacement, startReplacement } from './recovery'
import { roleOf } from './roles'
import { startSetup } from './setup'
import { advance } from './simulation'
import {
  MONITORING_STARTED, connectInRegion, liveCompany, nameOf, running, settle, startedFleet,
  startedWithoutFailover, withFailoverMachine, withMachines,
} from './testStates'
import {
  IMAGE_ARRIVES_TICKS, UPGRADE_TICKS, advanceUpgrade, failImagePull, imagePullAlert, machineUpgradeStatus,
  joinsOnNewVersion, machineVersion, offerUpgrade, releaseMissingVersion, retryImagePull, standsInFor,
  upgradeAll, upgradeBanner, upgradeFinished, waitingForImages,
} from './upgrade'
import type { MachineUpgradeStatus } from './upgrade'

// A new upgrade's registry fields, which these tests don't change: both images found, no failed pull.
const IMAGES_OK = { imagesFound: 2, imageTicks: 0, pullFailed: null }

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)
const THREE_MACHINES = [ONE, TWO, THREE]

// A demo with `machines` machines joined, before the customer has pressed Start monitoring.
const joined = (machines: number): NetworkAgentState =>
  withMachines(connectInRegion(startSetup(initialState())), machines - 1)

// The same demo once monitoring has started, which is when an upgrade can be offered.
const started = (machines: number): NetworkAgentState => ({
  ...joined(machines),
  ...MONITORING_STARTED,
})

// The same demo with the new version on offer, and nothing queued yet.
const offered = (machines = 3): NetworkAgentState => offerUpgrade(started(machines))

// `count` ticks of the upgrade alone (advanceUpgrade), and not of the whole demo: the `tick` of
// simulation.test.ts runs every part of it, and the collectors with it.
function tickUpgrade(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceUpgrade(now)
  return now
}

// The upgrade status and the version of each of these machines, in their order.
const statuses = (s: NetworkAgentState, names = THREE_MACHINES): MachineUpgradeStatus[] =>
  names.map((name) => machineUpgradeStatus(s, name))
const versions = (s: NetworkAgentState, names = THREE_MACHINES): string[] =>
  names.map((name) => machineVersion(s, name))

// The same demo with some of its upgrade part replaced, as a save can hold it: the names in it are
// not checked against the machines that have joined.
const saved = (s: NetworkAgentState, upgrade: Partial<UpgradeState>): NetworkAgentState => ({
  ...s,
  upgrade: { ...s.upgrade, ...upgrade },
})

// `count` ticks of the whole demo (advance), for the tests where a failover machine that is free
// takes a failed machine's work, which the ticks of the upgrade alone leave out.
function tickDemo(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advance(now)
  return now
}

// The presenter's whole fleet, started: 23 machines, -01 to -12 poll SNMP, -13 to -20 take flow,
// -21 and -22 syslog, and -23 is the failover machine (startedFleet, testStates.ts).
const FAILOVER = nameOf(23)

// -01 to -22 in the order they joined: the machines that upgrade after the failover machine.
const BEHIND = Array.from({ length: 22 }, (_, n) => nameOf(n + 1))

// The started fleet, built on first use and shared: building it ticks through discovery and 22
// joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function whole(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

test('offering the upgrade needs monitoring to have started, and works once', () => {
  // Before Start monitoring there is nothing running to upgrade, so the state comes back as it is.
  const waiting = joined(3)
  expect(waiting.golive.started).toBe(false)
  expect(offerUpgrade(waiting)).toBe(waiting)

  // Until it is offered every machine is up to date, on the version it came with.
  const live = started(3)
  expect(statuses(live)).toEqual(['current', 'current', 'current'])
  expect(versions(live)).toEqual(['2.4.0', '2.4.0', '2.4.0'])

  // Once it is, the new version is there for every machine to take, and nothing else has changed.
  const offer = offerUpgrade(live)
  expect(offer.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: [], ...IMAGES_OK })
  expect({ ...offer, upgrade: live.upgrade }).toEqual(live)
  expect(statuses(offer)).toEqual(['available', 'available', 'available'])
  expect(versions(offer)).toEqual(['2.4.0', '2.4.0', '2.4.0'])

  // It is offered once: the next press changes nothing, so the store skips the write.
  expect(offerUpgrade(offer)).toBe(offer)
})

test('before the offer there is nothing to queue, start or tick', () => {
  const live = started(3)
  expect(upgradeAll(live)).toBe(live)
  expect(advanceUpgrade(live)).toBe(live)
})

// The loader clears a queue that is saved before the offer, but a state made another way can hold
// one. Nothing is under way before the offer, so neither "Upgrade all" (which adds nothing here and
// would only start the head of the queue) nor a tick starts it.
test('a queue held before the offer is not started by "Upgrade all" or by a tick', () => {
  const queued = saved(started(3), { queue: [ONE] })
  expect(queued.upgrade.offered).toBe(false)
  expect(upgradeAll(queued)).toBe(queued)
  expect(advanceUpgrade(queued)).toBe(queued)
})

test('upgrade all is rolling: the first machine upgrades and the others wait their turn', () => {
  const before = offered()
  const all = upgradeAll(before)
  expect(all.upgrade).toEqual({
    offered: true, queue: [TWO, THREE], current: ONE, ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(statuses(all)).toEqual(['upgrading', 'queued', 'queued'])
  expect(versions(all)).toEqual(['2.4.0', '2.4.0', '2.4.0'])
  // Nothing but the upgrade has changed.
  expect({ ...all, upgrade: before.upgrade }).toEqual(before)
})

// Where the rolling upgrade of three machines is after some ticks, as the status and the version
// of each: a machine upgrades for UPGRADE_TICKS ticks, and then the next one starts.
const ROLLING: Array<[number, MachineUpgradeStatus[], string[]]> = [
  [0, ['upgrading', 'queued', 'queued'], ['2.4.0', '2.4.0', '2.4.0']],
  [UPGRADE_TICKS - 1, ['upgrading', 'queued', 'queued'], ['2.4.0', '2.4.0', '2.4.0']],
  [UPGRADE_TICKS, ['current', 'upgrading', 'queued'], ['2.4.1', '2.4.0', '2.4.0']],
  [2 * UPGRADE_TICKS - 1, ['current', 'upgrading', 'queued'], ['2.4.1', '2.4.0', '2.4.0']],
  [2 * UPGRADE_TICKS, ['current', 'current', 'upgrading'], ['2.4.1', '2.4.1', '2.4.0']],
  [3 * UPGRADE_TICKS - 1, ['current', 'current', 'upgrading'], ['2.4.1', '2.4.1', '2.4.0']],
  [3 * UPGRADE_TICKS, ['current', 'current', 'current'], ['2.4.1', '2.4.1', '2.4.1']],
  [4 * UPGRADE_TICKS, ['current', 'current', 'current'], ['2.4.1', '2.4.1', '2.4.1']],
]

test.each(ROLLING)('after %i ticks of upgrading all three machines', (count, status, version) => {
  const s = tickUpgrade(upgradeAll(offered()), count)
  expect(statuses(s)).toEqual(status)
  expect(versions(s)).toEqual(version)
})

test('each machine upgrades for UPGRADE_TICKS ticks, and the next one starts at no ticks', () => {
  const all = upgradeAll(offered())
  expect(tickUpgrade(all, 1).upgrade).toEqual({ ...all.upgrade, ticks: 1 })
  expect(tickUpgrade(all, UPGRADE_TICKS - 1).upgrade).toEqual({
    ...all.upgrade, ticks: UPGRADE_TICKS - 1,
  })
  expect(tickUpgrade(all, UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [THREE], current: TWO, ticks: 0, done: [ONE], ...IMAGES_OK,
  })
  expect(tickUpgrade(all, 2 * UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [], current: THREE, ticks: 0, done: [ONE, TWO], ...IMAGES_OK,
  })

  // After three machines' worth of ticks it is over, and a tick after that changes nothing.
  const end = tickUpgrade(all, 3 * UPGRADE_TICKS)
  expect(end.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [ONE, TWO, THREE], ...IMAGES_OK,
  })
  expect(advanceUpgrade(end)).toBe(end)
})

// A collector that moves off the machine that upgrades starts on another one, and needs
// CONTAINER_START_TICKS ticks to be running there. It moves back when the upgrade ends. So the upgrade
// has to take longer than a start, or the collector is still starting when it has to start again,
// and never shows a number while its machine is away.
test('an upgrade takes longer than a collector that moved takes to start', () => {
  expect(UPGRADE_TICKS).toBeGreaterThan(CONTAINER_START_TICKS)
})

test('nothing is queued or upgraded twice', () => {
  // "Upgrade all" again, while the machines are upgrading or waiting.
  const all = upgradeAll(offered())
  expect(upgradeAll(all)).toBe(all)

  // With the first machine done and the second upgrading, the first is not queued again either.
  const part = tickUpgrade(all, UPGRADE_TICKS + 1)
  expect(part.upgrade).toEqual({
    offered: true, queue: [THREE], current: TWO, ticks: 1, done: [ONE], ...IMAGES_OK,
  })
  expect(upgradeAll(part)).toBe(part)

  // When every machine is done there is nothing left to upgrade.
  const end = tickUpgrade(all, 3 * UPGRADE_TICKS)
  expect(upgradeAll(end)).toBe(end)
})

// The install command pulls the latest Network Agent, so a machine that joins once the new version
// is on offer joins on it. It is up to date, and has no turn in the roll that goes on without it.
test('a machine that joins mid-upgrade is on the new version and takes no turn', () => {
  // The first machine is done, the second upgrading and the third waiting when a fourth joins.
  const midRoll = tickUpgrade(upgradeAll(offered()), UPGRADE_TICKS + 1)
  const grown = joinMachine(midRoll)
  const names = [...THREE_MACHINES, FOUR]
  expect(grown.upgrade).toEqual({ ...midRoll.upgrade, done: [ONE, FOUR] })
  expect(statuses(grown, names)).toEqual(['current', 'upgrading', 'queued', 'current'])
  expect(versions(grown, names)).toEqual(['2.4.1', '2.4.0', '2.4.0', '2.4.1'])

  // The rolling upgrade goes on without it, and ends with all four on the new version.
  const rolled = tickUpgrade(grown, 3 * UPGRADE_TICKS)
  expect(rolled.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [ONE, FOUR, TWO, THREE], ...IMAGES_OK,
  })
  expect(statuses(rolled, names)).toEqual(['current', 'current', 'current', 'current'])
  expect(advanceUpgrade(rolled)).toBe(rolled)

  // "Upgrade all" has nothing to take, whether the roll is under way or over.
  expect(upgradeAll(grown)).toBe(grown)
  expect(upgradeAll(rolled)).toBe(rolled)
})

// After the whole fleet was made current the new version does not come back as available for a
// machine that is added: it is on it already.
test('a machine added after "Upgrade all" has run to the end is on the new version', () => {
  const rolled = tickUpgrade(upgradeAll(offered()), 3 * UPGRADE_TICKS)
  expect(statuses(rolled)).toEqual(['current', 'current', 'current'])

  const grown = joinMachine(rolled)
  expect(machineVersion(grown, FOUR)).toBe('2.4.1')
  expect(machineUpgradeStatus(grown, FOUR)).toBe('current')
  // Nothing is left to upgrade: no press and no tick changes anything.
  expect(upgradeAll(grown)).toBe(grown)
  expect(advanceUpgrade(grown)).toBe(grown)
})

// Before the offer there is no new version, so a machine that joins runs the one every machine has,
// and is offered the new one with the rest.
test('a machine that joins before the offer runs 2.4.0, and is offered the new version', () => {
  const live = started(3)
  const grown = joinMachine(live)
  expect(grown.upgrade).toBe(live.upgrade)
  expect(machineVersion(grown, FOUR)).toBe('2.4.0')

  const names = [...THREE_MACHINES, FOUR]
  expect(statuses(offerUpgrade(grown), names)).toEqual(Array(4).fill('available'))
})

// A save that was edited can name a machine before it joins. The name then keeps the place the save
// gave it, and is in one place only, so what comes back loads again as it is.
test.each([
  ['done', { done: [FOUR] }],
  ['queued', { queue: [FOUR] }],
  ['upgrading', { current: FOUR }],
])('a machine that joins under a name the upgrade holds (%s) keeps its place', (_in, part) => {
  const before = saved(offered(), part)
  const grown = joinMachine(before)
  expect(grown.upgrade).toBe(before.upgrade)
  expect(normalizeUpgrade(JSON.parse(JSON.stringify(grown.upgrade)), initialState().upgrade))
    .toEqual(grown.upgrade)
})

test('a queued name that is not a machine is skipped when its turn comes', () => {
  // The first machine is on its last tick. 'ghost' and 'phantom' are names that no machine that
  // joined has, as in a save that was edited, and they wait between the machines.
  const s = saved(offered(), {
    queue: ['ghost', TWO, 'phantom', THREE], current: ONE, ticks: UPGRADE_TICKS - 1,
  })

  // The first machine is done, its turn goes past 'ghost', and the second starts. 'phantom' waits.
  const next = advanceUpgrade(s)
  expect(next.upgrade).toEqual({
    offered: true, queue: ['phantom', THREE], current: TWO, ticks: 0, done: [ONE], ...IMAGES_OK,
  })

  // The same when the second is done: 'phantom' is skipped, and the third starts.
  const last = tickUpgrade(next, UPGRADE_TICKS)
  expect(last.upgrade).toEqual({
    offered: true, queue: [], current: THREE, ticks: 0, done: [ONE, TWO], ...IMAGES_OK,
  })
  expect(tickUpgrade(last, UPGRADE_TICKS).upgrade.done).toEqual(THREE_MACHINES)
})

test('names that are not machines never start, are never done, and do not hold the queue', () => {
  // Nothing but such names is waiting and nobody upgrades: they are skipped one after the other.
  const onlyNames = saved(offered(), { queue: ['ghost', 'phantom'] })
  const skipped = advanceUpgrade(onlyNames)
  expect(skipped.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: [], ...IMAGES_OK })
  expect(advanceUpgrade(skipped)).toBe(skipped)

  // The machine being upgraded is a name that no machine has: it is skipped too, and is not done.
  const ghostly = saved(offered(), { queue: [TWO], current: 'ghost', ticks: 2 })
  expect(advanceUpgrade(ghostly).upgrade).toEqual({
    offered: true, queue: [], current: TWO, ticks: 0, done: [], ...IMAGES_OK,
  })
  const alone = saved(offered(), { current: 'ghost', ticks: 2 })
  expect(advanceUpgrade(alone).upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [], ...IMAGES_OK,
  })

  // "Upgrade all" skips such a name in the queue and starts the first machine that has joined.
  const all = upgradeAll(saved(offered(), { queue: ['ghost'] }))
  expect(all.upgrade).toEqual({
    offered: true, queue: [TWO, THREE], current: ONE, ticks: 0, done: [], ...IMAGES_OK,
  })
})

test('a saved queue that nobody works through starts at its head on the next tick', () => {
  // A load can leave machines queued with nobody upgrading: a machine that a save has both
  // upgrading and done is taken as done, and leaves, and the queue behind it stays. It has to move.
  const waiting = saved(offered(), { queue: [TWO, THREE], done: [ONE] })
  const next = advanceUpgrade(waiting)
  expect(next.upgrade).toEqual({
    offered: true, queue: [THREE], current: TWO, ticks: 0, done: [ONE], ...IMAGES_OK,
  })
  expect(tickUpgrade(next, 2 * UPGRADE_TICKS).upgrade.done).toEqual(THREE_MACHINES)

  // A press of "Upgrade all" starts it as well, in front of what it adds.
  expect(upgradeAll(saved(offered(), { queue: [THREE, TWO] })).upgrade).toEqual({
    offered: true, queue: [TWO, ONE], current: THREE, ticks: 0, done: [], ...IMAGES_OK,
  })
})

test('every step of an upgrade is a state the store would load as it is', () => {
  // The store repairs a save only when it loads one, so the steps themselves must keep to the rules
  // it repairs by: a name in one place only, ticks below UPGRADE_TICKS and none while nobody
  // upgrades, and nothing under way before the offer. The steps here are a user's: "Upgrade all", a
  // machine that joins (on the new version, so it is done at once), "Upgrade all" again, which has
  // nothing to take, and the ticks to the end.
  let s = offered()
  const steps: NetworkAgentState[] = [s]
  const go = (next: NetworkAgentState): void => {
    s = next
    steps.push(s)
  }
  go(upgradeAll(s))
  for (let i = 0; i < 2; i++) go(advanceUpgrade(s))
  go(joinMachine(s))
  for (let i = 0; i < UPGRADE_TICKS; i++) go(advanceUpgrade(s))
  go(upgradeAll(s))
  for (let i = 0; i < 5 * UPGRADE_TICKS; i++) go(advanceUpgrade(s))

  expect(s.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [FOUR, ONE, TWO, THREE], ...IMAGES_OK,
  })
  const initial = initialState().upgrade
  for (const step of steps) {
    const reloaded = normalizeUpgrade(JSON.parse(JSON.stringify(step.upgrade)), initial)
    expect(reloaded).toEqual(step.upgrade)
    // Every name is one of the machines that joined.
    const { queue, current, done } = step.upgrade
    for (const name of [...queue, ...done, ...(current === null ? [] : [current])]) {
      expect(step.machines.map((machine) => machine.name)).toContain(name)
    }
  }
})

// A machine that has stopped responding (step 8, logic/recovery.ts) can't be upgraded. The roll
// passes over it, and waits while a failure is not covered: taking another machine down would stop
// more work. A failure is covered once a failover machine holds the machine's work, or its
// replacement has joined; until then the work waits in the machine's own slot. The tests with three
// machines use the presenter's sample, live with every collector running: all three poll SNMP, and
// with no failover machine a failure is covered only by a replacement. The tests with a failover
// machine to take the work use the whole fleet.

// The sample on `count` machines, brought up once for all the tests: a state is never changed.
const samples = new Map<number, NetworkAgentState>()
function sample(count: number): NetworkAgentState {
  const made = samples.get(count) ?? running(count)
  samples.set(count, made)
  return made
}

// The sample with the new version offered and "Upgrade all" pressed: the first machine is
// upgrading, and the others are queued in the order they joined.
const rolling = (count: number): NetworkAgentState => upgradeAll(offerUpgrade(sample(count)))

test('a queued machine that fails leaves the queue, and the roll goes on to the next one', () => {
  // The whole fleet: the failover machine -23 is upgrading, and -01 to -22 are queued. -05 stops
  // responding, and it is out of the queue at the next tick.
  const failed = failMachine(upgradeAll(offerUpgrade(whole())), nameOf(5))
  const queue = BEHIND.filter((name) => name !== nameOf(5))
  expect(advanceUpgrade(failed).upgrade).toEqual({
    offered: true, queue, current: FAILOVER, ticks: 1, done: [], ...IMAGES_OK,
  })

  // -23 is upgrading, so it can't take -05's work yet: the failure is not covered while its turn
  // lasts. At the tick that ends it the next machine holds back while -23 takes the work, and -01
  // starts at the tick after that, without waiting for another.
  const held = tickDemo(failed, UPGRADE_TICKS)
  expect(held.upgrade).toEqual({ offered: true, queue, current: null, ticks: 0, done: [FAILOVER], ...IMAGES_OK })
  expect(held.recovery.takeovers).toMatchObject([{ failed: nameOf(5), by: FAILOVER }])
  expect(advance(held).upgrade).toEqual({
    offered: true, queue: queue.slice(1), current: nameOf(1), ticks: 0, done: [FAILOVER], ...IMAGES_OK,
  })

  // Its turn never comes. The others follow, and -05 is in neither list: it was not upgraded, and
  // it is not waiting.
  const rolled = settle(failed)
  expect(rolled.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [FAILOVER, ...queue], ...IMAGES_OK,
  })
  expect(rolled.recovery.failed).toEqual([nameOf(5)])
})

test('the roll waits while a failure is uncovered, and goes on once it is replaced', () => {
  // Three machines: the first is upgrading when it stops responding. No failover machine takes its
  // work, so it waits in its slot and the failure is not covered.
  const failed = failMachine(rolling(3), ONE)
  expect(roleOf(failed, ONE)).toEqual({ role: 'snmp', slot: 0 })
  expect(failed.recovery.takeovers).toEqual([])

  // The turn ends at once, and the first machine is not done, since it was not upgraded. The second
  // machine does not start, now or at any later tick: the roll waits.
  const waiting = advanceUpgrade(failed)
  expect(waiting.upgrade).toEqual({
    offered: true, queue: [TWO, THREE], current: null, ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(advanceUpgrade(waiting)).toBe(waiting)
  expect(tickUpgrade(waiting, 3 * UPGRADE_TICKS)).toBe(waiting)

  // The new machine joins on the new version, so it is done. The failure is covered, and the roll
  // goes on by itself: the second machine starts at the next tick, and the third after it.
  const back = joinReplacement(startReplacement(waiting, ONE))
  expect(back.upgrade).toEqual({
    offered: true, queue: [TWO, THREE], current: null, ticks: 0, done: [ONE], ...IMAGES_OK,
  })
  expect(advanceUpgrade(back).upgrade).toEqual({
    offered: true, queue: [THREE], current: TWO, ticks: 0, done: [ONE], ...IMAGES_OK,
  })
  expect(tickUpgrade(back, 3 * UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: THREE_MACHINES, ...IMAGES_OK,
  })
})

test('the roll goes on when another machine takes the work of an uncovered failure', () => {
  // The failover machine -23 is down, and -01 is upgrading when -05 stops responding. No failover
  // machine is free to take its work, so the failure is not covered, and when -01's turn is over
  // the roll waits.
  const rollingOn = upgradeAll(failMachine(offerUpgrade(whole()), FAILOVER))
  const waiting = tickDemo(failMachine(rollingOn, nameOf(5)), UPGRADE_TICKS)
  const queue = BEHIND.slice(1).filter((name) => name !== nameOf(5))
  const one = nameOf(1)
  expect(waiting.upgrade).toEqual({ offered: true, queue, current: null, ticks: 0, done: [one], ...IMAGES_OK })
  expect(roleOf(waiting, nameOf(5))).toEqual({ role: 'snmp', slot: 4 })
  expect(advanceUpgrade(waiting)).toBe(waiting)

  // A machine joins on the new version. It has no gap to fill, so it is a failover machine, and a
  // free one: it takes -05's work at once, the failure is covered, and the roll goes on.
  const roomy = joinMachine(waiting)
  expect(roomy.upgrade).toEqual({ ...waiting.upgrade, done: [one, nameOf(24)] })
  expect(roleOf(roomy, nameOf(24))).toEqual({ role: 'snmp', slot: 4 })
  expect(advanceUpgrade(roomy).upgrade).toEqual({
    offered: true, queue: queue.slice(1), current: nameOf(2), ticks: 0, done: [one, nameOf(24)], ...IMAGES_OK,
  })
})

test('a machine that fails in its turn ends it at once, and the next starts when covered', () => {
  // The failover machine -23 stands in for -05, which has had four ticks of its turn when it stops
  // responding. With nothing left to stand in for, -23 takes -05's work at once, so the failure is
  // covered.
  const part = tickUpgrade(upgradeAll(offerUpgrade(whole())), 5 * UPGRADE_TICKS + 4)
  expect(part.upgrade).toMatchObject({ current: nameOf(5), ticks: 4 })
  const failed = failMachine(part, nameOf(5))
  expect(failed.recovery.takeovers).toMatchObject([{ failed: nameOf(5), by: FAILOVER }])

  // It does not run out its other six ticks, and it is not done. The next machine starts.
  expect(advanceUpgrade(failed).upgrade).toEqual({
    offered: true, queue: BEHIND.slice(6), current: nameOf(6), ticks: 0,
    done: [FAILOVER, ...BEHIND.slice(0, 4)], ...IMAGES_OK,
  })
})

test('a turn under way finishes when a failure is not covered, and the next one waits', () => {
  // Three machines: the first is upgrading, and the second and third are queued, when the second
  // stops responding. No failover machine takes its work, so the failure is not covered, and stays
  // so when the first is back.
  const upgrading = upgradeAll(offerUpgrade(sample(3)))
  const failed = failMachine(upgrading, TWO)
  expect(failed.upgrade).toMatchObject({ queue: [TWO, THREE], current: ONE })

  // The first machine's turn is not cut short, and the second leaves the queue at the next tick. At
  // its last tick the first is done, and the third waits.
  const last = tickUpgrade(failed, UPGRADE_TICKS - 1)
  expect(last.upgrade).toEqual({
    offered: true, queue: [THREE], current: ONE, ticks: UPGRADE_TICKS - 1, done: [], ...IMAGES_OK,
  })
  const waiting = advanceUpgrade(last)
  expect(waiting.upgrade).toEqual({
    offered: true, queue: [THREE], current: null, ticks: 0, done: [ONE], ...IMAGES_OK,
  })
  expect(waiting.recovery.takeovers).toEqual([])
  expect(roleOf(waiting, TWO)).toEqual({ role: 'snmp', slot: 1 })
  expect(advanceUpgrade(waiting)).toBe(waiting)
})

test('"Upgrade all" leaves out a machine that has stopped responding', () => {
  // The whole fleet, -02 down and its work taken over by -23: the roll starts with -01, and the
  // others wait their turns. -02 is not queued.
  const down = failMachine(offerUpgrade(whole()), nameOf(2))
  const all = upgradeAll(down)
  expect(all.upgrade.current).toBe(nameOf(1))
  expect(all.upgrade.queue).not.toContain(nameOf(2))
  expect(all.upgrade.queue).toHaveLength(21)
})

test('a press queues machines while a failure is not covered, and starts them when it is', () => {
  // Three machines, the second down and nobody to take its work: nobody's turn starts, whatever is
  // pressed.
  const down = failMachine(offerUpgrade(sample(3)), TWO)
  expect(down.recovery.takeovers).toEqual([])
  const queued = upgradeAll(down)
  expect(queued.upgrade).toEqual({
    offered: true, queue: [ONE, THREE], current: null, ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(advanceUpgrade(queued)).toBe(queued)

  // The second machine is replaced on the new version, and the first starts at the next tick.
  const back = joinReplacement(startReplacement(queued, TWO))
  expect(advanceUpgrade(back).upgrade).toEqual({
    offered: true, queue: [THREE], current: ONE, ticks: 0, done: [TWO], ...IMAGES_OK,
  })
})

test('a failure the failover machine took over does not hold the roll', () => {
  // -01 stops responding and the failover machine -23 takes over its SNMP polling: -23 holds slot
  // 0, and -01 waits offline in the failover list. The failure is covered, so "Upgrade all" starts
  // the roll, and it runs to the end with the whole demo ticking, leaving -01 out.
  const down = failMachine(offerUpgrade(whole()), nameOf(1))
  expect(roleOf(down, FAILOVER)).toEqual({ role: 'snmp', slot: 0 })
  expect(roleOf(down, nameOf(1))).toEqual({ role: 'failover', slot: 0 })
  const all = upgradeAll(down)
  expect(all.upgrade.current).toBe(nameOf(2))

  const rolled = settle(all)
  expect(rolled.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [...BEHIND.slice(1), FAILOVER], ...IMAGES_OK,
  })
  expect(machineUpgradeStatus(rolled, nameOf(1))).toBe('available')
})

test('every step of a roll with a failure is a state the store would load as it is', () => {
  // The first of three machines stops responding in its turn, is replaced, and the roll goes on to
  // the end. Every step is a valid save, and every name in it is a machine that joined.
  const steps: NetworkAgentState[] = []
  let s = tickUpgrade(rolling(3), 3)
  const go = (next: NetworkAgentState): void => {
    s = next
    steps.push(s)
  }
  go(failMachine(s, ONE))
  for (let i = 0; i < 2; i++) go(advanceUpgrade(s))
  go(joinReplacement(startReplacement(s, ONE)))
  for (let i = 0; i < 3 * UPGRADE_TICKS + 1; i++) go(advanceUpgrade(s))

  expect(s.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: THREE_MACHINES, ...IMAGES_OK,
  })
  const initial = initialState().upgrade
  for (const step of steps) {
    const reloaded = normalizeUpgrade(JSON.parse(JSON.stringify(step.upgrade)), initial)
    expect(reloaded).toEqual(step.upgrade)
    const { queue, current, done } = step.upgrade
    for (const name of [...queue, ...done, ...(current === null ? [] : [current])]) {
      expect(THREE_MACHINES).toContain(name)
    }
  }
})

// The roll on the roles (08a): the failover machine goes first and stands in for each machine while
// it upgrades, on the presenter's whole fleet (`whole`, above). The roll is ticked with
// advanceUpgrade alone unless a test says otherwise, so no tick of the whole demo lets a free
// failover machine take work in between.

test('the failover machine upgrades first, then the rest in join order', () => {
  // The offer queues nobody. "Upgrade all" puts the failover machine ahead of -01, the machine
  // that joined first.
  const offer = offerUpgrade(whole())
  expect(offer.upgrade).toMatchObject({ offered: true, queue: [], current: null })
  const all = upgradeAll(offer)
  expect(all.upgrade).toEqual({
    offered: true, queue: BEHIND, current: FAILOVER, ticks: 0, done: [], ...IMAGES_OK,
  })

  // When its turn is over -01 is next, and the roll goes on in join order to the end.
  expect(tickUpgrade(all, UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: BEHIND.slice(1), current: nameOf(1), ticks: 0, done: [FAILOVER], ...IMAGES_OK,
  })
  expect(tickUpgrade(all, 23 * UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [FAILOVER, ...BEHIND], ...IMAGES_OK,
  })
})

test('while a machine upgrades the failover machine stands in for it', () => {
  // Nobody stands in before the roll, nor for the failover machine's own turn.
  const offer = offerUpgrade(whole())
  const all = upgradeAll(offer)
  expect(standsInFor(offer)).toBeNull()
  expect(all.upgrade.current).toBe(FAILOVER)
  expect(standsInFor(all)).toBeNull()

  // Then it stands in for each machine in turn, whatever work it does: -01 polls SNMP, -13 takes
  // flow and -21 syslog. The machine itself is upgrading, as it was.
  const turn = (n: number): NetworkAgentState => tickUpgrade(all, n * UPGRADE_TICKS)
  for (const n of [1, 12, 13, 20, 21, 22]) {
    expect(standsInFor(turn(n))).toEqual({ by: FAILOVER, for: nameOf(n) })
    expect(machineUpgradeStatus(turn(n), nameOf(n))).toBe('upgrading')
  }
  expect(machineUpgradeStatus(turn(1), FAILOVER)).toBe('current')

  // When the roll is over nobody stands in.
  expect(standsInFor(turn(23))).toBeNull()
})

test("without a failover machine the upgrading machine's work pauses", () => {
  const fleet = startedWithoutFailover()
  expect(fleet.fleet.roles.failover).toEqual([])

  // The roll is in join order. -01 upgrades and holds SNMP polling, and nobody stands in for it.
  const all = upgradeAll(offerUpgrade(fleet))
  expect(all.upgrade).toEqual({
    offered: true, queue: BEHIND.slice(1), current: nameOf(1), ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(roleOf(all, nameOf(1))).toEqual({ role: 'snmp', slot: 0 })
  expect(standsInFor(all)).toBeNull()

  // A failover machine that has stopped responding stands in for nobody either: the roll passes it
  // over and starts with -01, whose work pauses.
  const down = upgradeAll(failMachine(offerUpgrade(whole()), FAILOVER))
  expect(down.upgrade).toEqual({
    offered: true, queue: BEHIND.slice(1), current: nameOf(1), ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(standsInFor(down)).toBeNull()

  // A failure sets both the machine's status and the list of those that stopped responding, and
  // either alone is enough to keep it from standing in. The state with -23 standing in for -01:
  const standing = tickUpgrade(upgradeAll(offerUpgrade(whole())), UPGRADE_TICKS)
  expect(standsInFor(standing)).toEqual({ by: FAILOVER, for: nameOf(1) })
  const offline = {
    ...standing,
    machines: standing.machines.map((machine) =>
      machine.name === FAILOVER ? { ...machine, status: 'offline' as const } : machine,
    ),
  }
  const listed = { ...standing, recovery: { ...standing.recovery, failed: [FAILOVER] } }
  expect(standsInFor(offline)).toBeNull()
  expect(standsInFor(listed)).toBeNull()
})

test('the banner says who stands in', () => {
  const offer = offerUpgrade(whole())
  const standIn = 'nyc-netagent-23 stands in for each machine while it upgrades.'
  expect(upgradeBanner(offer)).toEqual({
    rolling: false, text: 'Network Agent 2.4.1 is available', standIn, waiting: null, imagesToCopy: false,
  })

  // The roll says the same, with its own words, and no button to press (rolling).
  const all = upgradeAll(offer)
  expect(upgradeBanner(all)).toEqual({
    rolling: true, text: 'Upgrading to 2.4.1…', standIn, waiting: null, imagesToCopy: false,
  })
  expect(upgradeBanner(tickUpgrade(all, 5 * UPGRADE_TICKS))?.standIn).toBe(standIn)

  // With no failover machine it says the work pauses.
  const pause = "Each machine's work pauses while it upgrades."
  expect(upgradeBanner(offerUpgrade(startedWithoutFailover()))?.standIn).toBe(pause)
  expect(upgradeBanner(failMachine(offer, FAILOVER))?.standIn).toBe(pause)

  // No banner before the offer, nor once every machine is on the new version.
  expect(upgradeBanner(whole())).toBeNull()
  expect(upgradeBanner(tickUpgrade(all, 23 * UPGRADE_TICKS))).toBeNull()
})

test('an offline machine is skipped', () => {
  // -05 stops responding and the failover machine takes over its SNMP polling. -05 waits offline in
  // the failover list, so it can't be upgraded and nobody is left to stand in. -23 now polls SNMP,
  // so it upgrades with the rest, in join order.
  const down = failMachine(offerUpgrade(whole()), nameOf(5))
  expect(roleOf(down, FAILOVER)).toEqual({ role: 'snmp', slot: 4 })
  expect(roleOf(down, nameOf(5))).toEqual({ role: 'failover', slot: 0 })
  const others = [...BEHIND.filter((name) => name !== nameOf(5)), FAILOVER]
  const all = upgradeAll(down)
  expect(all.upgrade).toEqual({
    offered: true, queue: others.slice(1), current: nameOf(1), ticks: 0, done: [], ...IMAGES_OK,
  })
  expect(standsInFor(all)).toBeNull()

  // The roll goes through every other machine and leaves -05 as it was. It can't be upgraded, so it
  // does not keep the banner up.
  const end = tickUpgrade(all, others.length * UPGRADE_TICKS)
  expect(end.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: others, ...IMAGES_OK })
  expect(machineUpgradeStatus(end, nameOf(5))).toBe('available')
  expect(upgradeAll(end)).toBe(end)
  expect(upgradeBanner(end)).toBeNull()

  // A machine that stops responding while it waits in the queue leaves it at the next tick.
  const rollStarted = upgradeAll(offerUpgrade(whole()))
  const next = advanceUpgrade(failMachine(rollStarted, nameOf(5)))
  expect(next.upgrade).toEqual({
    offered: true, queue: BEHIND.filter((name) => name !== nameOf(5)), current: FAILOVER, ticks: 1,
    done: [], ...IMAGES_OK,
  })
})

// With the company's registry, an upgrade waits until the new version's two images are in it.
test('the upgrade waits for both images, which arrive one at a time', () => {
  let s = releaseMissingVersion(liveCompany())
  expect([s.upgrade.offered, s.upgrade.imagesFound, waitingForImages(s)]).toEqual([true, 0, true])
  // Nobody is queued, so only the images' own count can carry the wait: no image is there a tick
  // before its time, and it comes at the tick that ends the wait.
  s = tickUpgrade(s, IMAGE_ARRIVES_TICKS - 1)
  expect([s.upgrade.imagesFound, waitingForImages(s)]).toEqual([0, true])
  s = advanceUpgrade(s)
  expect([s.upgrade.imagesFound, s.upgrade.imageTicks, waitingForImages(s)]).toEqual([1, 0, true])
  s = tickUpgrade(s, IMAGE_ARRIVES_TICKS)
  expect([s.upgrade.imagesFound, waitingForImages(s)]).toEqual([2, false])
  expect(upgradeAll(releaseMissingVersion(liveCompany()))).toEqual(releaseMissingVersion(liveCompany()))
})

test('once both images are in, the ticks leave the state alone and Upgrade all rolls', () => {
  const found = tickUpgrade(releaseMissingVersion(liveCompany()), 2 * IMAGE_ARRIVES_TICKS)
  expect(advanceUpgrade(found)).toBe(found)
  const all = upgradeAll(found)
  expect(all.upgrade.queue.length + (all.upgrade.current === null ? 0 : 1)).toBe(3)
  expect(all.upgrade.current).not.toBeNull()
})

test('the whole demo ticks the images in, and Upgrade all does nothing meanwhile', () => {
  const waiting = releaseMissingVersion(liveCompany())
  expect(upgradeAll(waiting)).toBe(waiting)
  let s = waiting
  for (let i = 0; i < IMAGE_ARRIVES_TICKS; i++) s = advance(s)
  expect(s.upgrade.imagesFound).toBe(1)
})

test('the release needs monitoring, the company registry and no earlier offer', () => {
  const live = liveCompany()
  // New Relic's registry always has the images, so there is nothing to wait for.
  const nr = { ...live, install: { ...live.install, registry: { ...live.install.registry, source: 'new-relic' as const } } }
  expect(releaseMissingVersion(nr)).toBe(nr)
  // Before monitoring starts, and once a version is on offer, nothing changes.
  const notLive = { ...live, golive: { ...live.golive, started: false } }
  expect(releaseMissingVersion(notLive)).toBe(notLive)
  const once = releaseMissingVersion(live)
  expect(releaseMissingVersion(once)).toBe(once)
  expect(offerUpgrade(once)).toBe(once)
  // With the company's registry the Demo's plain offer finds both images already there.
  expect(offerUpgrade(live).upgrade.imagesFound).toBe(2)
  expect(waitingForImages(offerUpgrade(live))).toBe(false)
})

test('the registry going back to New Relic ends the wait', () => {
  const waiting = releaseMissingVersion(liveCompany())
  const nr = { ...waiting, install: { ...waiting.install, registry: { ...waiting.install.registry, source: 'new-relic' as const } } }
  expect(waitingForImages(nr)).toBe(false)
  expect(advanceUpgrade(nr)).toBe(nr)
  expect(upgradeAll(nr).upgrade.current).not.toBeNull()
})

// The offer's words with the company's registry, whether or not its images are all in it yet.
const WITH_IMAGES =
  'Version 2.4.1 is available. Copy its 2 images into artifactory.acme.com/netops-mirror, then start the upgrade.'

test('the banner names the registry and the count while the images are awaited', () => {
  const waiting = releaseMissingVersion(liveCompany())
  expect(upgradeBanner(waiting)).toEqual({
    rolling: false,
    text:
      'Version 2.4.1 is available. Copy its 2 images into artifactory.acme.com/netops-mirror, ' +
      'then start the upgrade.',
    standIn: "Each machine's work pauses while it upgrades.",
    waiting: 'Waiting for the images in your registry (0 of 2 found)',
    imagesToCopy: true,
  })
  const one = tickUpgrade(waiting, IMAGE_ARRIVES_TICKS)
  expect(upgradeBanner(one)?.waiting).toBe('Waiting for the images in your registry (1 of 2 found)')
  // Both found: no wait, and the offer still names the images to copy.
  const both = tickUpgrade(one, IMAGE_ARRIVES_TICKS)
  expect(upgradeBanner(both)).toMatchObject({ text: WITH_IMAGES, waiting: null, imagesToCopy: true })
  // So does the Demo's plain offer, whose images are in the registry already.
  expect(upgradeBanner(offerUpgrade(liveCompany()))).toMatchObject({
    text: WITH_IMAGES, waiting: null, imagesToCopy: true,
  })
  // Once the roll is under way the banner says so, and lists nothing to copy.
  expect(upgradeBanner(upgradeAll(both))).toMatchObject({ text: 'Upgrading to 2.4.1…', imagesToCopy: false })
  // With New Relic's registry the banner is revision 2's whole.
  expect(upgradeBanner(offerUpgrade(running()))).toMatchObject({
    text: 'Network Agent 2.4.1 is available', waiting: null, imagesToCopy: false,
  })
})

// A machine that can't get an image: the next one the roll would take can't pull it from the company's
// registry, stays on its version, and the roll waits for it until the customer tries again.
const pullAlertText = (name: string) =>
  `${name} can't get kTranslate 2.4.1 from your registry. Check that the image is there and that ` +
  'this machine can sign in to the registry.'

// The company's sample with the roll under way: the first machine is being upgraded and the other two wait.
const rollingCompany = (): NetworkAgentState => upgradeAll(offerUpgrade(liveCompany()))

test('the next machine the roll would take is the one that cannot get the image, and the roll waits for it', () => {
  const failed = failImagePull(rollingCompany())
  expect(failed.upgrade.pullFailed).toBe(TWO)
  expect(imagePullAlert(failed)).toEqual({ machine: TWO, text: pullAlertText(TWO) })
  // The machine being upgraded finishes, and the roll stops at the one that can't pull: it stays on its
  // version and in the queue, and the machine behind it is not taken in its place.
  const stuck = tickUpgrade(failed, 3 * UPGRADE_TICKS)
  expect(statuses(stuck)).toEqual(['current', 'queued', 'queued'])
  expect(versions(stuck)).toEqual(['2.4.1', '2.4.0', '2.4.0'])
  expect([stuck.upgrade.current, stuck.upgrade.queue]).toEqual([null, [TWO, THREE]])
  expect(imagePullAlert(stuck)?.machine).toBe(TWO)
  expect(advanceUpgrade(stuck)).toBe(stuck)
})

test('Try again clears the alert and the roll goes on at once, through every machine', () => {
  const stuck = tickUpgrade(failImagePull(rollingCompany()), 2 * UPGRADE_TICKS)
  const again = retryImagePull(stuck)
  expect([again.upgrade.pullFailed, imagePullAlert(again)]).toEqual([null, null])
  expect(statuses(again)).toEqual(['current', 'upgrading', 'queued'])
  const done = tickUpgrade(again, 2 * UPGRADE_TICKS)
  expect(versions(done)).toEqual(['2.4.1', '2.4.1', '2.4.1'])
  expect(done.upgrade.done).toEqual([ONE, TWO, THREE])
})

test('before "Upgrade all" the machine is the first the press would queue, and the press waits at it', () => {
  const offeredCompany = offerUpgrade(withFailoverMachine(liveCompany(4)))
  const failed = failImagePull(offeredCompany)
  expect(failed.upgrade.pullFailed).toBe(FOUR)
  const pressed = upgradeAll(failed)
  expect([pressed.upgrade.current, pressed.upgrade.queue]).toEqual([null, [FOUR, ONE, TWO, THREE]])
  expect(advanceUpgrade(pressed)).toBe(pressed)
  expect(retryImagePull(pressed).upgrade.current).toBe(FOUR)
})

test('Try again before "Upgrade all" only clears the alert, and the press then starts the roll', () => {
  const failed = failImagePull(offerUpgrade(liveCompany()))
  expect(failed.upgrade.pullFailed).toBe(ONE)
  const again = retryImagePull(failed)
  expect([again.upgrade.pullFailed, imagePullAlert(again)]).toEqual([null, null])
  // Nobody was queued before the press, so nothing starts.
  expect([again.upgrade.current, again.upgrade.queue]).toEqual([null, []])
  expect(statuses(again)).toEqual(['available', 'available', 'available'])
  expect(advanceUpgrade(again)).toBe(again)
  // The customer's press is what starts the roll.
  expect(upgradeAll(again).upgrade.current).toBe(ONE)
})

test('the Demo can fail a pull only with the company registry, a version offered and its images in', () => {
  const rolling = rollingCompany()
  const nr = { ...rolling, install: { ...rolling.install, registry: { ...rolling.install.registry, source: 'new-relic' as const } } }
  expect(failImagePull(nr)).toBe(nr)
  const live = liveCompany()
  expect(failImagePull(live)).toBe(live)
  const waiting = releaseMissingVersion(live)
  expect(failImagePull(waiting)).toBe(waiting)
  // Once one machine can't pull, there is no second; and with none left to take, there is none to fail.
  const failed = failImagePull(rolling)
  expect(failImagePull(failed)).toBe(failed)
  const last = tickUpgrade(rolling, 2 * UPGRADE_TICKS)
  expect([last.upgrade.current, last.upgrade.queue]).toEqual([THREE, []])
  expect(failImagePull(last)).toBe(last)
})

test('Try again does nothing when no machine failed', () => {
  const rolling = rollingCompany()
  expect(retryImagePull(rolling)).toBe(rolling)
  expect(imagePullAlert(rolling)).toBeNull()
})

test('a failed pull ends when the machine stops responding or the registry is New Relic\'s', () => {
  const failed = failImagePull(rollingCompany())
  // The machine that can't pull stops responding: the next tick takes its name out, so the alert
  // goes and another pull can fail.
  const down = failMachine(failed, TWO)
  expect(imagePullAlert(down)).toBeNull()
  expect(advanceUpgrade(down).upgrade.pullFailed).toBeNull()
  // The setup moves to New Relic's registry: there is no company registry to sign in to.
  const nr = { ...failed, install: { ...failed.install, registry: { ...failed.install.registry, source: 'new-relic' as const } } }
  expect(imagePullAlert(nr)).toBeNull()
  expect(advanceUpgrade(nr).upgrade.pullFailed).toBeNull()
})

// A machine that joins while a version is on offer. The install command pulls the latest with New Relic's
// registry, so it joins on the new version; the company's registry pins the version the machines run now
// (installVersion, 2.4.0 until the upgrade has finished), so it joins on 2.4.0 and is upgraded like the others.
test("with the company's registry a machine that joins during the wait stays on 2.4.0 and joins the roll", () => {
  const waiting = releaseMissingVersion(liveCompany())
  const joinedLater = joinMachine(waiting)
  expect(versions(joinedLater, [...THREE_MACHINES, FOUR])).toEqual(['2.4.0', '2.4.0', '2.4.0', '2.4.0'])
  expect(machineUpgradeStatus(joinedLater, FOUR)).toBe('available')
  // The images arrive and the press of "Upgrade all" takes it with the others.
  const found = tickUpgrade(joinedLater, 2 * IMAGE_ARRIVES_TICKS)
  const rolled = tickUpgrade(upgradeAll(found), 4 * UPGRADE_TICKS)
  expect(versions(rolled, [...THREE_MACHINES, FOUR])).toEqual(['2.4.1', '2.4.1', '2.4.1', '2.4.1'])
  expect(rolled.upgrade.done).toEqual([ONE, TWO, THREE, FOUR])
})

test("with the company's registry a machine joins on the new version only once the upgrade has finished", () => {
  const finished = tickUpgrade(upgradeAll(offerUpgrade(liveCompany())), 3 * UPGRADE_TICKS)
  expect(upgradeFinished(finished)).toBe(true)
  expect(joinsOnNewVersion(finished)).toBe(true)
  expect(machineVersion(joinMachine(finished), FOUR)).toBe('2.4.1')
  // Mid-roll the command still pulls 2.4.0, so a machine that joins then does too.
  const midRoll = upgradeAll(offerUpgrade(liveCompany()))
  expect(joinsOnNewVersion(midRoll)).toBe(false)
  expect(machineVersion(joinMachine(midRoll), FOUR)).toBe('2.4.0')
})

test("with the company's registry a replacement joins on the version its command pulls", () => {
  const down = failMachine(releaseMissingVersion(liveCompany()), TWO)
  const replaced = joinReplacement(startReplacement(down, TWO))
  expect(machineVersion(replaced, TWO)).toBe('2.4.0')
  expect(machineUpgradeStatus(replaced, TWO)).toBe('available')
})

test("with New Relic's registry a machine that joins once a version is on offer is on it already", () => {
  const offer = offerUpgrade(running())
  expect(joinsOnNewVersion(offer)).toBe(true)
  const joinedLater = joinMachine(offer)
  expect(machineVersion(joinedLater, FOUR)).toBe('2.4.1')
  expect(machineUpgradeStatus(joinedLater, FOUR)).toBe('current')
})

// A simple setup shows no company registry, so the sample that has one is an advanced setup.
test("the company's sample is an advanced setup", () => {
  expect(liveCompany().mode).toBe('advanced')
})
