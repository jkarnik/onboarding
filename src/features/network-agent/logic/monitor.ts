import {
  EXTRA_FLOW_PORT, FLOW_PORT, LISTENER_IP, SAMPLE_CREDENTIALS, SAMPLE_EXCLUSION_RULES,
  SAMPLE_TARGETS_TEXT, SYSLOG_PORT,
} from '../data/sampleData'
import type { ListenerAnswers, MonitorState, NetworkAgentState } from '../types'
import { credentialProblem, newCredential, type SnmpCredential } from './credentials'
import { seqPastIds } from './ids'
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
// is returned where the old one could have been. Exported for the cluster edits (clusterEdits.ts),
// which edit a cluster as these reducers edit the setup.
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

// `base` with `change` laid over it, or `base` itself when it already holds every value in `change`.
// Lists compare by identity, so a new list always counts as a change. The monitor slice and a cluster
// (clusterEdits.ts) are both patched with it.
export function patched<T extends object>(base: T, change: Partial<T>): T {
  const keys = Object.keys(change) as Array<keyof T>
  return keys.every((key) => base[key] === change[key]) ? base : { ...base, ...change }
}

// The state with `change` laid over its monitor slice, or `s` itself when the slice already holds
// every value in `change`.
function patchMonitor(s: NetworkAgentState, change: Partial<MonitorState>): NetworkAgentState {
  const monitor = patched(s.monitor, change)
  return monitor === s.monitor ? s : { ...s, monitor }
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

// The three edits of a list of credentials that go by id, on the list alone: the setup's here, and a
// cluster's own list in clusterEdits.ts. Each gives back the new list, or null when nothing would
// change, so the caller hands back what it was given.
//
// The list with `item` in the place of the one with the same id, at the same position. An id that is
// not in the list, or an item that is no different, changes nothing.
export function replacedById<T extends { id: string }>(list: readonly T[], item: T): T[] | null {
  const i = list.findIndex((o) => o.id === item.id)
  if (i < 0 || sameJson(list[i], item)) return null
  return list.map((o, j) => (j === i ? item : o))
}

// The list with the item moved one place up (-1) or down (1), because credentials are tried in list
// order. One already at that end of the list, or an id that is not in it, changes nothing.
export function movedById<T extends { id: string }>(
  list: readonly T[],
  id: string,
  direction: -1 | 1,
): T[] | null {
  const from = list.findIndex((o) => o.id === id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= list.length) return null
  const moved = [...list]
  moved[from] = list[to]
  moved[to] = list[from]
  return moved
}

// The list without the item. An id that is not in it changes nothing.
export function withoutId<T extends { id: string }>(list: readonly T[], id: string): T[] | null {
  return list.some((o) => o.id === id) ? list.filter((o) => o.id !== id) : null
}

// Puts the credential in the place of the one with the same id, at the same position in the list.
export function replaceCredential(
  s: NetworkAgentState,
  credential: SnmpCredential,
): NetworkAgentState {
  const credentials = replacedById(s.monitor.credentials, credential)
  return credentials === null ? s : patchMonitor(s, { credentials })
}

// Moves a credential one place up (-1) or down (1).
export function moveCredential(
  s: NetworkAgentState,
  id: string,
  direction: -1 | 1,
): NetworkAgentState {
  const credentials = movedById(s.monitor.credentials, id, direction)
  return credentials === null ? s : patchMonitor(s, { credentials })
}

// Takes a credential out of the list.
export function removeCredential(s: NetworkAgentState, id: string): NetworkAgentState {
  const credentials = withoutId(s.monitor.credentials, id)
  return credentials === null ? s : patchMonitor(s, { credentials })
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
// given even while it can't be in force (see trapsInForce, logic/traps.ts).
export function setTraps(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { traps: on })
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

// The sentences startDiscoveryProblem gives. All but the second are exported, so the cluster screen
// says what step 2 says (clusterEdits.ts).
export const NEED_TARGET = 'Add at least one IP range or address.'
const ALL_NEVER_SCAN = 'Every address you listed is on the never-scan list.'
export const FIX_LINES = 'Fix the lines marked in red.'
export const NEED_CREDENTIAL = 'Add at least one complete SNMP credential.'
export const NEED_FLOW_VOLUME = 'Enter the flow records you expect each second.'
export const NEED_SYSLOG_VOLUME = 'Enter the syslog messages you expect each second.'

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
