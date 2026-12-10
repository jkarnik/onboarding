import { expect, test } from 'vitest'
import { foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { excludeDevices, includeDevice, ruleMatches } from '../logic/exclusions'
import { connectInRegion } from '../logic/testStates'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import type { ReviewState } from '../types'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'
import { normalizeReview } from './normalizeReview'

// The repairs of the review slice that belong to exclusions by the customer: the two lists of
// device ids, `excluded` (devices the customer excluded) and `included` (exceptions to the rules).
// The rest of the slice is covered where the store loads a whole save (networkAgentStore.test.ts).

const initial = (): ReviewState => initialState().review

// What the two lists hold after a save is loaded with them.
const listsOf = (saved: unknown) => {
  const { excluded, included } = normalizeReview(saved, initial())
  return { excluded, included }
}

test('a review saved before the lists loads with both empty', () => {
  expect(listsOf({ rules: [], nextRuleSeq: 1 })).toEqual({
    excluded: [], included: [],
  })
  expect(listsOf({})).toEqual({ excluded: [], included: [] })
  expect(initial()).toMatchObject({ excluded: [], included: [] })
})

// Round 1 saved a choice for each device that was not the default (Ping only, ignored, a polling
// interval) and whether "Do this later" was pressed. A device has no choices of its own now, so a save
// that holds them loads without them, and everything else in the review is kept.
test('a save with device choices loads without them', () => {
  const saved = {
    settings: {
      'dev-3': { mode: 'ping', pollingSeconds: null },
      'dev-9': { mode: 'ignored', pollingSeconds: 120 },
    },
    rules: [{ id: 'rule-2', kind: 'hostname', value: 'kiosk' }],
    nextRuleSeq: 3,
    excluded: ['dev-2'],
    included: ['dev-8'],
    droppedInterfaces: ['dev-1:3'],
    deferred: true,
  }

  const review = normalizeReview(saved, initial())

  expect(review).not.toHaveProperty('settings')
  expect(review).not.toHaveProperty('deferred')
  expect(review).toEqual({
    rules: saved.rules,
    nextRuleSeq: 3,
    excluded: ['dev-2'],
    included: ['dev-8'],
    droppedInterfaces: ['dev-1:3'],
    pingOnly: [],
  })
  expect(initial()).not.toHaveProperty('settings')
  expect(initial()).not.toHaveProperty('deferred')
})

test('keeps the two lists sorted, each id once and never in both', () => {
  // dev-7 is in both lists. The exceptions are asked first (exclusionOf), so it stays an exception.
  const saved = {
    excluded: ['dev-9', 'dev-10', 'dev-2', 'dev-10', 'dev-7'],
    included: ['dev-7', 'dev-3', 'dev-1', 'dev-3'],
  }

  expect(listsOf(saved)).toEqual({
    excluded: ['dev-10', 'dev-2', 'dev-9'],
    included: ['dev-1', 'dev-3', 'dev-7'],
  })
})

test('keeps the ids of devices that are not found now, for a later discovery to find', () => {
  expect(listsOf({ excluded: ['dev-99999'], included: ['dev-20000'] })).toEqual({
    excluded: ['dev-99999'], included: ['dev-20000'],
  })
})

test.each([
  'dev-0', 'dev-01', 'dev-', 'dev-1:2', 'dev-1.5', 'dev--1', 'Dev-1', ' dev-1', 'dev-1 ', 'dev-1\n',
  '', 'x', '1', '__proto__', 'constructor',
])('an id saved as %j is not kept, and the others are', (id) => {
  expect(listsOf({ excluded: [id, 'dev-2', id], included: [id, 'dev-3'] })).toEqual({
    excluded: ['dev-2'], included: ['dev-3'],
  })
})

test.each<[string, unknown]>([
  ['a number', 5], ['null', null], ['true', true], ['undefined', undefined], ['a list', ['dev-1']],
  ['an object', { id: 'dev-1' }],
])('an entry saved as %s is not an id, and the others are kept', (_what, entry) => {
  expect(listsOf({ excluded: [entry, 'dev-4'], included: [entry, 'dev-5'] })).toEqual({
    excluded: ['dev-4'], included: ['dev-5'],
  })
})

test.each<[string, unknown]>([
  ['an object', {}], ['text', 'dev-1'], ['a number', 5], ['true', true], ['null', null],
])('a list saved as %s loads empty, and the other list is kept', (_what, damaged) => {
  expect(listsOf({ excluded: damaged, included: ['dev-1'] })).toEqual({
    excluded: [], included: ['dev-1'],
  })
  expect(listsOf({ excluded: ['dev-1'], included: damaged })).toEqual({
    excluded: ['dev-1'], included: [],
  })
})

test('repairs the lists without touching the rest of the review', () => {
  const review = {
    rules: [{ id: 'rule-2', kind: 'hostname', value: 'kiosk' }],
    nextRuleSeq: 3,
    excluded: ['dev-2', 5, 'dev-1', 'dev-2'],
    included: ['dev-8', 'x'],
    droppedInterfaces: ['dev-1:3'],
  }

  expect(normalizeReview(review, initial())).toEqual({
    ...review, excluded: ['dev-1', 'dev-2'], included: ['dev-8'], pingOnly: [],
  })
})

// The lists the screen makes survive a save and a load as they are, at the scale of the sample: a
// reload with a device excluded by the customer and an exception to a rule keeps both.
test('keeps the lists that are made on the screen as they are', () => {
  const ready = fillSampleMonitor(connectInRegion(startSetup(initialState())))
  const found = skipDiscovery(startDiscovery(ready))
  // A printer the sample's first rule excludes, made an exception.
  const printer = foundDevices(found).find((d) => ruleMatches(found.review.rules[0], d))
  if (printer === undefined) throw new Error('The sample has no printer')
  let s = excludeDevices(found, ['dev-30', 'dev-4', 'dev-100'])
  s = includeDevice(s, printer.id)
  s = excludeDevices(s, ['dev-2'])
  expect(s.review.excluded).toEqual(['dev-100', 'dev-2', 'dev-30', 'dev-4'])
  expect(s.review.included).toEqual([printer.id])

  const saved: unknown = JSON.parse(JSON.stringify(s.review))
  expect(normalizeReview(saved, initial())).toEqual(s.review)
})

test('ping-only device ids are kept once each', () => {
  expect(
    normalizeNetworkAgent({ review: { pingOnly: ['dev-9', 'dev-9', 'dev-10229'] } }, initialState())
      .review.pingOnly,
  ).toEqual(['dev-9', 'dev-10229'])
})
