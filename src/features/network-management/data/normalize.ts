import type { NamingRule } from '../logic/siteNaming'
import type {
  CustomTagTarget, NetworkManagementState, NmRule, RegexRule, SourceFilter, TopologyState,
} from '../types'

// Repairs saved Network management state when it loads.
//
// A save can come from an older version of the mocks or from a hand edit, so any field can hold
// the wrong kind of value, and the pages and the Demo controls panel read these fields without
// checking them: `"topology": null` alone crashes all of them. Each of the five fields is repaired
// on its own, so a bad one never costs the good ones beside it. The store throws a whole save away
// if the normalizer throws, so nothing here may throw on a bad value, and every check takes
// `unknown`.
//
// A field that is not valid takes its value from `initial`. The two lists are the exception once
// they are a list: `rules` keeps the rules that are whole and drops the others, and `renames` does
// the same with its entries. A top-level key that is not part of the state is not kept.
//
// A field whose shape changes updates its normalizer in the same commit, so a save from before the
// change still loads, with defaults where it needs them. What comes back is valid and JSON-safe.
// update() saves it and the next load runs it through here again, so a state that is already valid
// has to come back from this file unchanged.

// The values a saved field may hold. Each list is built from a record keyed by its type, so a value
// added to the type and left out of the record fails to compile. A list typed out by hand would
// still compile, and a demo saved with the new value would load back at its default. The lists are
// exported so a test can pin what each one holds.
type DevicesTarget = Extract<CustomTagTarget, { kind: 'devices' }>

const SOURCE_FILTER_MEMBERS: Record<SourceFilter, true> = {
  all: true, 'network-agent': true, 'cisco-meraki': true, 'juniper-mist': true,
}
const RULE_KIND_MEMBERS: Record<NmRule['kind'], true> = { regex: true, custom: true }
const TARGET_KIND_MEMBERS: Record<CustomTagTarget['kind'], true> = { devices: true, metrics: true }
const DEVICES_BY_MEMBERS: Record<DevicesTarget['by'], true> = {
  selection: true, source: true, range: true,
}
const TOPOLOGY_STATUS_MEMBERS: Record<TopologyState['status'], true> = {
  never: true, running: true, done: true,
}
const NAMING_MODE_MEMBERS: Record<NamingRule['mode'], true> = { parts: true, regex: true }

export const SOURCE_FILTERS: readonly SourceFilter[] =
  Object.keys(SOURCE_FILTER_MEMBERS) as SourceFilter[]
export const RULE_KINDS: readonly NmRule['kind'][] =
  Object.keys(RULE_KIND_MEMBERS) as Array<NmRule['kind']>
export const TARGET_KINDS: readonly CustomTagTarget['kind'][] =
  Object.keys(TARGET_KIND_MEMBERS) as Array<CustomTagTarget['kind']>
export const DEVICES_BYS: readonly DevicesTarget['by'][] =
  Object.keys(DEVICES_BY_MEMBERS) as Array<DevicesTarget['by']>
export const TOPOLOGY_STATUSES: readonly TopologyState['status'][] =
  Object.keys(TOPOLOGY_STATUS_MEMBERS) as Array<TopologyState['status']>
export const NAMING_MODES: readonly NamingRule['mode'][] =
  Object.keys(NAMING_MODE_MEMBERS) as Array<NamingRule['mode']>

// An array and null are objects to typeof, so neither counts as a record here.
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isOneOf<T extends string>(allowed: readonly T[], v: unknown): v is T {
  return allowed.some((a) => a === v)
}

function isStringList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string')
}

// A whole number from `least` up. Infinity (a hand-written 1e999) and NaN are numbers too, but not
// whole ones, and a number too big to count with is not valid state either.
function isWholeNumber(v: unknown, least: number): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= least
}

// A map of codes to readable values, like { SW: 'Switch' }.
function isStringMap(v: unknown): v is Record<string, string> {
  return isRecord(v) && Object.values(v).every((item) => typeof item === 'string')
}

// A regex rule's value maps: per tag key, one map of codes to readable values. The preview looks
// codes up in them, so a null where a map should be would crash it.
function isValueMaps(v: unknown): v is RegexRule['valueMaps'] {
  return isRecord(v) && Object.values(v).every(isStringMap)
}

// The devices a custom tag lands on, built again from its known fields, or null when it is not
// whole. Each "by" has the one field it needs.
function normalizeDevicesTarget(v: Record<string, unknown>): DevicesTarget | null {
  const { by } = v
  if (!isOneOf(DEVICES_BYS, by)) return null
  switch (by) {
    case 'selection':
      return isStringList(v.hostnames) ? { kind: 'devices', by, hostnames: v.hostnames } : null
    case 'source':
      return { kind: 'devices', by }
    case 'range':
      return typeof v.cidr === 'string' ? { kind: 'devices', by, cidr: v.cidr } : null
  }
}

// What a custom tag goes on: devices or metrics. The switch covers every kind, so a kind added to
// the type and not handled here fails to compile, because the function could then end without a
// return.
function normalizeTarget(v: unknown): CustomTagTarget | null {
  if (!isRecord(v) || !isOneOf(TARGET_KINDS, v.kind)) return null
  switch (v.kind) {
    case 'devices':
      return normalizeDevicesTarget(v)
    case 'metrics':
      return isStringList(v.metrics) ? { kind: 'metrics', metrics: v.metrics } : null
  }
}

