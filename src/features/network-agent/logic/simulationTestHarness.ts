import type { NetworkAgentState } from '../types'
import { advance } from './simulation'

// Support for tests that run the demo's ticker. Only tests import this file.

// Ticks the whole demo (`advance`) until a tick changes nothing, so that what is left to change is
// what the test does next. The cap is for a demo that never settles, which fails the test and does
// not hang it.
export function settle(s: NetworkAgentState): NetworkAgentState {
  let now = s
  for (let i = 0; i < 500; i++) {
    const next = advance(now)
    if (next === now) return now
    now = next
  }
  throw new Error('the demo never settled')
}
