import { DRAFT_MODELS } from '../data/profiles'
import { eventDevices } from '../data/scheduled'
import type { DiscoverySchedule, NetworkAgentState, ScheduledDecision } from '../types'
import type { Device } from './inventory'
import { unitCidrOf } from './plan'
import { countOf } from './targets'

// Scheduled discovery: once monitoring has started, New Relic looks for new devices on the
// customer's ranges on a schedule the customer sets. Only the schedule, whether the one simulated
// event has found its new devices and what the customer decided about each device are saved (see
// ScheduledState in types.ts). The alert, the review list and the devices in it are worked out from
// those and from fixed data. Every function here is pure. A reducer takes the whole Network Agent
// state and gives back the next one. When nothing would change it gives back the very state it was
// handed, so the store can skip the save. This file must not import the store or the normalizers:
// the normalizer of the scheduled state imports from here.

// What each schedule is called on the screen. The record is keyed by the type, so a schedule added to
// the type and left out of it fails to compile. The list of choices comes from it, in this order, and
// so does the check on a saved schedule. A list typed out by hand would still compile, and the
// picker and the check would quietly miss the new schedule.
const SCHEDULE_LABELS: Record<DiscoverySchedule, string> = {
  hourly: 'Every hour',
  'every-6-hours': 'Every 6 hours',
  daily: 'Every day',
}

// The schedules to choose from, in the order of the record. Every screen and the check below share this
// one list, so it is typed read-only, like POLLING_CHOICES: sorting it in place, or removing or changing
// an entry, somewhere else would not compile. So nobody can change the order of the picker, or which
// schedules a save keeps, by accident.
export const SCHEDULE_CHOICES: ReadonlyArray<Readonly<{ value: DiscoverySchedule; label: string }>> = (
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

// The Demo menu's "Trigger a scheduled discovery": the scheduled discovery runs and finds its 14 new
// devices (see eventDevices in data/scheduled.ts for which of them a discovery reaches). It works once
// monitoring has started, which is when the customer has pressed "Start monitoring" in step 6
// (`golive.started`; the status says only that setup is over), and only once, so the state comes back
// as it is before then and after the event has happened, which turns the button off. It needs the
// snapshot of a discovery too, because it looks again at that snapshot's ranges: with none it would
// find nothing, so the state comes back as it is and the one event is kept for later. The schedule is
// kept, and no device is decided about yet: they wait in the review list.
export function triggerScheduledDiscovery(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started || s.scheduled.found || s.discovery.snapshot === null) return s
  return { ...s, scheduled: { ...s.scheduled, found: true } }
}

// The note beside a device in the review list whose type is new to the customer: its model is one that
// only a scheduled discovery finds, so the first discovery never saw it. It gets a profile automatically
// all the same, the way the models of step 5 do.
export const UNEXPECTED_TEXT = 'New device type: possibly unexpected'

// The models of the draft catalog that only a scheduled discovery finds.
const SCHEDULED_MODELS: ReadonlySet<string> = new Set(
  DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'scheduled').map(({ id }) => id),
)

// One device in the review list: the device, the range the plan keeps its address in, and whether its
// type is possibly unexpected, which is when the model is one that only a scheduled discovery finds.
// The range is the CIDR of the packing unit the address sits in, which unitCidrOf in plan.ts works
// out: the block of stores, the HQ's or the data center's subnet, or else the /24 of the address. It
// is the whole unit, before the plan halves one that is too heavy for a collector, so it is not always
// the range a collector holds, and not always the range of the site the device is named for.
export interface PendingDevice {
  device: Readonly<Device>
  range: string
  unexpected: boolean
}

// The devices in the review list: those the scheduled discovery found that the customer has neither
// added nor ignored, in the order of the data. A device leaves the list when it is decided about, and
// the list is empty until the event has happened. Only the devices that the last discovery's ranges
// reach are in it (see eventDevices in data/scheduled.ts).
export function pendingDevices(s: NetworkAgentState): PendingDevice[] {
  const { decisions } = s.scheduled
  return eventDevices(s)
    .filter(({ id }) => decisions[id] === undefined)
    .map((device) => ({
      device,
      range: unitCidrOf(device.ip),
      unexpected: device.draftModelId !== null && SCHEDULED_MODELS.has(device.draftModelId),
    }))
}

// The alert that opens the review list, like "Scheduled discovery found 14 new devices in 3 ranges".
// It counts the devices still waiting and the ranges they sit in, so it falls as the customer adds or
// ignores devices ("… found 2 new devices in 1 range"), and it is null when there is nothing to
// review: before the event, and once every device is decided about.
export function scheduledAlert(s: NetworkAgentState): string | null {
  const pending = pendingDevices(s)
  if (pending.length === 0) return null
  const ranges = new Set(pending.map(({ range }) => range))
  return `Scheduled discovery found ${countOf(pending.length, 'new device')} in ${countOf(ranges.size, 'range')}`
}

// Lays `decision` over each device of `ids` that is waiting in the review list. An id that is not in
// the list is passed over: a device that is decided about already (a decision is made once, and
// deciding again changes nothing), one that the discovery does not reach, and any other id, which
// is no device of the event. When none applies the very state comes back, so the store skips the save.
function decide(
  s: NetworkAgentState,
  ids: readonly string[],
  decision: ScheduledDecision,
): NetworkAgentState {
  const waiting = new Set(pendingDevices(s).map(({ device }) => device.id))
  const open = ids.filter((id) => waiting.has(id))
  if (open.length === 0) return s
  const decisions = { ...s.scheduled.decisions }
  for (const id of open) decisions[id] = decision
  return { ...s, scheduled: { ...s.scheduled, decisions } }
}

// "Add": each of these devices in the review list joins the devices found (see foundDevices in
// discovery.ts), monitored with the defaults, and so is placed on the collector that polls its range.
// The plan is worked out from the devices found, so that collector is re-sized, and it starts again
// if it took a new range (see collectorStatuses in golive.ts).
export function addScheduled(s: NetworkAgentState, ids: readonly string[]): NetworkAgentState {
  return decide(s, ids, 'added')
}

// "Ignore": each of these devices in the review list is skipped, so it is never monitored.
export function ignoreScheduled(s: NetworkAgentState, ids: readonly string[]): NetworkAgentState {
  return decide(s, ids, 'ignored')
}
