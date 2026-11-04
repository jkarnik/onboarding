import { createPersistedStore, usePersistedStore } from '../../../lib/persistedStore'
import { recordVersions } from '../logic/history'
import type { NetworkAgentState } from '../types'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'

export const NETWORK_AGENT_KEY = 'onboarding.networkAgent.v1'

// initialState() is in initialState.ts. It is exported from here too, so the code and the tests that
// take it from the store keep working.
export { initialState }

// The saved demo state. createPersistedStore does the saving, the caching and the notifying, and
// normalizeNetworkAgent repairs a save of the wrong shape when it loads. The exports below keep
// the names the rest of the feature uses.
const store = createPersistedStore<NetworkAgentState>(
  NETWORK_AGENT_KEY,
  initialState,
  normalizeNetworkAgent,
)

// getState() returns the same object until the saved state changes. updateState(fn) saves fn(state)
// and notifies, unless fn returns the very state it was given, which does nothing. Each saved change
// goes past the recorder (recordVersions in logic/history.ts) first: once monitoring is live, the
// versions the change made are added to the setup history that the state holds, so no screen or tick
// has to record its own. This is the only way the state is written, apart from a Reset, which empties
// the history with the rest.
export const getState = store.get
export function updateState(fn: (s: NetworkAgentState) => NetworkAgentState): void {
  store.update((s) => recordVersions(s, fn(s)))
}
export const subscribe = store.subscribe
export const resetNetworkAgent = store.reset

export function useNetworkAgent(): NetworkAgentState {
  return usePersistedStore(store)
}
