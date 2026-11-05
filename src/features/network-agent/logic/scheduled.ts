import { DRAFT_MODELS } from '../data/profiles'
import { eventDevices } from '../data/scheduled'
import type { DiscoveryRun, NetworkAgentState, ScheduledDecision } from '../types'
import { excludeDevices } from './exclusions'
import type { Device } from './inventory'
import { unitCidrOf } from './plan'
import { countOf } from './targets'

// Discovery after go live: once monitoring has started, New Relic looks for new devices on the
// customer's ranges every 24 hours on its own, and the customer can start a discovery at any time
// with "Run discovery now". Only whether the one simulated event has found its new devices, what the
// customer decided about each device, the last discovery that ran and how far a run the customer
// started has come are saved (see ScheduledState in types.ts). The alert, the review list and the
// devices in it, and the line that says when discovery last ran, are worked out from those and from
// fixed data. Every function here is pure. A reducer takes the whole Network Agent state and gives
// back the next one. When nothing would change it gives back the very state it was handed, so the
// store can skip the save. This file must not import the store or the normalizers: the normalizer of
// the scheduled state imports from here.

// How many ticks a run the customer starts takes: 10 ticks of 500 ms, which is 5 seconds. The run ends
// on the last of them, so the ticks of a run in progress go from 0 up to one less than this, and the
// normalizer of the saved state stops a count there.
export const DISCOVERY_RUN_TICKS = 10

// The time of day of a discovery the customer runs. The mocks have no clock, so this is the fixed
// text the demo always says it is. A discovery that runs on its own happens at the time of day of the
// one before it (triggerScheduledDiscovery), which for the first is the 02:14 of the setup.
const RUN_BY_YOU_AT = '10:42'

// Whether "Run discovery now" would start a run. It works once monitoring has started, which is when
// the customer has pressed "Start monitoring" in step 6 (`golive.started`; the status says only that
// setup is over), and with none in progress, because one discovery runs at a time. It needs the
// snapshot of a discovery too, because a run looks again at that snapshot's ranges: with none there is
// nothing to look at.
export function canRunDiscoveryNow(s: NetworkAgentState): boolean {
  return s.golive.started && s.discovery.snapshot !== null && s.scheduled.running === null
}

// "Run discovery now": a run starts, from no ticks. When none could start the state comes back as it
// is, so a second press while a run goes on changes nothing and the run carries on from its tick.
export function runDiscoveryNow(s: NetworkAgentState): NetworkAgentState {
  if (!canRunDiscoveryNow(s)) return s
  return { ...s, scheduled: { ...s.scheduled, running: 0 } }
}

// How many devices are waiting in the review list once a discovery has looked for the event's devices:
// those of the 14 that the last discovery's ranges reach (see eventDevices in data/scheduled.ts) and
// that nobody has decided about. Before the event they are all that the ranges reach, and once it has
// happened they are the ones still undecided, which a discovery finds again.
function waitingAfterLooking(s: NetworkAgentState): number {
  const looked = s.scheduled.found ? s : { ...s, scheduled: { ...s.scheduled, found: true } }
  return pendingDevices(looked).length
}

// The state once a discovery has ended: the event has happened, so its devices are found if they
// were not, `lastRun` is this discovery, and no run of the customer's is in progress any more. No
// device is decided about: they wait in the review list.
function discovered(s: NetworkAgentState, lastRun: DiscoveryRun): NetworkAgentState {
  return { ...s, scheduled: { ...s.scheduled, found: true, lastRun, running: null } }
}

// One tick of a run the customer started. The run has made one more tick, and on the last of them
// (DISCOVERY_RUN_TICKS) it ends: it finds the event's devices if they were not found, and otherwise
// finds again those nobody has decided about, which is none once every one is decided, so the line
// says nothing new. Nothing is found while it runs. With no run in progress the same state comes
// back, so the store skips the write.
export function advanceDiscoveryRun(s: NetworkAgentState): NetworkAgentState {
  const { running } = s.scheduled
  if (running === null) return s
  if (running + 1 < DISCOVERY_RUN_TICKS) {
    return { ...s, scheduled: { ...s.scheduled, running: running + 1 } }
  }
  return discovered(s, { kind: 'manual', time: RUN_BY_YOU_AT, found: waitingAfterLooking(s) })
}

