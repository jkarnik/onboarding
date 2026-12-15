import { SAMPLE_RULES } from '../data/sampleData'
import { SCHEDULED_DEVICES } from '../data/scheduled'
import type {
  Cluster, ExclusionRule, ExclusionRuleKind, NetworkAgentState, SetupStepKey,
} from '../types'
import { clustersInForce, deviceCluster, possessive } from './clusters'
import { macVendorOf } from './devices'
import { foundDevices, pingRespondersFound } from './discovery'
import { buildInventory, type Device } from './inventory'
import { oncePerState } from './memo'
import { PING_RESPONDERS, type PingResponder } from './pingResponders'
import { rangeOf, ruleKey } from './ruleKey'
import { isStepReachable } from './setup'
import { countOf, ipToNumber, parseTargets, type TargetEntry } from './targets'

// The exclusion rules, of steps 2 and 4: a customer takes devices out of monitoring by range, by MAC
// vendor or by a part of the hostname, and each rule shows how many devices it removes. The rules are
// checked in the order they were added, and the first one that matches a device is the one that
// removes it. So a rule counts only the devices no rule before it removes, and the counts of all
// the rules add up to the devices removed. Taking an earlier rule away gives its devices to the
// rules after it. The rules apply to every device found, those found already and those found
// later. Every function here is pure. A reducer takes the whole Network Agent state and gives
// back the next one, or the very state it was handed when nothing would change.
//
// One list holds all the rules, and two steps make them. An IP exclusion, a `range` rule, is made
// in step 2, before discovery. The rules by MAC vendor or by hostname are made in step 4, once the
// devices are found. Each step shows and makes only its own kinds (kindsMadeIn), and the counting
// does not care which step made a rule: it goes by the order of the list.
//
// A cluster's own IP exclusions (step 2, Exclude IP ranges, in the cluster) take devices out too.
// They are not rules of the list: they cover only the cluster's ranges, they are kept in the cluster
// and not in `rules`, and no rule counts the devices they take. They are step 2's answers, set before
// any rule of step 4, so they come first: a device they take is theirs whatever rules match it, and a
// rule added later never takes or counts it.
//
// The customer also decides about single devices, and what they decide comes before the cluster's
// exclusions and the rules. They
// exclude a device themselves ("Excluded by you"), and they include a device a rule excludes, which
// makes it an exception to the rules: every rule leaves it, one added later too, and it stays one
// when its rule is taken away and the rule is added again. Both are kept as device ids (`excluded`
// and `included` of the review slice). A rule does not count the exceptions it leaves, nor the
// devices the customer excluded, which are out whatever the rules say.

// The kinds of rule, in the order a customer is offered them. The list is built from a record
// keyed by its type, so a kind added to the type and left out of the record fails to compile. A
// list typed out by hand would still compile, and the picker and the check on saved rules would
// quietly miss the new kind.
const KIND_MEMBERS: Record<ExclusionRuleKind, true> = {
  range: true,
  'mac-vendor': true,
  hostname: true,
}

export const EXCLUSION_RULE_KINDS: readonly ExclusionRuleKind[] =
  Object.keys(KIND_MEMBERS) as ExclusionRuleKind[]

// What is said when a value is not whole for its kind, when the kind is none of the three, and when
// a rule is in the list already.
const SHAPE_PROBLEMS: Record<ExclusionRuleKind, string> = {
  range: 'Enter a range like 10.64.60.0/24',
  'mac-vendor': 'Choose a vendor',
  hostname: 'Enter part of a hostname',
}

const CHOOSE_A_KIND = 'Choose a rule type'

const ALREADY_IN_LIST = 'This rule is already in the list'

// What is wrong with a value, whatever else is in the list: a range has to be one CIDR or one IP
// address, and the other kinds have to have something in them. The spaces around it do not count.
// The normalizer of saved rules asks the same, so a rule that is added can be loaded again.
export function ruleShapeProblem(kind: ExclusionRuleKind, value: string): string | null {
  const text = value.trim()
  const whole = kind === 'range' ? rangeOf(text) !== null : text !== ''
  return whole ? null : SHAPE_PROBLEMS[kind]
}

// What makes two rules the same rule is ruleKey's (logic/ruleKey.ts): the same kind and the same
// value, a range going by the addresses it covers. It stays exported from here, where its callers
// have always read it.
export { ruleKey }

