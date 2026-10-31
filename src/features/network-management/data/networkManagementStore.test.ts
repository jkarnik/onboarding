import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { DEFAULT_NAMING_RULE } from '../logic/siteNaming'
import {
  TOPOLOGY_RUN_TICKS, advanceTopology, renameSite, runTopologyNow, setNamingRule, sitesView,
} from '../logic/topology'
import type { NewRule } from '../types'
import { SAMPLE_DEVICES, SAMPLE_REGEX_PATTERN, SAMPLE_RULES } from './sampleData'
import {
  NETWORK_MANAGEMENT_KEY, addRule, deleteRule, initialNmState, nmStore, resetNetworkManagement,
  updateRule, useNetworkManagement,
} from './networkManagementStore'

const customRule: NewRule = {
  kind: 'custom',
  name: 'Meraki gear owned by NetOps',
  source: 'cisco-meraki',
  key: 'owner',
  value: 'netops',
  target: { kind: 'devices', by: 'source' },
}

const regexRule: NewRule = {
  kind: 'regex',
  name: 'Site from hostnames',
  source: 'juniper-mist',
  pattern: '^(?<site>[A-Z]+\\d+)$',
  valueMaps: {},
}

const ids = () => nmStore.get().rules.map((r) => r.id)

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

test('starts with the two sample rules', () => {
  expect(nmStore.get()).toEqual({
    rules: SAMPLE_RULES,
    nextRuleSeq: 3,
    topology: { status: 'never', runTicks: 0, runs: 0 },
    naming: DEFAULT_NAMING_RULE,
    renames: {},
  })
  expect(nmStore.get()).toEqual(initialNmState())
  expect(ids()).toEqual(['rule-1', 'rule-2'])
  expect(initialNmState().naming).not.toBe(DEFAULT_NAMING_RULE) // a copy, so the default stays put
})

test('addRule assigns rule-3, then rule-4', () => {
  const start = initialNmState()
  const once = addRule(start, customRule)
  const twice = addRule(once, regexRule)

  expect(once.rules.map((r) => r.id)).toEqual(['rule-1', 'rule-2', 'rule-3'])
  expect(once.rules[2]).toEqual({ ...customRule, id: 'rule-3' })
  expect(once.nextRuleSeq).toBe(4)
  expect(twice.rules.map((r) => r.id)).toEqual(['rule-1', 'rule-2', 'rule-3', 'rule-4'])
  expect(twice.rules[3]).toEqual({ ...regexRule, id: 'rule-4' })
  expect(twice.nextRuleSeq).toBe(5)
  expect(SAMPLE_RULES).toHaveLength(2) // the sample list itself is never changed
})

test('updateRule keeps the id', () => {
  const renamed: NewRule = { ...regexRule, name: 'Renamed rule' }
  const next = updateRule(initialNmState(), 'rule-2', renamed)

  expect(next.rules.map((r) => r.id)).toEqual(['rule-1', 'rule-2'])
  expect(next.rules[1]).toEqual({ ...renamed, id: 'rule-2' })
  expect(next.rules[0]).toBe(SAMPLE_RULES[0]) // other rules are left alone
  expect(next.nextRuleSeq).toBe(3)
})

test('deleteRule removes it', () => {
  const next = deleteRule(initialNmState(), 'rule-1')
  expect(next.rules.map((r) => r.id)).toEqual(['rule-2'])
  expect(next.nextRuleSeq).toBe(3)

  // Deleting every rule leaves an empty list, and ids are never reused.
  const empty = deleteRule(next, 'rule-2')
  expect(empty.rules).toEqual([])
  expect(addRule(empty, customRule).rules[0].id).toBe('rule-3')
  expect(SAMPLE_RULES).toHaveLength(2)
})

test('unknown ids are a no-op', () => {
  const state = initialNmState()
  expect(updateRule(state, 'rule-99', regexRule)).toBe(state)
  expect(deleteRule(state, 'rule-99')).toBe(state)

  const listener = vi.fn()
  const setItem = vi.spyOn(Storage.prototype, 'setItem')
  const unsubscribe = nmStore.subscribe(listener)
  nmStore.update((s) => deleteRule(s, 'rule-99'))
  nmStore.update((s) => updateRule(s, 'rule-99', regexRule))
  unsubscribe()
  expect(listener).not.toHaveBeenCalled()
  expect(setItem).not.toHaveBeenCalled()
})

