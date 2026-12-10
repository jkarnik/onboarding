import { FLOW_PORT, SYSLOG_PORT } from '../data/sampleData'
import type { DataRegion, ImageRegistry, NetworkAgentState } from '../types'
import { listenersInForce } from './discovery'

// One line of the firewall rules step 1 lists: which way it goes and the rule as the customer reads it.
export interface FirewallRule {
  direction: 'out' | 'in'
  text: string
}

// What step 1 says in place of the rules until a data region is picked.
export const RULES_NEED_REGION = 'Choose a data region to see the exact firewall rules.'

// Where each region's agents send metrics, events and logs, in the order the rule lists them.
export const REGION_ENDPOINTS: Readonly<Record<DataRegion, readonly string[]>> = {
  US: ['metric-api.newrelic.com', 'insights-collector.newrelic.com', 'log-api.newrelic.com'],
  'US FedRAMP': ['gov-metric-api.newrelic.com', 'gov-log-api.newrelic.com'],
  EU: ['metric-api.eu.newrelic.com', 'insights-collector.eu01.nr-data.net', 'log-api.eu.newrelic.com'],
  JP: ['metric-api.jp.nr-data.net', 'insights-collector.jp.nr-data.net', 'log-api.jp.nr-data.net'],
}

// The control plane's address in each region. These are sample names: the mock shows what the rule
// looks like, and the real names come with the control plane itself.
export const CONTROL_PLANE: Readonly<Record<DataRegion, string>> = {
  US: 'network-agent.service.newrelic.com',
  'US FedRAMP': 'gov-network-agent.service.newrelic.com',
  EU: 'network-agent.service.eu.newrelic.com',
  JP: 'network-agent.service.jp.nr-data.net',
}

// Where the machines pull the agent's images from when the customer has no registry of their own.
const NEW_RELIC_REGISTRIES = 'Docker Hub and Quay.io'

// What the images rule says for the company's registry while its address is still to be typed: no machine
// may get an image from anywhere else, so it does not name New Relic's registries.
const COMPANY_REGISTRY = "your company's registry"

// Where the images come from, as the rule names it. The company's registry is named by its host, the address
// up to its first slash, since a firewall allows a host and not a path inside it.
function imageSource({ source, address }: ImageRegistry): string {
  if (source !== 'company') return NEW_RELIC_REGISTRIES
  const host = address.trim().split('/')[0]
  return host === '' ? COMPANY_REGISTRY : host
}

// The trap port, as the agent receives them. (Flow and syslog have theirs in sampleData.ts.)
const TRAPS_PORT = 162

// Whether step 2 has the agent listen for traps, as step 2 has it now (not as last saved).
function trapsOn(s: NetworkAgentState): boolean {
  return s.monitor.traps
}

// The rules the customer's firewall needs for this setup: out to the chosen region's endpoints, the
// control plane and where the images come from, out to the devices, and in for what step 2 turns on.
// Every 443 rule goes through the proxy when step 1 names one; the devices are reached directly. With
// no region there is nothing to name, so there are no rules.
export function firewallRules(s: NetworkAgentState): FirewallRule[] {
  const { region, registry } = s.install
  if (region === null) return []
  const proxy = s.install.proxy.trim()
  const https = proxy === '' ? 'Outbound TCP 443 to' : `Outbound TCP 443 through the proxy (${proxy}) to`
  const images = imageSource(registry)
  const { flow, syslog } = listenersInForce(s)
  const rules: FirewallRule[] = [
    { direction: 'out', text: `${https} ${REGION_ENDPOINTS[region].join(', ')}` },
    { direction: 'out', text: `${https} ${CONTROL_PLANE[region]}` },
    { direction: 'out', text: `${https} ${images}` },
    { direction: 'out', text: 'Outbound UDP 161 and ICMP echo (ping) to the devices' },
  ]
  if (trapsOn(s)) rules.push({ direction: 'in', text: `Inbound UDP ${TRAPS_PORT} from the devices (traps)` })
  if (flow) rules.push({ direction: 'in', text: `Inbound UDP ${FLOW_PORT} from the devices (flow)` })
  if (syslog) rules.push({ direction: 'in', text: `Inbound UDP ${SYSLOG_PORT} from the devices (syslog)` })
  return rules
}
