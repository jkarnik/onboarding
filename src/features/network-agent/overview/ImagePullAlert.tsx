import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties, RefObject } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { imagePullAlert, retryImagePull } from '../logic/upgrade'
import { AlertRow } from './AlertRow'
import { namesKept } from './namesKept'

// The alert's sentence, with no gap around it: the row has its own room.
const TEXT: CSSProperties = { margin: 0 }

// The Overview's alert for a machine that can't get an image from the company's registry (step 7), such
// as "nyc-netagent-02 can't get Network Agent 2.4.1 from your registry. Check that the image is there and
// that this machine can sign in to the registry.", with "Try again" beside it. The words are the logic's
// (imagePullAlert, upgrade.ts), and the machine's name is kept on one line. "Try again" clears the
// failure (retryImagePull), so the roll that waited at the machine goes on and the alert goes with it.
// With no machine that can't get an image there is no row, and no room is taken.
//
// The sentence is in a status region, so a screen reader announces it when the alert comes. "Try again"
// goes off the page with the row, and the focus with it, so, as in the recovery panel and the upgrade
// banner, the alert moves the focus itself: to `focusGoesTo`, which the page sets to the heading of the
// Machines table, where the roll goes on. A layout effect moves it as soon as the row is gone, before the
// browser can drop it, and only after a press of "Try again" (the ref `pressed`), and only if the focus
// has been dropped, that is when it is on the page's body: an alert that goes any other way, as when the
// machine stops responding, and a focus anywhere else are left alone.
export function ImagePullAlert({ focusGoesTo }: { focusGoesTo?: RefObject<HTMLElement> }) {
  const alert = imagePullAlert(useNetworkAgent())
  const hasAlert = alert !== null
  const hadAlert = useRef(hasAlert)
  const pressed = useRef(false)

  useLayoutEffect(() => {
    if (!hasAlert && hadAlert.current && pressed.current && document.activeElement === document.body) {
      focusGoesTo?.current?.focus()
    }
    if (!hasAlert) pressed.current = false
    hadAlert.current = hasAlert
  }, [hasAlert, focusGoesTo])

  if (alert === null) return null
  const tryAgain = () => {
    pressed.current = true
    updateState(retryImagePull)
  }
  return (
    <AlertRow action={<Button onClick={tryAgain}>Try again</Button>}>
      <p role="status" style={TEXT}>{namesKept(alert.text, [alert.machine])}</p>
    </AlertRow>
  )
}
