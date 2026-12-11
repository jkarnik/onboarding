import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { credentialAlerts } from '../logic/credentialAlerts'
import type { CredentialAlert } from '../logic/credentialAlerts'
import { setupPath } from '../logic/setup'
import { LIVE_NOTES } from '../notes/liveNotes'
import { AlertRow } from './AlertRow'
import { DeviceList, SeeThem } from './ProblemList'

// The Overview's credential alerts (step 7): one row for each device whose credential has stopped
// working, or for the devices that changed the same way, with their count. When another of the
// credentials works, polling has carried on with it and the row says which, and there is nothing to do.
// When none works, SNMP polling has stopped, and the row ends with a link to the credentials: step 2's
// What to monitor, the page the setup summary's Edit of What to monitor opens. The words come from the
// logic. With no device to tell of there is no row, and so no room is taken. The credential alerts' note
// is pinned to the first row, so it is there while there is a row and once, however many devices there
// are to tell of.

// The words of the link, and the page it leads to, the same address as the setup summary's Edit link of
// What to monitor.
const CREDENTIALS_LABEL = 'Edit credentials'
const CREDENTIALS_PATH = setupPath('monitor')

// One alert: its sentence, and for a device that answers none the link, described by the sentence since
// a page can have more than one of them. An alert for several devices has "See them" beside it, which
// opens the list of their hostnames under the sentence, as a problem about devices does (ProblemRow).
function CredentialAlertRow({ alert }: { alert: Readonly<CredentialAlert> }) {
  const [open, setOpen] = useState(false)
  const textId = useId(), listId = useId()
  const { devices } = alert
  const seeThem = devices === undefined ? null : (
    <SeeThem
      count={devices.length} open={open} listId={listId} textId={textId}
      onToggle={() => setOpen(!open)}
    />
  )
  const link = alert.switched ? null : (
    <Link to={CREDENTIALS_PATH} aria-describedby={textId} style={buttonLinkStyle('primary')}>
      {CREDENTIALS_LABEL}
    </Link>
  )
  return (
    <AlertRow action={seeThem === null && link === null ? undefined : <>{seeThem}{link}</>}>
      <span id={textId}>{alert.text}</span>
      {devices !== undefined && <div id={listId}>{open && <DeviceList devices={devices} />}</div>}
    </AlertRow>
  )
}

// The rows of the alerts, one after the other, to stand among the other alerts. A fragment, not a box of
// its own, so that its rows keep the same gap between them as the others do.
export function CredentialAlerts() {
  return (
    <>
      {credentialAlerts(useNetworkAgent()).map((alert, i) => i === 0 ? (
        <Noted key={alert.deviceId} note={LIVE_NOTES.liveCredentialAlerts}>
          <CredentialAlertRow alert={alert} />
        </Noted>
      ) : (
        <CredentialAlertRow key={alert.deviceId} alert={alert} />
      ))}
    </>
  )
}
