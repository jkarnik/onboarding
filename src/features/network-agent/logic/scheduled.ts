import type { DiscoverySchedule, NetworkAgentState } from '../types'

// Scheduled discovery: once monitoring has started, New Relic looks for new devices on the
// customer's ranges on a schedule the customer sets. Only the schedule, whether the one simulated
// event has found its new devices and what the customer decided about each device are saved (see
// ScheduledState in types.ts). Every function here is pure. A reducer takes the whole Network Agent
// state and gives back the next one. When nothing would change it gives back the very state it was
// handed, so the store can skip the save.

// What each schedule is called on the screen. The record is keyed by the type, so a schedule added to
// the type and left out of it fails to compile. The list of choices comes from it, in this order, and
// so does the check on a saved schedule. A list typed out by hand would still compile, and the
// picker and the check would quietly miss the new schedule.
const SCHEDULE_LABELS: Record<DiscoverySchedule, string> = {
  hourly: 'Every hour',
  'every-6-hours': 'Every 6 hours',
  daily: 'Every day',
}

export const SCHEDULE_CHOICES: Array<{ value: DiscoverySchedule; label: string }> = (
  Object.keys(SCHEDULE_LABELS) as DiscoverySchedule[]
).map((value) => ({ value, label: SCHEDULE_LABELS[value] }))

// Whether a value is one of the schedules to choose from. It takes `unknown` because the check on a
// saved state uses it, and a value read back from a picker is text, not yet a schedule.
export function isDiscoverySchedule(v: unknown): v is DiscoverySchedule {
  return SCHEDULE_CHOICES.some(({ value }) => value === v)
}

// The schedule the customer chooses. The state comes back as it is when that schedule is set
// already, and for a value that is not one of the choices, which could not be kept: the store would
// load it back as every 6 hours. Whether the event has found its devices, and what was decided about
// them, stay as they are.
export function setSchedule(s: NetworkAgentState, schedule: DiscoverySchedule): NetworkAgentState {
  if (!isDiscoverySchedule(schedule) || s.scheduled.schedule === schedule) return s
  return { ...s, scheduled: { ...s.scheduled, schedule } }
}

// Whether monitoring has started, which is when scheduled discovery begins to run. The go-live
// phase is what starts it, and it sets the status to live. Until that phase is merged here the
// status is the whole test, and the merge replaces it with the phase's own flag (`golive.started`).
// It is kept in one place so that the merge changes one line.
function monitoringStarted(s: NetworkAgentState): boolean {
  return s.status === 'live'
}

// The Demo menu's "Trigger a scheduled discovery": the scheduled discovery runs and finds its 14 new
// devices (see eventDevices in data/scheduled.ts for which of them a discovery reaches). It works once
// monitoring has started and only once, so the state comes back as it is before then and after the
// event has happened, which turns the button off. The schedule is kept, and no device is decided
// about yet: they wait in the review list.
export function triggerScheduledDiscovery(s: NetworkAgentState): NetworkAgentState {
  if (!monitoringStarted(s) || s.scheduled.found) return s
  return { ...s, scheduled: { ...s.scheduled, found: true } }
}
