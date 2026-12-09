import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import {
  NETWORK_AGENT_KEY, getAccount, getState, resetNetworkAgent, subscribe, updateAccount,
  updateEverySetup, updateState, useNetworkAgent, useNetworkAgentAccount,
} from './networkAgentStore'
import { initialAccount, initialState } from './initialState'
import { startDiscovery } from '../logic/discovery'
import { connectInRegion } from '../logic/testStates'
import { fillSampleMonitor } from '../logic/monitor'
import { saveCustomizedProfile } from '../logic/profileEditor'
import { startSetup } from '../logic/setup'
import { pickSetup, startNewSetup } from '../logic/setups'
import { advance } from '../logic/simulation'
import type { CustomizedProfile, NetworkAgentAccount, NetworkAgentState } from '../types'

// The store saves an account of setups, and the rest of the app works on the picked one through the
// names it used when there was only one setup: getState, updateState and useNetworkAgent. These
// tests are about the account. The tests of how a setup is saved and repaired are in
// networkAgentStore.test.ts.

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

// A profile the customer changed in the editor: what the editor saved, and the counts worked out
// when it was saved.
const RUCKUS: CustomizedProfile = {
  selection: {
    version: 1,
    device: 'RUCKUS ICX 7150-48P',
    sys_object_id: '',
    selected_oids: [],
    extends: ['_general/if-mib.yml'],
    static_tags: [{ tag: 'site', value: 'dal' }],
  },
  metrics: 111,
  customMetrics: 1,
}

// Two setups started at step 1, the first picked: what a customer has who added a second setup and
// went back to the first. The first is "Acme Retail – Production" and the second "Acme Retail – Lab".
function twoStarted(): NetworkAgentAccount {
  return pickSetup(startNewSetup(startNewSetup(initialAccount())), 'setup-1')
}

// What is saved under the key, read back from the text.
function savedAccount(): NetworkAgentAccount {
  return JSON.parse(localStorage.getItem(NETWORK_AGENT_KEY) ?? '{}')
}

test('getState is the picked setup and stays the same object until something changes', () => {
  updateAccount(twoStarted)
  const first = getState()
  expect(first).toMatchObject({ id: 'setup-1', name: 'Acme Retail – Production' })
  expect(getState()).toBe(first)

  updateAccount((a) => pickSetup(a, 'setup-2'))

  const second = getState()
  expect(second).toEqual(getAccount().setups[1])
  expect(second).toMatchObject({ id: 'setup-2', name: 'Acme Retail – Lab' })
  expect(getState()).toBe(second)
})

test('updateState changes only the picked setup', () => {
  updateAccount(twoStarted)
  const [, lab] = getAccount().setups

  updateState(connectInRegion)

  const [production, after] = getAccount().setups
  expect(production.machines).toHaveLength(1)
  expect(after).toBe(lab) // the other setup keeps its object
  expect(getState().machines).toEqual(production.machines)
})

// startSetup gives back the setup it is handed once that is started, as a screen's change does
// when there is nothing to change.
test('updateState that gives back the view writes nothing', () => {
  updateAccount(twoStarted)
  const account = getAccount()
  const raw = localStorage.getItem(NETWORK_AGENT_KEY)
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  updateState((s) => s)
  updateState(startSetup)

  expect(listener).not.toHaveBeenCalled()
  expect(setItem).not.toHaveBeenCalled()
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBe(raw)
  expect(getAccount()).toBe(account)
  unsubscribe()
})

// A state built from initialState() has setup-1's id whichever setup is picked, as many of the
// tests' states do. What updateState is given goes to the picked setup all the same, and setup-1
// stays as it was.
test('updateState writes to the picked setup, whatever id the state it is given has', () => {
  updateAccount(() => pickSetup(twoStarted(), 'setup-2'))
  const [production] = getAccount().setups

  updateState(() => ({ ...initialState(), name: 'Acme Retail – Lab', status: 'live' }))

  const [first, second] = getAccount().setups
  expect(first).toBe(production)
  expect(second).toMatchObject({ id: 'setup-2', name: 'Acme Retail – Lab', status: 'live' })
  expect(getState()).toMatchObject({ id: 'setup-2', status: 'live' })
})

