import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { createPersistedStore, usePersistedStore } from './persistedStore'

interface TestState {
  count: number
  label: string
  limits: { min: number; max: number }
}

const KEY = 'test.persistedStore.v1'
const initial = (): TestState => ({ count: 0, label: 'none', limits: { min: 1, max: 5 } })
const makeStore = () => createPersistedStore<TestState>(KEY, initial)

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('returns the initial state when nothing is saved', () => {
  const store = makeStore()
  expect(store.get()).toEqual(initial())
  expect(localStorage.getItem(KEY)).toBeNull()
})

test('update persists, notifies once, and skips results that are the same object', () => {
  const store = makeStore()
  const listener = vi.fn()
  const unsubscribe = store.subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  const next: TestState = { ...initial(), count: 1 }
  store.update(() => next)
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)
  expect(store.get()).toBe(next) // the cache is refreshed directly, not re-parsed
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').count).toBe(1)

  store.update((s) => s)
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)

  unsubscribe()
  store.update((s) => ({ ...s, count: 2 }))
  expect(listener).toHaveBeenCalledTimes(1)
})

test('loads the initial state for corrupt or non-object saved values', () => {
  const store = makeStore()
  // '["x"]' and '"text"' matter most: spreading them into an object would add keys, so they
  // only pass if the plain-object check really rejects arrays and strings.
  for (const saved of ['{not json', 'null', '[]', '42', '["x"]', '"text"']) {
    localStorage.setItem(KEY, saved)
    expect(store.get()).toEqual(initial())
  }
})

test('shallow-merges partial saved state over the initial state', () => {
  localStorage.setItem(KEY, '{"count":7,"limits":{"min":2}}')
  // Saved top-level keys win, missing ones come from initial(), and a nested object is
  // replaced as a whole (no deep merge), so limits.max is gone.
  expect(makeStore().get()).toEqual({ count: 7, label: 'none', limits: { min: 2 } })
})

test('get returns the same object until the saved string changes', () => {
  const store = makeStore()
  const first = store.get()
  expect(store.get()).toBe(first)

  store.update((s) => ({ ...s, count: 1 }))
  const second = store.get()
  expect(second).not.toBe(first)
  expect(store.get()).toBe(second)

  // Writing the identical string is not a change.
  localStorage.setItem(KEY, localStorage.getItem(KEY) ?? '')
  expect(store.get()).toBe(second)

  localStorage.setItem(KEY, '{"count":5}')
  const third = store.get()
  expect(third).not.toBe(second)
  expect(third.count).toBe(5)
  expect(store.get()).toBe(third)
})

test('reset clears the key and notifies', () => {
  const store = makeStore()
  store.update((s) => ({ ...s, count: 9 }))
  const listener = vi.fn()
  const unsubscribe = store.subscribe(listener)

  store.reset()

  expect(localStorage.getItem(KEY)).toBeNull()
  expect(listener).toHaveBeenCalledTimes(1)
  expect(store.get()).toEqual(initial())
  unsubscribe()
})

test('usePersistedStore re-renders on updates', () => {
  const store = makeStore()
  const { result } = renderHook(() => usePersistedStore(store))
  expect(result.current.count).toBe(0)

  act(() => store.update((s) => ({ ...s, count: 1 })))
  expect(result.current.count).toBe(1)

  const before = result.current
  act(() => store.update((s) => s))
  expect(result.current).toBe(before)

  act(() => store.reset())
  expect(result.current.count).toBe(0)
})

test("stores with different keys don't share state", () => {
  const a = createPersistedStore<TestState>('test.a.v1', initial)
  const b = createPersistedStore<TestState>('test.b.v1', initial)
  const listenerB = vi.fn()
  b.subscribe(listenerB)

  a.update((s) => ({ ...s, count: 3 }))
  expect(a.get().count).toBe(3)
  expect(b.get().count).toBe(0)
  expect(localStorage.getItem('test.b.v1')).toBeNull()

  b.update((s) => ({ ...s, count: 4 }))
  listenerB.mockClear()
  a.reset()
  expect(b.get().count).toBe(4)
  expect(listenerB).not.toHaveBeenCalled()
})
