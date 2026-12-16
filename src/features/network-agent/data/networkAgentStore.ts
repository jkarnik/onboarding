import { useSyncExternalStore } from 'react'
import { createPersistedStore, usePersistedStore } from '../../../lib/persistedStore'
import { recordVersions } from '../logic/history'
import { settleSecretAccess } from '../logic/secretAccess'
import { pickedSetup, setupView, withSetup } from '../logic/setups'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { initialAccount, initialState } from './initialState'
import { normalizeAccount } from './normalizeAccount'

// The key the account is saved under. It is v2 since the build that took step 2's "Exclude IP ranges"
// and each cluster's exclusion list out: a save from before (v1) loads with those exclusions dropped,
// so devices the customer had excluded would be monitored and the numbers would drift. That save is
// not read, and the app starts fresh. Nothing is migrated.
export const NETWORK_AGENT_KEY = 'onboarding.networkAgent.v2'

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
// updateState, updateSetup and updateEverySetup write.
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

// The view of each stored setup (setupView), made the first time it is asked for and kept until
// the setup or the account's local profiles change. It is keyed by the stored setup object, which
// a write replaces only when it changes that setup, and it is good while its `profiles.customized`
// is still the account's `localProfiles`. So getState() returns the same object until the picked
// setup or the local profiles change: useSyncExternalStore needs that to avoid a render loop, and
// it keeps the picked setup's pages from rendering again for a change or a tick in another setup.
// A change or a tick that has nothing to do is handed a view it can give back as it is.
const views = new WeakMap<NetworkAgentState, NetworkAgentState>()

function viewOf(a: NetworkAgentAccount, setup: NetworkAgentState): NetworkAgentState {
  const kept = views.get(setup)
  if (kept !== undefined && kept.profiles.customized === a.localProfiles) return kept
  const view = setupView(a, setup)
  views.set(setup, view)
  return view
}

// Runs fn on the view of the account's setup with this id and writes what it gives back to that
// setup, past two steps first. The machines that must run their command again are settled
// (settleSecretAccess in logic/secretAccess.ts) here and not in the reducers, because a great many
// of them change the settings the commands carry: the credentials, a cluster's own list, the
// manager. Then the recorder (recordVersions in logic/history.ts): once monitoring is live, the
// versions the change made are added to the history the setup holds, so no screen or tick has to
// record its own. fn must build on the view it is given. What it gives back is saved to this setup
// whatever id it has, so a change can't land in another setup, but nothing else is put right: a
// state made fresh from initialState() has setup-1's name, which this setup would take, and no
// local profiles, which would empty the ones the setups share. A view given back as it was changes
// nothing, and neither does an id that no setup has, and the account comes back as it went in.
function changeSetup(
  a: NetworkAgentAccount,
  id: string,
  fn: (s: NetworkAgentState) => NetworkAgentState,
): NetworkAgentAccount {
  const setup = a.setups.find((s) => s.id === id)
  if (setup === undefined) return a
  const view = viewOf(a, setup)
  const next = fn(view)
  if (next === view) return a
  return withSetup(a, { ...recordVersions(view, settleSecretAccess(view, next)), id })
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
  store.update((a) => changeSetup(a, pickedSetup(a).id, fn))
}

// updateState for the setup with this id, whether or not it is the picked one: fn is given that
// setup's view, and what it gives back is saved to that setup alone. An id that no setup has
// changes nothing.
export function updateSetup(id: string, fn: (s: NetworkAgentState) => NetworkAgentState): void {
  store.update((a) => changeSetup(a, id, fn))
}

// updateSetup for every setup in turn, in the order they were added, saved in one write: the tick
// (NetworkAgentRuntime) moves every setup on, not only the picked one. Each setup's view is taken
// from the account as the setups before it left it: the one the store keeps for it, unless they
// changed the profiles the setups share. A setup's write puts back the profiles its view holds, so
// a view taken before an earlier setup's write would undo a profile that setup saved. When no
// setup changes, nothing is written.
export function updateEverySetup(fn: (s: NetworkAgentState) => NetworkAgentState): void {
  store.update((a) => a.setups.reduce((next, { id }) => changeSetup(next, id, fn), a))
}

export function useNetworkAgent(): NetworkAgentState {
  return useSyncExternalStore(subscribe, getState)
}
