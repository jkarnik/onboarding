import { expect, test } from 'vitest'
import { CATALOG, PANEL_LABELS, WIZARD_SUPPORTED_TYPES } from './fixtures'

test('catalog has 10 entries across the 3 panels', () => {
  expect(CATALOG).toHaveLength(10)
  const panels = new Set(CATALOG.map((c) => c.panel))
  expect(panels).toEqual(new Set(['vendor', 'agent', 'cloudflow']))
})

test('the agent panel has one Network Agent tile', () => {
  expect(CATALOG.filter((c) => c.panel === 'agent')).toEqual([
    {
      type: 'network-agent',
      name: 'Network Agent',
      description: 'SNMP polling, NetFlow and syslog from one agent.',
      available: true,
      panel: 'agent',
    },
  ])
})

test('only Juniper Mist and Cisco Meraki are available in the vendor panel', () => {
  const vendorAvailable = CATALOG.filter((c) => c.panel === 'vendor' && c.available).map((c) => c.type)
  expect(vendorAvailable.sort()).toEqual(['cisco-meraki', 'juniper-mist'])
})

test('every agent and cloudflow entry is available', () => {
  const rest = CATALOG.filter((c) => c.panel !== 'vendor')
  expect(rest.every((c) => c.available)).toBe(true)
})

test('panel labels cover every panel used in the catalog', () => {
  for (const entry of CATALOG) {
    expect(PANEL_LABELS[entry.panel]).toBeTruthy()
  }
})

test('wizard-supported types are exactly Juniper Mist and Cisco Meraki', () => {
  expect(WIZARD_SUPPORTED_TYPES).toEqual(new Set(['juniper-mist', 'cisco-meraki']))
})
