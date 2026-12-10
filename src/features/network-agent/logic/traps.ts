import type { NetworkAgentState } from '../types'
import { profilePolling } from './polling'
import { profileRows } from './profiles'

// Whether step 2's traps answer is in force. It reads the profiles, which monitor.ts (step 2's
// reducers) must not import: profiles.ts reaches discovery.ts, which imports monitor.ts, and that
// would make an import cycle. The answer itself is set by setTraps in monitor.ts.

export const TRAPS_NEED_SNMP = 'Traps need at least one device polled with SNMP.'

// Whether some device is polled over SNMP, which is what a trap needs a machine for. Before the first
// discovery there are no devices to ask, so it is the SNMP default being on. After it, it is some
// profile in use (one that monitors a device, a greyed row monitoring none) polling with SNMP on,
// whether by the default or by its own override.
export function trapsAvailable(s: NetworkAgentState): boolean {
  if (s.discovery.status !== 'done') return s.polling.defaults.snmp.on
  return profileRows(s).some((row) => row.devices > 0 && profilePolling(s, row.id).snmp !== null)
}

// Whether traps are received: the answer is Yes and some device is polled over SNMP. The answer is
// kept while SNMP is off everywhere, and comes back in force when SNMP does, so what step 6, the
// firewall rules and the Overview show about traps read this and not `monitor.traps`.
export function trapsInForce(s: NetworkAgentState): boolean {
  return s.monitor.traps && trapsAvailable(s)
}
