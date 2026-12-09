import { expect, test } from 'vitest'
import { installCommand } from './sampleData'

test("the command without options is revision 2's", () => {
  expect(installCommand('t').split('\n')).toEqual([
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    '  -e NR_JOIN_TOKEN=t newrelic/network-agent:latest',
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
  expect(lines[lines.length - 1]).toBe('  -e NR_JOIN_TOKEN=t newrelic/network-agent:latest')
})

test('a blank proxy adds nothing', () => expect(installCommand('t', { proxy: '  ' })).toBe(installCommand('t')))

test('no clusters add nothing', () => expect(installCommand('t', { clusters: [] })).toBe(installCommand('t')))
