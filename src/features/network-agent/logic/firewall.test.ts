import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { DataRegion, MonitorState } from '../types'
import { CONTROL_PLANE, REGION_ENDPOINTS, RULES_NEED_REGION, firewallRules } from './firewall'

// `traps` is on MonitorState once phase 01's lane C is merged; until then the helper takes it beside
// the fields that are here, and firewallRules reads it defensively.
const withRegion = (
  region: DataRegion, monitor: Partial<MonitorState> & { traps?: boolean } = {}, proxy = '',
) => {
  const s = initialState()
  return { ...s, install: { ...s.install, region, proxy }, monitor: { ...s.monitor, ...monitor } }
}

test('the outbound rules name the region\'s endpoints, the control plane and the registry', () => {
  expect(firewallRules(withRegion('EU')).map((r) => r.text)).toEqual([
    'Outbound TCP 443 to metric-api.eu.newrelic.com, insights-collector.eu01.nr-data.net, log-api.eu.newrelic.com',
    'Outbound TCP 443 to network-agent.service.eu.newrelic.com',
    'Outbound TCP 443 to Docker Hub and Quay.io',
    'Outbound UDP 161 and ICMP echo (ping) to the devices',
  ])
})

test.each([
  ['US', 'metric-api.newrelic.com, insights-collector.newrelic.com, log-api.newrelic.com'],
  ['JP', 'metric-api.jp.nr-data.net, insights-collector.jp.nr-data.net, log-api.jp.nr-data.net'],
  ['US FedRAMP', 'gov-metric-api.newrelic.com, gov-log-api.newrelic.com'],
] as const)('%s sends to its own endpoints', (region, endpoints) => {
  expect(firewallRules(withRegion(region))[0].text).toBe(`Outbound TCP 443 to ${endpoints}`)
})

test('inbound rules come only for what step 2 turns on', () => {
  const rules = firewallRules(withRegion('US', { traps: true, flow: true, syslog: false }))
  expect(rules.filter((r) => r.direction === 'in').map((r) => r.text))
    .toEqual(['Inbound UDP 162 from the devices (traps)', 'Inbound UDP 9995 from the devices (flow)'])
})

test('syslog turns on its own inbound rule, and a missing traps value counts as off', () => {
  const rules = firewallRules(withRegion('US', { flow: false, syslog: true }))
  expect(rules.filter((r) => r.direction === 'in').map((r) => r.text))
    .toEqual(['Inbound UDP 514 from the devices (syslog)'])
})

test('with a proxy every 443 rule goes through it', () => {
  const rules = firewallRules(withRegion('US', {}, ' http://proxy.acme.com:3128 '))
  expect(rules[0].text).toBe('Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to metric-api.newrelic.com, insights-collector.newrelic.com, log-api.newrelic.com')
  expect(rules[1].text).toBe('Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to network-agent.service.newrelic.com')
  expect(rules[2].text).toBe('Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to Docker Hub and Quay.io')
  // The devices are reached directly, never through the proxy.
  expect(rules[3].text).toBe('Outbound UDP 161 and ICMP echo (ping) to the devices')
})

test('with a company registry the registry rule names it', () => {
  const s = withRegion('US')
  const company = { ...s, install: { ...s.install, registry: { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' } } }
  expect(firewallRules(company)[2].text).toBe('Outbound TCP 443 to artifactory.acme.com/netops-mirror')
})

test('a company registry with no address typed yet keeps the general rule', () => {
  const s = withRegion('US')
  const company = { ...s, install: { ...s.install, registry: { source: 'company' as const, address: '  ' } } }
  expect(firewallRules(company)[2].text).toBe('Outbound TCP 443 to Docker Hub and Quay.io')
})

test('no region, no rules', () => expect(firewallRules(initialState())).toEqual([]))

test('every region has its endpoints and its control plane', () => {
  expect(Object.keys(REGION_ENDPOINTS)).toEqual(['US', 'US FedRAMP', 'EU', 'JP'])
  expect(CONTROL_PLANE).toEqual({
    US: 'network-agent.service.newrelic.com',
    'US FedRAMP': 'gov-network-agent.service.newrelic.com',
    EU: 'network-agent.service.eu.newrelic.com',
    JP: 'network-agent.service.jp.nr-data.net',
  })
  expect(RULES_NEED_REGION).toBe('Choose a data region to see the exact firewall rules.')
})
