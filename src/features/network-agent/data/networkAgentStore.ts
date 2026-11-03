import { createPersistedStore, usePersistedStore } from '../../../lib/persistedStore'
import { recordVersions } from '../logic/history'
import type { DraftProgress, NetworkAgentState } from '../types'
import { normalizeNetworkAgent } from './normalize'

export const NETWORK_AGENT_KEY = 'onboarding.networkAgent.v1'

// A model whose pipeline has not started. A fresh object each time, so no state shares one.
const waiting = (): DraftProgress => ({ stage: 'waiting', ticksInStage: 0, merged: false })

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
    discovery: { status: 'idle', ticks: 0, snapshot: null, extraScan: null },
    // No device has a choice of its own yet, so every one is monitored with SNMP, and no rule
    // takes any out. The first rule is `rule-1`. No flow interface is dropped yet.
    review: { settings: {}, rules: [], nextRuleSeq: 1, droppedInterfaces: [], deferred: false },
    // Every model with no profile waits for discovery to find it: the first three for the first
    // discovery, and the Linkwave for a scheduled one. Listing the models here, as a record keyed by
    // the type, means a model added to DraftModelId must be added here too.
    drafts: {
      'ruckus-icx-8200-48pf': waiting(),
      'northlink-lte-200': waiting(),
      'voltrix-pdu-24': waiting(),
      'linkwave-ax3000': waiting(),
    },
    // Every profile is as it ships until the customer saves a change to it in the profile editor,
    // and polls every 60 seconds until they set another interval in the Profiles table.
    profiles: { customized: {}, polling: {} },
    // Monitoring has not been started, so no collector has either, and there is no baseline.
    golive: { started: false, collectors: {}, baseline: null },
    // No upgrade has been offered, so nobody is waiting for one, being upgraded or done.
    upgrade: { offered: false, queue: [], current: null, ticks: 0, done: [] },
    // Scheduled discovery runs every 6 hours until the customer sets another schedule. Its one event
    // has not happened yet, so it has found no devices and there is nothing to decide.
    scheduled: { schedule: 'every-6-hours', found: false, decisions: {} },
    // No machine has failed, so none is being replaced, none has been replaced and no setup has been
    // restored. New Relic Support cannot read the saved setup until the customer turns sharing on.
    recovery: { failed: [], replacing: null, shareWithSupport: false, restored: null, replaced: [] },
    // No change has been saved yet, so the setup history has no versions.
    history: { versions: [] },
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
// and notifies, unless fn returns the very state it was given, which does nothing. Each saved change
// goes past the recorder (recordVersions in logic/history.ts) first: once monitoring is live, the
// versions the change made are added to the setup history that the state holds, so no screen or tick
// has to record its own. This is the only way the state is written, apart from a Reset, which empties
// the history with the rest.
export const getState = store.get
export function updateState(fn: (s: NetworkAgentState) => NetworkAgentState): void {
  store.update((s) => recordVersions(s, fn(s)))
}
export const subscribe = store.subscribe
export const resetNetworkAgent = store.reset

export function useNetworkAgent(): NetworkAgentState {
  return usePersistedStore(store)
}
