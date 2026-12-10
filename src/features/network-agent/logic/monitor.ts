import {
  EXTRA_FLOW_PORT, FLOW_PORT, LISTENER_IP, SAMPLE_CREDENTIALS, SAMPLE_EXCLUSION_RULES,
  SAMPLE_TARGETS_TEXT, SYSLOG_PORT,
} from '../data/sampleData'
import type { ListenerAnswers, MonitorState, NetworkAgentState } from '../types'
import { credentialProblem, newCredential, type SnmpCredential } from './credentials'
import { seqPastIds } from './ids'
import { profilePolling } from './polling'
import { profileRows } from './profiles'
import {
  countTargetIps, discoveryEstimate, parseTargets, parseVolume, type TargetEntry, type TargetProblem,
} from './targets'

// parseVolume lives in targets.ts, where clusters.ts reads it without importing this file; it is
// re-exported here so the code that imports it from monitor.ts doesn't change.
export { parseVolume } from './targets'

// Step 2, "Tell us what to monitor": the ranges to scan and never scan, the SNMP credentials to
// try, and the flow and syslog questions. Every function here is pure. A reducer takes the whole
// Network Agent state and gives back the next one. When nothing would change it gives back the very
// state it was handed, so the store can skip the save.

// Whether two values hold the same data. State is JSON-safe, so its JSON can be compared. Equal
// objects with their keys in another order compare as different, which at worst means a new state
// is returned where the old one could have been.
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// The state with `change` laid over its monitor slice, or `s` itself when the slice already holds
// every value in `change`. Lists compare by identity, so a new list always counts as a change.
function patchMonitor(s: NetworkAgentState, change: Partial<MonitorState>): NetworkAgentState {
  const keys = Object.keys(change) as Array<keyof MonitorState>
  if (keys.every((key) => s.monitor[key] === change[key])) return s
  return { ...s, monitor: { ...s.monitor, ...change } }
}

// The first value of the credential counter that is past every id of the form "cred-3" in the
// list, so a new credential never gets an id that is already in use. 1 for an empty list.
export function seqPast(credentials: SnmpCredential[]): number {
  return seqPastIds(credentials.map(({ id }) => id), 'cred')
}

export function setTargetsText(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { targetsText: text })
}

export function setNeverScanText(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { neverScanText: text })
}

// Adds an empty credential of this version at the end of the list. It gets the counter's id, and
// the counter moves on, so an id is not handed out twice even after its credential is removed.
export function addCredential(
  s: NetworkAgentState,
  version: SnmpCredential['version'],
): NetworkAgentState {
  const { credentials, nextCredentialSeq } = s.monitor
  return patchMonitor(s, {
    credentials: [...credentials, newCredential(`cred-${nextCredentialSeq}`, version)],
    nextCredentialSeq: nextCredentialSeq + 1,
  })
}

// Puts the credential in the place of the one with the same id, at the same position in the
// list. An id that is not in the list, or a credential that is no different, changes nothing.
export function replaceCredential(
  s: NetworkAgentState,
  credential: SnmpCredential,
): NetworkAgentState {
  const { credentials } = s.monitor
  const i = credentials.findIndex((c) => c.id === credential.id)
  if (i < 0 || sameJson(credentials[i], credential)) return s
  return patchMonitor(s, { credentials: credentials.map((c, j) => (j === i ? credential : c)) })
}

// Moves a credential one place up (-1) or down (1), because credentials are tried in list order.
// One already at that end of the list, or an id that is not in it, changes nothing.
export function moveCredential(
  s: NetworkAgentState,
  id: string,
  direction: -1 | 1,
): NetworkAgentState {
  const { credentials } = s.monitor
  const from = credentials.findIndex((c) => c.id === id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= credentials.length) return s
  const moved = [...credentials]
  moved[from] = credentials[to]
  moved[to] = credentials[from]
  return patchMonitor(s, { credentials: moved })
}

export function removeCredential(s: NetworkAgentState, id: string): NetworkAgentState {
  const { credentials } = s.monitor
  if (!credentials.some((c) => c.id === id)) return s
  return patchMonitor(s, { credentials: credentials.filter((c) => c.id !== id) })
}

// "Collect flow from your devices?" Yes starts the flow listener. No stops it, and the extra listener
// beside it.
export function setFlow(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, on ? { flow: true } : { flow: false, extraFlowListener: false })
}

// "Collect syslog from your devices?"
export function setSyslog(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { syslog: on })
}

