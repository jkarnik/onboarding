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
