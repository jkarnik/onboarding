import { createPersistedStore, usePersistedStore } from '../../../lib/persistedStore'
import type { NetworkAgentState } from '../types'
import { normalizeNetworkAgent } from './normalize'

export const NETWORK_AGENT_KEY = 'onboarding.networkAgent.v1'

export function initialState(): NetworkAgentState {
  return {
    status: 'empty',
    currentStep: 'install',
    machines: [],
    install: {
      waitTicks: 0,
      preflight: {
        docker: 'pending',
        permissions: 'pending',
        outbound: 'pending',
        ports: 'pending',
        resources: 'pending',
        clock: 'pending',
      },
      clockRechecked: false,
    },
    monitor: {
      targetsText: '',
      neverScanText: '',
      credentials: [],
      nextCredentialSeq: 1,
      flow: false,
      syslog: false,
      extraFlowListener: false,
    },
    discovery: { status: 'idle', ticks: 0, snapshot: null },
  }
}

// The saved demo state. createPersistedStore does the saving, the caching and the notifying, and
// normalizeNetworkAgent repairs a save of the wrong shape when it loads. The exports below keep
// the names the rest of the feature uses.
const store = createPersistedStore<NetworkAgentState>(
  NETWORK_AGENT_KEY,
  initialState,
  normalizeNetworkAgent,
)

// getState() returns the same object until the saved state changes. updateState(fn) saves fn(state)
// and notifies, unless fn returns the very state it was given, which does nothing.
export const getState = store.get
export const updateState = store.update
export const subscribe = store.subscribe
export const resetNetworkAgent = store.reset

export function useNetworkAgent(): NetworkAgentState {
  return usePersistedStore(store)
}
