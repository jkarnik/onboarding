import type { ExclusionRuleKind } from '../types'
import { parseTargets, type TargetEntry } from './targets'

// What makes two exclusion rules the same rule, kept apart from exclusions.ts because the fill of
// step 2 (monitor.ts) needs it too, and exclusions.ts reads discovery, which reads monitor.ts: the
// fill importing exclusions.ts would make a cycle.

// The first and last address of a range, or null for text that is not exactly one CIDR range or one
// IP address. A start–end range is not a range for a rule, and neither is a list of several.
export function rangeOf(text: string): Pick<TargetEntry, 'start' | 'end'> | null {
  const { entries, problems } = parseTargets(text)
  if (entries.length !== 1 || problems.length > 0 || entries[0].kind === 'range') return null
  return entries[0]
}

// The same kind and the same value, in any case and with any spaces around it. A range goes by the
// addresses it covers and not by how it is written, so 10.64.60.0/24 and 10.64.60.9/24, the same 256
// addresses, are one rule. A range that is not whole covers no addresses, and goes by its text like
// the other kinds.
export function ruleKey(kind: ExclusionRuleKind, value: string): string {
  const text = value.trim()
  const range = kind === 'range' ? rangeOf(text) : null
  return range === null ? `${kind} ${text.toLowerCase()}` : `${kind} ${range.start}-${range.end}`
}
