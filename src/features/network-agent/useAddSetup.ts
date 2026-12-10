import { useNavigate } from 'react-router-dom'
import { updateAccount } from './data/networkAgentStore'
import { SETUP_STEPS, setupPath } from './logic/setup'
import { startNewSetup } from './logic/setups'

// What adds a setup, for the two places that do: the picker's Add a setup and the Integrations
// catalog's Network Agent tile. It starts a new setup (the account's first when it has none, otherwise
// another, which startNewSetup also picks) and opens its step 1. The setup is saved before the router
// moves, because a step of a setup that has not started sends the customer back to the Overview. It
// pushes and does not replace, as Start setup does, so the browser's Back from step 1 returns to the
// page the customer was on.
export function useAddSetup(): () => void {
  const navigate = useNavigate()
  return () => {
    updateAccount(startNewSetup)
    navigate(setupPath(SETUP_STEPS[0].key))
  }
}
