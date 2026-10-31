import type { NmRule, SampleDevice, SourceFilter, SourceId } from '../types'

// Fictional values for the Network management mocks. Nothing here is a real account or host.

export const SOURCES: Record<SourceId, string> = {
  'network-agent': 'Network Agent',
  'cisco-meraki': 'Cisco Meraki',
  'juniper-mist': 'Juniper Mist',
}

export const SOURCE_FILTER_OPTIONS: Array<{ value: SourceFilter; label: string }> = [
  { value: 'all', label: 'All sources' },
  { value: 'juniper-mist', label: 'Juniper Mist only' },
  { value: 'cisco-meraki', label: 'Cisco Meraki only' },
  { value: 'network-agent', label: 'Network Agent only' },
]

// 16 devices from all three sources. Thirteen follow the STATE-CITY-SITE-TYPE hostname pattern;
// printer-3f-east, lab-switch-old and Mist-AP-guest-12 don't, so previews show "No match" rows.
export const SAMPLE_DEVICES: SampleDevice[] = [
  { hostname: 'TX-DAL-STR405-SW1', source: 'network-agent', ip: '10.64.12.10' },
  { hostname: 'TX-DAL-STR405-UPS1', source: 'network-agent', ip: '10.64.12.20' },
  { hostname: 'NY-NYC-HQ01-RTR1', source: 'network-agent', ip: '10.10.24.1' },
  { hostname: 'NY-NYC-HQ01-PH12', source: 'network-agent', ip: '10.10.25.112' },
  { hostname: 'TX-DAL-DC01-FW2', source: 'network-agent', ip: '10.10.0.2' },
  { hostname: 'NJ-SEC-DC02-SW14', source: 'network-agent', ip: '10.10.16.14' },
  { hostname: 'GA-ATL-STR233-PDU1', source: 'network-agent', ip: '10.64.20.30' },
  { hostname: 'OH-CLE-STR118-LTE1', source: 'network-agent', ip: '10.64.8.5' },
  { hostname: 'printer-3f-east', source: 'network-agent', ip: '10.10.26.40' },
  { hostname: 'lab-switch-old', source: 'network-agent', ip: '10.10.27.9' },
  { hostname: 'CA-LAX-STR318-AP2', source: 'cisco-meraki', ip: '10.64.16.70' },
  { hostname: 'FL-MIA-STR207-MX1', source: 'cisco-meraki', ip: '10.64.4.1' },
  { hostname: 'IL-CHI-STR150-MS1', source: 'cisco-meraki', ip: '10.64.28.2' },
  { hostname: 'WA-SEA-STR420-AP1', source: 'juniper-mist', ip: '10.64.24.66' },
  { hostname: 'CO-DEN-STR377-AP3', source: 'juniper-mist', ip: '10.64.0.67' },
  { hostname: 'Mist-AP-guest-12', source: 'juniper-mist', ip: '10.64.60.90' },
]

// Metrics a custom tag can target, grouped the way the picker shows them.
export const METRIC_GROUPS: Record<string, string[]> = {
  Optics: ['Optic receive power', 'Optic transmit power', 'Optic laser bias current'],
  Interfaces: ['Interface in octets', 'Interface out octets', 'Interface errors'],
  System: ['CPU utilization', 'Memory utilization', 'Temperature'],
  Power: ['UPS battery charge', 'PDU outlet load'],
}

// Device-type codes found in hostnames, and the readable value each one becomes.
export const TYPE_CODES: Record<string, string> = {
  SW: 'Switch',
  MS: 'Switch',
  RTR: 'Router',
  FW: 'Firewall',
  MX: 'Firewall',
  AP: 'Access point',
  UPS: 'UPS',
  PDU: 'PDU',
  LTE: 'LTE backup router',
  PH: 'IP phone',
}

// Doubled backslashes here are single ones in the string itself: \d means "a digit" to the regex.
export const SAMPLE_REGEX_PATTERN =
  '^(?<state>[A-Z]{2})-(?<city>[A-Z]{3})-(?<site>[A-Z]+\\d+)-(?<type>[A-Z]+)\\d*$'

export const SAMPLE_RULES: NmRule[] = [
  {
    id: 'rule-1',
    kind: 'regex',
    name: 'Location and type from hostnames',
    source: 'all',
    pattern: SAMPLE_REGEX_PATTERN,
    valueMaps: { type: TYPE_CODES },
  },
  {
    id: 'rule-2',
    kind: 'custom',
    name: 'Optics team owns optic metrics',
    source: 'all',
    key: 'owner',
    value: 'optics-team',
    target: { kind: 'metrics', metrics: ['Optic receive power', 'Optic transmit power'] },
  },
]
