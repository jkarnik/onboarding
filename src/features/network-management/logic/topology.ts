import { ACME_SITES } from '../../../sample/acmeRetail'
import type { AcmeSite } from '../../../sample/acmeRetail'
import { SOURCES } from '../data/sampleData'
import type { NetworkManagementState } from '../types'
import { siteDevices, siteNameFromHostname } from './siteNaming'
import type { NamingRule } from './siteNaming'

// The topology job runs in the background and builds the site list. The pieces here are pure
// reducers for nmStore.update(), plus the view the Sites page lists. Like the other reducers
// in the store, a reducer returns the same state object when nothing changes.

// How many ticks one run takes: 2 seconds at the ticker's 500 ms.
export const TOPOLOGY_RUN_TICKS = 4

// The sources the job combines, as the status strip lists them.
export const TOPOLOGY_SOURCES_LABEL = 'Network Agent · Cisco Meraki · Juniper Mist'

// Starts a run. A finished job runs again from tick 0, and a run already in progress is left alone.
export function runTopologyNow(s: NetworkManagementState): NetworkManagementState {
  if (s.topology.status === 'running') return s
  return { ...s, topology: { ...s.topology, status: 'running', runTicks: 0 } }
}

// One tick of a run in progress. The last tick finishes the run and counts it; a state with no run
// in progress has nothing to do.
export function advanceTopology(s: NetworkManagementState): NetworkManagementState {
  if (s.topology.status !== 'running') return s
  const runTicks = s.topology.runTicks + 1
  if (runTicks < TOPOLOGY_RUN_TICKS) return { ...s, topology: { ...s.topology, runTicks } }
  return { ...s, topology: { status: 'done', runTicks, runs: s.topology.runs + 1 } }
}

function sameRule(a: NamingRule, b: NamingRule): boolean {
  if (a.mode === 'regex') return b.mode === 'regex' && a.pattern === b.pattern
  return b.mode === 'parts' && a.from === b.from && a.to === b.to && a.separator === b.separator
}

// Saves the rule sites are named by. It does not check the rule: the editor shows what is wrong
// with one (`namingRuleProblem`) and saves only a rule that is ready, because a rule with a
// problem names no site.
export function setNamingRule(s: NetworkManagementState, rule: NamingRule): NetworkManagementState {
  if (sameRule(s.naming, rule)) return s
  return { ...s, naming: rule }
}

// Gives a site the customer's own name. The name is trimmed, and a blank one takes the rename
// away, so the site goes back to the name from the rule.
export function renameSite(s: NetworkManagementState, id: string, name: string): NetworkManagementState {
  const trimmed = name.trim()
  if (trimmed === '') {
    if (!Object.prototype.hasOwnProperty.call(s.renames, id)) return s // nothing to clear
    const kept = Object.entries(s.renames).filter(([siteId]) => siteId !== id)
    return { ...s, renames: Object.fromEntries(kept) }
  }
  if (s.renames[id] === trimmed) return s
  return { ...s, renames: { ...s.renames, [id]: trimmed } }
}

// One row of the sites list. `name` is the customer's rename, else the name the rule gives, else
// null: the site needs a name. `nameSource` says which of the three it is.
export interface SiteRow {
  id: string
  name: string | null
  nameSource: 'rule' | 'you' | null
  devices: number
  sources: string
  lastUpdated: string
}

function siteName(s: NetworkManagementState, site: AcmeSite): Pick<SiteRow, 'name' | 'nameSource'> {
  const renamed = s.renames[site.id]
  if (renamed) return { name: renamed, nameSource: 'you' }
  const fromRule = siteNameFromHostname(s.naming, site.hostnameExample)
  return fromRule === null ? { name: null, nameSource: null } : { name: fromRule, nameSource: 'rule' }
}

// The sites list. It stays empty until a run has finished. After that it is always the same 123
// sites, whatever the job, the rule or a rename does: those change names, not sites. The sites that
// need a name come first, so they are the first thing on the list; the rest follow. Each group keeps
// the order of the sample sites, so a site that gets a name goes back to its own place in the list.
// A site lists the vendors that have devices there, the Network Agent first.
export function sitesView(s: NetworkManagementState): SiteRow[] {
  if (s.topology.runs === 0) return []
  const rows = ACME_SITES.map((site) => ({
    id: site.id,
    ...siteName(s, site),
    devices: siteDevices(site),
    sources: site.sources.map((source) => SOURCES[source]).join(' · '),
    lastUpdated: 'Just now',
  }))
  return [...rows.filter((row) => row.name === null), ...rows.filter((row) => row.name !== null)]
}