// What is wrong with a rule about to be added, or null when it can be added. The kind is checked
// first: the type says what it should be, but a picker can hand over anything, and a value cannot
// be judged for a kind that does not exist. Then the shape, then a rule already in the list. A rule
// about to take the place of another is judged with the id of that rule in `replacing`: the rule it
// replaces does not count as a rule in the list, as a rule is not the same rule as itself, so a
// rule can be saved as it is or written another way.
export function exclusionRuleProblem(
  s: NetworkAgentState,
  kind: ExclusionRuleKind,
  value: string,
  replacing?: string,
): string | null {
  if (!EXCLUSION_RULE_KINDS.includes(kind)) return CHOOSE_A_KIND
  const shape = ruleShapeProblem(kind, value)
  if (shape !== null) return shape
  const key = ruleKey(kind, value)
  const taken = s.review.rules.some(
    (rule) => rule.id !== replacing && ruleKey(rule.kind, rule.value) === key,
  )
  return taken ? ALREADY_IN_LIST : null
}

// "Add rule": the rule goes at the end of the list under the next id, with its value as the
// customer typed it, less the spaces around it. A rule with a problem is not added, and the very
// state comes back.
export function addExclusionRule(
  s: NetworkAgentState,
  kind: ExclusionRuleKind,
  value: string,
): NetworkAgentState {
  if (exclusionRuleProblem(s, kind, value) !== null) return s
  const { rules, nextRuleSeq } = s.review
  const rule: ExclusionRule = { id: `rule-${nextRuleSeq}`, kind, value: value.trim() }
  return { ...s, review: { ...s.review, rules: [...rules, rule], nextRuleSeq: nextRuleSeq + 1 } }
}

// "Remove": the rule with this id leaves the list, and the devices it removed go to the rules after
// it, if they match. The counter stays where it is. An id that no rule has changes nothing.
export function removeExclusionRule(s: NetworkAgentState, id: string): NetworkAgentState {
  const { rules } = s.review
  if (!rules.some((rule) => rule.id === id)) return s
  return { ...s, review: { ...s.review, rules: rules.filter((rule) => rule.id !== id) } }
}

// "Save" on a rule being edited: the rule with this id becomes this kind and value, less the spaces
// around it, and keeps its id and its place in the list, so the rules before and after it keep
// theirs. What the rules remove is worked out again from the new list. The very state comes back
// for an id that no rule has, for a rule with a problem, and for a rule that would not change.
export function replaceExclusionRule(
  s: NetworkAgentState,
  id: string,
  kind: ExclusionRuleKind,
  value: string,
): NetworkAgentState {
  const { rules } = s.review
  const index = rules.findIndex((rule) => rule.id === id)
  if (index < 0 || exclusionRuleProblem(s, kind, value, id) !== null) return s
  const edited: ExclusionRule = { id, kind, value: value.trim() }
  if (rules[index].kind === edited.kind && rules[index].value === edited.value) return s
  const next = rules.map((rule, i) => (i === index ? edited : rule))
  return { ...s, review: { ...s.review, rules: next } }
}

// "Add Acme Retail's exclusion rules", the presenter's control in step 4: the sample's two rules of
// step 4 (SAMPLE_RULES) go to the end of the list, one after the other as Add rule would add them,
// so a rule already in the list is not added again, and the rest take the next ids. It is offered
// during setup once step 4 can be opened, and until then, and live, the very state comes back, as it
// does when both rules are in the list already.
export function addSampleExclusionRules(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup' || !isStepReachable(s, 'exclude')) return s
  return SAMPLE_RULES.reduce((now, { kind, value }) => addExclusionRule(now, kind, value), s)
}

