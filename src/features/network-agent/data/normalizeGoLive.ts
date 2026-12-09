import type { GoLiveState } from '../types'
import { normalizeSnapshot } from './normalizeDiscovery'
import { booleanOr, isRecord } from './normalizeHelpers'

// The go-live part of the saved state: whether the customer has started monitoring, and the step 2
// answers it started with. Round 1 also kept how far each collector had come, under the collector's
// ranges and machine; a save from then still has them, and they load as nothing, because the
// containers of the roles are what start now (`fleet.containers`, normalizeFleet.ts) and they come up
// again from the roles the ticks settle. The rules every normalizer follows are in normalize.ts.

// The fields are repaired on their own, and a started that is not true or false is not started.
// Nothing has started before the start, so a state that is not started has no baseline, whatever
// the save holds beside it. That is decided after started is repaired, so what comes back is valid
// and loads again as it is, including when the started that was damaged took the baseline with it.
// The baseline is a snapshot, repaired like the discovery's, and a save made before it was kept
// loads with none. The collectors are none, whatever the save holds: a save with them loads.
export function normalizeGoLive(saved: unknown, initial: GoLiveState): GoLiveState {
  if (!isRecord(saved)) return initial
  const started = booleanOr(saved.started, initial.started)
  if (!started) return { started, collectors: {}, baseline: null }
  return { started, collectors: {}, baseline: normalizeSnapshot(saved.baseline) }
}
