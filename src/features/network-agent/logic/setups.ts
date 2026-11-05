import { initialAccount, initialState } from '../data/initialState'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { startSetup } from './setup'
import { hasText, nameKey, setupId, unusedSetupName } from './setupNames'

// The customer's setups: starting, picking, renaming and deleting them, and the view of one setup
// that the rest of the app works on. The app was written for one setup, so it is given the picked
// setup as a NetworkAgentState, with the profiles the setups share in its `profiles.customized`
// (setupView), and what it changes there is written back to the account the same way (withSetup).
// A stored setup keeps `profiles.customized` empty, because the account keeps the one copy of those
// in `localProfiles`. Every function here is pure. The ones that change the account take one and
// return one, and it is the very account that went in when nothing changes, so the store can skip a
// write.

// The setup the account has picked. The account always picks one of its setups, so the first is
// only there for an account that somehow does not.
export function pickedSetup(a: NetworkAgentAccount): NetworkAgentState {
  return a.setups.find(({ id }) => id === a.pickedId) ?? a.setups[0]
}

// A stored setup as the rest of the app sees it: the account's local profiles stand in for its
// empty `profiles.customized`. The polling intervals are the setup's own and stay as they are.
export function setupView(a: NetworkAgentAccount, setup: NetworkAgentState): NetworkAgentState {
  return { ...setup, profiles: { ...setup.profiles, customized: a.localProfiles } }
}

// Writes a view back, undoing setupView: the setup with the view's id is replaced by the view,
// stored with an empty `profiles.customized` again, and the profiles the view holds become the
// account's, so the other setups can use them. The other setups keep their objects. A view whose
// id no setup has has nothing to replace, and the account comes back as it was.
export function withSetup(a: NetworkAgentAccount, next: NetworkAgentState): NetworkAgentAccount {
  if (!a.setups.some(({ id }) => id === next.id)) return a
  const stored: NetworkAgentState = { ...next, profiles: { ...next.profiles, customized: {} } }
  return {
    ...a,
    setups: a.setups.map((s) => (s.id === next.id ? stored : s)),
    localProfiles: next.profiles.customized,
  }
}

// "Add setup", and the button that starts the first. A setup that is still empty is started and
// picked, rather than passed over: it is the one the account begins with, and a second is only
// added once it has been started. Otherwise a new setup goes at the end, at step 1, and is picked.
// Its id comes from the counter, which moves on, so no setup added later has the same. Its name is
// the default for its number, but the customer may have renamed a setup to that, so unusedSetupName
// puts the new setup's id after it in that case: two setups never share a name.
export function startNewSetup(a: NetworkAgentAccount): NetworkAgentAccount {
  const empty = a.setups.find(({ status }) => status === 'empty')
  if (empty !== undefined) {
    const started = startSetup(empty)
    return { ...a, setups: a.setups.map((s) => (s === empty ? started : s)), pickedId: started.id }
  }
  const seq = a.nextSetupSeq
  const taken = new Set(a.setups.map(({ name }) => nameKey(name)))
  const name = unusedSetupName(seq, taken)
  const added = startSetup({ ...initialState(), id: setupId(seq), name })
  return { ...a, setups: [...a.setups, added], pickedId: added.id, nextSetupSeq: seq + 1 }
}

// Picks the setup with this id. An id that no setup has, and the setup that is picked already,
// change nothing.
export function pickSetup(a: NetworkAgentAccount, id: string): NetworkAgentAccount {
  if (id === a.pickedId || !a.setups.some((s) => s.id === id)) return a
  return { ...a, pickedId: id }
}

// Deletes the setup with this id, and picks the first one left if it was the picked one. The
// counter stays where it is, so the id is never used again, and so do the profiles, because the
// other setups may use them. Deleting the only setup starts the account afresh with the empty
// setup it began with, as Delete did before there could be several. An id that no setup has
// changes nothing.
export function deleteSetup(a: NetworkAgentAccount, id: string): NetworkAgentAccount {
  if (!a.setups.some((s) => s.id === id)) return a
  const setups = a.setups.filter((s) => s.id !== id)
  if (setups.length === 0) return initialAccount()
  return { ...a, setups, pickedId: a.pickedId === id ? setups[0].id : a.pickedId }
}

// Gives the setup this name, saved as it was typed, spaces and all. The same name changes nothing.
// Whether the name is allowed is for setupNameProblem to say, so a caller asks that first.
export function renameSetup(s: NetworkAgentState, name: string): NetworkAgentState {
  return name === s.name ? s : { ...s, name }
}

// What is wrong with a name typed for the setup with this id, as the sentence to show, or null when
// it can be saved. It has to have text in it, and no other setup may have the name. The setup's own
// name is fine, so saving it again is not refused. Names are the same when nameKey says so, which
// is how loading the account tells them apart too.
export function setupNameProblem(a: NetworkAgentAccount, id: string, name: string): string | null {
  if (!hasText(name)) return 'Give the setup a name.'
  const key = nameKey(name)
  const taken = a.setups.some((s) => s.id !== id && nameKey(s.name) === key)
  return taken ? `Another setup is already called ${name.trim()}.` : null
}
