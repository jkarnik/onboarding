import { compileRegex } from '../../integrations/logic/tagging'
import type { RegexRule, SampleDevice, SourceFilter } from '../types'

// Value maps come from saved rules, so a hostname part like "constructor" must not be read as a key
// that every plain object inherits. Only a map's own keys count as codes.
const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key)

// The names of the (?<name>…) groups, in the order they appear in the pattern text. A name repeated
// in another alternative is listed once, because it can only ever be one tag key.
export function namedGroups(pattern: string): string[] {
  const names = Array.from(pattern.matchAll(/\(\?<([A-Za-z_]\w*)>/g), (found) => found[1])
  return Array.from(new Set(names))
}

// What the person needs to fix before the pattern can create tags, or null when it is ready.
export function patternProblem(pattern: string): string | null {
  if (pattern.trim() === '') return 'Enter a pattern.'
  if (!compileRegex(pattern)) return "This isn't a valid regular expression."
  if (namedGroups(pattern).length === 0) return 'Add a named group, like (?<site>…), to create tags.'
  return null
}

// A code from the hostname, as the rule's value map for that tag key reads it. Unknown codes stay.
// The pattern ignores case, so "sw" can match. The lookup tries the code as the hostname spells it
// first, then in uppercase, which is how the rule form stores the codes it adds.
function readableValue(valueMaps: RegexRule['valueMaps'], key: string, code: string): string {
  const map = hasOwn(valueMaps, key) ? valueMaps[key] : undefined
  if (!map) return code
  if (hasOwn(map, code)) return map[code]
  const upper = code.toUpperCase()
  return hasOwn(map, upper) ? map[upper] : code
}

// The tags a hostname earns from the rule: one per named group that took part in the match.
// Null when the pattern is blank or invalid, or the hostname doesn't match it.
export function applyRegexRule(
  rule: Pick<RegexRule, 'pattern' | 'valueMaps'>,
  hostname: string,
): Record<string, string> | null {
  if (rule.pattern.trim() === '') return null
  const match = compileRegex(rule.pattern)?.exec(hostname)
  if (!match) return null

  // A group that didn't take part in the match is undefined at run time, whatever the typings say.
  const groups: Array<[string, string | undefined]> = Object.entries(match.groups ?? {})
  const tags: Array<[string, string]> = []
  for (const [key, code] of groups) {
    if (code !== undefined) tags.push([key, readableValue(rule.valueMaps, key, code)])
  }
  return Object.fromEntries(tags)
}

// The devices a rule's source filter lets through, in their original order.
export function devicesForSource(source: SourceFilter, devices: SampleDevice[]): SampleDevice[] {
  return devices.filter((device) => source === 'all' || device.source === source)
}

// Runs the rule over the devices in its source: each row holds the tags it would add, or null for
// "No match". `matched` counts the rows with tags; `total` counts every device in the source.
export function previewRegexRule(
  rule: Pick<RegexRule, 'pattern' | 'valueMaps' | 'source'>,
  devices: SampleDevice[],
): { rows: Array<{ device: SampleDevice; tags: Record<string, string> | null }>; matched: number; total: number } {
  const rows = devicesForSource(rule.source, devices).map((device) => ({
    device,
    tags: applyRegexRule(rule, device.hostname),
  }))
  return { rows, matched: rows.filter((row) => row.tags !== null).length, total: rows.length }
}
