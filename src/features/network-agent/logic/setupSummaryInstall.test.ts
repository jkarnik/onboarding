import { beforeEach, expect, test } from 'vitest'
import { SAMPLE_CREDENTIALS, installCommand } from '../data/sampleData'
import type { Cluster, NetworkAgentState } from '../types'
import { snapshotOfStep2 } from './discovery'
import { setSyslog, setTraps } from './monitor'
import { commandOptions, setRegistryAddress } from './install'
import { setDefault, setOfflineAfter } from './polling'
import { setupSummary } from './setupSummary'
import type { SummarySection } from './setupSummary'
import { running, testCluster, withCluster } from './testStates'

beforeEach(() => localStorage.clear())

// The setup summary's Install section, the cluster and traps lines of What to monitor, and the polling
// line of Profiles and polling: what each says for a live setup, simple and advanced.

function section(s: NetworkAgentState, id: SummarySection['id']): SummarySection {
  const found = setupSummary(s).find((one) => one.id === id)
  if (found === undefined) throw new Error(`The summary has no "${id}" section`)
  return found
}

// A line of What to monitor, found by the words it starts with, so a line added before or after it
// shifts nothing.
function monitorLine(s: NetworkAgentState, start: string): string {
  const found = section(s, 'monitor').lines.find((line) => line.startsWith(start))
  if (found === undefined) throw new Error(`What to monitor has no line starting "${start}"`)
  return found
}

// The state with step 2 saved as it is, which makes its clusters the ones in force: the snapshot of
// the first discovery takes them, as a live save of step 2 does. A cluster added after that is not in
// force until the next save (clustersInForce).
function saveStep2(s: NetworkAgentState): NetworkAgentState {
  return { ...s, discovery: { ...s.discovery, snapshot: snapshotOfStep2(s) } }
}

// The state with the clusters added to step 2 and saved.
function withSaved(s: NetworkAgentState, ...clusters: Cluster[]): NetworkAgentState {
  return saveStep2(clusters.reduce(withCluster, s))
}

const PROXY = 'http://proxy.acme.com:3128'
const REGISTRY = 'artifactory.acme.com/netops-mirror'
const LOCKED = 'Locked: machines send their data there'

// The sample, live on 3 machines, set up as an advanced setup in the EU behind a proxy, with the
// company's registry. The region is set on the state as the Demo's own states do: picking it is no
// longer possible once a machine has joined.
function advancedLive(): NetworkAgentState {
  const s = running()
  return {
    ...s,
    mode: 'advanced',
    install: { ...s.install, region: 'EU', proxy: PROXY, registry: { source: 'company', address: REGISTRY } },
  }
}

// West stores, with its own credentials, in the stores' own range.
const WEST = (): Cluster =>
  testCluster('west-stores', 'West stores', '10.20.0.0/16', {
    credentials: 'own', ownCredentials: [SAMPLE_CREDENTIALS[0]],
  })

// Data center as the Demo's Fill in gives it to an advanced setup (SAMPLE_CLUSTERS), written out here on the
// cluster object.
const DATA_CENTER = (): Cluster =>
  testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', {
    credentials: 'own', ownCredentials: [SAMPLE_CREDENTIALS[1]],
    neverScanText: '10.10.8.61-10.10.8.110', excludeText: '10.10.19.0/27',
    flow: true, flowRate: '4,000', syslog: true, syslogRate: '800',
  })

const DATA_CENTER_LINE =
  'Cluster Data center: 10.10.0.0/20, 10.10.16.0/21 · its own credentials · ' +
  'Never scan: 10.10.8.61-10.10.8.110 · IP exclusions: 10.10.19.0/27 · ' +
  'Flow on its own machines: 4,000 records a second · Syslog on its own machines: 800 messages a second'

// Step 1 changes them once the setup is live (the proxy, the registry), so the section links to it.
test('the Install section comes right after Name, and links to step 1', () => {
  const ids = setupSummary(advancedLive()).map(({ id }) => id)
  expect(ids.slice(0, 3)).toEqual(['name', 'install', 'machines'])
  expect(section(advancedLive(), 'install')).toMatchObject({
    title: 'Install',
    links: [{ label: 'Edit', to: '/network-agent/setup/install', name: 'Edit install settings' }],
  })
})