// What each kind of rule says before its value, in the spec's words, as the Status of a device
// reads it after "Excluded by rule: ". A record keyed by the type, so a kind left out of it fails to
// compile. The labels below are made from these.
const RULE_TEXT_STARTS: Record<ExclusionRuleKind, string> = {
  range: 'IP range',
  'mac-vendor': 'MAC vendor',
  hostname: 'hostname contains',
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

// What each kind of rule is called, which is also the words a rule's label starts with: the words of
// RULE_TEXT_STARTS with a capital first letter, as a line of a list starts. The screen shows the kinds
// by these names and does not type them again.
export const RULE_KIND_LABELS: Readonly<Record<ExclusionRuleKind, string>> = {
  range: capitalised(RULE_TEXT_STARTS.range),
  'mac-vendor': capitalised(RULE_TEXT_STARTS['mac-vendor']),
  hostname: capitalised(RULE_TEXT_STARTS.hostname),
}

// How a rule reads in a list, like "IP range 10.64.60.0/24": its kind, then its value as it was added.
export function ruleLabel(rule: ExclusionRule): string {
  return `${RULE_KIND_LABELS[rule.kind]} ${rule.value}`
}

// How a rule reads after "Excluded by rule: ", like "hostname contains printer" or "MAC vendor Axis
// Communications": its kind in words, then its value as it was added. The list of rules says the same
// with a capital first letter.
export function ruleText(rule: ExclusionRule): string {
  return `${RULE_TEXT_STARTS[rule.kind]} ${rule.value}`
}

// The part of a device a rule looks at. Every device of the inventory has all of it.
type RuleTarget = Readonly<Pick<Device, 'id' | 'hostname' | 'ip' | 'vendor'>>

type Matcher = (device: RuleTarget) => boolean

const NEVER: Matcher = () => false

// A rule made ready to be tried on many devices: its range is read, or its text lowercased, once.
// A range matches by the address of the device, a MAC vendor by the owner of the vendor's MAC
// address block, and a hostname by containing the text. Letters count in any case. A rule that
// is not whole, with no text or with a range that is none, matches nothing.
function matcherFor(kind: ExclusionRuleKind, value: string): Matcher {
  const text = value.trim()
  const lower = text.toLowerCase()
  switch (kind) {
    case 'range': {
      const range = rangeOf(text)
      if (range === null) return NEVER
      return (device) => {
        const address = ipToNumber(device.ip)
        return address !== null && address >= range.start && address <= range.end
      }
    }
    case 'mac-vendor':
      return text === '' ? NEVER : (device) => macVendorOf(device).toLowerCase() === lower
    case 'hostname':
      return text === '' ? NEVER : (device) => device.hostname.toLowerCase().includes(lower)
  }
}

// Whether a rule matches a device, whatever the other rules are.
export function ruleMatches(rule: ExclusionRule, device: RuleTarget): boolean {
  return matcherFor(rule.kind, rule.value)(device)
}

// The two lists of what the customer decided about single devices, as sets, so that asking about a
// device is a lookup and not a search of a list that may be thousands of ids long. They are made
// once for a state and shared, so they are read-only.
interface Decisions {
  readonly excluded: ReadonlySet<string>
  readonly included: ReadonlySet<string>
}

const decisionsOf = oncePerState(
  (s: NetworkAgentState): Decisions => ({
    excluded: new Set(s.review.excluded),
    included: new Set(s.review.included),
  }),
)

// The IP exclusions of each cluster in force that has any, read once for a state, as typed in step 2
// until the first discovery is done and as saved after it (clustersInForce says which). A cluster
// with no line that is an address or a range has no entry, so a setup with none asks nothing more
// of a device.
const clusterLinesOf = oncePerState((s): ReadonlyMap<string, readonly TargetEntry[]> => {
  const lines = new Map<string, readonly TargetEntry[]>()
  for (const cluster of clustersInForce(s)) {
    const { entries } = parseTargets(cluster.excludeText)
    if (entries.length > 0) lines.set(cluster.id, entries)
  }
  return lines
})

// The cluster that takes a device out with its IP exclusions, and the first of its lines, as typed,
// that holds the address; null when none does. The cluster is the one whose ranges hold the address,
// so a line that reaches past its cluster's ranges takes nothing from another cluster or from none.
// A device not found yet is tried on the spot.
export function clusterTaking(
  s: NetworkAgentState, device: RuleTarget,
): Readonly<{ cluster: Cluster; entry: string }> | null {
  const lines = clusterLinesOf(s)
  if (lines.size === 0) return null
  const cluster = deviceCluster(device, s)
  const entries = cluster === null ? undefined : lines.get(cluster.id)
  const address = ipToNumber(device.ip)
  if (cluster === null || entries === undefined || address === null) return null
  const line = entries.find(({ start, end }) => address >= start && address <= end)
  return line === undefined ? null : { cluster, entry: line.text }
}

// What the rules and the customer's decisions do to the devices found, worked out in one pass over
// them. `found` is how many there are, and `monitored` how many of them are monitored: the ones no
// rule removes, no cluster's IP exclusions take and the customer did not exclude, and the exceptions
// to the rules. `removes` is, for each rule in the list, the found devices it removes: those it is
// the first to match, less the exceptions and the devices the customer excluded, which no rule
// counts. `byCluster` is the found devices that a cluster's IP exclusions take, whichever rules match
// them, less the exceptions and the devices the customer excluded. `ruleIndexOf` has an
// entry for every found device, when there are rules: the place in the list of the first rule that
// matches it, or -1 when none does, whatever the customer decided about it. `open` is the found
// devices that a rule added now could still remove, in the order they were found: the monitored
// ones less the exceptions, which every rule leaves; a device a cluster's exclusions take is not
// open, since it is out already and no rule takes or counts it. Everyone who asks about a state is handed the
// same one, so none of it can be changed.
interface Matching {
  readonly found: number
  readonly monitored: number
  readonly removes: ReadonlyArray<number>
  readonly byCluster: number
  readonly ruleIndexOf: ReadonlyMap<string, number>
  readonly open: ReadonlyArray<RuleTarget>
}

function computeMatching(s: NetworkAgentState): Matching {
  const { rules } = s.review
  const { excluded, included } = decisionsOf(s)
  const found = foundDevices(s)
  // Nothing to decide with: every device found is monitored, and a rule added now could take any.
  if (
    rules.length === 0 && excluded.size === 0 && included.size === 0 && clusterLinesOf(s).size === 0
  ) {
    const all = found.length
    return { found: all, monitored: all, removes: [], byCluster: 0, ruleIndexOf: new Map(), open: found }
  }
  const matchers = rules.map((rule) => matcherFor(rule.kind, rule.value))
  const removes = rules.map(() => 0)
  const ruleIndexOf = new Map<string, number>()
  const open: RuleTarget[] = []
  let monitored = 0
  let byCluster = 0
  for (const device of found) {
    const index = matchers.findIndex((matches) => matches(device))
    ruleIndexOf.set(device.id, index)
    // The same order as exclusionOf: an exception first, then a device the customer excluded, which
    // is out and counted by no rule, then the cluster's IP exclusions, which no rule counts a device
    // of, and last the rules.
    if (included.has(device.id)) monitored++
    else if (!excluded.has(device.id)) {
      if (clusterTaking(s, device) !== null) byCluster++
      else if (index >= 0) removes[index]++
      else {
        open.push(device)
        monitored++
      }
    }
  }
  return { found: found.length, monitored, removes, byCluster, ruleIndexOf, open }
}

const matchingOf = oncePerState(computeMatching)

// The first rule in the list that matches a device, or null when none does, whatever the customer
// decided about the device. The answer for the devices found is worked out once for the state. A
// device not found yet is tried against the rules on the spot.
function matchingRule(s: NetworkAgentState, device: RuleTarget): ExclusionRule | null {
  const { rules } = s.review
  if (rules.length === 0) return null
  const index = matchingOf(s).ruleIndexOf.get(device.id)
  if (index === undefined) return rules.find((rule) => ruleMatches(rule, device)) ?? null
  return index < 0 ? null : rules[index]
}

// Whether a device is monitored as far as exclusions go, and if it is not, who excluded it: the IP
// exclusions of the cluster whose ranges hold it (`cluster`, with `entry`, the first of those lines, as
// typed, that holds its address), a rule (`rule`, the first that matches it) or the customer (`you`).
// The answers are shared, so they are read-only.
export type DeviceExclusion =
  | Readonly<{ kind: 'monitored' }>
  | Readonly<{ kind: 'rule'; rule: ExclusionRule }>
  | Readonly<{ kind: 'cluster'; cluster: Cluster; entry: string }>
  | Readonly<{ kind: 'you' }>

const MONITORED: DeviceExclusion = { kind: 'monitored' }
const BY_YOU: DeviceExclusion = { kind: 'you' }

// Who excludes a device, the first of these that applies: the customer included it, as an exception
// to the rules, so it is monitored; the customer excluded it; the cluster whose ranges hold its address
// has an IP exclusion that holds it (the cluster's own Exclude IP ranges of step 2, which cover only its
// ranges and sit apart from the rules; they are step 2's answers, set before the rules of step 4, so
// no rule takes or counts a device they took); a rule matches it, and the first rule that does
// excludes it; and none of that, so it is monitored. What the customer decided comes before the
// cluster's lines and the rules, and an exception before an exclusion, though the reducers never leave
// an id in both lists. The cluster's lines are the ones in force (clustersInForce): step 2's own before
// the first discovery, and the saved ones after. This is the one place that says so: the table, the
// loads and the profiles ask here.
export function exclusionOf(s: NetworkAgentState, device: RuleTarget): DeviceExclusion {
  const { excluded, included } = decisionsOf(s)
  if (included.has(device.id)) return MONITORED
  if (excluded.has(device.id)) return BY_YOU
  const taking = clusterTaking(s, device)
  if (taking !== null) return { kind: 'cluster', ...taking }
  const rule = matchingRule(s, device)
  return rule === null ? MONITORED : { kind: 'rule', rule }
}

// The rule that removes a device, or null for a device that stays. A device that is an exception to
// the rules, that the customer excluded or that a cluster's IP exclusions take is removed by no rule,
// whichever rules match it.
export function excludingRule(s: NetworkAgentState, device: RuleTarget): ExclusionRule | null {
  const exclusion = exclusionOf(s, device)
  return exclusion.kind === 'rule' ? exclusion.rule : null
}

// Each rule with the number of devices it removes: those found that it matches and no rule before
// it does, less the exceptions and the devices the customer excluded. They add up to every device
// the rules remove. A device a cluster's IP exclusions take is no rule's, whichever rules match it:
// the cluster's lines are asked first.
export function rulePreviews(
  s: NetworkAgentState,
): Array<{ rule: ExclusionRule; removes: number }> {
  const { rules } = s.review
  if (rules.length === 0) return []
  const { removes } = matchingOf(s)
  return rules.map((rule, i) => ({ rule, removes: removes[i] }))
}

// The step that makes each kind of rule: an IP exclusion in step 2, the other two in step 4. A
// record keyed by the type, like the members of the kinds, so a kind added to the type and left out
// of it fails to compile.
export type RuleStep = Extract<SetupStepKey, 'monitor' | 'exclude'>

const STEP_OF_KIND: Record<ExclusionRuleKind, RuleStep> = {
  range: 'monitor',
  'mac-vendor': 'exclude',
  hostname: 'exclude',
}

// The kinds of rule a step makes, in the order a customer is offered them.
export function kindsMadeIn(step: RuleStep): readonly ExclusionRuleKind[] {
  return EXCLUSION_RULE_KINDS.filter((kind) => STEP_OF_KIND[kind] === step)
}

// The previews of the rules a step makes, in the order of the list and with the counts of the one
// list: a rule counts the devices no rule before it removes, whichever step made that rule.
export function rulePreviewsIn(
  s: NetworkAgentState,
  step: RuleStep,
): Array<{ rule: ExclusionRule; removes: number }> {
  return rulePreviews(s).filter(({ rule }) => STEP_OF_KIND[rule.kind] === step)
}

// Names in a sentence: "A", "A and B", "A, B and C", as planText's listOf says them. It is said
// again here since importing planText would make a cycle through the plan.
function namesIn(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// The IP exclusions of the clusters in force: each line named by its cluster, "Data center's 10.10.19.0/27",
// the clusters in step 2's order, and how many of the devices found they take, which no rule counts (less
// the exceptions and the devices the customer excluded). Both are empty and 0 with no such line.
export function clusterExclusions(s: NetworkAgentState): Readonly<{ lines: string[]; devices: number }> {
  const lines = clustersInForce(s).flatMap((cluster) =>
    (clusterLinesOf(s).get(cluster.id) ?? []).map(({ text }) => `${possessive(cluster.name)} ${text}`))
  return { lines, devices: lines.length === 0 ? 0 : matchingOf(s).byCluster }
}

// The line of step 4 for the exclusions made in step 2: "Also excluded: 64 devices in 10.10.30.0/24,
// set in step 2." It names the values of step 2's rows as typed, then each line of each cluster's own
// IP exclusions as "Data center's 10.10.19.0/27", the clusters in step 2's order, and counts the
// devices they remove, as the rows do. Until discovery is done there is nothing to count and it says
// "devices". With no IP exclusion in step 2, the setup's or a cluster's, there is no line, so null.
export function alsoExcludedLine(s: NetworkAgentState): string | null {
  const rows = rulePreviewsIn(s, 'monitor')
  const { lines: clusterNames, devices: byCluster } = clusterExclusions(s)
  if (rows.length === 0 && clusterNames.length === 0) return null
  const removed = rows.reduce((sum, { removes }) => sum + removes, 0) + byCluster
  const devices = s.discovery.status === 'done' ? countOf(removed, 'device') : 'devices'
  const names = [...rows.map(({ rule }) => rule.value), ...clusterNames]
  return `Also excluded: ${devices} in ${namesIn(names)}, set in step 2.`
}

// How many devices a rule would remove if it were added now, which is the devices it matches that
// the rules already there leave, less the exceptions, the devices the customer excluded and the
// devices a cluster's IP exclusions take (they are out already, and no rule takes or counts them),
// or null when it has a problem and cannot be added. This is the number the rule shows once it is in
// the list, at the end of it.
export function previewNewRule(
  s: NetworkAgentState,
  kind: ExclusionRuleKind,
  value: string,
): number | null {
  if (exclusionRuleProblem(s, kind, value) !== null) return null
  const matches = matcherFor(kind, value)
  return matchingOf(s).open.filter(matches).length
}

// How many devices discovery has found, how many of them are monitored and how many are excluded,
// by a rule, by a cluster's IP exclusions or by the customer, as far as this setup's own exclusions go. The last two add up to
// the first. Step 4's count line and its Show choices (excludeShowCounts) give the same numbers,
// since a device another agent monitors too is monitored here.
export function excludeCounts(
  s: NetworkAgentState,
): { found: number; monitored: number; excluded: number } {
  const { found, monitored } = matchingOf(s)
  return { found, monitored, excluded: found - monitored }
}

// "Exclude N selected": these devices are excluded by the customer, and are out of monitoring
// whatever the rules say. A device that was an exception stops being one. A device a rule excludes
// is excluded by the customer too, so it stays out if its rule goes. An id that is none of the
// devices found is passed over, since only a device that is found can be selected. The list stays
// sorted and holds each id once, so the order of the clicks leaves no trace in the save. The very
// state comes back when no device would change.
export function excludeDevices(s: NetworkAgentState, ids: readonly string[]): NetworkAgentState {
  const found = new Set(foundDevices(s).map((device) => device.id))
  const { excluded, included } = decisionsOf(s)
  const chosen = new Set(ids.filter((id) => found.has(id)))
  const adding = [...chosen].filter((id) => !excluded.has(id))
  const dropping = [...chosen].some((id) => included.has(id))
  if (adding.length === 0 && !dropping) return s
  const review = s.review
  return {
    ...s,
    review: {
      ...review,
      excluded: adding.length === 0 ? review.excluded : [...review.excluded, ...adding].sort(),
      included: dropping ? review.included.filter((id) => !chosen.has(id)) : review.included,
    },
  }
}

// A device that answers only ping, as a rule or a cluster's IP exclusions read it: its address is its
// hostname, and it has no vendor (step 4's row reads it the same way).
const responderTarget = ({ id, ip }: Readonly<PingResponder>): RuleTarget =>
  ({ id, ip, hostname: ip, vendor: '' })

// "Include": the device is monitored again. One the customer excluded is no longer. One that a rule
// excludes is made an exception to the rules, since the rule would exclude it again: the device
// stays monitored when the rule is taken away and added again, and no rule added later takes it.
// So is one that its cluster's IP exclusions take, since they would take it again. A device
// excluded by the customer that a rule or its cluster's IP exclusions match too is both taken back
// and made an exception. The device is one found by SNMP (foundDevices) or one found that answers only
// ping (pingRespondersFound), which a rule or a cluster's line may exclude as well, and which is not
// monitored when it is included until the customer chooses it. An id that is none of the devices found is
// passed over, and so is a device that nothing excludes. The very state comes back when nothing would
// change.
export function includeDevice(s: NetworkAgentState, id: string): NetworkAgentState {
  const found = foundDevices(s).find((device) => device.id === id)
  const responder = found === undefined ? pingRespondersFound(s).find((r) => r.id === id) : undefined
  const device: RuleTarget | undefined = found ?? (responder && responderTarget(responder))
  if (device === undefined) return s
  const { excluded, included } = decisionsOf(s)
  const dropping = excluded.has(id)
  const exception =
    !included.has(id) && (matchingRule(s, device) !== null || clusterTaking(s, device) !== null)
  if (!dropping && !exception) return s
  const review = s.review
  return {
    ...s,
    review: {
      ...review,
      excluded: dropping ? review.excluded.filter((other) => other !== id) : review.excluded,
      included: exception ? [...review.included, id].sort() : review.included,
    },
  }
}

// Every id a device can have in the sample: those of the inventory, of the scheduled discovery's
// devices and of the devices that answer only ping. Built on the first ask.
let knownIds: ReadonlySet<string> | null = null
function isKnownDevice(id: string): boolean {
  if (knownIds === null) {
    knownIds = new Set([
      ...buildInventory().map((device) => device.id),
      ...SCHEDULED_DEVICES.map((device) => device.id),
      ...PING_RESPONDERS.map((responder) => responder.id),
    ])
  }
  return knownIds.has(id)
}

// "Ping only N selected" and "Monitor with ping only": these devices are monitored with ping only. Each
// is a device of the sample, one that answers SNMP or one that answers only ping, so it is not looked up
// among the devices found: a selection was made from the table, which lists them. They are kept in the
// order they were chosen, once each, and one that is there already or is no device is passed over. The
// very state comes back when no device would change.
export function moveToPingOnly(s: NetworkAgentState, ids: readonly string[]): NetworkAgentState {
  const have = new Set(s.review.pingOnly)
  const adding = [...new Set(ids)].filter((id) => !have.has(id) && isKnownDevice(id))
  if (adding.length === 0) return s
  return { ...s, review: { ...s.review, pingOnly: [...s.review.pingOnly, ...adding] } }
}

// The state with a device taken out of ping only, or the very state when it was not in it.
function withoutPingOnly(s: NetworkAgentState, id: string): NetworkAgentState {
  if (!s.review.pingOnly.includes(id)) return s
  return { ...s, review: { ...s.review, pingOnly: s.review.pingOnly.filter((other) => other !== id) } }
}

// "SNMP again": the device is polled over SNMP again, as it was before it was moved. An id that was
// not moved is passed over, and the very state comes back.
export function snmpAgain(s: NetworkAgentState, id: string): NetworkAgentState {
  return withoutPingOnly(s, id)
}

// "Don't monitor": a device that answers only ping, which the customer chose to monitor with ping only,
// is not monitored again, as it was before it was chosen. An id that was not chosen is passed over, and
// the very state comes back.
export function dontMonitor(s: NetworkAgentState, id: string): NetworkAgentState {
  return withoutPingOnly(s, id)
}

// The devices that answer only ping that a setup monitors, with ping only: those found so far
// (pingRespondersFound) that the customer chose (`review.pingOnly`) and that no exclusion takes,
// asked of exclusionOf as step 4's row asks it (the address is the hostname, and there is no vendor).
// In the order found. A device of the inventory moved to ping only is not here: it is among the devices
// found, and counted there. Read once for a state and shared, so it is read-only.
const monitoredRespondersOf = oncePerState((s): ReadonlyArray<Readonly<PingResponder>> => {
  const chosen = new Set(s.review.pingOnly)
  if (chosen.size === 0) return []
  return pingRespondersFound(s).filter(
    (responder) =>
      chosen.has(responder.id) &&
      exclusionOf(s, responderTarget(responder)).kind === 'monitored',
  )
})

export function monitoredPingResponders(s: NetworkAgentState): ReadonlyArray<Readonly<PingResponder>> {
  return monitoredRespondersOf(s)
}

// Counts the devices found for each MAC vendor, and puts the vendors in alphabetical order. The
// list is shared by everyone who asks about the state, so it cannot be changed.
function computeVendorChoices(
  s: NetworkAgentState,
): ReadonlyArray<Readonly<{ vendor: string; devices: number }>> {
  const counts = new Map<string, number>()
  for (const device of foundDevices(s)) {
    const vendor = macVendorOf(device)
    counts.set(vendor, (counts.get(vendor) ?? 0) + 1)
  }
  return [...counts]
    .map(([vendor, devices]) => ({ vendor, devices }))
    .sort((a, b) => a.vendor.localeCompare(b.vendor, 'en'))
}

const vendorChoicesOf = oncePerState(computeVendorChoices)

// The vendors to choose from for a MAC vendor rule: the owner of the MAC address block of each
// vendor among the devices found, with how many devices it has, in alphabetical order. The rules
// do not change it. A new list comes back each time, so a screen can do what it likes with it.
export function macVendorChoices(s: NetworkAgentState): Array<{ vendor: string; devices: number }> {
  return vendorChoicesOf(s).map((choice) => ({ ...choice }))
}
