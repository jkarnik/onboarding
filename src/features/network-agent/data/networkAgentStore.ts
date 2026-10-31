import { useSyncExternalStore } from 'react'
import type { NetworkAgentState } from '../types'

export const NETWORK_AGENT_KEY = 'onboarding.networkAgent.v1'

export function initialState(): NetworkAgentState {
  return {
    status: 'empty',
    currentStep: 'install',
    machines: [],
    install: {
      waitTicks: 0,
      preflight: {
        docker: 'pending',
        permissions: 'pending',
        outbound: 'pending',
        ports: 'pending',
        resources: 'pending',
        clock: 'pending',
      },
      clockRechecked: false,
    },
  }
}

const listeners = new Set<() => void>()

function notify() {
  Array.from(listeners).forEach((listener) => listener())
}

// The parsed state is cached against the raw saved string, so getState() returns the same
// object until the saved state changes. useSyncExternalStore needs that to avoid render loops.
let cache: { raw: string | null; state: NetworkAgentState } | undefined

function parse(raw: string | null): NetworkAgentState {
  if (raw === null) return initialState()
  try {
    const saved: unknown = JSON.parse(raw)
    if (typeof saved === 'object' && saved !== null && !Array.isArray(saved)) {
      // Shallow merge: a demo saved before a new top-level slice existed still loads, with
      // that slice at its default.
      return { ...initialState(), ...(saved as Partial<NetworkAgentState>) }
    }
  } catch {
    // Corrupt saved state falls through to the defaults.
  }
  return initialState()
}

export function getState(): NetworkAgentState {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY)
  if (cache === undefined || cache.raw !== raw) cache = { raw, state: parse(raw) }
  return cache.state
}

export function updateState(fn: (s: NetworkAgentState) => NetworkAgentState): void {
  const current = getState()
  const next = fn(current)
  if (next === current) return
  const raw = JSON.stringify(next)
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  cache = { raw, state: next }
  notify()
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resetNetworkAgent(): void {
  localStorage.removeItem(NETWORK_AGENT_KEY)
  notify()
}

export function useNetworkAgent(): NetworkAgentState {
  return useSyncExternalStore(subscribe, getState)
}
