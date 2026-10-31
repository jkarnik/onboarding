import { snapshotTicks } from '../logic/discovery'
import type { DiscoverySnapshot, DiscoveryState } from '../types'
import { booleanOr, isOneOf, isRecord, stringOr } from './normalizeHelpers'

// The discovery part of the saved state: step 3's progress. The rules every normalizer follows are
// in normalize.ts.

// The values a saved status may hold. The list is built from a record keyed by its type, so a
// status added to the type and left out of the record fails to compile. A list typed out by hand
// would still compile, and a demo saved with the new status would load back as not started. The
// list is exported so a test can pin what it holds.
const DISCOVERY_STATUS_MEMBERS: Record<DiscoveryState['status'], true> = {
  idle: true, running: true, done: true,
}

export const DISCOVERY_STATUSES: readonly DiscoveryState['status'][] =
  Object.keys(DISCOVERY_STATUS_MEMBERS) as Array<DiscoveryState['status']>

// The snapshot a saved value stands for, built again from its known fields, or null when the value
// has no targets text to work from. The other fields come out at their defaults when they are
// missing or of the wrong kind: nothing never scanned, no credentials, and flow and syslog off.
// Fields that are not part of a snapshot are not kept.
function normalizeSnapshot(saved: unknown): DiscoverySnapshot | null {
  if (!isRecord(saved) || typeof saved.targetsText !== 'string') return null
  const { credentialIds } = saved
  return {
    targetsText: saved.targetsText,
    neverScanText: stringOr(saved.neverScanText, ''),
    credentialIds: Array.isArray(credentialIds)
      ? credentialIds.filter((id): id is string => typeof id === 'string')
      : [],
    flow: booleanOr(saved.flow, false),
    syslog: booleanOr(saved.syslog, false),
  }
}

// A whole number from 0 up, and one that can be counted on.
function ticksOr(saved: unknown, fallback: number): number {
  return typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 0 ? saved : fallback
}

export function normalizeDiscovery(saved: unknown, initial: DiscoveryState): DiscoveryState {
  if (!isRecord(saved)) return initial
  const snapshot = normalizeSnapshot(saved.snapshot)
  const status = isOneOf(DISCOVERY_STATUSES, saved.status) ? saved.status : initial.status
  // A discovery that is running or done has a snapshot to run over, and one that has not started
  // has none. A save that says otherwise is taken as not started, and step 2 starts it again.
  if (snapshot === null || status === 'idle') return initial
  // A discovery is never further along than its size allows: the ticks it takes follow from the
  // snapshot. A running one that has made them all is done, and a done one has made them all.
  const total = snapshotTicks(snapshot)
  const ticks = ticksOr(saved.ticks, 0)
  if (status === 'done' || ticks >= total) return { status: 'done', ticks: total, snapshot }
  return { status: 'running', ticks, snapshot }
}
