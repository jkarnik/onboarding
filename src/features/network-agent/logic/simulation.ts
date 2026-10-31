import type { NetworkAgentState } from '../types'
import { advanceDiscovery } from './discovery'
import { advanceInstall } from './install'

// How often the ticker calls `advance`.
export const TICK_MS = 500

// One tick of everything that takes time in real life. A tick with nothing to do returns the
// same object, so the store skips the write. Later phases chain their own steps in here, for
// example `return advanceDrafts(advanceDiscovery(advanceInstall(s)))`.
export function advance(s: NetworkAgentState): NetworkAgentState {
  return advanceDiscovery(advanceInstall(s))
}
