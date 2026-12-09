import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, buttonLinkStyle } from '../../../components/ui/Button'
import { fillOrderLine, roleCapacityAlerts, takesNextMachine } from '../logic/roleCapacity'
import type { RoleCapacityAlert, WorkRole } from '../logic/roleCapacity'
import { useNetworkAgent } from '../data/networkAgentStore'
import { InstallCommand } from '../setup/InstallCommand'
import { AlertRow } from './AlertRow'

// The Overview's capacity alerts (step 7): a role that is nearly full, each as an alert row (AlertRow)
// of its own. A row says how full the role is ("Flow is at 94% of what its 8 machines take"). For flow
// and syslog, where the customer decides which devices send to which machine, a line of its own under
// that names the machines that are near what one machine takes and tells the customer to point some of
// their devices at the machine they add. For SNMP polling, the plan gives the devices out itself, so
// the line under the text is what polling every device half as often would do. Beside the message are
// the ways out: "Add a machine", which opens the install command, and, for SNMP polling only, "Poll
// every 2 min", which goes to the Profiles page, where the polling interval is set. The machine that
// joins fills the first role that is short of a machine (SNMP polling, then flow, then syslog), so the
// command's lead-in says the machine takes the role's work only for that role; with more than one role
// alerting, a row of its own under them says the order. The rows are in the order the roles are given
// out, and with no role near its limit there is no row, so no room is taken. The alerts work nothing
// out: every sentence comes from the logic (roleCapacityAlerts, takesNextMachine and fillOrderLine in
// roleCapacity.ts), so they follow a machine that joins.

// The words of the two ways out.
const ADD_LABEL = 'Add a machine'
const POLL_LABEL = 'Poll every 2 min'

// The Profiles page, where the customer sets how often devices are polled.
const PROFILES_PATH = '/network-agent/profiles'

// What each role does, as the lead-in of its command says it.
const WORK_WORDS: Record<WorkRole, string> = {
  snmp: 'SNMP polling', flow: 'flow processing', syslog: 'syslog processing',
}

// The lead-in over the command: the machine that joins takes on part of the role's work when this role
// is the one it fills (`takesNext`), all of it when the role has no machine at all (`first`), and the
// lead-in says no more than to run the command when another role comes first.
const leadInOf = (role: WorkRole, takesNext: boolean, first: boolean): string => {
  if (!takesNext) return 'Run this command on the new machine.'
  const share = first ? 'the' : 'part of the'
  return `Run this command on the new machine: it joins and takes on ${share} ${WORK_WORDS[role]}.`
}

// How full the role is: the alert's first line, with no gap under it. The lines under it, the machines
// that are near full and the effect of polling less often, have a little room above them; the effect
// is in the grey of a hint, and the machines are in the text's own colour, as they are what to act on.
const TEXT: CSSProperties = { margin: 0 }
const NEAR: CSSProperties = { margin: '4px 0 0' }
const EFFECT: CSSProperties = { margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }

// The command, under the lines of the alert, when "Add a machine" has opened it: the lead-in, then the
// command with its token masked and a Copy button (InstallCommand), which puts the whole command on the
// clipboard. The token is the one that works now: the first install's until a replacement has been
// asked for, and the replacement's from then on.
const COMMAND: CSSProperties = { margin: '12px 0 0' }
const LEAD: CSSProperties = { margin: '0 0 10px' }

// The Profiles link is a ghost button, the look of the one beside it: the two ways out are equal
// choices, and neither is the one to press.
const POLL_LINK: CSSProperties = buttonLinkStyle('ghost')

// The line about the order the roles fill in, in the row under the alerts: a hint, in the grey of the
// other secondary lines.
const ORDER: CSSProperties = { margin: 0, color: 'var(--muted)', fontSize: 13 }

// What polling less often would do, as a sentence. The logic words it either as what the polling would
// need ("would need 6 machines") or, when polling less would save nothing, as a whole sentence of its
// own ("Polling every 2 min would still need 2 machines"), so the first gets the interval put in front.
const POLLING = 'Polling every 2 min'
const effectOf = (pollLessText: string): string =>
  pollLessText.startsWith(POLLING) ? pollLessText : `${POLLING} ${pollLessText}`

// The machines of the near line each in a span that does not wrap, so a name is never broken at a hyphen
// ("nyc-" and "netagent-19" on two lines). The text is the logic's, unchanged. The longest names are
// matched first, so a name that starts another is not cut short.
const NAME: CSSProperties = { whiteSpace: 'nowrap' }
function namesKept(text: string, machines: string[]): ReactNode {
  if (machines.length === 0) return text
  const escaped = [...machines].sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text.split(new RegExp(`(${escaped.join('|')})`)).map((part, i) =>
    i % 2 === 1 ? <span key={i} style={NAME}>{part}</span> : part,
  )
}

// One role that is nearly full: its lines, the ways out beside them, and under them the command once
// "Add a machine" has opened it. Whether the command is open is the row's own, and goes with the row
// when the machine joins and the alert with it.
function CapacityAlertRow({ alert, takesNext, machines }: {
  alert: RoleCapacityAlert; takesNext: boolean; machines: string[]
}) {
  const [open, setOpen] = useState(false)
  const options = (
    <>
      <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{ADD_LABEL}</Button>
      {alert.actions.includes('poll-less') && (
        <Link to={PROFILES_PATH} style={POLL_LINK}>{POLL_LABEL}</Link>
      )}
    </>
  )
  return (
    <AlertRow action={options}>
      <p style={TEXT}>{alert.text}</p>
      {alert.nearText !== undefined && <p style={NEAR}>{namesKept(alert.nearText, machines)}</p>}
      {alert.pollLessText !== undefined && <p style={EFFECT}>{effectOf(alert.pollLessText)}</p>}
      {open && (
        <div style={COMMAND}>
          <p style={LEAD}>{leadInOf(alert.role, takesNext, machines.length === 0)}</p>
          <InstallCommand />
        </div>
      )}
    </AlertRow>
  )
}

// The rows of the roles that are nearly full, one after the other, to stand among the other alerts, and
// after them, when more than one role alerts, the row that says the order the roles fill in. A
// fragment, not a box of its own, so that its rows keep the same gap between them as the others do.
export function CapacityAlerts() {
  const state = useNetworkAgent()
  const order = fillOrderLine(state)
  return (
    <>
      {roleCapacityAlerts(state).map((alert) => (
        <CapacityAlertRow
          key={alert.role} alert={alert} takesNext={takesNextMachine(state, alert.role)}
          machines={state.fleet.roles[alert.role]}
        />
      ))}
      {order !== null && (
        <AlertRow>
          <p style={ORDER}>{order}</p>
        </AlertRow>
      )}
    </>
  )
}
