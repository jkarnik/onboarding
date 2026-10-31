import { useSyncExternalStore } from 'react'

export interface PersistedStore<T> {
  /** Current state. Returns the same object until the saved string changes. */
  get(): T
  /** Saves fn(current) and notifies. Returning the input object is a no-op. */
  update(fn: (s: T) => T): void
  /** Registers a listener; the returned function removes it. */
  subscribe(listener: () => void): () => void
  /** Clears the saved state, so get() returns initial() again, and notifies. */
  reset(): void
}

// The default normalize: a value saved before a new top-level field existed still loads, with
// that field at its default.
function shallowMerge<T extends object>(saved: Record<string, unknown>, initial: T): T {
  return { ...initial, ...saved }
}

// A localStorage-backed store for one JSON object under `key`, shaped for
// useSyncExternalStore: get() is the snapshot and subscribe() the subscription.
//
// State must be JSON-safe (no Dates, Maps, functions or undefined) and object-rooted (a plain
// object, not an array or primitive): it is saved with JSON.stringify, and anything else found
// under `key` loads as initial().
//
// `normalize(saved, initial)` builds the state from the saved object when a saved value loads,
// where `initial` is initial()'s value. Without one, the saved object is shallow-merged over the
// defaults, so a top-level field added later loads at its default. A change to the shape of an
// existing field needs a normalizer that fills in defaults, or a new key. It runs on load only,
// never on what update() saves, and if it throws the store loads initial() and warns on the
// console. A normalizer must return valid state, and state that is already valid must come back
// unchanged in meaning, because the next load runs what update() saved back through it.
export function createPersistedStore<T extends object>(
  key: string,
  initial: () => T,
  normalize: (saved: Record<string, unknown>, initial: T) => T = shallowMerge,
): PersistedStore<T> {
  const listeners = new Set<() => void>()

  // The parsed state is cached against the raw saved string, so get() returns the same
  // object until the saved string changes. useSyncExternalStore needs that to avoid render loops.
  let cache: { raw: string | null; state: T } | undefined

  function notify() {
    Array.from(listeners).forEach((listener) => listener())
  }

  function parse(raw: string | null): T {
    if (raw === null) return initial()
    let saved: unknown
    try {
      saved = JSON.parse(raw)
    } catch {
      return initial() // Corrupt saved state loads the defaults.
    }
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return initial()
    try {
      return normalize(saved as Record<string, unknown>, initial())
    } catch (error) {
      // A normalize that throws is a bug, and without a message the demo would just look new. The
      // defaults load, and the console says why.
      console.warn('Saved demo data could not be read, so the demo starts fresh.', error)
      return initial()
    }
  }

  function get(): T {
    const raw = localStorage.getItem(key)
    if (cache === undefined || cache.raw !== raw) cache = { raw, state: parse(raw) }
    return cache.state
  }

  function update(fn: (s: T) => T): void {
    const current = get()
    const next = fn(current)
    if (next === current) return
    const raw = JSON.stringify(next)
    localStorage.setItem(key, raw)
    cache = { raw, state: next }
    notify()
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function reset(): void {
    localStorage.removeItem(key)
    notify()
  }

  return { get, update, subscribe, reset }
}

export function usePersistedStore<T>(store: PersistedStore<T>): T {
  return useSyncExternalStore(store.subscribe, store.get)
}
