import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import { imagePullAlert, retryImagePull } from '../logic/upgrade'
import { AlertRow } from './AlertRow'
import { namesKept } from './namesKept'

// The alert's sentence, with no gap around it: the row has its own room.
const TEXT: CSSProperties = { margin: 0 }

// The Overview's alert for a machine that can't get an image from the company's registry (step 7), such
// as "nyc-netagent-02 can't get kTranslate 2.4.1 from your registry. Check that the image is there and
// that this machine can sign in to the registry.", with "Try again" beside it. The words are the logic's
// (imagePullAlert, upgrade.ts), and the machine's name is kept on one line. "Try again" clears the
// failure (retryImagePull), so the roll that waited at the machine goes on and the alert goes with it.
// With no machine that can't get an image there is no row, and no room is taken.
export function ImagePullAlert() {
  const alert = imagePullAlert(useNetworkAgent())
  if (alert === null) return null
  return (
    <AlertRow action={<Button onClick={() => updateState(retryImagePull)}>Try again</Button>}>
      <p style={TEXT}>{namesKept(alert.text, [alert.machine])}</p>
    </AlertRow>
  )
}