// The account keeps the one copy of the profiles the customer changed, so each setup is saved
// without them and shows them all the same.
test('a profile customized in one setup shows in the other', () => {
  updateAccount(twoStarted)
  updateState((s) => saveCustomizedProfile(s, 'ruckus-icx', RUCKUS))

  updateAccount((a) => pickSetup(a, 'setup-2'))

  expect(getState().id).toBe('setup-2')
  expect(getState().profiles.customized).toEqual({ 'ruckus-icx': RUCKUS })
  const saved = savedAccount()
  expect(saved.localProfiles).toEqual({ 'ruckus-icx': RUCKUS })
  expect(saved.setups.map(({ profiles }) => profiles.customized)).toEqual([{}, {}])
})

// A setup with step 2 filled in from the sample and discovery started, before its first tick.
const discovering = (s: NetworkAgentState): NetworkAgentState => startDiscovery(fillSampleMonitor(s))

test('updateEverySetup changes every setup in one write', () => {
  updateAccount(() => {
    const a = twoStarted()
    return { ...a, setups: a.setups.map(discovering) }
  })
  expect(getAccount().setups.map(({ discovery }) => discovery)).toMatchObject([
    { status: 'running', ticks: 0 }, { status: 'running', ticks: 0 },
  ])
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  updateEverySetup(advance)

  expect(getAccount().setups.map(({ discovery }) => discovery.ticks)).toEqual([1, 1])
  expect(listener).toHaveBeenCalledTimes(1)
  expect(setItem).toHaveBeenCalledTimes(1)
  unsubscribe()
})

test('updateEverySetup that changes no setup writes nothing', () => {
  updateAccount(twoStarted)
  const account = getAccount()
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  updateEverySetup(startSetup) // both are started already

  expect(listener).not.toHaveBeenCalled()
  expect(setItem).not.toHaveBeenCalled()
  expect(getAccount()).toBe(account)
  unsubscribe()
})

// The setups share the profiles, and each setup's write puts back the ones its view holds. So each
// setup is shown the profiles as the setups before it in the same write left them, and the second
// setup's change, which has nothing to do with profiles, does not undo the first's.
test('updateEverySetup keeps a profile an earlier setup saved in the same write', () => {
  updateAccount(twoStarted)
  const seen: Record<string, CustomizedProfile>[] = []

  updateEverySetup((s) => {
    seen.push(s.profiles.customized)
    return s.id === 'setup-1' ? saveCustomizedProfile(s, 'ruckus-icx', RUCKUS) : connectInRegion(s)
  })

  expect(seen).toEqual([{}, { 'ruckus-icx': RUCKUS }])
  expect(getAccount().localProfiles).toEqual({ 'ruckus-icx': RUCKUS })
  expect(getAccount().setups[1].machines).toHaveLength(1)
  expect(getState().profiles.customized).toEqual({ 'ruckus-icx': RUCKUS })
})

// Round 1 saved its one setup under this key, and the account is saved under it now, so a customer
// coming back keeps their setup: the load reads a save of the old shape as the first setup.
test('saves the account under the same key', () => {
  updateState(startSetup)

  expect(NETWORK_AGENT_KEY).toBe('onboarding.networkAgent.v1')
  expect(JSON.parse(localStorage.getItem('onboarding.networkAgent.v1') ?? '{}')).toEqual({
    ...initialAccount(), setups: [startSetup(initialState())],
  })
})

test('Reset clears every setup', () => {
  updateAccount(twoStarted)
  updateState((s) => saveCustomizedProfile(s, 'ruckus-icx', RUCKUS))

  resetNetworkAgent()

  expect(getAccount()).toEqual(initialAccount())
  expect(getState()).toEqual(initialState())
  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

function SetupName() {
  return <p>{useNetworkAgent().name}</p>
}

test('useNetworkAgent follows the pick', () => {
  updateAccount(twoStarted)
  render(<SetupName />)
  expect(screen.getByText('Acme Retail – Production')).toBeInTheDocument()

  act(() => updateAccount((a) => pickSetup(a, 'setup-2')))

  expect(screen.getByText('Acme Retail – Lab')).toBeInTheDocument()
  expect(screen.queryByText('Acme Retail – Production')).not.toBeInTheDocument()
})

function SetupNames() {
  return <p>{useNetworkAgentAccount().setups.map(({ name }) => name).join(', ')}</p>
}

test('useNetworkAgentAccount re-renders when the account changes', () => {
  render(<SetupNames />)
  expect(screen.getByText('Acme Retail – Production')).toBeInTheDocument()

  act(() => updateAccount(twoStarted))

  expect(screen.getByText('Acme Retail – Production, Acme Retail – Lab')).toBeInTheDocument()
})
