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

// A localStorage-backed store for one JSON object under `key`, shaped for
// useSyncExternalStore: get() is the snapshot and subscribe() the subscription.
export function createPersistedStore<T extends object>(
  key: string,
  initial: () => T,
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
    try {
      const saved: unknown = JSON.parse(raw)
      if (typeof saved === 'object' && saved !== null && !Array.isArray(saved)) {
        // Shallow merge: a value saved before a new top-level field existed still loads, with
        // that field at its default.
        return { ...initial(), ...(saved as Partial<T>) }
      }
    } catch {
      // Corrupt saved state falls through to the defaults.
    }
    return initial()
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
