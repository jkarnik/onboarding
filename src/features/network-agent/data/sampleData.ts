import type { Machine } from '../types'

// Fictional values for the Network Agent mocks. Nothing here is a real account, host or token.

export const ACCOUNTS: string[] = ['Acme Retail – Production', 'Acme Retail – Staging']

export const REGIONS: string[] = ['US', 'EU']

export const FIRST_MACHINE: Machine = {
  name: 'nyc-netagent-01',
  vcpu: 4,
  memoryGb: 8,
  dockerVersion: '26.1',
  status: 'connected',
}

export const JOIN_TOKEN = 'nrjt-acme-7f3a91c2e8d4'

export const MASKED_JOIN_TOKEN = 'nrjt-••••••••'

export const TOKEN_EXPIRY = '24 hours'

export function installCommand(token: string): string {
  return [
    'docker run -d --name nr-network-agent --restart unless-stopped \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock \\',
    `  -e NR_JOIN_TOKEN=${token} newrelic/network-agent:latest`,
  ].join('\n')
}
