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
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  // '["x"]' and '"text"' matter most: spreading them into an object would add keys, so they
  // only pass if the plain-object check really rejects arrays and strings.
  for (const saved of ['{not json', 'null', '[]', '42', '["x"]', '"text"']) {
    localStorage.setItem(KEY, saved)
    expect(store.get()).toEqual(initial())
  }
  // Only a normalizer that throws warns. Saved text that is not JSON, or not an object, takes the
  // defaults without a message.
  expect(warn).not.toHaveBeenCalled()
})

test('shallow-merges partial saved state over the initial state', () => {
  localStorage.setItem(KEY, '{"count":7,"limits":{"min":2}}')
  // Saved top-level keys win, missing ones come from initial(), and a nested object is
  // replaced as a whole (no deep merge), so limits.max is gone.
  expect(makeStore().get()).toEqual({ count: 7, label: 'none', limits: { min: 2 } })
})

test('normalize receives the saved object and the defaults', () => {
  localStorage.setItem(KEY, '{"count":7,"limits":{"min":2}}')
  const normalize = vi.fn(
    (saved: Record<string, unknown>, defaults: TestState): TestState => ({
      ...defaults,
      count: Number(saved.count),
    }),
  )
  const store = createPersistedStore<TestState>(KEY, initial, normalize)

  // What normalize returns is the state: the saved limits are not merged over the defaults.
  expect(store.get()).toEqual({ count: 7, label: 'none', limits: { min: 1, max: 5 } })
  expect(normalize).toHaveBeenCalledTimes(1)
  expect(normalize).toHaveBeenCalledWith({ count: 7, limits: { min: 2 } }, initial())
})

test('a throwing normalize falls back to the defaults', () => {
  localStorage.setItem(KEY, '{"count":7}')
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // the warning is checked in the test below
  const normalize = vi.fn((): TestState => {
    throw new Error('cannot read this saved state')
  })
  const store = createPersistedStore<TestState>(KEY, initial, normalize)

  const loaded = store.get()
  expect(loaded).toEqual(initial())
  expect(normalize).toHaveBeenCalledTimes(1)
  // The fallback is cached like any other load, so a later get() does not call normalize again.
  expect(store.get()).toBe(loaded)
  expect(normalize).toHaveBeenCalledTimes(1)
})

// A normalizer that throws is a bug in the code, not in the save, and without a message it looks
// like a fresh demo. So it warns on the console, once for the load, not again for each get().
test('a throwing normalizer warns once', () => {
  localStorage.setItem(KEY, '{"count":7}')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const failure = new Error('cannot read this saved state')
  const normalize = vi.fn((): TestState => {
    throw failure
  })
  const store = createPersistedStore<TestState>(KEY, initial, normalize)

  expect(store.get()).toEqual(initial())
  expect(store.get()).toEqual(initial())

  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith(
    'Saved demo data could not be read, so the demo starts fresh.',
    failure,
  )
})

test('normalize does not run on update', () => {
  localStorage.setItem(KEY, '{"count":1}')
  const normalize = vi.fn(
    (saved: Record<string, unknown>, defaults: TestState): TestState => ({ ...defaults, ...saved }),
  )
  const store = createPersistedStore<TestState>(KEY, initial, normalize)

  // The load calls normalize once. The update, and the get() after it, do not call it again.
  expect(store.get().count).toBe(1)
  expect(normalize).toHaveBeenCalledTimes(1)

  store.update((s) => ({ ...s, count: 2 }))
  expect(store.get().count).toBe(2)
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').count).toBe(2)
  expect(normalize).toHaveBeenCalledTimes(1)
})

test('normalize is skipped when nothing usable is saved', () => {
  const normalize = vi.fn(
    (saved: Record<string, unknown>, defaults: TestState): TestState => ({ ...defaults, ...saved }),
  )
  const store = createPersistedStore<TestState>(KEY, initial, normalize)

  // Nothing saved, then the same corrupt and non-object values the default merge rejects.
  expect(store.get()).toEqual(initial())
  for (const saved of ['{not json', 'null', '[]', '42', '["x"]', '"text"']) {
    localStorage.setItem(KEY, saved)
    expect(store.get()).toEqual(initial())
  }
  expect(normalize).not.toHaveBeenCalled()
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

// Makes the browser's storage refuse every write, as it does when it is full. Calling
// mockRestore() on the spy gives the room back.
function fillStorage() {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  })
}

// A click handler must not throw because the browser's storage is full. The app carries on with the
// new state in memory, the console says so once, and the next write that works saves everything.
test('a full storage keeps the new state in memory and warns once', () => {
  const store = makeStore()
  store.update((s) => ({ ...s, count: 1 })) // saved while there was room
  const listener = vi.fn()
  store.subscribe(listener)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const full = fillStorage()

  expect(() => store.update((s) => ({ ...s, count: 2 }))).not.toThrow()
  const kept = store.get()
  expect(kept).toEqual({ ...initial(), count: 2 })
  expect(store.get()).toBe(kept) // still one object until something changes
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').count).toBe(1) // the last save is untouched
  expect(listener).toHaveBeenCalledTimes(1) // the screen still hears about the change
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls[0][0]).toContain(KEY)

  // Still full: the next change is kept as well, and the console is not told again.
  store.update((s) => ({ ...s, count: 3 }))
  expect(store.get().count).toBe(3)
  expect(warn).toHaveBeenCalledTimes(1)

  // Room again: the next write saves everything, the changes that could not be saved included.
  full.mockRestore()
  store.update((s) => ({ ...s, label: 'saved' }))
  const expected = { ...initial(), count: 3, label: 'saved' }
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual(expected)
  expect(store.get()).toEqual(expected)
  expect(warn).toHaveBeenCalledTimes(1)
})

// The warning is once for each spell of failures, not once for good: after a write has worked, the
// next failure is news again.
test('warns again when a write fails after one has worked', () => {
  const store = makeStore()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const full = fillStorage()
  store.update((s) => ({ ...s, count: 1 }))
  expect(warn).toHaveBeenCalledTimes(1)

  full.mockRestore()
  store.update((s) => ({ ...s, count: 2 }))
  expect(warn).toHaveBeenCalledTimes(1)

  fillStorage()
  store.update((s) => ({ ...s, count: 3 }))
  expect(store.get().count).toBe(3)
  expect(warn).toHaveBeenCalledTimes(2)
})

// When nothing was saved before, the failed write leaves the key empty, as reset does. reset still
// has to drop the state that was only in memory, or get() would go on returning it.
test('reset also drops a state that could not be saved', () => {
  const store = makeStore()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  fillStorage()
  store.update((s) => ({ ...s, count: 5 }))
  expect(store.get().count).toBe(5)

  store.reset()

  expect(store.get()).toEqual(initial())
})
