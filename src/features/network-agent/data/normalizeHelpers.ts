import { isDeviceId } from '../logic/devices'
import { seqPastIds } from '../logic/ids'

// The small checks the slice normalizers share. Each takes `unknown`, because a saved value can be
// anything, and none of them throws.

// An array and null are objects to typeof, so neither counts as a record here.
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

// Infinity and NaN are numbers too, but they are saved as null, so they are not valid state.
export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function isOneOf<T extends string>(allowed: readonly T[], v: unknown): v is T {
  return allowed.some((a) => a === v)
}

export function stringOr(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback
}

export function booleanOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

// A whole number from 0 up, and one that can be counted on, or `fallback` for anything else. A saved
// -0 passes those checks, since JSON.parse keeps its sign and -0 is not below 0, but it would print
// as "-0". So it comes back as 0: adding 0 changes -0 and no other number.
export function tickCountOr(saved: unknown, fallback: number): number {
  return typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 0 ? saved + 0 : fallback
}

// The counter that goes with a list of ids shaped `<prefix>-<n>`, like "cred-3": the saved one when
// it is a whole number from 1 up that can be counted on, or `initial` for anything else, and either
// way past the number in every such id in the list. Without that last part, the next item added
// could be given an id that is already in use. That part is never below 1, so neither is the
// counter.
export function nextSeqOr(
  saved: unknown,
  initial: number,
  ids: readonly string[],
  prefix: string,
): number {
  const seq = typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 1 ? saved : initial
  return Math.max(seq, seqPastIds(ids, prefix))
}

// What a machine's name has to be: text that is not empty. Only that is checked, not whether a joined
// machine has the name. Machines join and the plan changes under a save, so the logic skips a name
// it does not know when its turn comes, and a save keeps the names it was given.
export function isName(v: unknown): v is string {
  return typeof v === 'string' && v !== ''
}

// The names a saved list stands for. Each entry is checked on its own, so one that is damaged is left
// out and the others are kept, in their order: anything that is not a name. A name that is listed
// twice is kept once, where it first is. `initial` is returned when what was saved is not a list, so
// there is nothing to repair it from.
export function namesOr(saved: unknown, initial: string[]): string[] {
  if (!Array.isArray(saved)) return initial
  return [...new Set(saved.filter(isName))]
}

// The device ids a saved list stands for: the ids shaped `dev-<n>`, each once, in the order they were
// saved. Each entry is checked on its own, so one that is damaged is left out and the others are
// kept. Whether the device is found is not looked at, so an id for a device that is not found yet, or
// not found any more, is kept for when it is. `initial` is returned when what was saved is not a
// list.
export function deviceIdsOr(saved: unknown, initial: string[]): string[] {
  if (!Array.isArray(saved)) return initial
  const ids = new Set<string>()
  for (const item of saved) if (typeof item === 'string' && isDeviceId(item)) ids.add(item)
  return [...ids]
}