// "Receive SNMP traps from your devices?" Yes has the machines that poll with SNMP receive them. There
// is no volume to ask for, because traps are sized with SNMP polling, by devices. The answer is kept as
// given even while it can't be in force (see trapsInForce).
export function setTraps(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { traps: on })
}

export const TRAPS_NEED_SNMP = 'Traps need at least one device polled with SNMP.'

// Whether some device is polled over SNMP, which is what a trap needs a machine for. Before the first
// discovery there are no devices to ask, so it is the SNMP default being on. After it, it is some
// profile in use (one that monitors a device, a greyed row monitoring none) polling with SNMP on,
// whether by the default or by its own override.
export function trapsAvailable(s: NetworkAgentState): boolean {
  if (s.discovery.status !== 'done') return s.polling.defaults.snmp.on
  return profileRows(s).some((row) => row.devices > 0 && profilePolling(s, row.id).snmp !== null)
}

// Whether traps are received: the answer is Yes and some device is polled over SNMP. The answer is
// kept while SNMP is off everywhere, and comes back in force when SNMP does, so what step 6, the
// firewall rules and the Overview show about traps read this and not `monitor.traps`.
export function trapsInForce(s: NetworkAgentState): boolean {
  return s.monitor.traps && trapsAvailable(s)
}

// The extra flow listener, for Cisco ASA, NBAR and Palo Alto flow. Step 2 no longer asks about it, so
// nothing in the app calls this: the load and the sample fill keep it off. It stays for the listener
// code of the first round, whose tests build their states with it. Its listener runs beside the flow
// one, so it can only be turned on while flow is on. Turning it off is always allowed.
export function setExtraFlowListener(s: NetworkAgentState, on: boolean): NetworkAgentState {
  if (on && !s.monitor.flow) return s
  return patchMonitor(s, { extraFlowListener: on })
}

// "Expected flow records per second" and "Expected syslog messages per second": the text as typed,
// whatever it says, so half a number stays on the screen while the customer types. Whether it is a
// number is volumeProblem's to say, and startDiscoveryProblem holds discovery back on it. The text
// stays when its answer goes back to No, so the number is there if the customer says Yes again.
export function setFlowRate(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { flowRate: text })
}

export function setSyslogRate(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchMonitor(s, { syslogRate: text })
}

// The presenter's shortcut: fills step 2 with the sample ranges and credentials, flow and syslog
// on with 12,000 flow records and 3,000 syslog messages a second expected, and the extra flow
// listener off, in place of whatever was there. The three exclusion rules of the sample are set
// along with them, in place of the rules there were: they live in the review slice, where step 4
// has them too, and take 344 of the devices discovery finds out of monitoring. It only works during
// setup, and on a step 2 that is already filled in, rules included, it changes nothing.
export function fillSampleMonitor(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup') return s
  // Copies, so the saved state never shares an object with the sample data.
  const credentials = SAMPLE_CREDENTIALS.map((c) => ({ ...c }))
  const rules = SAMPLE_EXCLUSION_RULES.map((rule) => ({ ...rule }))
  const monitor: MonitorState = {
    targetsText: SAMPLE_TARGETS_TEXT,
    neverScanText: '',
    credentials,
    // The counter has to be past the sample's ids, and it never moves back.
    nextCredentialSeq: Math.max(s.monitor.nextCredentialSeq, seqPast(credentials)),
    flow: true,
    syslog: true,
    extraFlowListener: false,
    flowRate: '12,000',
    syslogRate: '3,000',
    // The sample puts no cluster in the setup, and leaves the ones it has as they are.
    clusters: s.monitor.clusters,
    nextClusterSeq: s.monitor.nextClusterSeq,
    // Off until phase 11's fill turns it on.
    traps: false,
  }
  // The rule counter has to be past the sample's ids too, and it never moves back.
  const nextRuleSeq = Math.max(s.review.nextRuleSeq, seqPastIds(rules.map(({ id }) => id), 'rule'))
  const review = { ...s.review, rules, nextRuleSeq }
  return sameJson(monitor, s.monitor) && sameJson(review, s.review) ? s : { ...s, monitor, review }
}

// What step 2 knows about the ranges typed so far. `entries` and `problems` are the lines of the
// targets box that could and could not be read, and `excluded` is the same for the never-scan box.
// `ipCount` is how many addresses discovery would visit: every target once, less every never-scan
// address. `skipped` is how many target addresses the never-scan list takes off, so `ipCount` and
// `skipped` add up to every target once. `estimate` is how long `ipCount` takes, like
// "≈1 h 30 min", or '' with nothing to scan.
export interface MonitorTargets {
  entries: TargetEntry[]
  problems: TargetProblem[]
  excluded: { entries: TargetEntry[]; problems: TargetProblem[] }
  ipCount: number
  skipped: number
  estimate: string
}

