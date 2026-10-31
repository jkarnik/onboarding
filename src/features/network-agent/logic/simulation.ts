import type { NetworkAgentState } from '../types'
import { advanceDiscovery } from './discovery'
import { advanceDrafts } from './drafts'
import { advanceInstall } from './install'

// How often the ticker calls `advance`.
export const TICK_MS = 500

// One tick of everything that takes time in real life. A tick with nothing to do returns the
// same object, so the store skips the write. The order matters: the drafts come after discovery, so
// a model whose device the discovery tick has just found starts its walk on that same tick. Later
// phases chain their own steps in here the same way.
export function advance(s: NetworkAgentState): NetworkAgentState {
  return advanceDrafts(advanceDiscovery(advanceInstall(s)))
}
