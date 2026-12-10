import {
  LAB_POLLING_DEFAULTS, LAB_TARGETS_TEXT, SAMPLE_CREDENTIALS, SAMPLE_IP_EXCLUSION,
  SAMPLE_TARGETS_TEXT,
} from '../data/sampleData'
import type { ExclusionRule, MonitorState, NetworkAgentState, ReviewState } from '../types'
import { credentialProblem, newCredential, type SnmpCredential } from './credentials'
import { seqPastIds } from './ids'
import { ruleKey } from './ruleKey'
import { setupIdNumber } from './setupNames'
import {
  countTargetIps, discoveryEstimate, parseTargets, type TargetEntry, type TargetProblem,
} from './targets'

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

// "Collect flow from your devices?" Yes plans flow machines, each receiving at an address of its
// own. No plans none, and there is no flow address.
export function setFlow(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { flow: on })
}

// "Collect syslog from your devices?"
export function setSyslog(s: NetworkAgentState, on: boolean): NetworkAgentState {
  return patchMonitor(s, { syslog: on })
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

// The presenter's shortcut: fills step 2 with a sample, in place of whatever was there. The first
// setup gets Production's (fillProductionSample), and any other the Lab's (fillLabSample), so the
// button fills each setup of an account with the sample that fits it. It sets step 2's own answers
// and the IP exclusions step 2 makes, and nothing of step 4's (addSampleExclusionRules adds those).
// It only works during setup, and on a step 2 that is already filled in, IP exclusion included, it
// changes nothing.
export function fillSampleMonitor(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup') return s
  return isFirstSetup(s) ? fillProductionSample(s) : fillLabSample(s)
}

// Whether this is the setup Production's sample belongs in: the first, which is how the names of a
// setup's machines take it too (machineName in setupNames.ts), so an id that doesn't read as
// `setup-N` is the first's.
function isFirstSetup(s: NetworkAgentState): boolean {
  const seq = setupIdNumber(s.id)
  return seq === null || seq === 1
}

// Production's sample: the sample ranges and credentials, flow and syslog on with 12,000 flow
// records and 3,000 syslog messages a second expected. Its IP exclusion (10.10.30.0/24, the lab's 64
// devices) is set along with them, in place of the IP exclusions there were: it is a `range` rule,
// which lives in the review slice with the rules of step 4 (see withSampleIpExclusion).
function fillProductionSample(s: NetworkAgentState): NetworkAgentState {
  // Copies, so the saved state never shares an object with the sample data.
  const credentials = SAMPLE_CREDENTIALS.map((c) => ({ ...c }))
  const monitor: MonitorState = {
    targetsText: SAMPLE_TARGETS_TEXT,
    neverScanText: '',
    credentials,
    // The counter has to be past the sample's ids, and it never moves back.
    nextCredentialSeq: Math.max(s.monitor.nextCredentialSeq, seqPast(credentials)),
    flow: true,
    syslog: true,
    flowRate: '12,000',
    syslogRate: '3,000',
  }
  const review = withSampleIpExclusion(s.review)
  return sameJson(monitor, s.monitor) && sameJson(review, s.review) ? s : { ...s, monitor, review }
}

// The review slice with the sample's IP exclusion as step 2's only one. The rules of step 4 (every
// kind but `range`) are left as they are, and so is the order of the list. A `range` rule that is
// the sample's, however it was typed (ruleKey), stays as it is. The other `range` rules go, and
// when none is left the sample's is added at the end, under the next id, with the counter moving on
// one. The fill never reaches into step 4: those rules are made there.
function withSampleIpExclusion(review: ReviewState): ReviewState {
  const sampleKey = ruleKey('range', SAMPLE_IP_EXCLUSION)
  const rules = review.rules.filter(
    ({ kind, value }) => kind !== 'range' || ruleKey(kind, value) === sampleKey,
  )
  if (rules.some(({ kind }) => kind === 'range')) return { ...review, rules }
  const added: ExclusionRule = {
    id: `rule-${review.nextRuleSeq}`, kind: 'range', value: SAMPLE_IP_EXCLUSION,
  }
  return { ...review, rules: [...rules, added], nextRuleSeq: review.nextRuleSeq + 1 }
}

// The Lab's sample, for a second setup: its two ranges (LAB_TARGETS_TEXT) and the sample's
// credentials, no flow and no syslog, no IP exclusion, and SNMP polled every 300 seconds with Ping as
// it starts (LAB_POLLING_DEFAULTS), which are step 5's defaults and so are set here along with step 2.
// Its flow and syslog volumes are blank, as they are when the answers are No. Step 2's IP exclusions
// are taken away, and the rules of step 4 stay, with the rule counter where it is and what the customer
// chose for single devices. Discovery finds 68 devices, and the plan is 1 SNMP machine and the
// failover machine.
function fillLabSample(s: NetworkAgentState): NetworkAgentState {
  const credentials = SAMPLE_CREDENTIALS.map((c) => ({ ...c }))
  const monitor: MonitorState = {
    targetsText: LAB_TARGETS_TEXT,
    neverScanText: '',
    credentials,
    nextCredentialSeq: Math.max(s.monitor.nextCredentialSeq, seqPast(credentials)),
    flow: false,
    syslog: false,
    flowRate: '',
    syslogRate: '',
  }
  const rules = s.review.rules.filter(({ kind }) => kind !== 'range')
  const review = { ...s.review, rules }
  const defaults = {
    ping: { ...LAB_POLLING_DEFAULTS.ping }, snmp: { ...LAB_POLLING_DEFAULTS.snmp },
  }
  const polling = { ...s.polling, defaults }
  return sameJson(monitor, s.monitor) && sameJson(review, s.review) && sameJson(polling, s.polling)
    ? s
    : { ...s, monitor, review, polling }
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

// What an expected volume is written as: digits, or digits in threes with commas between them, as in
// "12000" and "12,000". Nothing else is a volume, so "12,00", "12.5" and "1e4" are not.
const VOLUME_TEXT = /^(\d+|\d{1,3}(,\d{3})+)$/

// The number a typed volume stands for, or null when it isn't one: a whole number above 0, written
// with digits, commas allowed and spaces round it. A number too big to count on isn't one either.
// What sizing reads (expectedVolumes, discovery.ts) and what volumeProblem checks are both this.
export function parseVolume(text: string): number | null {
  const typed = text.trim()
  if (!VOLUME_TEXT.test(typed)) return null
  const volume = Number(typed.replace(/,/g, ''))
  return Number.isSafeInteger(volume) && volume > 0 ? volume : null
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
