import { useEffect } from 'react'
import { updateState } from './data/networkAgentStore'
import { TICK_MS, advance } from './logic/simulation'

// The Network Agent's clock. It is meant to be mounted once for the whole app, as the feature's
// `background` component, so the simulation keeps running while the customer moves between
// pages. A tick with nothing to do returns the same state, which the store skips, so an idle
// demo writes nothing.
export function NetworkAgentRuntime(): null {
  useEffect(() => {
    const timer = setInterval(() => updateState(advance), TICK_MS)
    return () => clearInterval(timer)
  }, [])
  return null
}
