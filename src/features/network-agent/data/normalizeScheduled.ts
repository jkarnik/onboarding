import { isDiscoverySchedule } from '../logic/scheduled'
import type { ScheduledDecision, ScheduledState } from '../types'
import { booleanOr, isOneOf, isRecord } from './normalizeHelpers'
import { SCHEDULED_DEVICE_IDS } from './scheduled'

// The scheduled discovery part of the saved state: how often it runs, whether its one event has found
// the new devices, and what the customer decided about each. The rules every normalizer follows are
// in normalize.ts.

// The values a saved decision may hold. The list is built from a record keyed by its type, so a
// decision added to the type and left out of the record fails to compile. A list typed out by hand
// would still compile, and a demo saved with the new decision would load back without it. The list is
// exported so a test can pin what it holds.
const SCHEDULED_DECISION_MEMBERS: Record<ScheduledDecision, true> = { added: true, ignored: true }

export const SCHEDULED_DECISIONS: readonly ScheduledDecision[] =
  Object.keys(SCHEDULED_DECISION_MEMBERS) as ScheduledDecision[]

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
// field is repaired on its own: a schedule that is not one of the choices becomes the initial one, and
// a found that is not true or false becomes false. Nothing can be decided about a device before the
// event finds it, so a save that has not found the devices holds no decisions, whatever it says. That
// is read after found is repaired, so a found that was not valid has dropped them too. Fields that are
// not part of the state are not kept.
export function normalizeScheduled(saved: unknown, initial: ScheduledState): ScheduledState {
  if (!isRecord(saved)) return initial
  const found = booleanOr(saved.found, initial.found)
  return {
    schedule: isDiscoverySchedule(saved.schedule) ? saved.schedule : initial.schedule,
    found,
    decisions: found ? normalizeDecisions(saved.decisions, initial.decisions) : {},
  }
}
