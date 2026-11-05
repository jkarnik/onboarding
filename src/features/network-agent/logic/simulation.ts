import type { NetworkAgentState } from '../types'
import { advanceDiscovery, advanceExtraScan } from './discovery'
import { advanceDrafts } from './drafts'
import { advanceGoLive } from './golive'
import { advanceInstall } from './install'
import { advanceReplacement } from './recovery'
import { advanceDiscoveryRun } from './scheduled'
import { advanceUpgrade } from './upgrade'

// How often the ticker calls `advance`.
export const TICK_MS = 500

// One tick of everything that takes time in real life. A tick with nothing to do returns the
// same object, so the store skips the write. The order matters: the drafts come after discovery, after
// the scan of added ranges that follows it and after a run of discovery the customer started, so a
// model whose device any of them has just found starts its walk on that same tick, and the collectors
// come after them, so that they are brought up from the devices as this tick leaves them. The upgrade
// and the replacement of a failed machine come last: when a machine starts or finishes its upgrade, or
// a replacement joins, at the end of a tick, the collectors that move are placed in the state that
// tick leaves, and the collectors' tick saves them under their new keys on the next one. Later phases
// chain their own steps in here the same way.
export function advance(s: NetworkAgentState): NetworkAgentState {
  const discovered = advanceDiscoveryRun(advanceExtraScan(advanceDiscovery(advanceInstall(s))))
  return advanceReplacement(advanceUpgrade(advanceGoLive(advanceDrafts(discovered))))
}