test('an advanced setup in the EU behind a proxy, with the company registry', () => {
  expect(section(advancedLive(), 'install').lines).toEqual([
    'Setup type: Advanced',
    `Data region: EU · ${LOCKED}`,
    `Proxy: ${PROXY}`,
    `Images: ${REGISTRY} (version 2.4.0)`,
  ])
})

test('a simple setup says its type and has no Images line', () => {
  const s = running()
  expect(section(s, 'install').lines).toEqual([
    'Setup type: Simple', `Data region: US · ${LOCKED}`, 'Proxy: none',
  ])
})

test('New Relic\'s registry, no proxy', () => {
  const s = advancedLive()
  const own = { ...s, install: { ...s.install, proxy: '', registry: { source: 'new-relic' as const, address: REGISTRY } } }
  expect(section(own, 'install').lines).toEqual([
    'Setup type: Advanced', `Data region: EU · ${LOCKED}`, 'Proxy: none', "Images: New Relic's registry",
  ])
})

test('the region is not said to be locked before a machine has connected', () => {
  const s = { ...advancedLive(), machines: [] }
  expect(section(s, 'install').lines[1]).toBe('Data region: EU')
  const none = { ...s, install: { ...s.install, region: null } }
  expect(section(none, 'install').lines[1]).toBe('Data region: not chosen')
})

test('the proxy and the registry address are shown trimmed, the address without a closing slash', () => {
  const s = advancedLive()
  const typed = {
    ...s,
    install: { ...s.install, proxy: `  ${PROXY} `, registry: { source: 'company' as const, address: ` ${REGISTRY}/ ` } },
  }
  expect(section(typed, 'install').lines.slice(2)).toEqual([
    `Proxy: ${PROXY}`, `Images: ${REGISTRY} (version 2.4.0)`,
  ])
})

test('a company registry with no address yet says so', () => {
  const s = advancedLive()
  const blank = { ...s, install: { ...s.install, registry: { source: 'company' as const, address: '' } } }
  expect(section(blank, 'install').lines[3]).toBe("Images: your company's registry · no address yet")
})

// The address is saved as typed and the next command takes it: nothing in the logic holds it back once
// the setup is live, since step 1 stays open from the summary.
test('a new registry address, saved after go live, is the one the next command uses', () => {
  const s = advancedLive()
  expect(s.golive.started).toBe(true)
  const next = setRegistryAddress(s, 'registry.acme.com/mirror')
  expect(section(next, 'install').lines[3]).toBe('Images: registry.acme.com/mirror (version 2.4.0)')
  const command = installCommand('token-1', commandOptions(next))
  expect(command).toContain('registry.acme.com/mirror/network-agent:2.4.0')
  expect(command).not.toContain(REGISTRY)
})

test('traps are on or off beside the flow and syslog lines', () => {
  const s = advancedLive()
  expect(monitorLine(s, 'Traps')).toBe('Traps: off')
  // Once live the answer waits for Save changes, as flow and syslog do: the summary shows what is saved.
  expect(monitorLine(setTraps(s, true), 'Traps')).toBe('Traps: off')
  const on = saveStep2(setTraps(s, true))
  expect(monitorLine(on, 'Traps')).toBe('Traps: on')
  expect(monitorLine(setTraps(on, false), 'Traps')).toBe('Traps: on')
  const lines = section(on, 'monitor').lines
  const at = (start: string) => lines.findIndex((line) => line.startsWith(start))
  expect(at('Traps')).toBe(at('Syslog') + 1)
})

test('traps are off in the line while no device is polled with SNMP, whatever was answered', () => {
  const on = saveStep2(setTraps(advancedLive(), true))
  expect(monitorLine(on, 'Traps')).toBe('Traps: on')
  const noSnmp = setDefault(on, 'snmp', { on: false, seconds: 60 })
  expect(monitorLine(noSnmp, 'Traps')).toBe('Traps: off')
})

test('West stores with only its own credentials has one line, in What to monitor', () => {
  const s = withSaved(advancedLive(), WEST())
  expect(monitorLine(s, 'Cluster')).toBe('Cluster West stores: 10.20.0.0/16 · its own credentials')
  const sharing = withSaved(advancedLive(), testCluster('east', 'East', '10.30.0.0/16'))
  expect(monitorLine(sharing, 'Cluster')).toBe("Cluster East: 10.30.0.0/16 · the setup's credentials")
})

test('a simple setup has no cluster line', () => {
  expect(section(running(), 'monitor').lines.some((line) => line.startsWith('Cluster '))).toBe(false)
})

