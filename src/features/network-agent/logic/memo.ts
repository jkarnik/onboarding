import type { NetworkAgentState } from '../types'

// Step 4 asks the same questions about the same state again and again, as a screen does on every
// render, and each one is a pass over the 9,870 devices found. So a question is worked out once for
// each state and then looked up.

// Remembers what `compute` gives for a state, so asking again about the same state costs a lookup
// and not another pass over the devices. A state is never changed once it is made, and the memory
// of it goes when the state does. It goes by the state object and not by what is in it, so the
// next state a reducer makes is worked out on its own, and an equal copy of a state is not the
// state. Whatever comes back is remembered, `null` and 0 and `undefined` too, and a `compute` that
// throws leaves nothing behind. Every call makes a memo of its own.
//
// The result is the one object every caller of the same state gets. Give `compute` a read-only
// return type, so that no caller can change what the next one is handed.
export function oncePerState<T>(
  compute: (s: NetworkAgentState) => T,
): (s: NetworkAgentState) => T {
  // The result is kept in a box, so that a result of `undefined` is still told from no result.
  const known = new WeakMap<NetworkAgentState, { result: T }>()
  return (s) => {
    let kept = known.get(s)
    if (kept === undefined) {
      kept = { result: compute(s) }
      known.set(s, kept)
    }
    return kept.result
  }
}
