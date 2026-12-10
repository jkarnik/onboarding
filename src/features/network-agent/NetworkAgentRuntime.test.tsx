import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { initialAccount } from './data/initialState'
import {
  NETWORK_AGENT_KEY, getAccount, getState, updateAccount, updateSetup, updateState,
} from './data/networkAgentStore'
import { startRoles } from './logic/containers'
import { CONNECT_AFTER_TICKS, markCopied, setInstallRegion } from './logic/install'
import { startSetup } from './logic/setup'
import { pickSetup, startNewSetup, withSetup } from './logic/setups'
import { TICK_MS } from './logic/simulation'
import { readyToStart, recorded, settle } from './logic/testStates'
import { UPGRADE_TICKS, UPGRADE_VERSION, offerUpgrade, upgradeAll } from './logic/upgrade'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'

beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

// Lets the fake clock run for `ms`, inside act so React sees the store change.
function pass(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

test('ticks the simulation while mounted', () => {
  vi.useFakeTimers()
  // The wait for the agent is counted from Copy, once a region is picked, so the install command has been
  // copied in one.
  updateState((s) => markCopied(setInstallRegion(startSetup(s), 'US')))
  const { unmount } = render(<NetworkAgentRuntime />)

  // One tick short of the connect: the wait has been counted, and no machine has appeared.
  pass(TICK_MS * (CONNECT_AFTER_TICKS - 1))
  expect(getState().install.waitTicks).toBe(CONNECT_AFTER_TICKS - 1)
  expect(getState().machines).toEqual([])

  // The last tick connects the first machine.
  pass(TICK_MS)
  expect(getState().machines[0].name).toBe('nyc-netagent-01')

  // Unmounting stops the ticker: more time passes and the saved state stays the same object.
  const connected = getState()
  unmount()
  pass(TICK_MS * 4)
  expect(getState()).toBe(connected)
})

test('an empty demo ticks without writing anything', () => {
  vi.useFakeTimers()
  render(<NetworkAgentRuntime />)

  pass(TICK_MS * 4)

  expect(localStorage.getItem(NETWORK_AGENT_KEY)).toBeNull()
})

// The setups the customer is not looking at carry on too: a machine joins a setup whether or not it
// is the one picked.
test('ticks every setup, not only the picked one', () => {
  vi.useFakeTimers()
  const account = pickSetup(startNewSetup(startNewSetup(initialAccount())), 'setup-1')
  // Both setups have a region and have had their install command copied, so both are counting down to
  // their agent.
  updateAccount(() => ({
    ...account, setups: account.setups.map((s) => markCopied(setInstallRegion(s, 'US'))),
  }))
  render(<NetworkAgentRuntime />)

  pass(TICK_MS * CONNECT_AFTER_TICKS)

  expect(getState().id).toBe('setup-1')
  expect(getAccount().setups.map(({ id, machines }) => [id, machines.length])).toEqual([
    ['setup-1', 1], ['setup-2', 1],
  ])
})

// A setup's history is of what happened in it, whichever setup is picked when it happens. The first
// setup's machine finishes its upgrade while the second is the one picked, and the version goes into
// the first's history, past the recorder, and not into the second's.
test("a tick in a live setup that isn't picked records history in that setup", () => {
  vi.useFakeTimers()
  // Two setups that have gone live as the store records it, so each history holds the ten versions up
  // to "Started monitoring". startNewSetup leaves the second picked.
  const live = recorded(settle(readyToStart()), startRoles)
  const account = startNewSetup(startNewSetup(initialAccount()))
  updateAccount(() =>
    account.setups.reduce((a, { id, name }) => withSetup(a, { ...live, id, name }), account),
  )
  // The Demo's "Offer an upgrade" and the fleet's "Upgrade all", in the first setup, which starts the
  // roll. The ticks finish it.
  updateSetup('setup-1', (s) => upgradeAll(offerUpgrade(s)))
  const [firstSaved, secondSaved] = getAccount().setups
  expect(getAccount().pickedId).toBe('setup-2')
  expect(firstSaved.upgrade.current).not.toBeNull()
  render(<NetworkAgentRuntime />)

  pass(TICK_MS * UPGRADE_TICKS)

  const [first, second] = getAccount().setups
  const log = firstSaved.history.versions
  expect(first.history.versions).toHaveLength(log.length + 1)
  expect(first.history.versions.slice(0, log.length)).toEqual(log)
  expect(first.history.versions[log.length]).toMatchObject({
    step: 'upgraded', what: `Upgraded to ${UPGRADE_VERSION}`,
  })
  expect(second.history).toEqual(secondSaved.history)
})
