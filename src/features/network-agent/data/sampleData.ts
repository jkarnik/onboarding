import type { SnmpCredential } from '../logic/credentials'
import type { DataRegion, ExclusionRule, ImageRegistry, Machine } from '../types'

// Fictional values for the Network Agent mocks. Nothing here is a real account, host or token.

export const ACCOUNTS: string[] = ['Acme Retail – Production', 'Acme Retail – Staging']

// The data regions step 1 offers, in this order. None is picked until the customer chooses one.
export const DATA_REGIONS: readonly DataRegion[] = ['US', 'US FedRAMP', 'EU', 'JP']

// What the proxy and company registry boxes show as examples.
export const PROXY_EXAMPLE = 'http://proxy.acme.com:3128'
export const REGISTRY_EXAMPLE = 'artifactory.acme.com/netops-mirror'

export const FIRST_MACHINE: Machine = {
  name: 'nyc-netagent-01',
  vcpu: 4,
  memoryGb: 8,
  dockerVersion: '26.1',
  status: 'connected',
  clusters: [],
}

export const JOIN_TOKEN = 'nrjt-acme-7f3a91c2e8d4'

// A join token as the screen shows it: how every token starts, up to its first dash ("nrjt-"), and
// eight bullets in place of the rest, so the token itself is never on the page. Every machine's token
// is masked the same way, and the install command is shown with this in place of the token.
export function maskedToken(token: string): string {
  return `${token.slice(0, token.indexOf('-') + 1)}${'•'.repeat(8)}`
}

export const MASKED_JOIN_TOKEN = maskedToken(JOIN_TOKEN)

export const TOKEN_EXPIRY = '24 hours'

// What the command takes besides the token. `proxy` is the address the setup sends its data through,
// as typed: blank adds nothing. `clusters` are the ids of the clusters a machine is set up for, the
// machine's NR_CLUSTERS, none for a machine of the setup. `registry` and `version` are what the image
// is built from: a company's registry pins the version, and New Relic's registry (or none given) names
// its `latest`.
export interface InstallCommandOptions {
  proxy?: string
  registry?: ImageRegistry
  version?: string
  clusters?: readonly string[]
}

// The image the command runs. New Relic's registry names its `latest`, as revision 2 did. A company
// registry is named by its address, trimmed and without a closing slash, and always at a fixed version,
// never `latest`, so every machine runs what the company approved. Until an address is typed there is no
// such image, and the last line of defence names New Relic's at the same pinned version, as the list of
// images to copy does: the callers show no command in that case (registryAddressMissing), so this only
// keeps a caller that forgot the check from handing out `latest`.
function agentImage({ registry, version }: InstallCommandOptions): string {
  if (registry?.source !== 'company') return 'newrelic/network-agent:latest'
  const address = registry.address.trim().replace(/\/+$/, '')
  return `${address === '' ? 'newrelic' : address}/network-agent:${version ?? 'latest'}`
}

// The command that installs the agent on a machine. Its lines are the docker run line and the socket,
// then the proxy and the clusters when there are any, then the join token, and last the image on a line of
// its own: a company registry's address makes the image a long line, and with the token in front of it the
// command box cut the pinned version off. Every line but the last ends in a backslash.
export function installCommand(token: string, options: InstallCommandOptions = {}): string {
  const proxy = options.proxy?.trim() ?? ''
  const clusters = options.clusters ?? []
  return [
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    ...(proxy === '' ? [] : [`  -e HTTPS_PROXY=${proxy} \\`]),
    ...(clusters.length === 0 ? [] : [`  -e NR_CLUSTERS=${clusters.join(',')} \\`]),
    `  -e NR_JOIN_TOKEN=${token} \\`,
    `  ${agentImage(options)}`,
  ].join('\n')
}

// The listener address on the first machine, and the UDP ports it listens on. Flow has its own
// port, Cisco ASA, NBAR and Palo Alto flow another, and syslog a third.
export const LISTENER_IP = '10.20.0.15'
export const FLOW_PORT = 9995
export const EXTRA_FLOW_PORT = 9996
export const SYSLOG_PORT = 514

// What the presenter's sample control puts into step 2: three /16 ranges (196,608 IPs) and two
// complete credentials. Their ids, cred-1 and cred-2, are the first two the credential counter
// hands out.
export const SAMPLE_TARGETS_TEXT = '10.10.0.0/16\n10.64.0.0/16\n10.200.0.0/16'

export const SAMPLE_CREDENTIALS: SnmpCredential[] = [
  { id: 'cred-1', version: 'v2c', community: 'acme-ro-7Rq2' },
  {
    id: 'cred-2',
    version: 'v3',
    user: 'nr-poller',
    authProtocol: 'SHA-256',
    authPassphrase: 'Acme-auth-2026',
    privProtocol: 'AES-256',
    privPassphrase: 'Acme-priv-2026',
  },
]

// The exclusion rules the presenter's sample control sets along with step 2: three rules that take 344
// of the 10,214 devices discovery finds out of monitoring, and leave the 9,870 the rest of the sample
// is built on. A hostname containing "printer" is the HQ's 38 printers, the MAC vendor Axis
// Communications is 242 cameras, and 10.10.30.0/24 is a lab of 64 devices. Their ids, rule-1 to
// rule-3, are the first three the rule counter hands out.
export const SAMPLE_EXCLUSION_RULES: readonly ExclusionRule[] = [
  { id: 'rule-1', kind: 'hostname', value: 'printer' },
  { id: 'rule-2', kind: 'mac-vendor', value: 'Axis Communications' },
  { id: 'rule-3', kind: 'range', value: '10.10.30.0/24' },
]
