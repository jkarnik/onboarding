import type { NetworkAgentState } from '../types'
import { advanceDiscovery, advanceExtraScan } from './discovery'
import { advanceDrafts } from './drafts'
import { advanceGoLive } from './golive'
import { advanceInstall } from './install'
import { advanceUpgrade } from './upgrade'

// How often the ticker calls `advance`.
export const TICK_MS = 500

// One tick of everything that takes time in real life. A tick with nothing to do returns the
// same object, so the store skips the write. The order matters: the drafts come after discovery and
// after the scan of added ranges that follows it, so a model whose device either one has just found
// starts its walk on that same tick, and the collectors come after them, so that they are brought up
// from the devices as this tick leaves them. The upgrade comes last: when a machine starts or
// finishes its upgrade at the end of a tick, the collectors that move are placed in the state that
// tick leaves, and the collectors' tick saves them under their new keys on the next one. Later
// phases chain their own steps in here the same way.
export function advance(s: NetworkAgentState): NetworkAgentState {
  const discovered = advanceExtraScan(advanceDiscovery(advanceInstall(s)))
  return advanceUpgrade(advanceGoLive(advanceDrafts(discovered)))
}
