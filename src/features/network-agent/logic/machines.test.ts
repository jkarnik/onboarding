import { expect, test } from 'vitest'
import type { NetworkAgentState, UpgradeState } from '../types'
import { isMachineFailed, shareOf, upgradeOnJoin } from './machines'
import { running } from './testStates'

// What is left of machines.ts once round 1's plan of collectors is gone: how full a machine is, whether
// it has stopped responding, and the upgrade part when a machine joins. Which machine holds which
// role, and how a machine joins, are tested with roles.ts and joining.ts.

test('a share is what the work takes over what the machine has', () => {
  expect(shareOf(0.5, 1)).toBe(0.5)
  expect(shareOf(2, 1)).toBe(2)
  expect(shareOf(0, 1)).toBe(0)
})

test('a machine that has none of it is full as soon as anything is asked of it, and idle while nothing is', () => {
  expect(shareOf(0.1, 0)).toBe(1)
  expect(shareOf(0, 0)).toBe(0)
})

// A failed machine is one in `recovery.failed`, until its replacement joins. It says nothing about
// whether the name is a machine that has joined.
test('a machine has stopped responding while it is in the failed list', () => {
  const s = running(3)
  const names = s.machines.map(({ name }) => name)
  const failedAt = (...failed: string[]): NetworkAgentState => ({
    ...s, recovery: { ...s.recovery, failed },
  })

  expect(names.map((name) => isMachineFailed(s, name))).toEqual([false, false, false])
  expect(names.map((name) => isMachineFailed(failedAt(names[1]), name))).toEqual([false, true, false])
  expect(names.map((name) => isMachineFailed(failedAt(names[1], names[2]), name))).toEqual([
    false, true, true,
  ])
  expect(isMachineFailed(failedAt('nyc-netagent-09'), 'nyc-netagent-09')).toBe(true)
})

const NOT_OFFERED: UpgradeState = {
  offered: false, queue: [], current: null, ticks: 0, done: [], imagesFound: 2, imageTicks: 0,
  pullFailed: null,
}
const OFFERED: UpgradeState = { ...NOT_OFFERED, offered: true }

// The install command pulls the latest Network Agent, so once a new version is on offer a machine
// joins on it. Before the offer there is no new version, and the upgrade part comes back as it was.
test('a machine that joins once the version is on offer is done, and before the offer nothing changes', () => {
  expect(upgradeOnJoin(NOT_OFFERED, 'nyc-netagent-04', true)).toBe(NOT_OFFERED)
  expect(upgradeOnJoin(OFFERED, 'nyc-netagent-04', true)).toEqual({ ...OFFERED, done: ['nyc-netagent-04'] })
})

// A command that pins the version the machines run now (the company's registry) does not pull the new
// one, so the machine joins on its old version and is not done.
test('a machine whose command does not pull the new version is not done', () => {
  expect(upgradeOnJoin(OFFERED, 'nyc-netagent-04', false)).toBe(OFFERED)
})

// A name that the upgrade holds already keeps its place, as a name is in one place only.
test.each([
  ['done', { done: ['nyc-netagent-04'] }],
  ['queued', { queue: ['nyc-netagent-04'] }],
  ['upgrading', { current: 'nyc-netagent-04' }],
])('a machine that joins under a name the upgrade holds (%s) keeps its place', (_in, part) => {
  const held: UpgradeState = { ...OFFERED, ...part }

  expect(upgradeOnJoin(held, 'nyc-netagent-04', true)).toBe(held)
})
