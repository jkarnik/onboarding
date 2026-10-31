import { useEffect } from 'react'
import { nmStore } from './data/networkManagementStore'
import { advanceTopology } from './logic/topology'

// How often the topology job ticks. A run takes TOPOLOGY_RUN_TICKS of these: 2 seconds.
const TICK_MS = 500

// The topology job's clock. Like the Network Agent's, it is meant to be mounted once for the
// whole app, as the feature's `background` component, so a run carries on while the customer moves
// between pages. A tick with nothing to do returns the same state, which the store skips, so an
// idle demo writes nothing.
export function NetworkManagementRuntime(): null {
  useEffect(() => {
    const timer = setInterval(() => nmStore.update(advanceTopology), TICK_MS)
    return () => clearInterval(timer)
  }, [])
  return null
}
