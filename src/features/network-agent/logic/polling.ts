import type {
  MissedPings, NetworkAgentState, PingSeconds, PollKind, PollSetting, ProfileOverride, SnmpSeconds,
} from '../types'
import { isProfileId } from './profileEditor'

// How a setup polls, in step 5: the Ping and SNMP defaults, and the overrides of single profiles. A
// device is monitored the way its profile says, and a profile follows the defaults except for the
// overrides set on its row. Every function here is pure. A reducer takes the whole Network Agent state
// and gives back the next one. When nothing would change it gives back the very state it was handed,
// so the store can skip the save.

// The intervals to choose from, shortest first. Each list is built from a record keyed by its type, so
// an interval added to the type and left out of the record fails to compile. A list typed out by hand
// would still compile, and the pickers and the check on a saved interval would quietly miss it.
const PING_MEMBERS: Record<PingSeconds, true> = { 10: true, 30: true, 60: true, 120: true, 300: true }
const SNMP_MEMBERS: Record<SnmpSeconds, true> = { 30: true, 60: true, 120: true, 300: true }
const MISSED_PINGS_MEMBERS: Record<MissedPings, true> = {
  1: true, 2: true, 3: true, 4: true, 5: true, 6: true, 7: true, 8: true, 9: true, 10: true,
}

export const PING_CHOICES: readonly PingSeconds[] = Object.keys(PING_MEMBERS).map(Number) as PingSeconds[]
export const SNMP_CHOICES: readonly SnmpSeconds[] = Object.keys(SNMP_MEMBERS).map(Number) as SnmpSeconds[]
// How many missed pings in a row make a device offline, from 1 to 10.
export const MISSED_PINGS_CHOICES: readonly MissedPings[] =
  Object.keys(MISSED_PINGS_MEMBERS).map(Number) as MissedPings[]

// Whether a value is one of the intervals to choose from. They take `unknown` because the check on a
// saved state uses them.
export function isPingSeconds(v: unknown): v is PingSeconds {
  return PING_CHOICES.some((seconds) => seconds === v)
}

export function isSnmpSeconds(v: unknown): v is SnmpSeconds {
  return SNMP_CHOICES.some((seconds) => seconds === v)
}

export function isMissedPings(v: unknown): v is MissedPings {
  return MISSED_PINGS_CHOICES.some((count) => count === v)
}

// The offline count in the words the customer reads: "1 missed ping", "3 missed pings".
export function missedPingsWords(n: MissedPings): string {
  return `${n} missed ${n === 1 ? 'ping' : 'pings'}`
}

// An interval in the words the customer reads: seconds below a minute, whole minutes, and minutes with
// the seconds left over, "30 s", "2 min" and "1 min 10 s". The lists of the defaults and of the Profiles
// table, and the cells of its rows, all word an interval with this, and so does the offline hint, whose
// time (the count times the interval) is not always a whole number of minutes.
export function intervalWords(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}

// What the defaults say beside Ping, which can't be turned off, because a device is online or offline by
// its ping (spec §9). Its interval still changes, and SNMP can still be off, by default or for a
// profile, which makes devices ping only.
export const PING_ALWAYS_ON = 'Ping is always on, since it decides whether a device is online or offline.'

// The override set for a profile, or undefined when it follows the defaults. Only the id of a profile
// can have one, which also keeps a name every object has, like "constructor", from being found on the
// object that holds them.
export function overrideOf(s: NetworkAgentState, profileId: string): ProfileOverride | undefined {
  return isProfileId(profileId) ? s.polling.overrides[profileId] : undefined
}

// How a profile is monitored: the seconds between its pings, and between its SNMP polls, which is
// null when SNMP is off for it. Ping is always on.
export interface ProfilePolling {
  ping: number
  snmp: number | null
}

