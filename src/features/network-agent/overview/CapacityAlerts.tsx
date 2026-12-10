import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { buttonLinkStyle } from '../../../components/ui/Button'
import { CopyButton } from '../../../components/ui/CopyButton'
import { useNetworkAgent } from '../data/networkAgentStore'
import { installCommand } from '../data/sampleData'
import type { InstallCommandOptions } from '../data/sampleData'
import { capacityAlerts } from '../logic/fleetAlerts'
import type { CapacityAlert } from '../logic/fleetAlerts'
import { commandOptions, registryAddressMissing } from '../logic/install'
import { joinToken } from '../logic/recovery'
import { REGISTRY_NEEDED } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'

// The Overview's capacity alerts (step 7): a machine that is nearly full, each as an alert row
// (AlertRow) of its own. A row says how full the machine is ("nyc-netagent-02 is at 94% planned
// load") and, under that, what polling less often would do about it. Beside the message are the two
// ways out: copy the install command, to put the agent on one more machine that takes some of the
// collectors, or go to the Profiles page, where the polling interval is set. The rows are in the order
// the machines joined, and with no machine near its limit there is no row, so no room is taken. The
// alerts work nothing out: the sentences come from the logic, so they follow a machine that joins.

// The words of the two ways out.
const COPY_LABEL = 'Copy install command'
const POLL_LABEL = 'Poll less often'

// The Profiles page, where the customer sets how often devices are polled.
const PROFILES_PATH = '/network-agent/profiles'

// How full the machine is: the alert's first line, with no gap under it.
const TEXT: CSSProperties = { margin: 0 }

// What polling less often would do: the line under it, in the grey of a hint.
const EFFECT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The Profiles link is a ghost button, the look of the Copy button beside it: the two ways out are
// equal choices, and neither is the one to press.
const POLL_LINK: CSSProperties = buttonLinkStyle('ghost')

// One machine that is nearly full: its two lines, and the two ways out beside them. The install
// command is the one step 1 shows, the real token included, which stays off the screen. Its token is
// the one that works now (joinToken): the first install's until a replacement has been asked for, and
// the replacement's from then on, because the old one no longer works. The command carries the setup's
// proxy and registry, as step 1's does. With the company's registry and no address there is no command to
// copy, and REGISTRY_NEEDED stands where the button is, as it does in step 1.
function CapacityAlertRow({ alert, token, command, noCommand }: {
  alert: CapacityAlert; token: string; command: InstallCommandOptions; noCommand: boolean
}) {
  const options = (
    <>
      {noCommand
        ? <span style={{ color: 'var(--muted)', fontSize: 13 }}>{REGISTRY_NEEDED}</span>
        : <CopyButton text={installCommand(token, command)} label={COPY_LABEL} />}
      <Link to={PROFILES_PATH} style={POLL_LINK}>{POLL_LABEL}</Link>
    </>
  )
  return (
    <AlertRow action={options}>
      <p style={TEXT}>{alert.text}</p>
      <p style={EFFECT}>{alert.effect}</p>
    </AlertRow>
  )
}

// The rows of the machines that are nearly full, one after the other, to stand among the other
// alerts. A fragment, not a box of its own, so that its rows keep the same gap between them as the
// others do.
export function CapacityAlerts() {
  const state = useNetworkAgent()
  const token = joinToken(state)
  const command = commandOptions(state)
  const noCommand = registryAddressMissing(state)
  return (
    <>
      {capacityAlerts(state).map((alert) => (
        <CapacityAlertRow
          key={alert.machine} alert={alert} token={token} command={command} noCommand={noCommand}
        />
      ))}
    </>
  )
}