test('Data center beside West stores: both lines, in list order, and the setup\'s flow line unchanged', () => {
  const s = withSaved(advancedLive(), WEST(), DATA_CENTER())
  const lines = section(s, 'monitor').lines.filter((line) => line.startsWith('Cluster '))
  expect(lines).toEqual([
    'Cluster West stores: 10.20.0.0/16 · its own credentials', DATA_CENTER_LINE,
  ])
  expect(monitorLine(s, 'Flow')).toBe('Flow: on · 12,000 records a second expected')
  expect(monitorLine(s, 'Syslog')).toBe('Syslog: on · 3,000 messages a second expected')
})

test('a cluster\'s flow with no readable volume says so', () => {
  const cleared = { ...DATA_CENTER(), flowRate: '' }
  const line = monitorLine(withSaved(advancedLive(), cleared), 'Cluster')
  expect(line).toContain('Flow on its own machines: volume not entered')
  expect(line).toContain('Syslog on its own machines: 800 messages a second')
})

test('a kind the setup does not collect is left out of a cluster\'s line, whatever the cluster has saved', () => {
  const noSyslog = setSyslog(advancedLive(), false)
  const line = monitorLine(withSaved(noSyslog, DATA_CENTER()), 'Cluster')
  expect(line).toContain('Flow on its own machines: 4,000 records a second')
  expect(line).not.toContain('Syslog on its own machines')
  expect(monitorLine(withSaved(noSyslog, DATA_CENTER()), 'Syslog')).toBe('Syslog: off')
})

test('a cluster that keeps nothing of its own, and has no lists, has only its ranges and credentials', () => {
  const plain = testCluster('hq', 'HQ', '10.40.0.0/24\n10.40.1.5')
  expect(monitorLine(withSaved(advancedLive(), plain), 'Cluster')).toBe(
    "Cluster HQ: 10.40.0.0/24, 10.40.1.5 · the setup's credentials",
  )
  const flowNoVolume = testCluster('hq', 'HQ', '10.40.0.0/24', { flow: true })
  expect(monitorLine(withSaved(advancedLive(), flowNoVolume), 'Cluster')).toBe(
    "Cluster HQ: 10.40.0.0/24 · the setup's credentials · Flow on its own machines: volume not entered",
  )
})

test('a cluster with no ranges keeps its name and drops the ranges part', () => {
  const none = testCluster('hq', 'HQ', '')
  expect(monitorLine(withSaved(advancedLive(), none), 'Cluster')).toBe("Cluster HQ · the setup's credentials")
})

// The clusters are the ones in force: one added in step 2 shows once it is saved, and not before.
test('a cluster added in step 2 shows once it is saved, as the other lines do', () => {
  const saved = withSaved(advancedLive(), WEST())
  const added = withCluster(saved, testCluster('hq', 'HQ', '10.40.0.0/24'))
  const lines = (x: NetworkAgentState) => section(x, 'monitor').lines.filter((l) => l.startsWith('Cluster '))
  expect(lines(added)).toEqual(['Cluster West stores: 10.20.0.0/16 · its own credentials'])
  expect(lines(saveStep2(added))).toEqual([
    'Cluster West stores: 10.20.0.0/16 · its own credentials', "Cluster HQ: 10.40.0.0/24 · the setup's credentials",
  ])
})

const POLLING = 'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP every 1 min'

test('the polling line says the defaults and the offline count, in simple and advanced alike', () => {
  expect(section(running(), 'profiles').lines[0]).toBe(POLLING)
  expect(section(advancedLive(), 'profiles').lines[0]).toBe(POLLING)
})

test('the polling line follows the offline count and the SNMP default', () => {
  const s = setDefault(setOfflineAfter(advancedLive(), 5), 'snmp', { on: true, seconds: 300 })
  expect(section(s, 'profiles').lines[0]).toBe(
    'Polling: Ping every 1 min · offline after 5 missed pings in a row · SNMP every 5 min',
  )
  expect(section(setOfflineAfter(running(), 1), 'profiles').lines[0]).toBe(
    'Polling: Ping every 1 min · offline after 1 missed ping in a row · SNMP every 1 min',
  )
  expect(section(setDefault(running(), 'snmp', { on: false, seconds: 60 }), 'profiles').lines[0]).toBe(
    'Polling: Ping every 1 min · offline after 3 missed pings in a row · SNMP off',
  )
})