test('reset restores the sample rules', () => {
  nmStore.update((s) => addRule(deleteRule(s, 'rule-1'), customRule))
  expect(ids()).toEqual(['rule-2', 'rule-3'])
  expect(localStorage.getItem(NETWORK_MANAGEMENT_KEY)).not.toBeNull()

  resetNetworkManagement()
  expect(nmStore.get()).toEqual(initialNmState())
  expect(ids()).toEqual(['rule-1', 'rule-2'])
  expect(localStorage.getItem(NETWORK_MANAGEMENT_KEY)).toBeNull()
})

test('reset returns to the never-run state with the sample rules', () => {
  nmStore.update((s) => addRule(deleteRule(s, 'rule-1'), customRule))
  nmStore.update(runTopologyNow)
  for (let i = 0; i < TOPOLOGY_RUN_TICKS; i++) nmStore.update(advanceTopology)
  nmStore.update((s) => setNamingRule(s, { mode: 'parts', from: 1, to: 2, separator: '-' }))
  nmStore.update((s) => renameSite(s, 'site-hq01', 'New York HQ'))
  expect(nmStore.get().topology).toEqual({ status: 'done', runTicks: 4, runs: 1 })
  expect(sitesView(nmStore.get())).toHaveLength(123)

  resetNetworkManagement()
  expect(nmStore.get()).toEqual(initialNmState())
  expect(nmStore.get().topology).toEqual({ status: 'never', runTicks: 0, runs: 0 })
  expect(nmStore.get().naming).toEqual(DEFAULT_NAMING_RULE)
  expect(nmStore.get().renames).toEqual({})
  expect(ids()).toEqual(['rule-1', 'rule-2'])
  expect(sitesView(nmStore.get())).toEqual([])
})

test('a state saved before the topology fields existed loads with their defaults', () => {
  localStorage.setItem(NETWORK_MANAGEMENT_KEY, JSON.stringify({ rules: [], nextRuleSeq: 7 }))
  expect(nmStore.get()).toEqual({ ...initialNmState(), rules: [], nextRuleSeq: 7 })
})

test('sample devices: 16, three of them off-pattern', () => {
  expect(SAMPLE_DEVICES).toHaveLength(16)

  const pattern = new RegExp(SAMPLE_REGEX_PATTERN)
  const offPattern = SAMPLE_DEVICES.filter((d) => !pattern.test(d.hostname)).map((d) => d.hostname)
  expect(offPattern).toEqual(['printer-3f-east', 'lab-switch-old', 'Mist-AP-guest-12'])
  expect({ ...pattern.exec('TX-DAL-STR405-SW1')?.groups }).toEqual({
    state: 'TX', city: 'DAL', site: 'STR405', type: 'SW',
  })
})

test('saves the rules under the versioned key, as plain JSON', () => {
  expect(NETWORK_MANAGEMENT_KEY).toBe('onboarding.networkManagement.v1')
  nmStore.update((s) => addRule(s, customRule))

  const saved = JSON.parse(localStorage.getItem(NETWORK_MANAGEMENT_KEY) ?? '{}')
  expect(saved).toEqual(nmStore.get())
  expect(saved.rules[2]).toEqual({ ...customRule, id: 'rule-3' })
})

test('saves the topology job, the naming rule and the renames as plain JSON', () => {
  nmStore.update(runTopologyNow)
  nmStore.update(advanceTopology)
  nmStore.update((s) => setNamingRule(s, { mode: 'regex', pattern: '^(.+)$' }))
  nmStore.update((s) => renameSite(s, 'site-hq01', 'New York HQ'))

  const saved = JSON.parse(localStorage.getItem(NETWORK_MANAGEMENT_KEY) ?? '{}')
  expect(saved.topology).toEqual({ status: 'running', runTicks: 1, runs: 0 })
  expect(saved.naming).toEqual({ mode: 'regex', pattern: '^(.+)$' })
  expect(saved.renames).toEqual({ 'site-hq01': 'New York HQ' })
})

test('useNetworkManagement follows the store', () => {
  const { result } = renderHook(() => useNetworkManagement())
  expect(result.current.rules).toHaveLength(2)

  act(() => nmStore.update((s) => deleteRule(s, 'rule-1')))
  expect(result.current.rules.map((r) => r.id)).toEqual(['rule-2'])

  act(() => resetNetworkManagement())
  expect(result.current.rules.map((r) => r.id)).toEqual(['rule-1', 'rule-2'])
})
