import type { NetworkAgentState } from '../types'
import { credentialProblem } from './credentials'
import { extraScanView, liveMonitorAction } from './discovery'
import { rulePreviews } from './exclusions'
import { machineRows } from './fleet'
import { flowDevices, interfaceKept } from './flowSources'
import { machineSizeText, planHeader } from './planText'
import { profileRows } from './profiles'
import { setupPath } from './setup'
import { listenerNames, monitoredDevices } from './summary'
import { countOf, parseTargets } from './targets'
import type { TargetEntry } from './targets'

// The setup summary: what the page behind Edit says once the agent is live. It has a section for each
// part of the setup, a few lines of plain words and the links into the step that changes that part.
// Nothing here is saved. Every line is worked out from the state each time, and a number is the one
// the screen of that step shows for the same state, taken from a function that screen calls and not
// counted again here. What to monitor says the answers of step 2 that are saved (answersOf), which are
// the ones in effect, as the devices and the plan are. Every function here is pure.

// One section of the page. `links` are the ways into the steps that change it, each with the words
// it is shown with and the address it opens. Machines has none: its buttons are the page's own.
export interface SummarySection {
  id: 'machines' | 'monitor' | 'devices' | 'plan'
  title: string
  lines: string[]
  links: Array<{ label: string; to: string }>
}

// A line of the summary's lists, a range or an address, as step 2 holds it.
const textsOf = (entries: readonly TargetEntry[]): string => entries.map(({ text }) => text).join(', ')

// The machines that have joined, in the order they joined, a line to each: "nyc-netagent-01 · 4 vCPU /
// 8 GB · Online". The size is the machine's own, worded as its card on the plan words it. The status is
// that of its row in the fleet, so a machine that is being upgraded reads as the Overview says it. Until
// monitoring has started there is no fleet, and so no line.
function machineLines(s: NetworkAgentState): string[] {
  const status = new Map(machineRows(s).map((row) => [row.name, row.status]))
  return s.machines.flatMap((machine) => {
    const word = status.get(machine.name)
    return word === undefined ? [] : [[machine.name, machineSizeText(machine), word].join(' · ')]
  })
}

// The answers of step 2 that the lines of What to monitor state. Once live they are the saved ones: the
// snapshot that discovery keeps, which each save of step 2 takes anew (applyLiveMonitor). It is what
// the agents run on, and what the devices and the plan are worked out from. Step 2's own fields may hold
// an edit that is not saved yet, so they are not read then. `credentials` is how many are tried, the
// snapshot's complete ones. Before go live nothing is saved yet, and the fields are the answers, even if
// a discovery has taken a snapshot of them. A live demo with no snapshot has the fields too.
interface Answers {
  targetsText: string
  neverScanText: string
  credentials: number
  flow: boolean
  syslog: boolean
}

function answersOf(s: NetworkAgentState): Answers {
  const { snapshot } = s.discovery
  if (s.status === 'live' && snapshot !== null) {
    const { targetsText, neverScanText, credentialIds, flow, syslog } = snapshot
    return { targetsText, neverScanText, credentials: credentialIds.length, flow, syslog }
  }
  const { targetsText, neverScanText, credentials, flow, syslog } = s.monitor
  const complete = credentials.filter((c) => credentialProblem(c) === null)
  return { targetsText, neverScanText, credentials: complete.length, flow, syslog }
}

// What is scanned, as step 2 reads the box: ranges (a CIDR or start–end) counted apart from single
// addresses, then each line as typed, in order. A count of 0 is left out.
function rangesLine({ targetsText }: Answers): string {
  const { entries } = parseTargets(targetsText)
  const addresses = entries.filter(({ kind }) => kind === 'ip').length
  const ranges = entries.length - addresses
  const counts = [
    ranges > 0 ? countOf(ranges, 'range') : null,
    addresses > 0 ? countOf(addresses, 'IP') : null,
  ].filter((count) => count !== null)
  return counts.length === 0 ? 'No ranges or IPs' : `${counts.join(' and ')}: ${textsOf(entries)}`
}

// What is never scanned, as step 2 reads the box, or "none".
function neverScanLine({ neverScanText }: Answers): string {
  const { entries } = parseTargets(neverScanText)
  return `Never scan: ${entries.length === 0 ? 'none' : textsOf(entries)}`
}

