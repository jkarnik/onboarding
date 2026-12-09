import { isDeviceId } from '../logic/devices'
import { EXCLUSION_RULE_KINDS, ruleKey, ruleShapeProblem } from '../logic/exclusions'
import { isInterfaceId } from '../logic/flowSources'
import type { ExclusionRule, ReviewState } from '../types'
import { deviceIdsOr, isOneOf, isRecord, nextSeqOr } from './normalizeHelpers'

// The review part of the saved state: what the customer chose about the devices found. An older save
// may hold a choice for each device (`settings`) and whether "Do this later" was pressed
// (`deferred`). A device has no choices of its own now, so this builds the slice from the fields it
// knows, and those two do not load. The rules every normalizer follows are in normalize.ts.

// The rule a saved value stands for, built again from its known fields, or null when the value is
// not whole: a kind that is not on the list, an id or a value that is not text, or a value with a
// problem of its shape, such as a range that is not one CIDR or IP address or no text at all. The
// value loses the spaces around it. Fields that are not part of a rule are not kept.
function normalizeRule(saved: unknown): ExclusionRule | null {
  if (!isRecord(saved)) return null
  const { id, kind, value } = saved
  if (typeof id !== 'string' || typeof value !== 'string' || !isOneOf(EXCLUSION_RULE_KINDS, kind)) {
    return null
  }
  return ruleShapeProblem(kind, value) === null ? { id, kind, value: value.trim() } : null
}

// The rules that are whole, in their saved order. One whose id an earlier one already has is left
// out, because the id is what tells the rules apart when one is removed. So is one with the same
// kind and value as an earlier one, which could not have been added.
function normalizeRules(saved: unknown, initial: ExclusionRule[]): ExclusionRule[] {
  if (!Array.isArray(saved)) return initial
  const ids = new Set<string>()
  const keys = new Set<string>()
  const rules: ExclusionRule[] = []
  for (const item of saved) {
    const rule = normalizeRule(item)
    if (rule === null) continue
    const key = ruleKey(rule.kind, rule.value)
    if (ids.has(rule.id) || keys.has(key)) continue
    ids.add(rule.id)
    keys.add(key)
    rules.push(rule)
  }
  return rules
}

// A whole number from 1 up, and past the number in every "rule-3" style id in the list. Without
// the second part, the next rule added could be given an id that is already in use.
function normalizeRuleSeq(saved: unknown, initial: number, rules: ExclusionRule[]): number {
  return nextSeqOr(saved, initial, rules.map(({ id }) => id), 'rule')
}

// The device ids that are kept in a list of excluded or included devices: the ids shaped `dev-<n>`,
// each once, sorted as text, which is how the reducers keep them. Anything else in the list is left
// out, one entry at a time. Whether the device is found is not looked at, so an id for a device
// that is not found yet, or not found any more, is kept for when it is.
function normalizeDeviceIds(saved: unknown, initial: string[]): string[] {
  if (!Array.isArray(saved)) return initial
  const ids = new Set<string>()
  for (const item of saved) if (typeof item === 'string' && isDeviceId(item)) ids.add(item)
  return [...ids].sort()
}

// The dropped flow interfaces that are kept: the ids shaped `dev-<n>:<1 to 6>`, each once, sorted
// as text, which is how the reducers keep them. Anything else in the list is left out, one entry at
// a time. Whether the device sends flow is not looked at, so a choice for a device that is not
// found yet, or not found any more, is kept for when it is.
function normalizeDroppedInterfaces(saved: unknown, initial: string[]): string[] {
  if (!Array.isArray(saved)) return initial
  const ids = new Set<string>()
  for (const item of saved) if (typeof item === 'string' && isInterfaceId(item)) ids.add(item)
  return [...ids].sort()
}

export function normalizeReview(saved: unknown, initial: ReviewState): ReviewState {
  if (!isRecord(saved)) return initial
  const rules = normalizeRules(saved.rules, initial.rules)
  const included = normalizeDeviceIds(saved.included, initial.included)
  // A device in both lists is an exception, as exclusionOf reads it: exceptions are asked first.
  const exceptions = new Set(included)
  const excluded = normalizeDeviceIds(saved.excluded, initial.excluded).filter(
    (id) => !exceptions.has(id),
  )
  return {
    rules,
    nextRuleSeq: normalizeRuleSeq(saved.nextRuleSeq, initial.nextRuleSeq, rules),
    excluded,
    included,
    droppedInterfaces: normalizeDroppedInterfaces(
      saved.droppedInterfaces,
      initial.droppedInterfaces,
    ),
    // Unlike the two lists above, this one keeps the order the devices were chosen in.
    pingOnly: deviceIdsOr(saved.pingOnly, initial.pingOnly),
  }
}
