import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { normalizeUpgrade } from '../data/normalizeUpgrade'
import type { NetworkAgentState, UpgradeState } from '../types'
import { STARTING_TICKS } from './golive'
import { connectAgentNow } from './install'
import { addMachine } from './machines'
import { startSetup } from './setup'
import { MONITORING_STARTED, withMachines } from './testStates'
import {
  UPGRADE_TICKS, advanceUpgrade, machineUpgradeStatus, machineVersion, offerUpgrade, upgradeAll,
  upgradeMachine,
} from './upgrade'
import type { MachineUpgradeStatus } from './upgrade'

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)
const THREE_MACHINES = [ONE, TWO, THREE]

// A demo with `machines` machines joined, before the customer has pressed Start monitoring.
const joined = (machines: number): NetworkAgentState =>
  withMachines(connectAgentNow(startSetup(initialState())), machines - 1)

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
  expect(offer.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: [] })
  expect({ ...offer, upgrade: live.upgrade }).toEqual(live)
  expect(statuses(offer)).toEqual(['available', 'available', 'available'])
  expect(versions(offer)).toEqual(['2.4.0', '2.4.0', '2.4.0'])

  // It is offered once: the next press changes nothing, so the store skips the write.
  expect(offerUpgrade(offer)).toBe(offer)
})

test('before the offer there is nothing to queue, start or tick', () => {
  const live = started(3)
  expect(upgradeAll(live)).toBe(live)
  expect(upgradeMachine(live, ONE)).toBe(live)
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
    offered: true, queue: [TWO, THREE], current: ONE, ticks: 0, done: [],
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
    offered: true, queue: [THREE], current: TWO, ticks: 0, done: [ONE],
  })
  expect(tickUpgrade(all, 2 * UPGRADE_TICKS).upgrade).toEqual({
    offered: true, queue: [], current: THREE, ticks: 0, done: [ONE, TWO],
  })

  // After three machines' worth of ticks it is over, and a tick after that changes nothing.
  const end = tickUpgrade(all, 3 * UPGRADE_TICKS)
  expect(end.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [ONE, TWO, THREE],
  })
  expect(advanceUpgrade(end)).toBe(end)
})

// A collector that moves off the machine that upgrades starts on another one, and needs
// STARTING_TICKS ticks to be running there. It moves back when the upgrade ends. So the upgrade
// has to take longer than a start, or the collector is still starting when it has to start again,
// and never shows a number while its machine is away.
test('an upgrade takes longer than a collector that moved takes to start', () => {
  expect(UPGRADE_TICKS).toBeGreaterThan(STARTING_TICKS)
})

test('one machine: only it is upgraded, and nothing else starts when it is done', () => {
  const one = upgradeMachine(offered(), THREE)
  expect(one.upgrade).toEqual({ offered: true, queue: [], current: THREE, ticks: 0, done: [] })
  expect(statuses(one)).toEqual(['available', 'available', 'upgrading'])

  const done = tickUpgrade(one, UPGRADE_TICKS)
  expect(done.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: [THREE] })
  expect(statuses(done)).toEqual(['available', 'available', 'current'])
  expect(versions(done)).toEqual(['2.4.0', '2.4.0', '2.4.1'])
  expect(advanceUpgrade(done)).toBe(done)

  // The others can still be upgraded, one by one.
  const next = upgradeMachine(done, ONE)
  expect(next.upgrade).toMatchObject({ queue: [], current: ONE, ticks: 0, done: [THREE] })
})

