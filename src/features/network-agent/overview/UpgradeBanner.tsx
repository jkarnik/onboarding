import { useLayoutEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { machineRows } from '../logic/fleet'
import { UPGRADE_VERSION, machineUpgradeStatus, upgradeAll } from '../logic/upgrade'
import { AlertRow } from './AlertRow'

// The banner's row: the alert and, in it, the text in a status region, which `text` points to. The row is
// on the page for as long as the banner is, so the banner goes when the row unmounts. A focus on the text
// would then fall to the page, so the cleanup of the row's layout effect moves it to `focusGoesTo` if the
// text holds it, and leaves it alone if it is anywhere else. This is a component of its own because the
// cleanup of a component that unmounts runs while its text is still on the page and holding the focus.
// UpgradeBanner stays mounted when it renders nothing, and a cleanup of its own would find the row gone.
function BannerRow({ text, focusGoesTo, action, children }: {
  text: RefObject<HTMLDivElement>
  focusGoesTo?: RefObject<HTMLElement>
  action?: ReactNode
  children: ReactNode
}) {
  useLayoutEffect(
    () => () => {
      if (text.current?.contains(document.activeElement)) focusGoesTo?.current?.focus()
    },
    [text, focusGoesTo],
  )
  return (
    <AlertRow action={action}>
      <div ref={text} role="status" tabIndex={-1}>{children}</div>
    </AlertRow>
  )
}

// The Overview's banner for a new version of the Network Agent (step 7). What it says follows the
// machines that have joined, by their status in the upgrade (machineUpgradeStatus, in the logic):
// - While some machine is upgrading or waiting for its turn, however the roll was started, by
//   "Upgrade all" or by one machine's own "Upgrade": "Upgrading to 2.4.1…", with no button. The banner
//   stays for the whole roll. When it went at the press, the focus fell with the button, the alerts
//   below moved up under the second click of a double-click, and the press had no answer.
// - Otherwise, while some machine can still be upgraded: "Network Agent 2.4.1 is available", with
//   "Upgrade all" beside it. It comes back after a roll if a machine is still on the old version,
//   because only some were upgraded, one by one. A machine that has stopped responding (its row reads
//   Offline) can't be upgraded until it is replaced, so it is not one of them: "Upgrade all" would do
//   nothing for it.
// - Otherwise nothing: before the version is offered, while no machine has joined, and once every
//   machine that responds runs the new version.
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
// leave the focus alone, and so does a machine that stops responding: it is no press, so it stays in
// that count, though it does not keep the banner up. As in StepGoLive's `Started`, a layout effect moves
// the focus as soon as the button is gone, before the browser can drop it, and a ref holds the count
// from before. The focus moves only when it has been dropped, that is when it is on the page's body: a
// button that left the page took it there. A focus anywhere else is left alone. A replacement that joins
// with the banner up is on the new version, so one machine fewer can be upgraded, but that is no press;
// the panel above has put the focus on its "Restored from…" line, and the banner leaves it there.
//
// The banner goes when the roll ends with no machine left to upgrade, and the focus the press left on its
// text would fall to the page. So when the banner goes while its text holds the focus, the focus moves to
// `focusGoesTo`, which the page sets to the heading of the Machines table, where the roll showed (see
// BannerRow). A focus anywhere else stays where it is, and a banner that is given no element moves none.
export function UpgradeBanner({ focusGoesTo }: { focusGoesTo?: RefObject<HTMLElement> }) {
  const state = useNetworkAgent()
  const rows = machineRows(state)
  const statuses = rows.map(({ name }) => machineUpgradeStatus(state, name))
  const rolling = statuses.some((status) => status === 'upgrading' || status === 'queued')
  const available = statuses.filter((status) => status === 'available').length
  // A machine that has stopped responding (its row reads Offline) can't be upgraded until it is replaced,
  // so it can't keep the banner up: "Upgrade all" would have nothing to do for it. It stays in `available`,
  // which only moves the focus, as a failure is no press.
  const canUpgrade = statuses.some((status, i) => status === 'available' && rows[i].status !== 'Offline')
  const text = useRef<HTMLDivElement>(null)
  const wasAvailable = useRef(available)

  useLayoutEffect(() => {
    if (available < wasAvailable.current && document.activeElement === document.body) text.current?.focus()
    wasAvailable.current = available
  }, [available])

  if (!rolling && !canUpgrade) return null
  return (
    <BannerRow
      text={text}
      focusGoesTo={focusGoesTo}
      action={rolling ? undefined : <Button onClick={() => updateState(upgradeAll)}>Upgrade all</Button>}
    >
      {rolling ? `Upgrading to ${UPGRADE_VERSION}…` : `Network Agent ${UPGRADE_VERSION} is available`}
    </BannerRow>
  )
}
