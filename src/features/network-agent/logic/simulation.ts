import type { NetworkAgentState } from '../types'
import { advanceContainers } from './containers'
import { advanceDiscovery, advanceExtraScan } from './discovery'
import { advanceDrafts } from './drafts'
import { takeWaitingWork } from './failover'
import { advanceGoLive } from './golive'
import { advanceInstall } from './install'
import { advanceJoining } from './joining'
import { advanceReplacement } from './recovery'
import { settleRoles } from './roles'
import { advanceDiscoveryRun } from './scheduled'
import { advanceUpgrade } from './upgrade'

// How often the ticker calls `advance`.
export const TICK_MS = 500

// One tick of everything that takes time in real life. A tick with nothing to do returns the
// same object, so the store skips the write. The order matters: the drafts come after discovery, after
// the scan of added ranges that follows it and after a run of discovery the customer started, so a
// model whose device any of them has just found starts its walk on that same tick, and the collectors
// come after them, so that they are brought up from the devices as this tick leaves them. The upgrade
// and the replacement of a failed machine come after the collectors: when a machine starts or
// finishes its upgrade, or a replacement joins, at the end of a tick, the collectors that move are
// placed in the state that tick leaves, and the collectors' tick saves them under their new keys on
// the next one. Step 6's orchestration comes last, on the state all of those leave. The queue joins
// its next machine (advanceJoining). The roles are settled again (settleRoles), because a step before
// may have changed the plan in this tick, say a discovery that has just ended, and the roles follow
// the plan. A failover machine the settling leaves free while a failed machine's work waits, say one
// the plan has just let go, takes the work (takeWaitingWork). The containers are counted at the very
// end (advanceContainers), from the roles as this tick leaves them, so a machine whose role moved has
// its container under the new key in the same tick. Later phases chain their own steps in here the
// same way.
export function advance(s: NetworkAgentState): NetworkAgentState {
  const discovered = advanceDiscoveryRun(advanceExtraScan(advanceDiscovery(advanceInstall(s))))
  const stepped = advanceReplacement(advanceUpgrade(advanceGoLive(advanceDrafts(discovered))))
  return advanceContainers(takeWaitingWork(settleRoles(advanceJoining(stepped))))
}
