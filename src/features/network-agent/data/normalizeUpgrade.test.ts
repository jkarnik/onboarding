import { beforeEach, expect, test } from 'vitest'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'
import { FIRST_MACHINE } from './sampleData'

// The repair of the upgrade slice's registry fields: how many of the upgrade's two images the
// company's registry holds, how far the wait for the next one has come, and the machine that can't
// get an image.

beforeEach(() => localStorage.clear())

test('a new setup finds both images and has no failed pull', () => {
  expect([initialState().upgrade.imagesFound, initialState().upgrade.pullFailed]).toEqual([2, null])
})

test.each([[0, 0], [1, 1], [2, 2], [3, 2], [-1, 2], [1.5, 2]])('saved images found %s loads as %s', (saved, loaded) => {
  expect(normalizeNetworkAgent({ upgrade: { imagesFound: saved } }, initialState()).upgrade.imagesFound).toBe(loaded)
})

test('a failed pull is kept only for a saved machine', () => {
  const machines = [FIRST_MACHINE]
  expect(normalizeNetworkAgent({ machines, upgrade: { pullFailed: 'nyc-netagent-01' } }, initialState()).upgrade.pullFailed).toBe('nyc-netagent-01')
  expect(normalizeNetworkAgent({ machines, upgrade: { pullFailed: 'gone' } }, initialState()).upgrade.pullFailed).toBeNull()
})

test.each([[7], [''], [null], [['nyc-netagent-01']]])('a failed pull of %j is nobody', (saved) => {
  const machines = [FIRST_MACHINE]
  expect(normalizeNetworkAgent({ machines, upgrade: { pullFailed: saved } }, initialState()).upgrade.pullFailed).toBeNull()
})

test('the registry fields are kept as saved, offered or not, and load again as they are', () => {
  const upgrade = { offered: false, imagesFound: 1, pullFailed: 'nyc-netagent-01' }
  const once = normalizeNetworkAgent({ machines: [FIRST_MACHINE], upgrade }, initialState())
  expect(once.upgrade).toMatchObject({ imagesFound: 1, pullFailed: 'nyc-netagent-01' })
  expect(normalizeNetworkAgent(JSON.parse(JSON.stringify(once)), initialState())).toEqual(once)
})

test('a new setup waits for no image', () => {
  expect(initialState().upgrade.imageTicks).toBe(0)
})

// The wait for an image counts up to the tick before it arrives (IMAGE_ARRIVES_TICKS, 10), and means
// nothing once both images are found.
test.each([
  [0, 0], [4, 4], [9, 9], [10, 9], [500, 9], [-1, 0], [1.5, 0], ['4', 0], [null, 0], [-0, 0],
])('saved image ticks %j with one image found loads as %s', (saved, loaded) => {
  const upgrade = { imagesFound: 1, imageTicks: saved }
  expect(normalizeNetworkAgent({ upgrade }, initialState()).upgrade.imageTicks).toBe(loaded)
})

test('image ticks are 0 once both images are found, and a save with none loads as no wait', () => {
  expect(normalizeNetworkAgent({ upgrade: { imagesFound: 2, imageTicks: 5 } }, initialState()).upgrade.imageTicks).toBe(0)
  expect(normalizeNetworkAgent({ upgrade: { offered: true } }, initialState()).upgrade.imageTicks).toBe(0)
})

test('image ticks are kept as saved, offered or not, and load again as they are', () => {
  const upgrade = { offered: false, imagesFound: 0, imageTicks: 6 }
  const once = normalizeNetworkAgent({ upgrade }, initialState())
  expect(once.upgrade).toMatchObject({ imagesFound: 0, imageTicks: 6 })
  expect(normalizeNetworkAgent(JSON.parse(JSON.stringify(once)), initialState())).toEqual(once)
})
