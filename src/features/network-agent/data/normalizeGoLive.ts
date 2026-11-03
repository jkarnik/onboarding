import { STARTING_TICKS } from '../logic/golive'
import type { GoLiveState } from '../types'
import { normalizeSnapshot } from './normalizeDiscovery'
import { booleanOr, isRecord, tickCountOr } from './normalizeHelpers'

// The go-live part of the saved state: whether the customer has started monitoring, how far each
// collector that has started has got, and the step 2 answers it started with. The rules every
// normalizer follows are in normalize.ts.

// What the key of a collector looks like: one or more ranges, each an address and a prefix length
// such as `10.10.0.0/21`, joined by commas, then `@` and the name of the machine it runs on, as in
// `10.10.0.0/21@nyc-netagent-01`. Only the shape is checked, not whether the plan has such a
// collector. The plan is worked out each time, and it drops the entry of a key it has no collector for.
const COLLECTOR_KEY = /^\d+\.\d+\.\d+\.\d+\/\d+(,\d+\.\d+\.\d+\.\d+\/\d+)*@[\w.-]+$/

// The collectors a saved value stands for. Each entry is checked on its own, so one that is damaged
// is left out and the others are kept: a key that is not shaped like a collector's, or ticks that
// are not a whole number from 0 up. A collector is never further along than the last tick
// (STARTING_TICKS), where it stays, so a count that is too high is taken as the last. `initial` is
// returned when there is nothing to repair them from.
function normalizeCollectors(
  saved: unknown,
  initial: GoLiveState['collectors'],
): GoLiveState['collectors'] {
  if (!isRecord(saved)) return initial
  const collectors: GoLiveState['collectors'] = {}
  for (const [key, value] of Object.entries(saved)) {
    // No count that is valid is below 0, so -1 stands for ticks that are not.
    const ticks = tickCountOr(value, -1)
    if (COLLECTOR_KEY.test(key) && ticks >= 0) collectors[key] = Math.min(ticks, STARTING_TICKS)
  }
  return collectors
}

// The three fields are repaired on their own, and a started that is not true or false is not started.
// Nothing has started before the start, so a state that is not started has no collectors and no
// baseline, whatever the save holds beside it. That is decided after started is repaired, so what
// comes back is valid and loads again as it is, including when the started that was damaged took the
// collectors with it. The baseline is a snapshot, repaired like the discovery's, and a save made before
// it was kept loads with none.
export function normalizeGoLive(saved: unknown, initial: GoLiveState): GoLiveState {
  if (!isRecord(saved)) return initial
  const started = booleanOr(saved.started, initial.started)
  if (!started) return { started, collectors: {}, baseline: null }
  return {
    started,
    collectors: normalizeCollectors(saved.collectors, initial.collectors),
    baseline: normalizeSnapshot(saved.baseline),
  }
}
