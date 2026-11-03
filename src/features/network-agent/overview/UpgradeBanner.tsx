import { useLayoutEffect, useRef } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { machineRows } from '../logic/fleet'
import { UPGRADE_VERSION, machineUpgradeStatus, upgradeAll } from '../logic/upgrade'
import { AlertRow } from './AlertRow'

// The Overview's banner for a new version of the Network Agent (step 7). What it says follows the
// machines that have joined, by their status in the upgrade (machineUpgradeStatus, in the logic):
// - While some machine is upgrading or waiting for its turn, however the roll was started, by
//   "Upgrade all" or by one machine's own "Upgrade": "Upgrading to 2.4.1…", with no button. The banner
//   stays for the whole roll. When it went at the press, the focus fell with the button, the alerts
//   below moved up under the second click of a double-click, and the press had no answer.
// - Otherwise, while some machine can still be upgraded: "Network Agent 2.4.1 is available", with
//   "Upgrade all" beside it. It comes back after a roll if a machine is still on the old version,
//   because only some were upgraded, one by one.
// - Otherwise nothing: before the version is offered, while no machine has joined, and once every
//   machine runs the new version.
// A machine that joins after the offer is on the new version already, so it is not offered the upgrade
// and does not bring the banner back. The banner shows no count such as "2 of 3 upgraded": the machines
// that are done include those that joined on the new version, so they are not the ones the roll has
// moved. The Machines table shows how far the roll has come.
//
// The words are in a status region, so a screen reader announces them when the offer gives way to
// "Upgrading to 2.4.1…". The region takes the focus by script and is no stop on the Tab key
// (`tabIndex={-1}`).
//
// The button that is pressed leaves the page with the focus, "Upgrade all" from the banner and a
// machine's "Upgrade" from the table, so the focus moves to the banner's text and a keyboard user keeps
// their place. A press is what hands machines to the roll, so it is what makes fewer machines able to
// be upgraded, and that count moves the focus, not whether a roll is under way: an "Upgrade" pressed in
// the table while another machine is upgrading finds the banner saying the same before and after. The
// offer, which makes more machines able to be upgraded, and a page that opens in the middle of a roll
// leave the focus alone. As in StepGoLive's actions, a layout effect moves the focus as soon as the
// button is gone, before the browser can drop it, and a ref holds the count from before.
export function UpgradeBanner() {
  const state = useNetworkAgent()
  const statuses = machineRows(state).map(({ name }) => machineUpgradeStatus(state, name))
  const rolling = statuses.some((status) => status === 'upgrading' || status === 'queued')
  const available = statuses.filter((status) => status === 'available').length
  const text = useRef<HTMLDivElement>(null)
  const wasAvailable = useRef(available)

  useLayoutEffect(() => {
    if (available < wasAvailable.current) text.current?.focus()
    wasAvailable.current = available
  }, [available])

  if (!rolling && available === 0) return null
  return (
    <AlertRow
      action={rolling ? undefined : <Button onClick={() => updateState(upgradeAll)}>Upgrade all</Button>}
    >
      <div ref={text} role="status" tabIndex={-1}>
        {rolling ? `Upgrading to ${UPGRADE_VERSION}…` : `Network Agent ${UPGRADE_VERSION} is available`}
      </div>
    </AlertRow>
  )
}