export function monitorTargets(s: NetworkAgentState): MonitorTargets {
  const { entries, problems } = parseTargets(s.monitor.targetsText)
  const excluded = parseTargets(s.monitor.neverScanText)
  const ipCount = countTargetIps(entries, excluded.entries)
  // The targets counted without the never-scan list, less the ones that are left.
  const skipped = countTargetIps(entries) - ipCount
  return { entries, problems, excluded, ipCount, skipped, estimate: discoveryEstimate(ipCount) }
}

// What to tell the customer under a volume box that holds something wrong, or null when it holds a
// volume. An empty box is wrong too, but whether a Yes without a number holds discovery back is for
// startDiscoveryProblem to say.
export function volumeProblem(text: string): string | null {
  return parseVolume(text) === null ? 'Enter a whole number above 0.' : null
}

const NEED_TARGET = 'Add at least one IP range or address.'
const ALL_NEVER_SCAN = 'Every address you listed is on the never-scan list.'
const FIX_LINES = 'Fix the lines marked in red.'
const NEED_CREDENTIAL = 'Add at least one complete SNMP credential.'
const NEED_FLOW_VOLUME = 'Enter the flow records you expect each second.'
const NEED_SYSLOG_VOLUME = 'Enter the syslog messages you expect each second.'

// Why Start discovery can't be pressed yet, worded for the customer, or null when it can. Only the
// first problem is returned, in the order the customer meets them: something to scan, then lines
// to correct in either box, then a credential, then a Yes without its volume (flow first). One
// complete credential is enough, so an unfinished one beside it does not hold this back. A No needs
// no volume, whatever its box still holds.
export function startDiscoveryProblem(s: NetworkAgentState): string | null {
  const { entries, problems, excluded, ipCount } = monitorTargets(s)
  // Nothing to scan. Either nothing is typed in the targets box, or the never-scan list takes off
  // every address that is, and the second case says so. A target line that can't be read is a
  // mistake to fix, not a missing target, so it is not counted here.
  if (problems.length === 0 && ipCount === 0) {
    return entries.length === 0 ? NEED_TARGET : ALL_NEVER_SCAN
  }
  if (problems.length > 0 || excluded.problems.length > 0) return FIX_LINES
  if (!s.monitor.credentials.some((c) => credentialProblem(c) === null)) return NEED_CREDENTIAL
  const { flow, flowRate, syslog, syslogRate } = s.monitor
  if (flow && parseVolume(flowRate) === null) return NEED_FLOW_VOLUME
  if (syslog && parseVolume(syslogRate) === null) return NEED_SYSLOG_VOLUME
  return null
}

export type ListenerId = 'flow' | 'flow-extra' | 'syslog'

// A listener running on the first machine, and the address devices send their data to.
export interface Listener {
  id: ListenerId
  label: string
  address: string
}

function listener(id: ListenerId, label: string, port: number): Listener {
  return { id, label, address: `${LISTENER_IP} UDP ${port}` }
}

// Whether the extra flow listener runs. It runs beside the flow one, so it is never on without
// flow, whatever the extra flow answer says. The listeners listed below and the room they take on
// the first machine (listenerSize in machines.ts) both go by this.
export function extraFlowListenerOn(
  monitor: Pick<MonitorState, 'flow' | 'extraFlowListener'>,
): boolean {
  return monitor.flow && monitor.extraFlowListener
}

// The listeners the customer's yes answers have started, in the order they are shown: flow, then
// the extra flow listener, then syslog. Each one starts at once, before discovery finishes. It is
// given the answers, step 2's own (`s.monitor`) for step 2's screens and the answers in force
// (listenersInForce, discovery.ts) for anything else, so which is meant is said where it is called.
export function listeners(answers: ListenerAnswers): Listener[] {
  const { flow, syslog } = answers
  const list: Listener[] = []
  if (flow) list.push(listener('flow', 'Flow', FLOW_PORT))
  if (extraFlowListenerOn(answers)) {
    list.push(listener('flow-extra', 'Cisco ASA, NBAR and Palo Alto flow', EXTRA_FLOW_PORT))
  }
  if (syslog) list.push(listener('syslog', 'Syslog', SYSLOG_PORT))
  return list
}
