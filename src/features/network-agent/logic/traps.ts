import type { NetworkAgentState } from '../types'
import { effectiveMonitoring } from './deviceRows'
import { foundDevices } from './discovery'
import { oncePerState } from './memo'

// Whether step 2's traps answer is in force. It reads the profiles, which monitor.ts (step 2's
// reducers) must not import: profiles.ts reaches discovery.ts, which imports monitor.ts, and that
// would make an import cycle. The answer itself is set by setTraps in monitor.ts.

export const TRAPS_NEED_SNMP = 'Traps need at least one device polled with SNMP.'

// Whether a device found is polled over SNMP, as step 4 and the plan have it (effectiveMonitoring): one
// that nothing excludes, whose profile polls with SNMP on, and that the customer has not moved to ping
// only (`review.pingOnly`). It is worked out once for each state, as the screens ask on every render.
const somePolledOverSnmp = oncePerState((s): boolean =>
  foundDevices(s).some((device) => effectiveMonitoring(s, device).mode === 'snmp'))

// Whether some device is polled over SNMP, which is what a trap needs a machine for. Before the first
// discovery there are no devices to ask, so it is the SNMP default being on. After it, it is some
// device found polled over SNMP, by its profile's default or its own override, and not one moved to ping
// only, so with every device left on ping only there is nothing to send a trap.
export function trapsAvailable(s: NetworkAgentState): boolean {
  if (s.discovery.status !== 'done') return s.polling.defaults.snmp.on
  return somePolledOverSnmp(s)
}

// Whether traps are received: the answer is Yes and some device is polled over SNMP. The answer is
// kept while SNMP is off everywhere, and comes back in force when SNMP does, so what step 6, the
// firewall rules and the Overview show about traps read this and not `monitor.traps`.
export function trapsInForce(s: NetworkAgentState): boolean {
  return s.monitor.traps && trapsAvailable(s)
}
