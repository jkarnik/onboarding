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

// An interval in the words the customer reads: seconds below a minute and minutes from there, "30 s"
// and "2 min". The lists of the defaults and of the Profiles table, and the cells of its rows, all
// word an interval with this.
export function intervalWords(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${seconds / 60} min`
}

// The one thing the customer can run into when they change how a profile polls. It is also what the
// defaults say beside the box of the last kind that is on, so the sentence is written once.
export const BOTH_OFF = 'Keep Ping or SNMP on.'

// The override set for a profile, or undefined when it follows the defaults. Only the id of a profile
// can have one, which also keeps a name every object has, like "constructor", from being found on the
// object that holds them.
export function overrideOf(s: NetworkAgentState, profileId: string): ProfileOverride | undefined {
  return isProfileId(profileId) ? s.polling.overrides[profileId] : undefined
}

// How a profile is monitored: the seconds between its pings and between its SNMP polls, each null when
// that kind is off for it.
export interface ProfilePolling {
  ping: number | null
  snmp: number | null
}

// How a profile polls: the defaults, except for the kinds its override sets. SNMP off makes its devices
// ping only. A change of a default can leave a profile with both off, which the setters would not have
// allowed. The profile is not left unmonitored by its settings: it is pinged at the interval of the
// default Ping, which the default keeps while it is off. An id that is no profile's follows the
// defaults.
export function profilePolling(s: NetworkAgentState, profileId: string): ProfilePolling {
  const { defaults } = s.polling
  const override = overrideOf(s, profileId)
  const secondsOf = (kind: PollKind): number | null => {
    const set = override?.[kind]
    if (set === undefined) return defaults[kind].on ? defaults[kind].seconds : null
    return set === 'off' ? null : set
  }
  const ping = secondsOf('ping')
  const snmp = secondsOf('snmp')
  return ping === null && snmp === null ? { ping: defaults.ping.seconds, snmp: null } : { ping, snmp }
}

// A default, set to `setting`: on or off, and every so many seconds. The seconds have to be one of the
// choices of the kind. The last one that is on cannot be turned off, because at least one of the two
// stays on (to stop monitoring devices, the customer excludes them in step 4), so that change is passed
// over, as is a setting the default already has.
export function setDefault(s: NetworkAgentState, kind: PollKind, setting: PollSetting): NetworkAgentState {
  const { on, seconds } = setting
  const valid = kind === 'ping' ? isPingSeconds(seconds) : isSnmpSeconds(seconds)
  const other: PollKind = kind === 'ping' ? 'snmp' : 'ping'
  if (!valid || (!on && !s.polling.defaults[other].on)) return s
  const now = s.polling.defaults[kind]
  if (now.on === on && now.seconds === seconds) return s
  const defaults = { ...s.polling.defaults, [kind]: { on, seconds } }
  return { ...s, polling: { ...s.polling, defaults } }
}

// The override with one kind taken out and, unless `value` is `default`, set again: to `off`, or to the
// seconds, which have to be one of the choices of the kind. It is null for a value that is not.
function overrideWith(
  override: ProfileOverride,
  kind: PollKind,
  value: 'default' | 'off' | number,
): ProfileOverride | null {
  const next: ProfileOverride = { ...override }
  delete next[kind]
  if (value === 'default') return next
  if (kind === 'ping') return value === 'off' || isPingSeconds(value) ? { ...next, ping: value } : null
  return value === 'off' || isSnmpSeconds(value) ? { ...next, snmp: value } : null
}

// Whether a profile with this override has neither Ping nor SNMP on, a kind it does not set following
// the default.
function bothOff(s: NetworkAgentState, override: ProfileOverride): boolean {
  const isOn = (kind: PollKind) =>
    override[kind] === undefined ? s.polling.defaults[kind].on : override[kind] !== 'off'
  return !isOn('ping') && !isOn('snmp')
}

// The state with the override of a profile set to `override`, which is taken out when it sets nothing.
function withOverride(s: NetworkAgentState, profileId: string, override: ProfileOverride): NetworkAgentState {
  const overrides = { ...s.polling.overrides }
  if (override.ping === undefined && override.snmp === undefined) delete overrides[profileId]
  else overrides[profileId] = override
  return { ...s, polling: { ...s.polling, overrides } }
}

// What one profile does about Ping or SNMP, set in the Profiles table: `default` to follow the default
// again, which takes the override out, `off` to turn that kind off for the profile, or the seconds
// between its pings or polls. An override that equals the default is kept, so the profile stays put
// when the default moves. The change is passed over when it could not be kept: an id that is not a
// profile's, seconds that are not one of the choices of the kind, or an override that would leave the
// profile with both off.
export function setOverride(
  s: NetworkAgentState,
  profileId: string,
  kind: PollKind,
  value: 'default' | 'off' | number,
): NetworkAgentState {
  if (!isProfileId(profileId)) return s
  const current = overrideOf(s, profileId) ?? {}
  const next = overrideWith(current, kind, value)
  if (next === null || bothOff(s, next)) return s
  if (next.ping === current.ping && next.snmp === current.snmp) return s
  return withOverride(s, profileId, next)
}

// Why setOverride would pass over a change to a profile, in the words the customer reads, or null when
// it would not for this reason: the profile would be left with both off.
export function pollingProblem(
  s: NetworkAgentState,
  profileId: string,
  kind: PollKind,
  value: 'default' | 'off' | number,
): string | null {
  if (!isProfileId(profileId)) return null
  const next = overrideWith(overrideOf(s, profileId) ?? {}, kind, value)
  return next !== null && bothOff(s, next) ? BOTH_OFF : null
}
