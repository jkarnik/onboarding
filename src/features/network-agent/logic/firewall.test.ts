import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { DataRegion, MonitorState, NetworkAgentState } from '../types'
import { CONTROL_PLANE, REGION_ENDPOINTS, RULES_NEED_REGION, firewallRules } from './firewall'
import { setDefault } from './polling'

const withRegion = (
  region: DataRegion, monitor: Partial<MonitorState> = {}, proxy = '',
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

test('traps answered Yes with no device polled over SNMP give no inbound traps rule, and come back with SNMP', () => {
  const asked = withRegion('US', { traps: true })
  const inbound = (s: NetworkAgentState) => firewallRules(s).filter((r) => r.direction === 'in').map((r) => r.text)
  expect(inbound(asked)).toEqual(['Inbound UDP 162 from the devices (traps)'])
  const snmpOff = setDefault(asked, 'snmp', { on: false, seconds: 60 })
  expect(snmpOff.monitor.traps).toBe(true) // the answer is kept, it is just not in force
  expect(inbound(snmpOff)).toEqual([])
  expect(inbound(setDefault(snmpOff, 'snmp', { on: true, seconds: 60 })))
    .toEqual(['Inbound UDP 162 from the devices (traps)'])
})

test('syslog turns on its own inbound rule, and traps stay off unless step 2 turns them on', () => {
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

const withCompanyRegistry = (address: string, proxy = '') => {
  const s = withRegion('US', {}, proxy)
  return { ...s, install: { ...s.install, registry: { source: 'company' as const, address } } }
}

// A firewall allows a host, not a path inside it: the rule names the address up to its first slash.
test('with a company registry the registry rule names its host, not the path inside it', () => {
  expect(firewallRules(withCompanyRegistry('artifactory.acme.com/netops-mirror'))[2].text)
    .toBe('Outbound TCP 443 to artifactory.acme.com')
  expect(firewallRules(withCompanyRegistry(' artifactory.acme.com/netops/mirror/ '))[2].text)
    .toBe('Outbound TCP 443 to artifactory.acme.com')
  // An address that is only a host is named as it is, with its port if it has one.
  expect(firewallRules(withCompanyRegistry('registry.acme.com'))[2].text).toBe('Outbound TCP 443 to registry.acme.com')
  expect(firewallRules(withCompanyRegistry('registry.acme.com:5000/mirror'))[2].text)
    .toBe('Outbound TCP 443 to registry.acme.com:5000')
})

test("the company registry's rule goes through the proxy like the others", () => {
  expect(firewallRules(withCompanyRegistry('artifactory.acme.com/netops-mirror', 'http://proxy.acme.com:3128'))[2].text)
    .toBe('Outbound TCP 443 through the proxy (http://proxy.acme.com:3128) to artifactory.acme.com')
})

// No machine may get an image from anywhere else once the company's registry is chosen, so the rule does
// not name Docker Hub and Quay.io while its address is still to be typed.
test("a company registry with no address typed yet names it as the company's registry", () => {
  expect(firewallRules(withCompanyRegistry('  '))[2].text).toBe("Outbound TCP 443 to your company's registry")
  expect(firewallRules(withCompanyRegistry(''))[2].text).toBe("Outbound TCP 443 to your company's registry")
  // A slash alone is no host either.
  expect(firewallRules(withCompanyRegistry(' / '))[2].text).toBe("Outbound TCP 443 to your company's registry")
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