// The Demo menu's "Trigger a scheduled discovery": the discovery that runs every 24 hours on its own
// happens now, at the time of day of the discovery before it. The first finds the event's 14 new
// devices (see eventDevices in data/scheduled.ts for which of them a discovery reaches). One that comes
// after finds what a run the customer starts finds then (waitingAfterLooking): the devices still
// waiting for a decision, and nothing new once every one is decided. It waits on the same things as
// Run discovery now (canRunDiscoveryNow), so when a run could not start the state comes back as it is,
// and with no snapshot to look at the event is kept for later. When it would change nothing, which is
// when the last discovery was this very one, the state comes back as it is too, and that turns the
// Demo's button off. No device is decided about yet: they wait in the review list.
export function triggerScheduledDiscovery(s: NetworkAgentState): NetworkAgentState {
  if (!canRunDiscoveryNow(s)) return s
  const { found, lastRun } = s.scheduled
  const run: DiscoveryRun = { kind: 'scheduled', time: lastRun.time, found: waitingAfterLooking(s) }
  const same = lastRun.kind === run.kind && lastRun.time === run.time && lastRun.found === run.found
  return found && same ? s : discovered(s, run)
}

// How far a run the customer started has come, from 0 up to just under 1, or null when none is in
// progress. The Overview's progress bar reads it.
export function discoveryRunFraction(s: NetworkAgentState): number | null {
  const { running } = s.scheduled
  return running === null ? null : running / DISCOVERY_RUN_TICKS
}

// What a discovery found, as the line says it: "nothing new", "1 new device", "14 new devices".
const foundText = (n: number): string => (n === 0 ? 'nothing new' : countOf(n, 'new device'))

// The line that says when discovery last ran, what it found and when the next one runs. The next one
// is always tomorrow at the time of day of the last, whoever started that one. Before a discovery
// has run since setup the line says so. While a run the customer started is in progress the line is
// its progress instead, as a whole percent.
export function discoveryLine(s: NetworkAgentState): string {
  const { lastRun, running } = s.scheduled
  if (running !== null) return `Discovering… ${Math.round((running * 100) / DISCOVERY_RUN_TICKS)}%`
  const next = `Next: tomorrow at ${lastRun.time}`
  if (lastRun.kind === 'setup') return `Last discovery: during setup · ${next}`
  const how = lastRun.kind === 'scheduled' ? 'scheduled' : 'run by you'
  return `Last discovery: today at ${lastRun.time} (${how}) · ${foundText(lastRun.found)} · ${next}`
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

// The devices of `ids` that are waiting in the review list, in the order given. An id that is not in
// the list is passed over: a device that is decided about already (a decision is made once, and
// deciding again changes nothing), one that the discovery does not reach, and any other id, which
// is no device of the event.
function waitingAmong(s: NetworkAgentState, ids: readonly string[]): string[] {
  const waiting = new Set(pendingDevices(s).map(({ device }) => device.id))
  return ids.filter((id) => waiting.has(id))
}

// Lays `decision` over each of these devices, which are waiting in the review list (see waitingAmong).
// When there is none the very state comes back, so the store skips the save.
function decide(
  s: NetworkAgentState,
  open: readonly string[],
  decision: ScheduledDecision,
): NetworkAgentState {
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
  return decide(s, waitingAmong(s, ids), 'added')
}

// "Ignore": each of these devices in the review list is excluded, the way step 4's Exclude excludes a
// device (excludeDevices). It is among the devices found, so step 4's list has a row for it that says
// "Excluded by you", and it is never monitored unless the customer includes it there. The decision
// stays when it is included, so the device does not come back to the review list. The devices are
// decided about first, because a device is among the devices found only once it is decided about, and
// excludeDevices passes over a device that is not found. When none is waiting the very state comes back.
export function ignoreScheduled(s: NetworkAgentState, ids: readonly string[]): NetworkAgentState {
  const open = waitingAmong(s, ids)
  return excludeDevices(decide(s, open, 'ignored'), open)
}
