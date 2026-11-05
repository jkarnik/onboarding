import { DISCOVERY_RUN_TICKS } from '../logic/scheduled'
import type { DiscoveryRun, DiscoveryRunKind, ScheduledDecision, ScheduledState } from '../types'
import { booleanOr, isOneOf, isRecord, tickCountOr } from './normalizeHelpers'
import { SCHEDULED_DEVICE_IDS } from './scheduled'

// The scheduled discovery part of the saved state: whether its one event has found the new devices,
// what the customer decided about each, the last discovery that ran and how far a run the customer
// started has come. Discovery runs every 24 hours on its own, so a schedule saved by an earlier
// version is not part of the state any more and is not kept. The rules every normalizer follows are
// in normalize.ts.

// The values a saved decision may hold. The list is built from a record keyed by its type, so a
// decision added to the type and left out of the record fails to compile. A list typed out by hand
// would still compile, and a demo saved with the new decision would load back without it. The list is
// exported so a test can pin what it holds.
const SCHEDULED_DECISION_MEMBERS: Record<ScheduledDecision, true> = { added: true, ignored: true }

export const SCHEDULED_DECISIONS: readonly ScheduledDecision[] =
  Object.keys(SCHEDULED_DECISION_MEMBERS) as ScheduledDecision[]

// The kinds of discovery a saved last discovery may hold, built the same way, and exported so a test
// can pin what it holds.
const DISCOVERY_RUN_KIND_MEMBERS: Record<DiscoveryRunKind, true> = {
  setup: true,
  scheduled: true,
  manual: true,
}

export const DISCOVERY_RUN_KINDS: readonly DiscoveryRunKind[] =
  Object.keys(DISCOVERY_RUN_KIND_MEMBERS) as DiscoveryRunKind[]

// A time of day the way the line writes it: two digits, a colon and two digits, from 00:00 to 23:59.
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/

// The last discovery that ran, each field repaired on its own: a kind that is not one of the three
// takes the initial one, and so does a time that is not a time of day. A count of new devices is a
// whole number that can be counted on, and no discovery finds more than the event has, so a count
// above the 14 takes the initial one too. A saved value that is not an object takes a copy of
// `initial`, so no two states share it, and a field that is not part of a discovery is not kept.
function normalizeLastRun(saved: unknown, initial: DiscoveryRun): DiscoveryRun {
  if (!isRecord(saved)) return { ...initial }
  const found = tickCountOr(saved.found, initial.found)
  return {
    kind: isOneOf(DISCOVERY_RUN_KINDS, saved.kind) ? saved.kind : initial.kind,
    time: typeof saved.time === 'string' && TIME_OF_DAY.test(saved.time) ? saved.time : initial.time,
    found: found <= SCHEDULED_DEVICE_IDS.length ? found : initial.found,
  }
}

// The ticks a run the customer started has made, or null when none is in progress. A count stops at
// the last tick of a run, which is one less than DISCOVERY_RUN_TICKS: at that count the run is over
// and has left `running`, so a higher one is a run about to end, as a machine being upgraded is
// (normalizeUpgrade). Anything that is neither null nor a count takes `initial`, which is no run.
function normalizeRunning(saved: unknown, initial: number | null): number | null {
  if (saved === null) return null
  const ticks = tickCountOr(saved, -1)
  return ticks < 0 ? initial : Math.min(ticks, DISCOVERY_RUN_TICKS - 1)
}

// The decisions that are kept, each repaired on its own. Only the 14 devices of the event can have
// one, so what is read is the list of their ids and not the keys of the saved value: a device that is
// not one of the 14 is left out, and so is a decision that is neither added nor ignored. Reading the
// known ids also keeps a name that every object has, like "__proto__", out of the result, and puts
// the decisions in the order of the data. A saved value that is not an object takes `initial`.
function normalizeDecisions(
  saved: unknown,
  initial: ScheduledState['decisions'],
): ScheduledState['decisions'] {
  if (!isRecord(saved)) return initial
  const decisions: ScheduledState['decisions'] = {}
  for (const id of SCHEDULED_DEVICE_IDS) {
    const decision = saved[id]
    if (isOneOf(SCHEDULED_DECISIONS, decision)) decisions[id] = decision
  }
  return decisions
}

// The scheduled discovery state a saved value stands for, built again from its known fields. Each
// field is repaired on its own: a found that is not true or false becomes false, the last discovery
// is repaired a field at a time, and a run in progress that is not a count of ticks is no run. A
// saved schedule is ignored, because discovery runs every 24 hours and there is none to keep. Nothing
// can be decided about a device before the event finds it, so a save that has not found the devices
// holds no decisions, whatever it says. That is read after found is repaired, so a found that was not
// valid has dropped them too. Fields that are not part of the state are not kept.
export function normalizeScheduled(saved: unknown, initial: ScheduledState): ScheduledState {
  if (!isRecord(saved)) return initial
  const found = booleanOr(saved.found, initial.found)
  return {
    found,
    decisions: found ? normalizeDecisions(saved.decisions, initial.decisions) : {},
    lastRun: normalizeLastRun(saved.lastRun, initial.lastRun),
    running: normalizeRunning(saved.running, initial.running),
  }
}
