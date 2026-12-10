import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import {
  NETWORK_AGENT_KEY, getAccount, getState, resetNetworkAgent, subscribe, updateAccount,
  updateEverySetup, updateSetup, updateState, useNetworkAgent, useNetworkAgentAccount,
} from './networkAgentStore'
import { initialAccount, initialState } from './initialState'
import { startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { saveCustomizedProfile } from '../logic/profileEditor'
import { startSetup } from '../logic/setup'
import { pickSetup, startNewSetup } from '../logic/setups'
import { advance } from '../logic/simulation'
import { connectInRegion, filledSample } from '../logic/testStates'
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

// The picked setup's pages render from getState(), so a change somewhere else must not hand them a
// new object: a setup's view is kept until that setup, or the profiles the setups share, change.
test("another setup's change keeps the picked view", () => {
  updateAccount(twoStarted) // the first setup is picked
  const view = getState()

  updateSetup('setup-2', connectAgentNow)

  expect(getAccount().setups[1].machines).toHaveLength(1)
  expect(getState()).toBe(view)

  // Picking the other setup and then this one again changes neither.
  updateAccount((a) => pickSetup(a, 'setup-2'))
  updateAccount((a) => pickSetup(a, 'setup-1'))
  expect(getState()).toBe(view)

  updateState(connectAgentNow) // a change in the picked setup itself
  const connected = getState()
  expect(connected).not.toBe(view)
  expect(connected.machines).toHaveLength(1)

  // The profiles are the account's, so one saved in the other setup is in this view as well.
  updateSetup('setup-2', (s) => saveCustomizedProfile(s, 'ruckus-icx', RUCKUS))
  expect(getState()).not.toBe(connected)
  expect(getState().profiles.customized).toEqual({ 'ruckus-icx': RUCKUS })
})

// What the kept view is for: React is handed the same object, so the page is not rendered again.
function RenderProbe({ onRender }: { onRender: () => void }) {
  onRender()
  return <p>{useNetworkAgent().name}</p>
}

test("a page on the picked setup is not rendered again by another setup's change", () => {
  updateAccount(twoStarted)
  const onRender = vi.fn()
  render(<RenderProbe onRender={onRender} />)
  expect(onRender).toHaveBeenCalledTimes(1)

  act(() => updateSetup('setup-2', connectAgentNow))
  expect(onRender).toHaveBeenCalledTimes(1)

  act(() => updateState(connectAgentNow))
  expect(onRender).toHaveBeenCalledTimes(2)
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

test('updateSetup changes only that setup', () => {
  updateAccount(twoStarted) // the first setup is picked
  updateState((s) => saveCustomizedProfile(s, 'ruckus-icx', RUCKUS))
  const [production, lab] = getAccount().setups
  const seen: NetworkAgentState[] = []

  updateSetup('setup-2', (s) => {
    seen.push(s)
    return connectAgentNow(s)
  })

  const [first, second] = getAccount().setups
  expect(first).toBe(production) // the other setup keeps its object
  expect(second).not.toBe(lab)
  expect(second.machines).toHaveLength(1)
  expect(getAccount().pickedId).toBe('setup-1') // and the pick stays where it was
  // fn is given the setup's view, which shows the profiles the setups share
  expect(seen).toHaveLength(1)
  expect(seen[0]).toMatchObject({ id: 'setup-2', name: 'Acme Retail – Lab' })
  expect(seen[0].profiles.customized).toEqual({ 'ruckus-icx': RUCKUS })
})

test('updateSetup writes nothing for an id no setup has or a view given back', () => {
  updateAccount(twoStarted)
  const account = getAccount()
  const listener = vi.fn()
  const unsubscribe = subscribe(listener)
  const setItem = vi.spyOn(Storage.prototype, 'setItem')

  updateSetup('setup-9', connectAgentNow)
  updateSetup('setup-2', (s) => s)

  expect(listener).not.toHaveBeenCalled()
  expect(setItem).not.toHaveBeenCalled()
  expect(getAccount()).toBe(account)
  unsubscribe()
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
const discovering = (s: NetworkAgentState): NetworkAgentState => startDiscovery(filledSample(s))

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

// Each setup's change is made on the view the store keeps for it, the one getState() and
// updateSetup are given too, so a write to the first setup does not hand the second a new view to
// start from.
test("updateEverySetup goes through each setup's view", () => {
  updateAccount(twoStarted) // the first setup is picked
  const production = getState()
  const labViews: NetworkAgentState[] = []
  updateSetup('setup-2', (s) => {
    labViews.push(s) // the second setup's view, handed back as it is
    return s
  })
  const seen: NetworkAgentState[] = []

  updateEverySetup((s) => {
    seen.push(s)
    return s.id === 'setup-1' ? connectAgentNow(s) : s
  })

  expect(seen).toHaveLength(2)
  expect(seen[0]).toBe(production)
  expect(seen[1]).toBe(labViews[0]) // although the first setup was written before it
  expect(getAccount().setups.map(({ machines }) => machines.length)).toEqual([1, 0])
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
