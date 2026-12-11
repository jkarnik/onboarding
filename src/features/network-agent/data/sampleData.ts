import type { SnmpCredential } from '../logic/credentials'
import type {
  DataRegion, ExclusionRule, ImageRegistry, Machine, PollingState, SecretManagerSettings,
} from '../types'

// Fictional values for the Network Agent mocks. Nothing here is a real account, host or token.

export const ACCOUNTS: string[] = ['Acme Retail – Production', 'Acme Retail – Staging']

// The data regions step 1 offers, in this order. None is picked until the customer chooses one.
export const DATA_REGIONS: readonly DataRegion[] = ['US', 'US FedRAMP', 'EU', 'JP']

// What the proxy and company registry boxes show as examples.
export const PROXY_EXAMPLE = 'http://proxy.acme.com:3128'
export const REGISTRY_EXAMPLE = 'artifactory.acme.com/netops-mirror'

// The first machine of the first setup. Another setup's first machine is this one under the name
// that setup gives it (machineName in logic/setupNames.ts).
export const FIRST_MACHINE: Machine = {
  name: 'nyc-netagent-01',
  vcpu: 1,
  memoryGb: 1,
  dockerVersion: '26.1',
  status: 'connected',
  clusters: [],
}

// The join token of the first setup. Another setup's is made from it (setupToken in logic/recovery.ts).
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
// its `latest`. `secrets` are the setup's secret manager, given while a credential in force is kept in
// one (commandSecrets in logic/secretManagers.ts), and add that cloud's access settings.
export interface InstallCommandOptions {
  proxy?: string
  registry?: ImageRegistry
  version?: string
  clusters?: readonly string[]
  secrets?: SecretManagerSettings
}

// A company registry's address as the command names it: trimmed, and without a closing slash. Whatever
// compares or shows the address reads it through this (logic/install.ts hands it on), so an address
// typed with a closing slash is the one without it, and no image changes between the two.
export function commandAddress(address: string): string {
  return address.trim().replace(/\/+$/, '')
}

// The image the command runs. New Relic's registry names its `latest`, as revision 2 did. A company
// registry is named by its address (commandAddress), and always at a fixed version,
// never `latest`, so every machine runs what the company approved. Until an address is typed there is no
// such image, and the last line of defence names New Relic's at the same pinned version, as the list of
// images to copy does: the callers show no command in that case (registryAddressMissing), so this only
// keeps a caller that forgot the check from handing out `latest`.
function agentImage({ registry, version }: InstallCommandOptions): string {
  if (registry?.source !== 'company') return 'newrelic/network-agent:latest'
  const address = commandAddress(registry.address)
  return `${address === '' ? 'newrelic' : address}/network-agent:${version ?? 'latest'}`
}

// The access settings a secret manager adds to the command, one line each, as New Relic's docs write them:
// placeholders for the customer to fill in on the machine, in `$YOUR_…` form. Only Azure's vault name and
// GCP's project ID are known, from step 2 (trimmed), and stand in their place until they are typed. GCP's
// key file is mounted at an absolute path, so the container finds it wherever the command is run from.
function secretLines({ kind, vaultName, projectId }: SecretManagerSettings): string[] {
  if (kind === 'aws') {
    return [
      '  -e AWS_ACCESS_KEY_ID=$YOUR_AWS_ACCESS_KEY_ID \\',
      '  -e AWS_SECRET_ACCESS_KEY=$YOUR_AWS_SECRET_ACCESS_KEY \\',
      '  -e AWS_REGION=$YOUR_AWS_REGION \\',
    ]
  }
  if (kind === 'azure') {
    return [
      `  -e KT_AZURE_KEY_VAULT_NAME=${vaultName.trim() || '$YOUR_KEY_VAULT_NAME'} \\`,
      '  -e AZURE_CLIENT_ID=$YOUR_CLIENT_ID \\',
      '  -e AZURE_CLIENT_SECRET=$YOUR_CLIENT_SECRET \\',
      '  -e AZURE_TENANT_ID=$YOUR_TENANT_ID \\',
      '  -e AZURE_SUBSCRIPTION_ID=$YOUR_SUBSCRIPTION_ID \\',
    ]
  }
  return [
    '  -v $YOUR_LOCAL_SERVICE_ACCOUNT_KEY_FILE_PATH:/gcp_snmp_sa_key.json \\',
    '  -e GOOGLE_APPLICATION_CREDENTIALS=/gcp_snmp_sa_key.json \\',
    `  -e GOOGLE_CLOUD_PROJECT=${projectId.trim() || '$YOUR_PROJECT_ID'} \\`,
  ]
}

