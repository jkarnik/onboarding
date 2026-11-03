import type { NetworkAgentState } from '../types'
import { addMachine } from './machines'

// States and small helpers that several tests build the same way, kept here once. Only tests import
// this module, and nothing in the app does. It is not a test itself, so the test runner does not pick
// it up.

// The same demo with `more` machines joined beside the ones it has.
export function withMachines(state: NetworkAgentState, more: number): NetworkAgentState {
  let joined = state
  for (let i = 0; i < more; i++) joined = addMachine(joined)
  return joined
}