// The rule a saved value stands for, built again from its known fields, or null when it is not
// whole. The pages trust the shape they are given: a pattern that is not text, value maps that are
// null or a source that is not on the list would crash them or print "undefined". Fields that are
// not part of a rule are not kept. A rule is judged on its type alone: a pattern that is not a
// valid regular expression, or an empty list of metrics, is kept, because the rule form shows that
// problem when the rule is opened.
function normalizeRule(v: unknown): NmRule | null {
  if (!isRecord(v)) return null
  const { id, kind, name, source } = v
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    !isOneOf(SOURCE_FILTERS, source) ||
    !isOneOf(RULE_KINDS, kind)
  ) {
    return null
  }
  switch (kind) {
    case 'regex': {
      const { pattern, valueMaps } = v
      return typeof pattern === 'string' && isValueMaps(valueMaps)
        ? { id, kind, name, source, pattern, valueMaps }
        : null
    }
    case 'custom': {
      const { key, value } = v
      const target = normalizeTarget(v.target)
      return typeof key === 'string' && typeof value === 'string' && target !== null
        ? { id, kind, name, source, key, value, target }
        : null
    }
  }
}

// The rules that are whole, in their saved order. One whose id an earlier one already has is left
// out too: the id is what the cards are keyed by, and what edit and delete find a rule with.
function normalizeRules(saved: unknown, initial: NmRule[]): NmRule[] {
  if (!Array.isArray(saved)) return initial
  const seen = new Set<string>()
  const rules: NmRule[] = []
  for (const item of saved) {
    const rule = normalizeRule(item)
    if (rule !== null && !seen.has(rule.id)) {
      seen.add(rule.id)
      rules.push(rule)
    }
  }
  return rules
}

// The first value of the rule counter that is past every id of the form "rule-3" in the list, so a
// new rule never gets an id that is already in use. 1 for an empty list. At most 15 digits keeps
// the number a safe integer.
function ruleSeqPast(rules: NmRule[]): number {
  let past = 1
  for (const { id } of rules) {
    const match = /^rule-(\d{1,15})$/.exec(id)
    if (match !== null) past = Math.max(past, Number(match[1]) + 1)
  }
  return past
}

// A whole number from 1 up, and past the number in every "rule-3" style id in the list. Without the
// second part, the next rule added could be given an id that is already in use.
function normalizeSeq(saved: unknown, initial: number, rules: NmRule[]): number {
  const seq = isWholeNumber(saved, 1) ? saved : initial
  return Math.max(seq, ruleSeqPast(rules))
}

// The topology job. Its three fields describe one job, so a status or a count that is not valid
// takes the whole job back to its default, rather than pairing a status with the counts of a run
// it does not belong to.
function normalizeTopology(saved: unknown, initial: TopologyState): TopologyState {
  if (!isRecord(saved)) return initial
  const { status, runTicks, runs } = saved
  return isOneOf(TOPOLOGY_STATUSES, status) && isWholeNumber(runTicks, 0) && isWholeNumber(runs, 0)
    ? { status, runTicks, runs }
    : initial
}

// How sites are named. The editor saves only a rule that is ready, but a rule is judged here on its
// type alone, like the tagging rules: parts out of order or a blank pattern is kept, because the
// editor shows what is wrong with it (until then, no site gets a name from the rule).
function normalizeNaming(saved: unknown, initial: NamingRule): NamingRule {
  if (!isRecord(saved)) return initial
  const { mode } = saved
  if (!isOneOf(NAMING_MODES, mode)) return initial
  switch (mode) {
    case 'regex':
      return typeof saved.pattern === 'string' ? { mode, pattern: saved.pattern } : initial
    case 'parts': {
      const { from, to, separator } = saved
      return isWholeNumber(from, 1) && isWholeNumber(to, 1) && typeof separator === 'string'
        ? { mode, from, to, separator }
        : initial
    }
  }
}

// The customer's own site names, by site id. An entry that is not text, or is blank, is left out:
// the pages read any name that is not empty as the customer's own, so a blank one would give a site
// no name at all. The blank rename is how the page takes a rename away, so it is never saved.
function normalizeRenames(saved: unknown, initial: Record<string, string>): Record<string, string> {
  if (!isRecord(saved)) return initial
  const kept = Object.entries(saved).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim() !== '',
  )
  return Object.fromEntries(kept)
}

// The normalizer the store runs on a saved object. `initial` is initialNmState(), so a field that
// is missing or not valid comes out at its default.
export function normalizeNm(
  saved: Record<string, unknown>,
  initial: NetworkManagementState,
): NetworkManagementState {
  const rules = normalizeRules(saved.rules, initial.rules)
  return {
    rules,
    nextRuleSeq: normalizeSeq(saved.nextRuleSeq, initial.nextRuleSeq, rules),
    topology: normalizeTopology(saved.topology, initial.topology),
    naming: normalizeNaming(saved.naming, initial.naming),
    renames: normalizeRenames(saved.renames, initial.renames),
  }
}
