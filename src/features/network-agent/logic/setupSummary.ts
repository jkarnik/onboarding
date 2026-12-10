import type { NetworkAgentState } from '../types'
import { credentialProblem } from './credentials'
import { extraScanView, liveMonitorAction } from './discovery'
import { rulePreviews } from './exclusions'
import { flowDevices, interfaceKept } from './flowSources'
import { fleetMachineRows } from './machineRows'
import { machineSizeText } from './planText'
import { setupPath } from './setup'
import { provisionHeader } from './sizing'
import { listenerNames, monitoredDevices } from './summary'
import { countOf, parseTargets } from './targets'
import type { TargetEntry } from './targets'

// The setup summary: what the page behind Edit says once the agent is live. It has a section for each
// part of the setup, a few lines of plain words and the links to the page that changes that part, which
// are the live pages where there is one (Devices, Profiles) and the setup's steps where there is not.
// Nothing here is saved. Every line is worked out from the state each time, and a number is the one
// the screen of that step shows for the same state, taken from a function that screen calls and not
// counted again here. What to monitor says the answers of step 2 that are saved (answersOf), which are
// the ones in effect, as the devices and the plan are. Every function here is pure.

// One section of the page. `links` are the ways to the pages that change it, each with the words it is
// shown with and the address it opens. `name` is what a screen reader calls the link when its words
// alone would not say what it edits ("Edit"). Machines has no links: its buttons are the page's own.
// `notes` are the lines that change while the page is open, or tell of something not saved yet, which
// the page keeps in one live region of its own so that a screen reader says them when their words
// change. Only What to monitor has them (the scan of added ranges, and the note about changes in step 2
// that are not saved). It has the field even when it holds nothing, so that the region is on the page
// before a note comes to it; the other sections have none.
export interface SummarySection {
  id: 'machines' | 'monitor' | 'devices' | 'plan'
  title: string
  lines: string[]
  notes?: string[]
  links: Array<{ label: string; to: string; name?: string }>
}

// A line of the summary's lists, a range or an address, as step 2 holds it.
const textsOf = (entries: readonly TargetEntry[]): string => entries.map(({ text }) => text).join(', ')

// The machines that have joined, in the order they joined, a line to each: "nyc-netagent-01 · 1 vCPU /
// 1 GB · Online". The size is the machine's own, worded as its card on the plan words it. The status is
// that of its row in the fleet, so a machine that is being upgraded reads as the Overview says it. Until
// monitoring has started there is no fleet, and so no line.
function machineLines(s: NetworkAgentState): string[] {
  const status = new Map(fleetMachineRows(s).map((row) => [row.name, row.status]))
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
// devices line, until it ends. Null when no scan was made. Step 3 says the same under its banner, where
// pressing Discover the new ranges leads before go live.
export function scanLine(s: NetworkAgentState): string | null {
  const scan = extraScanView(s)
  if (scan === null) return null
  const ranges = scan.ranges.join(', ')
  if (scan.running) return `Discovering new devices in ${ranges}…`
  if (scan.found === 0) return `No new devices in ${ranges}.`
  return `Found ${countOf(scan.found, 'new device')} in ${ranges}.`
}

const UNSAVED = "Step 2 has changes that aren't saved."

// The lines of What to monitor: the saved answers.
function monitorLines(s: NetworkAgentState): string[] {
  const answers = answersOf(s)
  return [rangesLine(answers), neverScanLine(answers), credentialsLine(answers), listenersLine(answers)]
}

// The notes of What to monitor, which go after the answers: the scan of added ranges if there is one,
// and last a note while step 2 holds a change that saving would apply (liveMonitorAction has something
// to do, which it has only once the first discovery is done), so that the lines are not taken for what
// step 2 shows. They change under the open page, so the page keeps them in a live region
// (SummarySection).
function monitorNotes(s: NetworkAgentState): string[] {
  const notes: string[] = []
  const scan = scanLine(s)
  if (scan !== null) notes.push(scan)
  if (liveMonitorAction(s) !== 'none') notes.push(UNSAVED)
  return notes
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

// The devices found and what the customer decided about them, in one line, the numbers of the tabs of
// Review and customize: the devices monitored (the Devices tab's SNMP and Ping only), its exclusion
// rules, the customized profiles, and the interfaces dropped on the Flow tab. A profile is customized
// when the customer has saved a copy of it from the editor: that makes a Local profile of a standard
// one, and a draft they changed stays Local. A polling interval set on a profile's row does not.
function devicesLine(s: NetworkAgentState): string {
  const customized = Object.keys(s.profiles.customized).length
  return [
    `${countOf(monitoredDevices(s), 'device')} monitored`,
    countOf(rulePreviews(s).length, 'exclusion rule'),
    countOf(customized, 'customized profile'),
    `${countOf(droppedInterfaces(s), 'flow interface')} dropped`,
  ].join(' · ')
}

// The live Devices and Profiles pages, which the Network Agent's nav also lists. Once live they are where
// devices, profiles and flow are edited, with no wizard around them: flow is the Flow tab of Devices.
const LIVE_DEVICES_PATH = '/network-agent/devices'
const LIVE_PROFILES_PATH = '/network-agent/profiles'
const LIVE_FLOW_PATH = `${LIVE_DEVICES_PATH}?tab=flow`

// A tab of Review and customize, which `?tab=` opens.
const reviewTab = (tab: 'devices' | 'profiles' | 'flow'): string => `${setupPath('review')}?tab=${tab}`

// The links of Devices, profiles and flow. Once live, Edit devices, Edit profiles and Edit flow open the
// live pages, so the customer is not taken into the setup's steps, whose buttons lead on through them.
// Edit flow opens the Flow tab of Devices, which is there while flow is saved on (the saved answer, as in
// the lines above it, and not an edit of step 2 that is not saved). Before monitoring has started there
// are no live pages to open, so all three open the tabs of Review and customize.
function deviceLinks(s: NetworkAgentState): SummarySection['links'] {
  const live = s.golive.started
  const flow = { label: 'Edit flow', to: live ? LIVE_FLOW_PATH : reviewTab('flow') }
  return [
    { label: 'Edit devices', to: live ? LIVE_DEVICES_PATH : reviewTab('devices') },
    { label: 'Edit profiles', to: live ? LIVE_PROFILES_PATH : reviewTab('profiles') },
    ...(answersOf(s).flow ? [flow] : []),
  ]
}

// The summary, a section for each part of the setup, in the order the page shows them. The plan's
// line is the one over the plan in step 6.
export function setupSummary(s: NetworkAgentState): SummarySection[] {
  return [
    { id: 'machines', title: 'Machines', lines: machineLines(s), links: [] },
    {
      id: 'monitor',
      title: 'What to monitor',
      lines: monitorLines(s),
      notes: monitorNotes(s),
      links: [{ label: 'Edit', to: setupPath('monitor'), name: 'Edit what to monitor' }],
    },
    {
      id: 'devices',
      title: 'Devices, profiles and flow',
      lines: [devicesLine(s)],
      links: deviceLinks(s),
    },
    {
      id: 'plan',
      title: 'Deployment plan',
      lines: [provisionHeader(s)],
      links: [{ label: 'View plan', to: setupPath('go-live') }],
    },
  ]
}
