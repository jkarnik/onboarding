import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { machineRows } from '../logic/fleet'
import { UPGRADE_VERSION, machineUpgradeStatus, upgradeAll } from '../logic/upgrade'
import { AlertRow } from './AlertRow'

// The Overview's banner for a new version of the Network Agent (step 7): "Network Agent 2.4.1 is
// available", with "Upgrade all" beside it. It shows while at least one machine can still be
// upgraded: the new version is on offer, and that machine has not been upgraded, is not being
// upgraded and is not waiting for its turn. "Upgrade all" queues every such machine, and the upgrade
// rolls from one machine to the next, as the Machines table shows. The machines are then all
// upgraded, being upgraded or waiting, so none can be upgraded any more and the banner goes. A
// machine that joins later is on the new version already, so it does not bring the banner back.
// Before the version is offered, once every machine has it, and while no machine has joined, the
// banner is not there at all.
export function UpgradeBanner() {
  const state = useNetworkAgent()
  const onOffer = machineRows(state).some(
    ({ name }) => machineUpgradeStatus(state, name) === 'available',
  )
  if (!onOffer) return null
  return (
    <AlertRow action={<Button onClick={() => updateState(upgradeAll)}>Upgrade all</Button>}>
      {`Network Agent ${UPGRADE_VERSION} is available`}
    </AlertRow>
  )
}
