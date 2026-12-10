import { isMissedPings, isPingSeconds, isSnmpSeconds } from '../logic/polling'
import { isProfileId } from '../logic/profileEditor'
import type { PollingState, PollSetting, ProfileOverride } from '../types'
import { booleanOr, isRecord } from './normalizeHelpers'

// The polling part of the saved state: the Ping and SNMP defaults, and the overrides of single
// profiles, each under the id of its profile. The rules every normalizer follows are in normalize.ts.
// Round 1 had neither. It kept an interval for a profile in `profiles.polling`, which every device of
// the profile polled at, and that loads here as an SNMP override of the same profile.

// One default, repaired a field at a time: `on` is kept when it is a boolean and `seconds` when it is
// one of the choices of the kind, and a field that is not takes its initial value.
function normalizeSetting(
  saved: unknown,
  initial: PollSetting,
  isChoice: (v: unknown) => v is number,
): PollSetting {
  if (!isRecord(saved)) return initial
  return {
    on: booleanOr(saved.on, initial.on),
    seconds: isChoice(saved.seconds) ? saved.seconds : initial.seconds,
  }
}

// The two defaults, each repaired on its own. Ping is always on, so a save with it off loads with it on,
// at the interval it had, as revision 2's saves could have it off.
function normalizeDefaults(saved: unknown, initial: PollingState['defaults']): PollingState['defaults'] {
  const record = isRecord(saved) ? saved : {}
  const ping = normalizeSetting(record.ping, initial.ping, isPingSeconds)
  const snmp = normalizeSetting(record.snmp, initial.snmp, isSnmpSeconds)
  return { ping: { ...ping, on: true }, snmp }
}

// The override a saved value stands for, built again from its known fields, or null when nothing is
// left of it. Ping is kept when it is one of its choices, and SNMP when it is `off` or one of its
// choices, and a kind is left out otherwise, so the other kind of the same profile is kept. A Ping `off`
// from a revision 2 save goes, as Ping is always on. Fields that are not a kind are not kept.
function normalizeOverride(saved: unknown): ProfileOverride | null {
  if (!isRecord(saved)) return null
  const override: ProfileOverride = {}
  if (isPingSeconds(saved.ping)) override.ping = saved.ping
  if (saved.snmp === 'off' || isSnmpSeconds(saved.snmp)) override.snmp = saved.snmp
  return override.ping === undefined && override.snmp === undefined ? null : override
}

// What round 1 polled a profile at when it kept no interval for it. Round 1 never kept this one, since
// setting it took the interval out, and its own load dropped one that was saved.
const ROUND_ONE_DEFAULT = 60

// The intervals round 1 saved in the profiles part, as SNMP overrides: an interval is kept when it is
// under the id of a profile and one of the SNMP choices. A round-1 60 seconds is the default, as round 1
// loaded it, and not an override that would keep the profile at 60 seconds when the default moves.
// `profiles` is that part of the same save.
function roundOneOverrides(profiles: unknown): Record<string, ProfileOverride> {
  const overrides: Record<string, ProfileOverride> = {}
  const intervals = isRecord(profiles) ? profiles.polling : undefined
  if (!isRecord(intervals)) return overrides
  for (const [id, seconds] of Object.entries(intervals)) {
    if (isProfileId(id) && isSnmpSeconds(seconds) && seconds !== ROUND_ONE_DEFAULT) {
      overrides[id] = { snmp: seconds }
    }
  }
  return overrides
}

// The polling a save stands for. The defaults, the overrides and the offline count are repaired on their
// own, and each override on its own, so one that is damaged is left out and the others are kept. An
// override is kept only under the id of a profile, which also keeps a name every object has, like
// "constructor", out. The offline count is kept when it is one of the choices, which a save from before
// it was kept has not. The round-1 intervals come first and an override saved in this version wins over
// them, a kind at a time. `initial` is where a default or the count that is missing or not valid comes from.
export function normalizePolling(saved: unknown, initial: PollingState, profiles: unknown): PollingState {
  const record = isRecord(saved) ? saved : {}
  const overrides = roundOneOverrides(profiles)
  for (const [id, value] of Object.entries(isRecord(record.overrides) ? record.overrides : {})) {
    const override = isProfileId(id) ? normalizeOverride(value) : null
    if (override !== null) overrides[id] = { ...overrides[id], ...override }
  }
  return {
    defaults: normalizeDefaults(record.defaults, initial.defaults),
    overrides,
    offlineAfter: isMissedPings(record.offlineAfter) ? record.offlineAfter : initial.offlineAfter,
  }
}
