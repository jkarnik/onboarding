import { defaultSetupName, hasText, setupId, setupIdNumber } from '../logic/setupNames'
import type { NetworkAgentAccount } from '../types'
import { initialState } from './initialState'
import { normalizeNetworkAgent } from './normalize'
import { isRecord, nextSeqOr } from './normalizeHelpers'
import { normalizeCustomizedProfiles } from './normalizeProfiles'

// Repairs the saved account when it loads: the customer's setups, which one is picked, the counter
// for the next setup's id, and the profiles the setups share. The rules every normalizer follows are
// in normalize.ts. Each saved setup is repaired on its own by normalizeNetworkAgent, and what only
// the whole account can see is repaired here: that the setups have ids and names of their own, that
// the picked setup is one of them, and that the counter is past every id. An account that is already
// valid comes back as it is, because the next load runs what was saved through here again.

// Two names are the same when they differ only in the case of their letters and in the spaces round
// them. The name itself is kept as it was typed; only this comparison ignores those.
function nameKey(name: string): string {
  return name.trim().toLowerCase()
}

// The N of each setup's id, in the setups' order. A setup keeps the N of its saved id when that id
// reads as `setup-N` and no setup before it has the same N. Any other setup gets a fresh N, counted
// up from past every N that reads, so a fresh id is never one that another setup really has. This
// looks at the saved id, not at the id normalizeNetworkAgent comes out with, because that turns an
// id that does not read into `setup-1`, and a setup that never had that id must not count as having
// it.
function idNumbers(records: Record<string, unknown>[]): number[] {
  const saved = records.map((record) => setupIdNumber(record.id))
  let fresh = saved.reduce<number>((past, n) => (n === null ? past : Math.max(past, n + 1)), 1)
  const used = new Set<number>()
  return saved.map((n) => {
    const kept = n !== null && !used.has(n) ? n : fresh++
    used.add(kept)
    return kept
  })
}

// The name a setup keeps. The saved name stays, as it was typed, when it has text in it and no setup
// before it has the same name. Otherwise the setup is named for its own number (defaultSetupName),
// with its id after that for as long as another setup has the name, so no two setups end up with the
// same one. Whether a name is blank is decided from the saved text, because normalizeNetworkAgent
// has already put the first setup's name in place of a blank one, and that is not this setup's.
function keptName(saved: unknown, n: number, taken: ReadonlySet<string>): string {
  if (hasText(saved) && !taken.has(nameKey(saved))) return saved
  let name = defaultSetupName(n)
  while (taken.has(nameKey(name))) name = `${name} (${setupId(n)})`
  return name
}

// The normalizer the store runs on a saved object. `initial` is initialAccount().
//
// A save with no list of setups is from round 1, when what was saved was the one setup alone. It is
// repaired as that setup, and the profiles the customer had changed in it move to the account, where
// every setup can use them. A save whose list has no record in it has nothing to repair, so it comes
// out at `initial`. Otherwise each entry that is a record is repaired and one that is not is left
// out, one at a time, and the setups keep their order. Every setup is stored with an empty
// `profiles.customized`, because the account keeps the one copy of those in `localProfiles`. The
// picked setup is the one `pickedId` names, or else the first. A top-level key that is not part of
// the account is not kept.
export function normalizeAccount(
  saved: Record<string, unknown>,
  initial: NetworkAgentAccount,
): NetworkAgentAccount {
  const list: unknown[] | null = Array.isArray(saved.setups) ? saved.setups : null
  const records = list === null ? [saved] : list.filter(isRecord)
  if (records.length === 0) return initial
  const states = records.map((record) => normalizeNetworkAgent(record, initialState()))
  const numbers = idNumbers(records)
  const taken = new Set<string>()
  const setups = states.map((state, i) => {
    const name = keptName(records[i].name, numbers[i], taken)
    taken.add(nameKey(name))
    const profiles = { ...state.profiles, customized: {} }
    return { ...state, id: setupId(numbers[i]), name, profiles }
  })
  // The counter is taken from the ids as repaired, not as saved. An id such as `setup-007` is not an
  // id, though seqPastIds would count it as 7, and by now it has been replaced.
  const ids = setups.map(({ id }) => id)
  const { pickedId } = saved
  return {
    setups,
    pickedId: typeof pickedId === 'string' && ids.includes(pickedId) ? pickedId : ids[0],
    nextSetupSeq: nextSeqOr(saved.nextSetupSeq, initial.nextSetupSeq, ids, 'setup'),
    localProfiles: normalizeCustomizedProfiles(
      list === null ? states[0].profiles.customized : saved.localProfiles,
      initial.localProfiles,
    ),
  }
}