test('a machine asked for while another upgrades waits behind it, in the order asked', () => {
  // The third machine is upgrading, then the second and the first are asked for: their turns come
  // in that order, and not in the order the machines joined.
  const asked = upgradeMachine(upgradeMachine(upgradeMachine(offered(), THREE), TWO), ONE)
  expect(asked.upgrade).toEqual({
    offered: true, queue: [TWO, ONE], current: THREE, ticks: 0, done: [],
  })
  expect(statuses(asked)).toEqual(['queued', 'queued', 'upgrading'])
  const second = tickUpgrade(asked, UPGRADE_TICKS).upgrade
  expect(second).toMatchObject({ current: TWO, queue: [ONE], done: [THREE] })
  const third = tickUpgrade(asked, 2 * UPGRADE_TICKS).upgrade
  expect(third).toMatchObject({ current: ONE, queue: [], done: [THREE, TWO] })
  expect(tickUpgrade(asked, 3 * UPGRADE_TICKS).upgrade.done).toEqual([THREE, TWO, ONE])
})

test('nothing is queued or upgraded twice', () => {
  // "Upgrade all" again, or a machine's own "Upgrade", while it is upgrading or waiting.
  const all = upgradeAll(offered())
  expect(upgradeAll(all)).toBe(all)
  expect(upgradeMachine(all, ONE)).toBe(all)
  expect(upgradeMachine(all, THREE)).toBe(all)

  // With the first machine done and the second upgrading, the first is not queued again either.
  const part = tickUpgrade(all, UPGRADE_TICKS + 1)
  expect(part.upgrade).toEqual({
    offered: true, queue: [THREE], current: TWO, ticks: 1, done: [ONE],
  })
  expect(upgradeAll(part)).toBe(part)
  expect(upgradeMachine(part, ONE)).toBe(part)
  expect(upgradeMachine(part, TWO)).toBe(part)
  expect(upgradeMachine(part, THREE)).toBe(part)

  // When every machine is done there is nothing left to upgrade.
  const end = tickUpgrade(all, 3 * UPGRADE_TICKS)
  expect(upgradeAll(end)).toBe(end)
  expect(upgradeMachine(end, TWO)).toBe(end)
})

// The install command pulls the latest Network Agent, so a machine that joins once the new version
// is on offer joins on it. It is up to date, and has no turn in the roll that goes on without it.
test('a machine that joins mid-upgrade is on the new version and takes no turn', () => {
  // The first machine is done, the second upgrading and the third waiting when a fourth joins.
  const rolling = tickUpgrade(upgradeAll(offered()), UPGRADE_TICKS + 1)
  const grown = addMachine(rolling)
  const names = [...THREE_MACHINES, FOUR]
  expect(grown.upgrade).toEqual({ ...rolling.upgrade, done: [ONE, FOUR] })
  expect(statuses(grown, names)).toEqual(['current', 'upgrading', 'queued', 'current'])
  expect(versions(grown, names)).toEqual(['2.4.1', '2.4.0', '2.4.0', '2.4.1'])

  // The rolling upgrade goes on without it, and ends with all four on the new version.
  const rolled = tickUpgrade(grown, 3 * UPGRADE_TICKS)
  expect(rolled.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [ONE, FOUR, TWO, THREE],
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

  const grown = addMachine(rolled)
  expect(machineVersion(grown, FOUR)).toBe('2.4.1')
  expect(machineUpgradeStatus(grown, FOUR)).toBe('current')
  // Nothing is left to upgrade: no press and no tick changes anything.
  expect(upgradeAll(grown)).toBe(grown)
  expect(upgradeMachine(grown, FOUR)).toBe(grown)
  expect(advanceUpgrade(grown)).toBe(grown)
})

// Before the offer there is no new version, so a machine that joins runs the one every machine has,
// and is offered the new one with the rest.
test('a machine that joins before the offer runs 2.4.0, and is offered the new version', () => {
  const live = started(3)
  const grown = addMachine(live)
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
  const grown = addMachine(before)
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
    offered: true, queue: ['phantom', THREE], current: TWO, ticks: 0, done: [ONE],
  })

  // The same when the second is done: 'phantom' is skipped, and the third starts.
  const last = tickUpgrade(next, UPGRADE_TICKS)
  expect(last.upgrade).toEqual({
    offered: true, queue: [], current: THREE, ticks: 0, done: [ONE, TWO],
  })
  expect(tickUpgrade(last, UPGRADE_TICKS).upgrade.done).toEqual(THREE_MACHINES)
})

