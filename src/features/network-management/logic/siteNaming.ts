import type { AcmeSite } from '../../../sample/acmeRetail'
import { compileRegex } from '../../integrations/logic/tagging'
import { SUGGESTED_NAMES, siteTags } from '../data/sdwanTags'

// A site's name, and where it came from. `namedFrom` says so in words, for the sites list.
export interface SiteName {
  name: string
  nameSource: 'you' | 'tag' | 'suggested' | 'entity-id'
  namedFrom: string
}

// The name a site shows, the first of these that applies: the customer's own rename, an SD-WAN tag
// that is a name, a name suggested from the tags' parts (a city and a store number), and last the
// site's entity ID, when nothing can be worked out.
export function siteNameOf(renames: Readonly<Record<string, string>>, site: Readonly<AcmeSite>): SiteName {
  // A blank rename is never saved (see normalizeRenames), so a name found here is the customer's.
  const renamed = renames[site.id]
  if (renamed) return { name: renamed, nameSource: 'you', namedFrom: 'Renamed by you' }

  const tags = siteTags(site)
  if ('site_name' in tags) {
    return { name: tags.site_name, nameSource: 'tag', namedFrom: 'SD-WAN tag site_name' }
  }

  // In the mock the suggestion is fixed text, so only the stores that carry just their parts have one.
  const suggested = SUGGESTED_NAMES[site.id]
  if (suggested && 'city' in tags && 'store' in tags) {
    return {
      name: suggested,
      nameSource: 'suggested',
      namedFrom: `SD-WAN tags city=${tags.city} store=${tags.store}`,
    }
  }

  return {
    name: site.id,
    nameSource: 'entity-id',
    namedFrom: 'No name in its SD-WAN tags · showing the site entity ID',
  }
}

// The devices at a site from every source: the Network Agent, Cisco Meraki and Juniper Mist.
export function siteDevices(site: AcmeSite): number {
  return site.naDevices + site.merakiDevices + site.mistDevices
}

// The hostname rule below no longer names any site. The naming-rule editor and the saved `naming`
// field still use it, so it stays until they go.

// How a site is named from the hostname of one of its devices: take some of the parts the hostname
// splits into (counted from 1, both ends included), or read the name out with a regular expression.
export type NamingRule =
  | { mode: 'parts'; from: number; to: number; separator: string }
  | { mode: 'regex'; pattern: string }

type PartsRule = Extract<NamingRule, { mode: 'parts' }>
type PatternRule = Extract<NamingRule, { mode: 'regex' }>

// Parts 1 to 3 split on a dash: TX-DAL-STR405-SW1 is the site TX-DAL-STR405.
export const DEFAULT_NAMING_RULE: NamingRule = { mode: 'parts', from: 1, to: 3, separator: '-' }

// The same names as the default rule, as a pattern. The text holds one backslash, as typed in the field.
export const DEFAULT_NAMING_PATTERN = '^([A-Z]{2}-[A-Z]{3}-[A-Z]+\\d+)'

// What the person needs to fix before the rule can name sites, or null when it is ready. A blank
// pattern counts as invalid: it would match everything and name nothing.
export function namingRuleProblem(rule: NamingRule): string | null {
  if (rule.mode === 'regex') {
    const usable = rule.pattern.trim() !== '' && compileRegex(rule.pattern) !== null
    return usable ? null : "This isn't a valid regular expression."
  }
  const { from, to, separator } = rule
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > to) {
    return 'Pick parts in order, like 1 to 3.'
  }
  if (separator === '') return 'Enter a separator.'
  return null
}

// The chosen parts, joined again. A hostname with fewer than `to` parts has nothing to take.
function nameFromParts({ from, to, separator }: PartsRule, hostname: string): string | null {
  const parts = hostname.split(separator)
  return parts.length < to ? null : parts.slice(from - 1, to).join(separator)
}

// What the pattern reads out of the hostname: its `site` group if it has one, else its first group,
// else everything it matched. The pattern ignores case, like the tagging rules.
function nameFromPattern({ pattern }: PatternRule, hostname: string): string | null {
  const match = compileRegex(pattern)?.exec(hostname)
  if (!match) return null

  // A group that didn't take part in the match is undefined at run time, whatever the typings say.
  const group: string | undefined = match.groups?.site ?? match[1]
  return group ?? match[0]
}

// The site a device's hostname points to. Null when the rule has a problem, the hostname doesn't
// fit it, or nothing is left to be a name.
export function siteNameFromHostname(rule: NamingRule, hostname: string): string | null {
  if (namingRuleProblem(rule)) return null
  const name = rule.mode === 'parts' ? nameFromParts(rule, hostname) : nameFromPattern(rule, hostname)
  return name === null || name.trim() === '' ? null : name
}

// Runs the rule over each site's example hostname, in the order of the sites. `devices` counts the
// devices from every source. `named` counts the rows with a name; `unnamed` counts the rest.
export function previewNaming(
  rule: NamingRule,
  sites: readonly AcmeSite[],
): { rows: Array<{ hostname: string; name: string | null; devices: number }>; named: number; unnamed: number } {
  const rows = sites.map((site) => ({
    hostname: site.hostnameExample,
    name: siteNameFromHostname(rule, site.hostnameExample),
    devices: siteDevices(site),
  }))
  const named = rows.filter((row) => row.name !== null).length
  return { rows, named, unnamed: rows.length - named }
}

// "121 sites named by the rule · 2 need a name". A count of one reads "1 site" and "1 needs a name".
// A renamed site has a name of its own, so it is in neither count: the caller leaves it out of
// `named` and `unnamed` and passes how many there are as `renamed`. The line ends with
// "· 2 renamed" only when some site was renamed.
export function namingSummary(named: number, unnamed: number, renamed = 0): string {
  const sites = named === 1 ? '1 site' : `${named} sites`
  const need = unnamed === 1 ? '1 needs a name' : `${unnamed} need a name`
  const summary = `${sites} named by the rule · ${need}`
  return renamed > 0 ? `${summary} · ${renamed} renamed` : summary
}
