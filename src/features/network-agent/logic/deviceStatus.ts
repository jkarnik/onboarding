import type { NetworkAgentState } from '../types'

// Whether a device answers ping, which step 4's rows say ("Doesn't answer ping" under the address) and
// which a device's online or offline state follows. The sample's two data center firewalls never
// answer ping, whatever else happens to them: they take SNMP, and their firewalls drop ping. Every
// other device does, until the Demo makes it stop (`offline`: it missed its pings; `pingBlocked`: it
// still answers SNMP and no longer answers ping). A device that answers only ping is told apart the
// same way, by its id. This file imports only types, so any file may import it. Every function here
// is pure.

// The two firewalls of the first data center that never answer ping, by hostname.
export const NO_PING_HOSTNAMES: readonly string[] = ['TX-DAL-DC01-FW1', 'TX-DAL-DC01-FW2']

export function answersPing(
  device: Readonly<{ id: string; hostname: string }>,
  s: NetworkAgentState,
): boolean {
  if (NO_PING_HOSTNAMES.includes(device.hostname)) return false
  return !s.devices.offline.includes(device.id) && !s.devices.pingBlocked.includes(device.id)
}
