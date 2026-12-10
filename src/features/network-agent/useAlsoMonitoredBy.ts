import { useNetworkAgent, useNetworkAgentAccount } from './data/networkAgentStore'
import { alsoMonitoredBy } from './logic/sharedDevices'
import type { AlsoBy } from './logic/sharedDevices'

// The devices the picked setup monitors that another agent monitors too, each with who: the one
// place that asks alsoMonitoredBy with the account, for the screens that show them. The setup is
// asked of the account and not from the picked setup's own state, which knows nothing of the
// others, so what a screen says follows a change in another setup as well. A tick in another setup
// makes a new account, and the same map comes back while the devices this setup shares are the
// same, so what is kept for the map (step 4's table) is not built again.
export function useAlsoMonitoredBy(): AlsoBy {
  return alsoMonitoredBy(useNetworkAgentAccount(), useNetworkAgent().id)
}
