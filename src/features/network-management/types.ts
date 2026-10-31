import type { NamingRule } from './logic/siteNaming'

export type SourceId = 'network-agent' | 'cisco-meraki' | 'juniper-mist'

export type SourceFilter = 'all' | SourceId

export interface SampleDevice {
  hostname: string
  source: SourceId
  ip: string
}

export interface RegexRule {
  id: string
  kind: 'regex'
  name: string
  source: SourceFilter
  pattern: string
  // Per tag key, a map from the raw code in the hostname to the readable value.
  valueMaps: Record<string, Record<string, string>>
}

export type CustomTagTarget =
  | { kind: 'devices'; by: 'selection'; hostnames: string[] }
  | { kind: 'devices'; by: 'source' }
  | { kind: 'devices'; by: 'range'; cidr: string }
  | { kind: 'metrics'; metrics: string[] }

export interface CustomTagRule {
  id: string
  kind: 'custom'
  name: string
  source: SourceFilter
  key: string
  value: string
  target: CustomTagTarget
}

export type NmRule = RegexRule | CustomTagRule

// Omit<> on the whole union would keep only the fields both kinds share; this version removes
// the id from each kind separately, so each keeps its own fields.
type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

// A rule as the forms produce it, before the store assigns its id.
export type NewRule = WithoutId<NmRule>

// The background job that builds the site list from every source. `runTicks` counts the ticks of
// the run in progress; `runs` counts the runs that have finished.
export interface TopologyState {
  status: 'never' | 'running' | 'done'
  runTicks: number
  runs: number
}

export interface NetworkManagementState {
  rules: NmRule[]
  nextRuleSeq: number
  topology: TopologyState
  // How a site with no rename of its own is named from its devices' hostnames.
  naming: NamingRule
  // The customer's own site names, by site id. A rename wins over the naming rule, and later
  // topology runs keep it.
  renames: Record<string, string>
}
