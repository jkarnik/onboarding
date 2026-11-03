import type { MonitorState, NetworkAgentState } from '../types'
import { credentialProblem } from './credentials'
import { extraScanView } from './discovery'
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
// counted again here. Every function here is pure.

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

// What step 2 scans, as its box holds it: ranges (a CIDR or start–end) counted apart from single
// addresses, then each line as typed, in order. A count of 0 is left out.
function rangesLine(s: NetworkAgentState): string {
  const { entries } = parseTargets(s.monitor.targetsText)
  const addresses = entries.filter(({ kind }) => kind === 'ip').length
  const ranges = entries.length - addresses
  const counts = [
    ranges > 0 ? countOf(ranges, 'range') : null,
    addresses > 0 ? countOf(addresses, 'IP') : null,
  ].filter((count) => count !== null)
  return counts.length === 0 ? 'No ranges or IPs' : `${counts.join(' and ')}: ${textsOf(entries)}`
}

// What step 2 never scans, as its box holds it, or "none".
function neverScanLine(s: NetworkAgentState): string {
  const { entries } = parseTargets(s.monitor.neverScanText)
  return `Never scan: ${entries.length === 0 ? 'none' : textsOf(entries)}`
}

// How many credentials are tried: the complete ones, as a discovery takes them (an unfinished one is not
// tried, so it is not counted).
function credentialsLine(s: NetworkAgentState): string {
  const complete = s.monitor.credentials.filter((c) => credentialProblem(c) === null)
  return countOf(complete.length, 'credential')
}

// The listeners, said as the screens name them: "Flow and syslog listeners on", "Flow listener on",
// "Syslog listener on", or "Flow and syslog listeners off" when neither is.
function listenersLine(monitor: Pick<MonitorState, 'flow' | 'syslog'>): string {
  const names = listenerNames(monitor)
  if (names.length === 0) return 'Flow and syslog listeners off'
  const text = names.join(' and ')
  const noun = names.length === 1 ? 'listener' : 'listeners'
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} ${noun} on`
}

// What the scan of added ranges says, which goes last in the section: that it is under way while it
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
  const scan = scanLine(s)
  return [
    { id: 'machines', title: 'Machines', lines: machineLines(s), links: [] },
    {
      id: 'monitor',
      title: 'What to monitor',
      lines: [
        rangesLine(s), neverScanLine(s), credentialsLine(s), listenersLine(s.monitor),
        ...(scan === null ? [] : [scan]),
      ],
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
