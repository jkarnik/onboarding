import { isDeviceId } from '../logic/devices'

// The device ids a saved list stands for: the ids shaped `dev-<n>`, each once, in the order they were
// saved. Each entry is checked on its own, so one that is damaged is left out and the others are
// kept. Whether the device is found is not looked at, so an id for a device that is not found yet, or
// not found any more, is kept for when it is. `initial` is returned when what was saved is not a
// list.
//
// This is not in normalizeHelpers.ts, which the logic imports for its checks: logic/devices leads
// back to normalizeHelpers through logic/polling and logic/profileEditor, so an import of it there
// would make a cycle.
export function deviceIdsOr(saved: unknown, initial: string[]): string[] {
  if (!Array.isArray(saved)) return initial
  const ids = new Set<string>()
  for (const item of saved) if (typeof item === 'string' && isDeviceId(item)) ids.add(item)
  return [...ids]
}
