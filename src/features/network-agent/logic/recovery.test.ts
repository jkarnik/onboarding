import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { REPLACEMENT_TOKEN, setShareWithSupport } from './recovery'

// "Share with New Relic Support" is the one answer in the recovery state that the customer gives
// on their own. It is off until they turn it on, and it is kept with the rest of the recovery state.

// A demo in the middle of a recovery: -02 has stopped responding and its replacement is waiting.
const recovering = (): NetworkAgentState => ({
  ...initialState(),
  recovery: {
    failed: ['nyc-netagent-02'],
    replacing: { name: 'nyc-netagent-02', token: REPLACEMENT_TOKEN, ticks: 2 },
    shareWithSupport: false,
    restored: 7,
  },
})

test('sharing with Support is off until the customer turns it on', () => {
  expect(initialState().recovery.shareWithSupport).toBe(false)
  expect(setShareWithSupport(initialState(), true).recovery.shareWithSupport).toBe(true)
})

test('turning it on and off changes that one answer and nothing else', () => {
  const off = initialState()
  const on = setShareWithSupport(off, true)

  expect(on).not.toBe(off)
  expect(on.recovery).toEqual({ ...off.recovery, shareWithSupport: true })
  expect({ ...on, recovery: off.recovery }).toEqual(off)
  expect(setShareWithSupport(on, false)).toEqual(off)
  // The state it was given is not changed, and the parts it did not touch are shared.
  expect(off.recovery.shareWithSupport).toBe(false)
  expect(on.monitor).toBe(off.monitor)
  expect(on.machines).toBe(off.machines)
})

test('it keeps the failed machines, the replacement and the restored version', () => {
  const s = recovering()

  expect(setShareWithSupport(s, true).recovery).toEqual({ ...s.recovery, shareWithSupport: true })
})

test.each([true, false])('the very state comes back when the answer is %s already', (answer) => {
  const s: NetworkAgentState = {
    ...recovering(), recovery: { ...recovering().recovery, shareWithSupport: answer },
  }

  expect(setShareWithSupport(s, answer)).toBe(s)
})
