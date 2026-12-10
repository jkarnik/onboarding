import { useId, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Noted } from '../../../components/notes/Noted'
import { Button } from '../../../components/ui/Button'
import { CopyButton } from '../../../components/ui/CopyButton'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { imageList } from '../logic/install'
import { UPGRADE_VERSION, machineUpgradeStatus, upgradeAll, upgradeBanner } from '../logic/upgrade'
import { LIVE_NOTES } from '../notes/liveNotes'
import { AlertRow } from './AlertRow'

// The banner's text is its first line, with no gap under it, and under it, in the grey of a hint, who
// runs a machine's work while it upgrades.
const TEXT: CSSProperties = { margin: 0 }
const STANDS_IN: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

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

// The Overview's banner for a new version of the Network Agent (step 7). What it says is the logic's
// (upgradeBanner, upgrade.ts), which follows the machines that have joined by their status in the
// upgrade (machineUpgradeStatus):
// - While some machine is upgrading or waiting for its turn: "Upgrading to 2.4.1…", with no button.
//   The banner stays for the whole roll. When it went at the press of "Upgrade all", the focus fell
//   with the button, the alerts below moved up under the second click of a double-click, and the
//   press had no answer.
// - Otherwise, while some machine can still be upgraded: "Network Agent 2.4.1 is available", with
//   "Upgrade all" beside it, the only way to start the roll. A machine that has stopped responding
//   can't be upgraded until it is replaced, so it is not one of them: "Upgrade all" would do nothing
//   for it.
// - Otherwise nothing: before the version is offered, while no machine has joined, and once every
//   machine that responds runs the new version.
// Under the text, in both of the first two, goes the line that says who runs a machine's work while it
// upgrades: "nyc-netagent-23 stands in for each machine while it upgrades.", or "Each machine's work
// pauses while it upgrades." when no failover machine can stand in. It names the failover machine
// whoever is being upgraded, so it reads the same through the whole roll.
// With the company's registry the offer reads "Version 2.4.1 is available. Copy its 2 images into
// <address>, then start the upgrade.", with "Copy the list" beside "Upgrade all", for as long as it
// stands, whether its images are all in the registry or not. While a version's images are not
// (waitingForImages), "Upgrade all" stays off, and a line under the text, "Waiting for the images in your
// registry (1 of 2 found)", says why, carries the note about the wait, and is what describes the off
// button to a screen reader; once both are found the line goes and the button comes on. With New Relic's
// registry the banner is the one above, with no list to copy, and it never waits.
// With New Relic's registry a machine that joins after the offer is on the new version already, so it is
// not offered the upgrade and does not bring the banner back; with the company's registry it joins on the
// version the others run (joinsOnNewVersion) and is upgraded like them. The banner shows no count such as
// "2 of 3 upgraded": the machines that are done include those that joined on the new version, so they are
// not the ones the roll has moved. The Machines table shows how far the roll has come.
//
// The words are in a status region, so a screen reader announces them when the offer gives way to
// "Upgrading to 2.4.1…". The region takes the focus by script and is no stop on the Tab key
// (`tabIndex={-1}`).
//
// The button that is pressed leaves the page with the focus, "Upgrade all" from the banner, so the
// focus moves to the banner's text and a keyboard user keeps their place. A press is what hands
// machines to the roll, so it is what makes fewer machines able to be upgraded, and that count moves
// the focus. The offer, which makes more machines able to be upgraded, and a page that opens in the
// middle of a roll leave the focus alone, and so does a machine that stops responding: it is no press,
// so it stays in that count, though it does not keep the banner up. As in StepGoLive's `Started`, a
// layout effect moves the focus as soon as the button is gone, before the browser can drop it, and a ref
// holds the count from before. The focus moves only when it has been dropped, that is when it is on the
// page's body: a button that left the page took it there. A focus anywhere else is left alone. A
// replacement that joins with the banner up can be on the new version (with New Relic's registry), so
// one machine fewer can be upgraded, but that is no press; the panel above has put the focus on its
// "Restored from…" line, and the banner leaves it there.
//
// The banner goes when the roll ends with no machine left to upgrade, and the focus the press left on its
// text would fall to the page. So when the banner goes while its text holds the focus, the focus moves to
// `focusGoesTo`, which the page sets to the heading of the Machines table, where the roll showed (see
// BannerRow). A focus anywhere else stays where it is, and a banner that is given no element moves none.
export function UpgradeBanner({ focusGoesTo }: { focusGoesTo?: RefObject<HTMLElement> }) {
  const state = useNetworkAgent()
  const waitingId = useId()
  const banner = upgradeBanner(state)
  // Every machine that can still be upgraded, one that has stopped responding too: it can't keep the
  // banner up (upgradeBanner leaves it out), but it stays in this count, which only moves the focus,
  // as a failure is no press.
  const available = state.machines.filter(
    ({ name }) => machineUpgradeStatus(state, name) === 'available',
  ).length
  const text = useRef<HTMLDivElement>(null)
  const wasAvailable = useRef(available)

  useLayoutEffect(() => {
    if (available < wasAvailable.current && document.activeElement === document.body) text.current?.focus()
    wasAvailable.current = available
  }, [available])

  if (banner === null) return null
  return (
    <BannerRow
      text={text}
      focusGoesTo={focusGoesTo}
      action={banner.rolling ? undefined : (
        <>
          {banner.imagesToCopy && (
            <CopyButton text={imageList(UPGRADE_VERSION)} label="Copy the list" />
          )}
          <Button
            disabled={banner.waiting !== null}
            aria-describedby={banner.waiting !== null ? waitingId : undefined}
            onClick={() => updateState(upgradeAll)}
          >
            Upgrade all
          </Button>
        </>
      )}
    >
      <p style={TEXT}>{banner.text}</p>
      {banner.waiting !== null && (
        <Noted note={LIVE_NOTES.liveUpgradeImages}>
          <p id={waitingId} style={STANDS_IN}>{banner.waiting}</p>
        </Noted>
      )}
      <p style={STANDS_IN}>{banner.standIn}</p>
    </BannerRow>
  )
}
