import type { HistoryState, SavedVersion } from '../types'
import { booleanOr, isName, isRecord } from './normalizeHelpers'

// The history part of the saved state: the log of the versions of the saved setup, oldest first. The
// rules every normalizer follows are in normalize.ts.

// The version a saved entry stands for, built again from its known fields, or null when the entry is
// not whole: it is not an object, or its step, its key or its text is not text with something in it.
// Without all three there is no telling what the version was, or what it was about. Whether it was
// saved today is true or false, and false for anything else, because the version was saved all the
// same. Fields that are not part of a version are not kept.
function normalizeVersion(saved: unknown): SavedVersion | null {
  if (!isRecord(saved) || !isName(saved.step) || !isName(saved.key) || !isName(saved.what)) {
    return null
  }
  return { step: saved.step, key: saved.key, what: saved.what, today: booleanOr(saved.today, false) }
}

// The versions that are whole, each repaired on its own, so one that is damaged is left out and the
// others are kept. The log only grows, so the order is the order the versions were saved in, and a
// version that is the same as an earlier one is a version of its own, because the same change can be
// saved twice: none is left out for being a repeat. When what was saved is not a list there is nothing
// to repair it from, so the versions are a copy of `initial`'s, and what loads never shares a list or
// a version with `initial`.
function normalizeVersions(saved: unknown, initial: SavedVersion[]): SavedVersion[] {
  if (!Array.isArray(saved)) return initial.map((version) => ({ ...version }))
  const versions: SavedVersion[] = []
  for (const item of saved) {
    const version = normalizeVersion(item)
    if (version !== null) versions.push(version)
  }
  return versions
}

// The history is its list of versions, which is repaired on its own. A save that is not an object has
// none to repair, so it comes out at the default, as does one with no list. A field that is not part
// of the history is not kept.
export function normalizeHistory(saved: unknown, initial: HistoryState): HistoryState {
  const versions = isRecord(saved) ? saved.versions : undefined
  return { versions: normalizeVersions(versions, initial.versions) }
}
