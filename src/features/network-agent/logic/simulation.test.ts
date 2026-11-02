import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS } from '../data/profiles'
import type { NetworkAgentState } from '../types'
import { skipDiscovery, startDiscovery } from './discovery'
import { collectorStatuses, startMonitoring } from './golive'
import { advanceInstall, connectAgentNow, preflightDone } from './install'
import { fillSampleMonitor } from './monitor'
import { startSetup } from './setup'
import { TICK_MS, advance } from './simulation'

test('advance is a no-op when idle and ticks the install otherwise', () => {
  expect(TICK_MS).toBe(500)

  // Idle: an empty demo and a live demo come back as the same object, so the store skips the write.
  const empty = initialState()
  expect(advance(empty)).toBe(empty)
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(advance(live)).toBe(live)

  // During setup each tick is one install tick.
  const started = startSetup(empty)
  const one = advance(started)
  expect(one.install.waitTicks).toBe(1)
  expect(one).toEqual(advanceInstall(started))
  expect(advance(one).install.waitTicks).toBe(2)
})

// Everything that takes time has finished: the preflight has its results, discovery is done and
// the draft of every model it finds is monitoring. The Linkwave is found by a scheduled discovery
// and not by this one, so it keeps waiting and holds nothing up.
const settled = (s: NetworkAgentState): boolean =>
  preflightDone(s) &&
  s.discovery.status === 'done' &&
  DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery').every(({ id }) => s.drafts[id].stage === 'monitoring')

test('advance settles once everything is done', () => {
  // A connected agent and the sample in step 2, with discovery started: the install, discovery and
  // draft steps of the chain all have work to do.
  let s = startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(initialState()))))
  expect(settled(s)).toBe(false)

  // The sample's 60 ticks of discovery are the longest wait. The cap is for a chain that never
  // settles, which fails the test and does not hang it.
  for (let i = 0; i < 500 && !settled(s); i++) s = advance(s)
  expect(settled(s)).toBe(true)

  // With nothing left to tick, the same object comes back, so the store skips the write that the
  // ticker would otherwise make every 500 ms for as long as the app is open.
  expect(advance(s)).toBe(s)
})

test('advance brings the collectors up along with everything else that ticks', () => {
  // Discovery is done, so monitoring can start while the drafts still have ticks to make.
  const sample = fillSampleMonitor(connectAgentNow(startSetup(initialState())))
  const started = startMonitoring(skipDiscovery(startDiscovery(sample)))
  expect(Object.values(started.golive.collectors)).toEqual([0, 0, 0])
  expect(started.drafts['ruckus-icx-8200-48pf'].stage).toBe('waiting')

  // One tick of the chain is a tick of the go-live part too, and of the drafts, which come before
  // it.
  const one = advance(started)
  expect(Object.values(one.golive.collectors)).toEqual([1, 1, 1])
  expect(one.drafts['ruckus-icx-8200-48pf'].stage).not.toBe('waiting')

  // Run on until a tick changes nothing. The drafts have finished, and the three collectors on the
  // first machine are running. The cap is for a chain that never settles, which fails the test.
  let s = one
  for (let i = 0; i < 500; i++) {
    const next = advance(s)
    if (next === s) break
    s = next
  }
  expect(DRAFT_MODELS.filter(({ foundBy }) => foundBy === 'discovery').every(({ id }) => s.drafts[id].stage === 'monitoring')).toBe(true)
  expect(Object.values(collectorStatuses(s)).slice(0, 3)).toEqual(['running', 'running', 'running'])
  expect(advance(s)).toBe(s)
})
