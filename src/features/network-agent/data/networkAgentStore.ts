import { useSyncExternalStore } from 'react'
import { createPersistedStore, usePersistedStore } from '../../../lib/persistedStore'
import { recordVersions } from '../logic/history'
import { pickedSetup, setupView, withSetup } from '../logic/setups'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { initialAccount, initialState } from './initialState'
import { normalizeAccount } from './normalizeAccount'

// The key round 1 saved its one setup under. The account is saved under it too, and
// normalizeAccount loads a save of the old shape as the account's first setup, so a customer who
// comes back keeps the setup they had.
export const NETWORK_AGENT_KEY = 'onboarding.networkAgent.v1'

// initialState() is in initialState.ts. It is exported from here too, so the code and the tests that
// take it from the store keep working.
export { initialState }

// The saved demo state: the customer's account, with their setups and the profiles the setups share.
// createPersistedStore does the saving, the caching and the notifying, and normalizeAccount repairs
// a save of the wrong shape when it loads.
const store = createPersistedStore<NetworkAgentAccount>(
  NETWORK_AGENT_KEY,
  initialAccount,
  normalizeAccount,
)

// The whole account, for the changes that are about the setups rather than inside one: adding,
// picking and deleting them (startNewSetup, pickSetup and deleteSetup in logic/setups.ts).
// getAccount() returns the same object until the saved account changes, and updateAccount(fn) saves
// fn(account) and notifies, unless fn returns the very account it was given. Nothing written here
// goes past the recorder, because a setup's history is of the changes made inside it, which
// updateState and updateEverySetup write.
export const getAccount = store.get
export function updateAccount(fn: (a: NetworkAgentAccount) => NetworkAgentAccount): void {
  store.update(fn)
}
export const subscribe = store.subscribe
// Reset clears the key, so every setup goes, and the profiles the setups share go with them.
export const resetNetworkAgent = store.reset

export function useNetworkAgentAccount(): NetworkAgentAccount {
  return usePersistedStore(store)
}

// The view of each setup of an account (setupView), made the first time it is asked for and kept as
// long as the account object is: keyed by the account, then by the setup's id. So getState() returns
// the same object until the account changes, which useSyncExternalStore needs to avoid a render
// loop, and a change or a tick that has nothing to do is handed a view it can give back as it is.
const views = new WeakMap<NetworkAgentAccount, Map<string, NetworkAgentState>>()

function viewOf(a: NetworkAgentAccount, setup: NetworkAgentState): NetworkAgentState {
  let byId = views.get(a)
  if (byId === undefined) {
    byId = new Map()
    views.set(a, byId)
  }
  let view = byId.get(setup.id)
  if (view === undefined) {
    view = setupView(a, setup)
    byId.set(setup.id, view)
  }
  return view
}

// Runs fn on the view of one of the account's setups and writes what it gives back to that setup,
// past the recorder (recordVersions in logic/history.ts) first: once monitoring is live, the versions
// the change made are added to the history the setup holds, so no screen or tick has to record its
// own. What fn gives back goes to this setup whatever id it has (a state built from initialState()
// has setup-1's), so a change can't land in another setup. A view given back as it was changes
// nothing, and the account comes back as it went in.
function changeSetup(
  a: NetworkAgentAccount,
  setup: NetworkAgentState,
  fn: (s: NetworkAgentState) => NetworkAgentState,
): NetworkAgentAccount {
  const view = viewOf(a, setup)
  const next = fn(view)
  if (next === view) return a
  return withSetup(a, { ...recordVersions(view, next), id: setup.id })
}

// getState() is the picked setup as the rest of the app sees it, with the profiles the setups share
// (setupView). updateState(fn) saves fn(state) to the picked setup and notifies, unless fn returns
// the very state it was given, which does nothing. These kept the names they had when there was one
// setup, so the screens and the Demo controls work on the picked setup without knowing of the others.
export function getState(): NetworkAgentState {
  const a = store.get()
  return viewOf(a, pickedSetup(a))
}
export function updateState(fn: (s: NetworkAgentState) => NetworkAgentState): void {
  store.update((a) => changeSetup(a, pickedSetup(a), fn))
}

// updateState for every setup in turn, in the order they were added, saved in one write: the tick
// (NetworkAgentRuntime) moves every setup on, not only the picked one. Each setup's view is taken from
// the account as the setups before it left it. The setups share the profiles, and a setup's write
// puts back the ones its view holds, so a view taken before an earlier setup's write would undo a
// profile that setup saved. When no setup changes, nothing is written.
export function updateEverySetup(fn: (s: NetworkAgentState) => NetworkAgentState): void {
  store.update((a) => a.setups.reduce((next, setup) => changeSetup(next, setup, fn), a))
}

export function useNetworkAgent(): NetworkAgentState {
  return useSyncExternalStore(subscribe, getState)
}
