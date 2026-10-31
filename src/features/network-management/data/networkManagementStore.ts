import { createPersistedStore, usePersistedStore } from '../../../lib/persistedStore'
import { DEFAULT_NAMING_RULE } from '../logic/siteNaming'
import type { NetworkManagementState, NewRule } from '../types'
import { normalizeNm } from './normalize'
import { SAMPLE_RULES } from './sampleData'

export const NETWORK_MANAGEMENT_KEY = 'onboarding.networkManagement.v1'

// Starts with the two sample rules (rule-1, rule-2), so the next new rule is rule-3. The topology
// job has never run, so there are no sites yet, and no site has been renamed.
export function initialNmState(): NetworkManagementState {
  return {
    rules: SAMPLE_RULES,
    nextRuleSeq: 3,
    topology: { status: 'never', runTicks: 0, runs: 0 },
    // A copy, so the saved state never shares an object with the default.
    naming: { ...DEFAULT_NAMING_RULE },
    renames: {},
  }
}

// A save of the wrong shape is repaired field by field on load (see data/normalize.ts).
export const nmStore = createPersistedStore<NetworkManagementState>(
  NETWORK_MANAGEMENT_KEY,
  initialNmState,
  normalizeNm,
)

export function useNetworkManagement(): NetworkManagementState {
  return usePersistedStore(nmStore)
}

export function resetNetworkManagement(): void {
  nmStore.reset()
}

// Reducers: pure (state, ...) => state, for nmStore.update(). An unknown id returns the same
// state object, which the store treats as "nothing changed" (no save, no notification).

export function addRule(s: NetworkManagementState, rule: NewRule): NetworkManagementState {
  return {
    ...s,
    rules: [...s.rules, { ...rule, id: `rule-${s.nextRuleSeq}` }],
    nextRuleSeq: s.nextRuleSeq + 1,
  }
}

export function updateRule(
  s: NetworkManagementState,
  id: string,
  rule: NewRule,
): NetworkManagementState {
  if (!s.rules.some((r) => r.id === id)) return s
  return { ...s, rules: s.rules.map((r) => (r.id === id ? { ...rule, id } : r)) }
}

export function deleteRule(s: NetworkManagementState, id: string): NetworkManagementState {
  if (!s.rules.some((r) => r.id === id)) return s
  return { ...s, rules: s.rules.filter((r) => r.id !== id) }
}