// The command that installs the agent on a machine. Its lines are the docker run line and the socket,
// then the proxy and the clusters when there are any, then the secret manager's access settings when a
// credential is kept in one, then the join token, and last the image on a line of its own: a company
// registry's address makes the image a long line, and with the token in front of it the command box cut
// the pinned version off. Every line but the last ends in a backslash.
export function installCommand(token: string, options: InstallCommandOptions = {}): string {
  const proxy = options.proxy?.trim() ?? ''
  const clusters = options.clusters ?? []
  return [
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    ...(proxy === '' ? [] : [`  -e HTTPS_PROXY=${proxy} \\`]),
    ...(clusters.length === 0 ? [] : [`  -e NR_CLUSTERS=${clusters.join(',')} \\`]),
    ...(options.secrets === undefined ? [] : secretLines(options.secrets)),
    `  -e NR_JOIN_TOKEN=${token} \\`,
    `  ${agentImage(options)}`,
  ].join('\n')
}

// The UDP ports devices send to: flow, syslog and traps each have their own. Each flow and syslog
// machine's address comes from `addressIp` (logic/routing.ts).
export const FLOW_PORT = 9995
export const SYSLOG_PORT = 514
export const TRAPS_PORT = 162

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

// The sample's secret manager entry, which a credential kept in a secret manager stands for in the mock:
// AWS Secrets Manager, the secret named here, holding the SNMPv3 user `nr-poller`. New Relic keeps only
// the name, so in the mock every secret holds this user, whatever its name or cloud
// (credentialMatch in logic/deviceCredentials.ts, which names the same user).
export const SAMPLE_SECRET = { kind: 'aws', name: 'snmp/acme-retail-v3', user: 'nr-poller' } as const

// The IP exclusion the presenter's sample sets along with step 2: 10.10.30.0/24, a lab of 64 of
// the 10,214 devices discovery finds. It is a `range` rule in the review slice, as every IP
// exclusion is, and the fill gives it rule-1.
export const SAMPLE_IP_EXCLUSION = '10.10.30.0/24'

// The two rules of step 4 that go with the sample, in the order they are added: a hostname
// containing "printer" is the HQ's 38 printers, and the MAC vendor Axis Communications is 242
// cameras. With the IP exclusion they take 344 of the 10,214 devices out of monitoring, and leave
// the 9,870 the rest of the sample is built on. The Demo control of step 4 adds them
// (addSampleExclusionRules); the fill of step 2 does not.
export const SAMPLE_RULES: ReadonlyArray<Pick<ExclusionRule, 'kind' | 'value'>> = [
  { kind: 'hostname', value: 'printer' },
  { kind: 'mac-vendor', value: 'Axis Communications' },
]

// The three rules as a save from before 2026-11-30 holds them, when the fill set all three: the two
// of step 4, then the IP exclusion, under rule-1 to rule-3, the first three ids the rule counter
// hands out. Built from the two above and the IP exclusion so they cannot drift apart. Tests that
// need the presenter's whole sample read it (filledSample).
export const SAMPLE_EXCLUSION_RULES: readonly ExclusionRule[] = [
  ...SAMPLE_RULES.map((rule, i) => ({ id: `rule-${i + 1}`, ...rule })),
  { id: `rule-${SAMPLE_RULES.length + 1}`, kind: 'range', value: SAMPLE_IP_EXCLUSION },
]

// The sample's second setup, the Lab: two ranges, the lab's own 10.10.30.0/24 (64 devices, which
// Production's IP exclusion takes out) and 10.10.24.9-10.10.24.12, the HQ's four core switches
// NY-NYC-HQ01-SW1 to SW4 (dev-9 to dev-12), which Production monitors too. So the Lab finds 68
// devices, and the 4 switches are the ones both setups monitor.
export const LAB_TARGETS_TEXT = '10.10.30.0/24\n10.10.24.9-10.10.24.12'

// How the Lab polls: SNMP every 300 seconds, and Ping as every setup starts, every 60. With no flow
// or syslog, and no rule that takes a device out, this makes the Lab 1 SNMP machine and the failover
// machine (lab-netagent-01 and -02).
export const LAB_POLLING_DEFAULTS: PollingState['defaults'] = {
  ping: { on: true, seconds: 60 },
  snmp: { on: true, seconds: 300 },
}

// The 2 devices that an agent outside the customer's setups polls from the start: the first two
// routers of data center 2, NJ-SEC-DC02-RTR1 (10.10.16.1) and NJ-SEC-DC02-RTR2 (10.10.16.2). A fixed
// fact of the sample, by id: any setup that monitors them shows them as also monitored by that agent.
export const POLLED_OUTSIDE_IDS: readonly string[] = ['dev-2061', 'dev-2062']