test('names that are not machines never start, are never done, and do not hold the queue', () => {
  // Nothing but such names is waiting and nobody upgrades: they are skipped one after the other.
  const onlyNames = saved(offered(), { queue: ['ghost', 'phantom'] })
  const skipped = advanceUpgrade(onlyNames)
  expect(skipped.upgrade).toEqual({ offered: true, queue: [], current: null, ticks: 0, done: [] })
  expect(advanceUpgrade(skipped)).toBe(skipped)

  // The machine being upgraded is a name that no machine has: it is skipped too, and is not done.
  const ghostly = saved(offered(), { queue: [TWO], current: 'ghost', ticks: 2 })
  expect(advanceUpgrade(ghostly).upgrade).toEqual({
    offered: true, queue: [], current: TWO, ticks: 0, done: [],
  })
  const alone = saved(offered(), { current: 'ghost', ticks: 2 })
  expect(advanceUpgrade(alone).upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [],
  })

  // A press for a name that is no machine does nothing, and "Upgrade all" skips such a name in the
  // queue and starts the first machine that has joined.
  const s = offered()
  expect(upgradeMachine(s, 'ghost')).toBe(s)
  const all = upgradeAll(saved(s, { queue: ['ghost'] }))
  expect(all.upgrade).toEqual({
    offered: true, queue: [TWO, THREE], current: ONE, ticks: 0, done: [],
  })
})

test('a saved queue that nobody works through starts at its head on the next tick', () => {
  // A load can leave machines queued with nobody upgrading: a machine that a save has both
  // upgrading and done is taken as done, and leaves, and the queue behind it stays. It has to move.
  const waiting = saved(offered(), { queue: [TWO, THREE], done: [ONE] })
  const next = advanceUpgrade(waiting)
  expect(next.upgrade).toEqual({
    offered: true, queue: [THREE], current: TWO, ticks: 0, done: [ONE],
  })
  expect(tickUpgrade(next, 2 * UPGRADE_TICKS).upgrade.done).toEqual(THREE_MACHINES)

  // A press of "Upgrade all" or "Upgrade" starts it as well, in front of what it adds.
  expect(upgradeAll(saved(offered(), { queue: [THREE, TWO] })).upgrade).toEqual({
    offered: true, queue: [TWO, ONE], current: THREE, ticks: 0, done: [],
  })
  expect(upgradeMachine(saved(offered(), { queue: [THREE] }), ONE).upgrade).toEqual({
    offered: true, queue: [ONE], current: THREE, ticks: 0, done: [],
  })
})

test('every step of an upgrade is a state the store would load as it is', () => {
  // The store repairs a save only when it loads one, so the steps themselves must keep to the rules
  // it repairs by: a name in one place only, ticks below UPGRADE_TICKS and none while nobody
  // upgrades, and nothing under way before the offer. The steps here are a user's: one machine on
  // its own, then "Upgrade all", a machine that joins (on the new version, so it is done at once),
  // "Upgrade all" again, which has nothing to take, and the ticks to the end.
  let s = offered()
  const steps: NetworkAgentState[] = [s]
  const go = (next: NetworkAgentState): void => {
    s = next
    steps.push(s)
  }
  go(upgradeMachine(s, TWO))
  for (let i = 0; i < 2; i++) go(advanceUpgrade(s))
  go(upgradeAll(s))
  go(addMachine(s))
  for (let i = 0; i < UPGRADE_TICKS; i++) go(advanceUpgrade(s))
  go(upgradeAll(s))
  for (let i = 0; i < 5 * UPGRADE_TICKS; i++) go(advanceUpgrade(s))

  expect(s.upgrade).toEqual({
    offered: true, queue: [], current: null, ticks: 0, done: [FOUR, TWO, ONE, THREE],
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