// How a profile polls: the defaults, except for the kinds its override sets. Its Ping interval is its
// override's or the default's, and SNMP off makes its devices ping only. An id that is no profile's
// follows the defaults.
export function profilePolling(s: NetworkAgentState, profileId: string): ProfilePolling {
  const { defaults } = s.polling
  const override = overrideOf(s, profileId)
  const set = override?.snmp
  const snmp = set === undefined ? (defaults.snmp.on ? defaults.snmp.seconds : null) : set === 'off' ? null : set
  return { ping: override?.ping ?? defaults.ping.seconds, snmp }
}

// A default, set to `setting`: on or off, and every so many seconds. The seconds have to be one of the
// choices of the kind, or the change is passed over, as is a setting the default already has. Ping is
// always on (PING_ALWAYS_ON), so asking for it off changes its interval and leaves it on. SNMP can be
// off, which makes every profile without an override of its own ping only.
export function setDefault(s: NetworkAgentState, kind: PollKind, setting: PollSetting): NetworkAgentState {
  const { seconds } = setting
  const on = kind === 'ping' || setting.on
  const valid = kind === 'ping' ? isPingSeconds(seconds) : isSnmpSeconds(seconds)
  if (!valid) return s
  const now = s.polling.defaults[kind]
  if (now.on === on && now.seconds === seconds) return s
  const defaults = { ...s.polling.defaults, [kind]: { on, seconds } }
  return { ...s, polling: { ...s.polling, defaults } }
}

// The override with one kind taken out and, unless `value` is `default`, set again: to `off` (SNMP only,
// since Ping is always on) or to the seconds, which have to be one of the choices of the kind. It is null
// for a value that is not.
function overrideWith(
  override: ProfileOverride,
  kind: PollKind,
  value: 'default' | 'off' | number,
): ProfileOverride | null {
  const next: ProfileOverride = { ...override }
  delete next[kind]
  if (value === 'default') return next
  if (kind === 'ping') return isPingSeconds(value) ? { ...next, ping: value } : null
  return value === 'off' || isSnmpSeconds(value) ? { ...next, snmp: value } : null
}

// The state with the override of a profile set to `override`, which is taken out when it sets nothing.
function withOverride(s: NetworkAgentState, profileId: string, override: ProfileOverride): NetworkAgentState {
  const overrides = { ...s.polling.overrides }
  if (override.ping === undefined && override.snmp === undefined) delete overrides[profileId]
  else overrides[profileId] = override
  return { ...s, polling: { ...s.polling, overrides } }
}

// What one profile does about Ping or SNMP, set in the Profiles table: `default` to follow the default
// again, which takes the override out, `off` to turn SNMP off for the profile, or the seconds between its
// pings or polls. An override that equals the default is kept, so the profile stays put when the default
// moves. The change is passed over when it could not be kept: an id that is not a profile's, seconds that
// are not one of the choices of the kind, or `off` for Ping, which is always on.
export function setOverride(
  s: NetworkAgentState,
  profileId: string,
  kind: PollKind,
  value: 'default' | 'off' | number,
): NetworkAgentState {
  if (!isProfileId(profileId)) return s
  const current = overrideOf(s, profileId) ?? {}
  const next = overrideWith(current, kind, value)
  if (next === null) return s
  if (next.ping === current.ping && next.snmp === current.snmp) return s
  return withOverride(s, profileId, next)
}

// How many pings in a row a device has to miss to be offline, set in step 5. The count has to be one of
// the choices (1 to 10); anything else is passed over, as is the count the setup already has.
export function setOfflineAfter(s: NetworkAgentState, n: number): NetworkAgentState {
  if (!isMissedPings(n) || n === s.polling.offlineAfter) return s
  return { ...s, polling: { ...s.polling, offlineAfter: n } }
}

// The line under the offline count: the time the count adds up to at the Ping default, and that one
// answered ping brings a device back. A profile with its own Ping interval is offline sooner or later
// than this, so it is the default's interval that the line is worked out from.
export function offlineAfterHint(s: NetworkAgentState): string {
  const { offlineAfter } = s.polling
  const { seconds } = s.polling.defaults.ping
  return (
    `About ${intervalWords(offlineAfter * seconds)} with Ping every ${intervalWords(seconds)}. ` +
    'One answered ping brings it back online.'
  )
}
