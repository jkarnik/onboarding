import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { applyLiveMonitor } from './discovery'
import { startMonitoring } from './golive'
import { setupHistory } from './history'
import { setFlowRate, setSyslogRate } from './monitor'
import { readyToStart, recorded } from './testStates'
import type { Change } from './testStates'

// The expected flow and syslog volumes are a kind of change to the saved setup: each time step 2 is saved
// after go live with another number for a listener that is on, the history adds "Expected flow: 12,000 →
// 15,000 records a second", from the volume it was saved with to the one it is saved with now (the same
// words as the line under step 2's button). The tests run on the presenter's sample, whose step 2 expects
// 12,000 flow records and 3,000 syslog messages a second, and save step 2 as its button does
// (applyLiveMonitor), through the recorder as the store does.

beforeEach(() => localStorage.clear())

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The sample once monitoring has started, with its first versions. States are never changed, so the tests
// share it.
const live = recorded(readyToStart(), startMonitoring)
const before = setupHistory(live)

// A save of step 2 once live: the edits are laid over its answers, in turn, and then applied.
function save(...edits: Change[]): Change {
  return (s) => applyLiveMonitor(edits.reduce((step2, edit) => edit(step2), s))
}

// The volumes as the customer types them in step 2.
const flowRate = (text: string): Change => (s) => setFlowRate(s, text)
const syslogRate = (text: string): Change => (s) => setSyslogRate(s, text)

test('a saved volume change adds a version', () => {
  const raised = recorded(live, save(flowRate('15,000')))

  expect(setupHistory(raised).slice(-1)).toEqual([{
    version: before.length + 1, what: 'Expected flow: 12,000 → 15,000 records a second', when: 'today',
  }])
  // The versions before it keep their numbers, texts and dates.
  expect(setupHistory(raised).slice(0, before.length)).toEqual(before)
  // Syslog counts messages, a number typed without its comma reads as the number it is, and each listener
  // has a version of its own.
  const both = recorded(raised, save(syslogRate('4000')))
  expect(whats(both).slice(before.length)).toEqual([
    'Expected flow: 12,000 → 15,000 records a second', 'Expected syslog: 3,000 → 4,000 messages a second',
  ])
})