// How many credentials are tried: the complete ones, as a discovery takes them (an unfinished one is not
// tried, so it is not counted).
const credentialsLine = ({ credentials }: Answers): string => countOf(credentials, 'credential')

// The listeners, said as the screens name them: "Flow and syslog listeners on", "Flow listener on",
// "Syslog listener on", or "Flow and syslog listeners off" when neither is.
function listenersLine(answers: Answers): string {
  const names = listenerNames(answers)
  if (names.length === 0) return 'Flow and syslog listeners off'
  const text = names.join(' and ')
  const noun = names.length === 1 ? 'listener' : 'listeners'
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${noun} on`
}

// What the scan of added ranges says, which goes after the answers: that it is under way while it
// runs, then what it found. The devices in its ranges are not found, and not in the numbers of the
// devices line, until it ends. Null when no scan was made.
function scanLine(s: NetworkAgentState): string | null {
  const scan = extraScanView(s)
  if (scan === null) return null
  const ranges = scan.ranges.join(', ')
  if (scan.running) return `Discovering new devices in ${ranges}…`
  if (scan.found === 0) return `No new devices in ${ranges}.`
  return `Found ${countOf(scan.found, 'new device')} in ${ranges}.`
}

const UNSAVED = "Step 2 has changes that aren't saved."

// The lines of What to monitor: the saved answers, then the scan of added ranges if there is one, and
// last a note while step 2 holds a change that saving would apply (liveMonitorAction has something to
// do, which it has only once live), so that the lines are not taken for what step 2 shows.
function monitorLines(s: NetworkAgentState): string[] {
  const answers = answersOf(s)
  const lines = [
    rangesLine(answers), neverScanLine(answers), credentialsLine(answers), listenersLine(answers),
  ]
  const scan = scanLine(s)
  if (scan !== null) lines.push(scan)
  if (liveMonitorAction(s) !== 'none') lines.push(UNSAVED)
  return lines
}

// How many flow interfaces are dropped, among those of the flow senders the Flow tab lists. A choice
// for a device that is not found yet is not counted, as flowIngest does not count it.
function droppedInterfaces(s: NetworkAgentState): number {
  let dropped = 0
  for (const device of flowDevices(s)) {
    for (const { id } of device.interfaces) if (!interfaceKept(s, id)) dropped++
  }
  return dropped
}

// The devices found and what the customer decided about them, in one line, the numbers of step 4's
// tabs: the devices monitored (the Devices tab's SNMP and Ping only), its exclusion rules, the profiles
// the Profiles tab says are the customer's own, and the interfaces dropped on the Flow tab.
function devicesLine(s: NetworkAgentState): string {
  const customized = profileRows(s).filter(({ source }) => source === 'customized').length
  return [
    `${countOf(monitoredDevices(s), 'device')} monitored`,
    countOf(rulePreviews(s).length, 'exclusion rule'),
    countOf(customized, 'customized profile'),
    `${countOf(droppedInterfaces(s), 'flow interface')} dropped`,
  ].join(' · ')
}

const DEVICES_PATH = `${setupPath('review')}?tab=devices`
const PROFILES_PATH = `${setupPath('review')}?tab=profiles`

// The summary, a section for each part of the setup, in the order the page shows them. The plan's
// line is the one over the plan in step 6.
export function setupSummary(s: NetworkAgentState): SummarySection[] {
  return [
    { id: 'machines', title: 'Machines', lines: machineLines(s), links: [] },
    {
      id: 'monitor',
      title: 'What to monitor',
      lines: monitorLines(s),
      links: [{ label: 'Edit', to: setupPath('monitor') }],
    },
    {
      id: 'devices',
      title: 'Devices, profiles and flow',
      lines: [devicesLine(s)],
      links: [
        { label: 'Edit devices', to: DEVICES_PATH },
        { label: 'Edit profiles', to: PROFILES_PATH },
        { label: 'Unrecognized devices', to: setupPath('unrecognized') },
      ],
    },
    {
      id: 'plan',
      title: 'Deployment plan',
      lines: [planHeader(s)],
      links: [{ label: 'View plan', to: setupPath('go-live') }],
    },
  ]
}
