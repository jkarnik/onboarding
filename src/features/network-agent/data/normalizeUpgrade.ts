import { UPGRADE_TICKS } from '../logic/upgrade'
import type { UpgradeState } from '../types'
import { booleanOr, isRecord, tickCountOr } from './normalizeHelpers'

// The upgrade part of the saved state: whether the new version has been offered, and how far the
// rolling upgrade of the machines has come. The rules every normalizer follows are in normalize.ts.

// What a machine's name has to be: text that is not empty. Only that is checked, not whether a joined
// machine has the name. Machines join and the plan changes under a save, so the logic skips a name
// it does not know when its turn comes, and a save keeps the names it was given.
function isName(v: unknown): v is string {
  return typeof v === 'string' && v !== ''
}

// The names a saved list stands for. Each entry is checked on its own, so one that is damaged is left
// out and the others are kept, in their order: anything that is not a name. A name that is listed
// twice is kept once, where it first is. `initial` is returned when what was saved is not a list, so
// there is nothing to repair it from.
function namesOr(saved: unknown, initial: string[]): string[] {
  if (!Array.isArray(saved)) return initial
  return [...new Set(saved.filter(isName))]
}

// The five fields are repaired on their own, and then made to agree with one another, so what comes
// back is valid and loads again as it is.
//
// Nothing is under way before the offer, so a state that is not offered has nobody waiting or being
// upgraded, and no ticks, whatever the save holds beside it. That is decided after `offered` is
// repaired, so it holds when the offer was damaged as much as when it said false. `done` is a record
// of what is on the new version, and it is kept either way. Nothing is under way before monitoring
// has started either, but that depends on the go-live slice, which this one can't see, so
// normalizeNetworkAgent (normalize.ts) decides it.
//
// A name is in one place only, and the places rank in this order: done, then the machine being
// upgraded, then the queue. A machine that is done is not upgraded or queued again, and the one
// being upgraded is not also waiting. A `current` that is not a name, or is done, is nobody. With
// nobody upgrading there are no ticks, and with somebody the ticks stop at the last one, which is one
// less than UPGRADE_TICKS: at that count the machine is done, and it has left `current`.
export function normalizeUpgrade(saved: unknown, initial: UpgradeState): UpgradeState {
  if (!isRecord(saved)) return initial
  const offered = booleanOr(saved.offered, initial.offered)
  const done = namesOr(saved.done, initial.done)
  if (!offered) return { offered, queue: [], current: null, ticks: 0, done }

  const { current: savedCurrent } = saved
  const current = isName(savedCurrent) && !done.includes(savedCurrent) ? savedCurrent : null
  const queue = namesOr(saved.queue, initial.queue).filter(
    (name) => name !== current && !done.includes(name),
  )
  const ticks =
    current === null ? 0 : Math.min(tickCountOr(saved.ticks, initial.ticks), UPGRADE_TICKS - 1)
  return { offered, queue, current, ticks, done }
}
