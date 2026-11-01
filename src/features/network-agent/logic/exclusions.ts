import type { ExclusionRule, ExclusionRuleKind, NetworkAgentState } from '../types'
import { macVendorOf } from './devices'
import { foundDevices } from './discovery'
import type { Device } from './inventory'
import { ipToNumber, parseTargets, type TargetEntry } from './targets'

// Step 4's exclusion rules: a customer takes devices out of monitoring by range, by MAC vendor or
// by a part of the hostname, and each rule shows how many devices it removes. The rules are
// checked in the order they were added, and the first one that matches a device is the one that
// removes it. So a rule counts only the devices no rule before it removes, and the counts of all
// the rules add up to the devices removed. Taking an earlier rule away gives its devices to the
// rules after it. The rules apply to every device found, those found already and those found
// later. Every function here is pure. A reducer takes the whole Network Agent state and gives
// back the next one, or the very state it was handed when nothing would change.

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

// What is said when a value is not whole for its kind, and when a rule is in the list already.
const SHAPE_PROBLEMS: Record<ExclusionRuleKind, string> = {
  range: 'Enter a range like 10.64.60.0/24',
  'mac-vendor': 'Choose a vendor',
  hostname: 'Enter part of a hostname',
}

const ALREADY_IN_LIST = 'This rule is already in the list'

// The first and last address of a range, or null for text that is not exactly one CIDR range or one
// IP address. A start–end range is not a range for a rule, and neither is a list of several.
function rangeOf(text: string): Pick<TargetEntry, 'start' | 'end'> | null {
  const { entries, problems } = parseTargets(text)
  if (entries.length !== 1 || problems.length > 0 || entries[0].kind === 'range') return null
  return entries[0]
}

// What is wrong with a value, whatever else is in the list: a range has to be one CIDR or one IP
// address, and the other kinds have to have something in them. The spaces around it do not count.
// The normalizer of saved rules asks the same, so a rule that is added can be loaded again.
export function ruleShapeProblem(kind: ExclusionRuleKind, value: string): string | null {
  const text = value.trim()
  const whole = kind === 'range' ? rangeOf(text) !== null : text !== ''
  return whole ? null : SHAPE_PROBLEMS[kind]
}

// What makes two rules the same rule: the same kind and the same value, in any case and with any
// spaces around it. Two texts for one range, like 10.64.60.0/24 and 10.64.60.9/24, are two rules.
export function ruleKey(kind: ExclusionRuleKind, value: string): string {
  return `${kind} ${value.trim().toLowerCase()}`
}

// What is wrong with a rule about to be added, or null when it can be added. The shape comes
// first, then a rule that is already in the list.
export function exclusionRuleProblem(
  s: NetworkAgentState,
  kind: ExclusionRuleKind,
  value: string,
): string | null {
  const shape = ruleShapeProblem(kind, value)
  if (shape !== null) return shape
  const key = ruleKey(kind, value)
  const taken = s.review.rules.some((rule) => ruleKey(rule.kind, rule.value) === key)
  return taken ? ALREADY_IN_LIST : null
}

// The first value of the rule counter that is past every id of the form "rule-3" in the list, so a
// new rule never gets an id that is already in use. 1 for an empty list. A longer number than 15
// digits is not counted, because it could not be added to without losing its last digits.
export function ruleSeqPast(rules: readonly ExclusionRule[]): number {
  let past = 1
  for (const { id } of rules) {
    const match = /^rule-(\d{1,15})$/.exec(id)
    if (match !== null) past = Math.max(past, Number(match[1]) + 1)
  }
  return past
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

// The words a rule's label starts with, by kind.
const LABEL_PREFIXES: Record<ExclusionRuleKind, string> = {
  range: 'Range',
  'mac-vendor': 'MAC vendor',
  hostname: 'Hostname contains',
}

// How a rule reads in a list, like "Range 10.64.60.0/24": its kind, then its value as it was added.
export function ruleLabel(rule: ExclusionRule): string {
  return `${LABEL_PREFIXES[rule.kind]} ${rule.value}`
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

// What the rules do to the devices found, worked out in one pass over them. `removes` is, for each
// rule in the list, the found devices it is the first to match. `ruleIndexOf` has an entry for
// every found device, when there are rules: the place in the list of the rule that removes it, or
// -1 for a device that stays. `kept` is the found devices that stay, in the order they were found.
interface Matching {
  removes: number[]
  ruleIndexOf: Map<string, number>
  kept: ReadonlyArray<RuleTarget>
}

function computeMatching(s: NetworkAgentState): Matching {
  const { rules } = s.review
  const found = foundDevices(s)
  if (rules.length === 0) return { removes: [], ruleIndexOf: new Map(), kept: found }
  const matchers = rules.map((rule) => matcherFor(rule.kind, rule.value))
  const removes = rules.map(() => 0)
  const ruleIndexOf = new Map<string, number>()
  const kept: RuleTarget[] = []
  for (const device of found) {
    const index = matchers.findIndex((matches) => matches(device))
    ruleIndexOf.set(device.id, index)
    if (index < 0) kept.push(device)
    else removes[index]++
  }
  return { removes, ruleIndexOf, kept }
}

// Remembers what `compute` gives for a state, so asking again about the same state, as a screen
// does many times, costs a lookup and not another pass over 9,870 devices. A state is never
// changed once it is made, and the memory of it goes when the state does.
function oncePerState<T extends object>(compute: (s: NetworkAgentState) => T) {
  const known = new WeakMap<NetworkAgentState, T>()
  return (s: NetworkAgentState): T => {
    let result = known.get(s)
    if (result === undefined) {
      result = compute(s)
      known.set(s, result)
    }
    return result
  }
}

const matchingOf = oncePerState(computeMatching)

// The first rule in the list that matches a device, which is the rule that removes it, or null for
// a device that stays. The answer for the devices found is worked out once for the state. A device
// not found yet is tried against the rules on the spot.
export function excludingRule(s: NetworkAgentState, device: RuleTarget): ExclusionRule | null {
  const { rules } = s.review
  if (rules.length === 0) return null
  const index = matchingOf(s).ruleIndexOf.get(device.id)
  if (index === undefined) return rules.find((rule) => ruleMatches(rule, device)) ?? null
  return index < 0 ? null : rules[index]
}

// Each rule with the number of devices it removes: those found that it matches and no rule before
// it does. They add up to every device the rules remove.
export function rulePreviews(
  s: NetworkAgentState,
): Array<{ rule: ExclusionRule; removes: number }> {
  const { rules } = s.review
  if (rules.length === 0) return []
  const { removes } = matchingOf(s)
  return rules.map((rule, i) => ({ rule, removes: removes[i] }))
}

// How many devices a rule would remove if it were added now, which is the devices it matches that
// the rules already there leave, or null when it has a problem and cannot be added. This is the
// number the rule shows once it is in the list, at the end of it.
export function previewNewRule(
  s: NetworkAgentState,
  kind: ExclusionRuleKind,
  value: string,
): number | null {
  if (exclusionRuleProblem(s, kind, value) !== null) return null
  const matches = matcherFor(kind, value)
  return matchingOf(s).kept.filter(matches).length
}

// Counts the devices found for each MAC vendor, and puts the vendors in alphabetical order.
function computeVendorChoices(s: NetworkAgentState): Array<{ vendor: string; devices: number }> {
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
