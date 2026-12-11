import { useId } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Noted } from '../../../components/notes/Noted'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { useNetworkAgent } from '../data/networkAgentStore'
import { secretAlerts } from '../logic/secretAccess'
import type { SecretAlert } from '../logic/secretAccess'
import { setupPath } from '../logic/setup'
import { LIVE_NOTES } from '../notes/liveNotes'
import { AlertRow } from './AlertRow'
import { namesKept } from './namesKept'

// The Overview's alert for a secret that machines can't read (the Demo's "A machine can't read a secret"):
// one row for each secret kept in a secret manager that the devices of cut-off machines answered to. The
// row says which machines can't read it and from where, what their devices answer to now, and what to
// check, one line under the other, and ends with a link to the credentials: step 2's What to monitor,
// where the credential's place is kept, the page the setup summary's Edit of What to monitor opens. The
// words come from the logic (secretAlerts), which also gives the fleet's problem its headline, so the
// row and the problem say the same thing once each. With no machine to tell of there is no row, and so
// no room is taken. The alerts' note is pinned to the first row, as the credential alerts' is
// (CredentialAlerts), so it is there while there is a row and once, however many secrets there are.

// The words of the link and the page it leads to, as the credential alerts' link has them
// (CredentialAlerts): the page of the setup summary's Edit link of What to monitor.
const CREDENTIALS_LABEL = 'Edit credentials'
const CREDENTIALS_PATH = setupPath('monitor')

// A line is a paragraph with no gap around it of its own; the lines after the first stand a little apart.
const LINE: CSSProperties = { margin: 0 }
const LATER_LINE: CSSProperties = { margin: '4px 0 0' }

// One alert: its lines, the first of which describes the link, since a page can have more than one of them.
function SecretAlertRow({ alert }: { alert: Readonly<SecretAlert> }) {
  const headlineId = useId()
  const link = (
    <Link to={CREDENTIALS_PATH} aria-describedby={headlineId} style={buttonLinkStyle('primary')}>
      {CREDENTIALS_LABEL}
    </Link>
  )
  return (
    <AlertRow action={link}>
      {alert.lines.map((line, i) => (
        <p key={i} id={i === 0 ? headlineId : undefined} style={i === 0 ? LINE : LATER_LINE}>
          {namesKept(line, alert.machines)}
        </p>
      ))}
    </AlertRow>
  )
}

// The rows of the alerts, one after the other, to stand among the other alerts. A fragment, not a box of
// its own, so that its rows keep the same gap between them as the others do. Two alerts can share a
// credential's id (two clusters' own lists number theirs alike), so a row's key has its place in the list
// as well.
export function SecretAlerts() {
  return (
    <>
      {secretAlerts(useNetworkAgent()).map((alert, i) => i === 0 ? (
        <Noted key={`${alert.credentialId} ${i}`} note={LIVE_NOTES.liveSecretAccess}>
          <SecretAlertRow alert={alert} />
        </Noted>
      ) : (
        <SecretAlertRow key={`${alert.credentialId} ${i}`} alert={alert} />
      ))}
    </>
  )
}
