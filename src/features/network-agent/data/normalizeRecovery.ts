import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN } from '../logic/recovery'
import { isMachineRole } from '../logic/roles'
import type { RecoveryState } from '../types'
import { booleanOr, isName, isRecord, namesOr, tickCountOr } from './normalizeHelpers'

// The recovery part of the saved state: the machines that have failed, the replacement that is
// waiting to join, whether New Relic Support may read the saved setup, the last replacement that
// joined (the version it was restored from and the machine it replaced), the machines replaced so far,
// and the failed machines whose work a failover machine took over. The rules every normalizer follows
// are in normalize.ts.

// The replacement a saved value stands for, or null when it is none. A replacement is the failed
// machine it takes the place of, so a value that is not an object, or whose name is not a name, is
// none, and that holds for a damaged value as much as for null. The token is always the one of the
// replacement (REPLACEMENT_TOKEN) whatever the save holds, because the mocks have only that one. The
// ticks are a whole number from 0 up, or 0, and stop at the last one, which is one less than
// REPLACE_WAIT_TICKS: at that count the machine has joined, and there is no replacement.
function normalizeReplacing(saved: unknown): RecoveryState['replacing'] {
  if (!isRecord(saved) || !isName(saved.name)) return null
  return {
    name: saved.name,
    token: REPLACEMENT_TOKEN,
    ticks: Math.min(tickCountOr(saved.ticks, 0), REPLACE_WAIT_TICKS - 1),
  }
}

// The version of the saved setup that a replacement was restored from, or null when the save does not
// hold one. Versions start at 1, so it is a whole number from 1 up that can be counted on. Zero and
// -0 are not versions.
function versionOrNull(saved: unknown): number | null {
  return typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 1 ? saved : null
}

// The last replacement that joined, or null when the save does not hold one: the version of the saved
// setup it was restored from, and the machine it replaced. With either one damaged there is nothing
// that can be told about the replacement, so it is none, as it is for a value that is not an object,
// such as the bare version number that an earlier save held. Only the two fields are kept.
function normalizeRestored(saved: unknown): RecoveryState['restored'] {
  if (!isRecord(saved) || !isName(saved.machine)) return null
  const version = versionOrNull(saved.version)
  return version === null ? null : { version, machine: saved.machine }
}

// The machines replaced so far, oldest first. Each entry is checked on its own, so one that is not a
// name is left out and the others are kept, in their order. Unlike the failed machines, a name that is
// listed twice is kept twice: a machine that was replaced twice is two replacements, and the list is
// a record of them and not a set of names. What was saved is none replaced when it is not a list.
function normalizeReplaced(saved: unknown): string[] {
  return Array.isArray(saved) ? saved.filter(isName) : []
}

// The failed machines whose work a failover machine took over, oldest first. Each entry is checked on
// its own, so one that is damaged is left out and the others are kept, in their order: one that is
// not an object, whose failed machine or failover machine is not a name, whose role is not one with
// work to take over (a failover machine has none), or whose slot is not a whole number from 0 up. A
// failed machine is taken over once, so a name listed again is kept where it first is. Only the six
// fields are kept, and what was saved is none taken over when it is not a list. The role is checked
// when the normalizer runs (isMachineRole), not when its module loads, as normalizeFleet.ts does.
// The version the work was restored from is a whole number from 1 up and when it was saved is text
// that is not empty. One without the other can't be told, so with either one damaged, or both
// missing as in a save made before they were kept, the takeover loads with neither, and its banner
// cites the latest saved version (logic/failover.ts).
function normalizeTakeovers(saved: unknown): RecoveryState['takeovers'] {
  if (!Array.isArray(saved)) return []
  const seen = new Set<string>()
  const kept: Array<RecoveryState['takeovers'][number]> = []
  for (const entry of saved) {
    if (!isRecord(entry) || !isName(entry.failed) || !isName(entry.by)) continue
    const { failed, by, role } = entry
    // A slot is a whole number from 0 up, as a count of ticks is, so anything else reads as -1.
    const slot = tickCountOr(entry.slot, -1)
    if (!isMachineRole(role) || role === 'failover' || slot < 0 || seen.has(failed)) continue
    seen.add(failed)
    const version = versionOrNull(entry.version)
    const when = typeof entry.when === 'string' && entry.when !== '' ? entry.when : null
    const cited = version !== null && when !== null
    kept.push({ failed, by, role, slot, version: cited ? version : null, when: cited ? when : null })
  }
  return kept
}

// The six fields are repaired on their own, so a field that is damaged does not cost the good ones
// beside it, and what comes back is valid and loads again as it is. None of them depends on another:
// whether the machine a replacement is for is listed as failed, or is a joined machine at all, and
// whether a takeover's machines are, is for the logic to ask, which skips a name it does not know. A
// field that is not part of the state is not kept.
export function normalizeRecovery(saved: unknown, initial: RecoveryState): RecoveryState {
  if (!isRecord(saved)) return initial
  return {
    failed: namesOr(saved.failed, initial.failed),
    replacing: normalizeReplacing(saved.replacing),
    shareWithSupport: booleanOr(saved.shareWithSupport, initial.shareWithSupport),
    restored: normalizeRestored(saved.restored),
    replaced: normalizeReplaced(saved.replaced),
    takeovers: normalizeTakeovers(saved.takeovers),
  }
}
