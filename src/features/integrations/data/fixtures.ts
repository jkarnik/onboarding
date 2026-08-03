import type { CatalogEntry, OrgNode } from '../types'
import juniperMistLogo from '../catalog/logos/juniper-mist.svg'
import ciscoMerakiLogo from '../catalog/logos/cisco-meraki.svg'
import fortinetLogo from '../catalog/logos/fortinet.svg'
import aristaLogo from '../catalog/logos/arista.svg'
import arubaLogo from '../catalog/logos/aruba.svg'
import paloAltoLogo from '../catalog/logos/palo-alto.svg'
import awsLogo from '../catalog/logos/aws-vpc-flow-logs.svg'
import gcpLogo from '../catalog/logos/gcp-vpc-flow-logs.svg'
import azureLogo from '../catalog/logos/azure-vnet-flow-logs.svg'

// Logos are bundled locally from Simple Icons (CC0) and Wikimedia Commons —
// see docs/superpowers/specs/2026-08-03-add-integrations-catalog-redesign-design.md
export const CATALOG: CatalogEntry[] = [
  { type: 'juniper-mist', name: 'Juniper Mist', description: 'Wireless, wired, and WAN assurance.', available: true, panel: 'vendor', logo: juniperMistLogo },
  { type: 'cisco-meraki', name: 'Cisco Meraki', description: 'Cloud-managed networking.', available: true, panel: 'vendor', logo: ciscoMerakiLogo },
  { type: 'fortinet', name: 'Fortinet', description: 'FortiGate security fabric.', available: false, panel: 'vendor', logo: fortinetLogo },
  { type: 'arista', name: 'Arista', description: 'Cloud networking for the data center.', available: false, panel: 'vendor', logo: aristaLogo },
  { type: 'aruba', name: 'Aruba', description: 'Wired, wireless, and SD-WAN access.', available: false, panel: 'vendor', logo: arubaLogo },
  { type: 'palo-alto', name: 'Palo Alto', description: 'Next-gen firewall telemetry.', available: false, panel: 'vendor', logo: paloAltoLogo },
  { type: 'snmp-metrics', name: 'SNMP Metrics', description: 'Poll device metrics via SNMP.', available: true, panel: 'agent' },
  { type: 'netflow-logs', name: 'NetFlow Logs', description: 'Ingest NetFlow/IPFIX flow records.', available: true, panel: 'agent' },
  { type: 'syslogs', name: 'Syslogs', description: 'Collect syslog messages from devices.', available: true, panel: 'agent' },
  { type: 'aws-vpc-flow-logs', name: 'AWS VPC Flow Logs', description: 'Ingest VPC flow logs from AWS.', available: true, panel: 'cloudflow', logo: awsLogo },
  { type: 'gcp-vpc-flow-logs', name: 'GCP VPC Flow Logs', description: 'Ingest VPC flow logs from Google Cloud.', available: true, panel: 'cloudflow', logo: gcpLogo },
  { type: 'azure-vnet-flow-logs', name: 'Azure VNET Flow Logs', description: 'Ingest flow logs from Azure VNETs.', available: true, panel: 'cloudflow', logo: azureLogo },
]

export const PANEL_LABELS: Record<CatalogEntry['panel'], string> = {
  vendor: 'Direct Vendor Integrations',
  agent: 'Agent Based Integrations',
  cloudflow: 'CloudFlow Logs',
}

export const WIZARD_SUPPORTED_TYPES = new Set(['juniper-mist', 'cisco-meraki'])

const TREES: Record<string, OrgNode[]> = {
  'juniper-mist': [
    { id: 'o1', name: 'Live Demo Org', sites: [
      { id: 's1', name: 'sdwan_atlanta', devices: [
        { id: 'd1', name: 'node0.sdwan-atlanta' },
        { id: 'd2', name: 'LD_CUP_SRX_11' },
      ] },
      { id: 's2', name: 'sdwan_phoenix', devices: [
        { id: 'd3', name: 'Wan-Edge-Rogue-DHCP-server' },
      ] },
    ] },
    { id: 'o2', name: 'Findlay ATP Demo', sites: [
      { id: 's3', name: 'findlay-atp-demo', devices: [
        { id: 'd4', name: 'atp-demo-gw' },
        { id: 'd5', name: 'atp-demo-sw' },
      ] },
    ] },
  ],
  'cisco-meraki': [
    { id: 'o1', name: 'Meraki Org', sites: [
      { id: 's1', name: 'hq-network', devices: [{ id: 'd1', name: 'MX68-hq' }] },
    ] },
  ],
  'palo-alto': [
    { id: 'o1', name: 'Panorama', sites: [
      { id: 's1', name: 'dc-east', devices: [{ id: 'd1', name: 'PA-3220' }] },
    ] },
  ],
}

export function getAvailableTree(type: string): OrgNode[] {
  return TREES[type] ?? []
}
