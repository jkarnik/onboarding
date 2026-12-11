import { expect, test } from 'vitest'
import { commandAddress, installCommand } from './sampleData'

test("the command without options runs New Relic's latest image, on a line of its own", () => {
  expect(installCommand('t').split('\n')).toEqual([
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    '  -e NR_JOIN_TOKEN=t \\',
    '  newrelic/network-agent:latest',
  ])
})

test('a proxy and clusters add their lines, the proxy first', () => {
  const lines = installCommand('t', {
    proxy: ' http://proxy.acme.com:3128 ', clusters: ['stores-north', 'stores-south'],
  }).split('\n')
  expect(lines.slice(2, 4)).toEqual([
    '  -e HTTPS_PROXY=http://proxy.acme.com:3128 \\',
    '  -e NR_CLUSTERS=stores-north,stores-south \\',
  ])
  expect(lines.slice(-2)).toEqual(['  -e NR_JOIN_TOKEN=t \\', '  newrelic/network-agent:latest'])
})

// The cloud's access settings of a credential kept in a secret manager: the lines after the proxy's and
// the clusters', before the token. They are placeholders filled in on the machine, except Azure's vault
// name and GCP's project ID, which come from step 2.
test('AWS adds its three settings as placeholders, before the token', () => {
  expect(installCommand('t', { secrets: { kind: 'aws', vaultName: '', projectId: '' } }).split('\n').slice(2)).toEqual([
    '  -e AWS_ACCESS_KEY_ID=$YOUR_AWS_ACCESS_KEY_ID \\',
    '  -e AWS_SECRET_ACCESS_KEY=$YOUR_AWS_SECRET_ACCESS_KEY \\',
    '  -e AWS_REGION=$YOUR_AWS_REGION \\',
    '  -e NR_JOIN_TOKEN=t \\',
    '  newrelic/network-agent:latest',
  ])
})

test("Azure's five settings name the vault from step 2, or a placeholder while it is blank", () => {
  const azure = (vaultName: string) => installCommand('t', { secrets: { kind: 'azure', vaultName, projectId: '' } })
    .split('\n').slice(2, -2)
  expect(azure(' acme-netops ')).toEqual([
    '  -e KT_AZURE_KEY_VAULT_NAME=acme-netops \\',
    '  -e AZURE_CLIENT_ID=$YOUR_CLIENT_ID \\',
    '  -e AZURE_CLIENT_SECRET=$YOUR_CLIENT_SECRET \\',
    '  -e AZURE_TENANT_ID=$YOUR_TENANT_ID \\',
    '  -e AZURE_SUBSCRIPTION_ID=$YOUR_SUBSCRIPTION_ID \\',
  ])
  expect(azure('  ')[0]).toBe('  -e KT_AZURE_KEY_VAULT_NAME=$YOUR_KEY_VAULT_NAME \\')
})

test("GCP's three settings mount the key file and name the project from step 2, or a placeholder while it is blank", () => {
  const gcp = (projectId: string) => installCommand('t', { secrets: { kind: 'gcp', vaultName: '', projectId } })
    .split('\n').slice(2, -2)
  expect(gcp(' acme-net-prod ')).toEqual([
    '  -v $YOUR_LOCAL_SERVICE_ACCOUNT_KEY_FILE_PATH:/gcp_snmp_sa_key.json \\',
    '  -e GOOGLE_APPLICATION_CREDENTIALS=/gcp_snmp_sa_key.json \\',
    '  -e GOOGLE_CLOUD_PROJECT=acme-net-prod \\',
  ])
  expect(gcp('')[2]).toBe('  -e GOOGLE_CLOUD_PROJECT=$YOUR_PROJECT_ID \\')
})

test("the cloud's lines follow the proxy and the clusters, and come before the token", () => {
  const lines = installCommand('t', {
    proxy: 'http://proxy.acme.com:3128', clusters: ['stores-north'],
    secrets: { kind: 'aws', vaultName: '', projectId: '' },
  }).split('\n')
  expect(lines.slice(2, 4)).toEqual([
    '  -e HTTPS_PROXY=http://proxy.acme.com:3128 \\',
    '  -e NR_CLUSTERS=stores-north \\',
  ])
  expect(lines.slice(4, 7).map((l) => l.trim().split('=')[0])).toEqual(['-e AWS_ACCESS_KEY_ID', '-e AWS_SECRET_ACCESS_KEY', '-e AWS_REGION'])
  expect(lines.slice(-2)).toEqual(['  -e NR_JOIN_TOKEN=t \\', '  newrelic/network-agent:latest'])
})

test('a blank proxy adds nothing', () => expect(installCommand('t', { proxy: '  ' })).toBe(installCommand('t')))

test('no clusters add nothing', () => expect(installCommand('t', { clusters: [] })).toBe(installCommand('t')))

test('a company registry pins the version in the image', () => {
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' }
  const lines = installCommand('t', { registry, version: '2.4.0' }).split('\n')
  expect(lines.slice(-2)).toEqual([
    '  -e NR_JOIN_TOKEN=t \\',
    '  artifactory.acme.com/netops-mirror/network-agent:2.4.0',
  ])
})

test("New Relic's registry names the same image whatever the version, and a company's own address is trimmed", () => {
  expect(installCommand('t', { registry: { source: 'new-relic', address: 'ignored.example' }, version: '2.4.0' }))
    .toBe(installCommand('t'))
  const registry = { source: 'company' as const, address: ' artifactory.acme.com/netops-mirror/ ' }
  expect(installCommand('t', { registry, version: '2.4.1' }).endsWith(
    'artifactory.acme.com/netops-mirror/network-agent:2.4.1',
  )).toBe(true)
})

// The one address the command, the summary and the history all read: spaces and closing slashes dropped.
test('the address as the command uses it has no spaces round it and no closing slash', () => {
  expect(['a.acme.com/m', ' a.acme.com/m/ ', 'a.acme.com/m//'].map((address) => commandAddress(address)))
    .toEqual(['a.acme.com/m', 'a.acme.com/m', 'a.acme.com/m'])
  expect(commandAddress('a.acme.com/m/n')).toBe('a.acme.com/m/n')
  expect(commandAddress('  ')).toBe('')
})

test('a company registry never names latest, even before its address is typed', () => {
  const blank = { source: 'company' as const, address: '  ' }
  const lines = installCommand('t', { registry: blank, version: '2.4.0' }).split('\n')
  expect(lines.slice(-2)).toEqual(['  -e NR_JOIN_TOKEN=t \\', '  newrelic/network-agent:2.4.0'])
  expect(installCommand('t', { registry: blank, version: '2.4.0' })).not.toContain('latest')
})
