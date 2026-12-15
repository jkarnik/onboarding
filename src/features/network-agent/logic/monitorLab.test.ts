import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import {
  LAB_TARGETS_TEXT, POLLED_OUTSIDE_IDS, SAMPLE_CREDENTIALS, SAMPLE_NEVER_SCAN,
  SAMPLE_TARGETS_TEXT,
} from '../data/sampleData'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { startRoles } from './containers'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { connectAgentNow, regionLocked, setInstallRegion } from './install'
import { addEveryMachine } from './joining'
import { firewallRules } from './firewall'
import { fillSampleMonitor, startDiscoveryProblem } from './monitor'
import { setSetupMode, startSetup } from './setup'
import { pickedSetup, setupView, startNewSetup } from './setups'
import { alsoMonitoredBy, OUTSIDE_AGENT } from './sharedDevices'
import { roleNeeds, totalNeeded } from './sizing'
import { agentIntegrations, monitoredDevices } from './summary'
import { trapAddress } from './trapAddresses'
import { trapsInForce } from './traps'
import {
  accountOf, connectInRegion, idsOf, labLive, settle, startedFleet, testCluster, withCluster,
} from './testStates'

// The Lab sample: what "Fill in Acme Retail's ranges and credentials" puts into a second setup in
// place of Production's, and what the Lab then does beside Production.

const PRODUCTION = 'Acme Retail – Production'
const LAB = 'Acme Retail – Lab'

// HQ01's four core switches, dev-9 to dev-12: the devices both setups monitor.
const SWITCHES = ['dev-9', 'dev-10', 'dev-11', 'dev-12']

// A setup at step 1 under this id, as the Network Agent starts any setup after the first.
const started = (id: string): NetworkAgentState => ({ ...startSetup(initialState()), id })

// The Lab as the presenter adds it: the second setup of an account whose first, Production, is live
// with its whole fleet (23 machines). The account, and the Lab as the rest of the app sees it.
// Built once and shared: no test changes a state in place.
let live: NetworkAgentState | undefined
const production = (): NetworkAgentState => (live ??= startedFleet())
const accountWithLab = (): NetworkAgentAccount => startNewSetup(accountOf(production()))
const newLab = (): NetworkAgentState => {
  const a = accountWithLab()
  return setupView(a, pickedSetup(a))
}

// The Lab with the agent connected, the sample filled in and discovery run to its end, still in
// setup. Then the Lab live, as step 6 leaves it once every machine its plan needs is in. The Lab has its
// own step 1, so its region is picked there before its machine connects.
const labDiscovered = (): NetworkAgentState =>
  settle(skipDiscovery(startDiscovery(fillSampleMonitor(connectInRegion(newLab())))))
const labRunning = (): NetworkAgentState => settle(startRoles(settle(addEveryMachine(labDiscovered()))))

// The account with both setups as the Demo leaves them: Production live, the Lab live beside it.
const bothLive = (): NetworkAgentAccount => ({
  ...accountWithLab(), setups: [production(), labRunning()],
})

// Traps are always received where some device is polled over SNMP, so the Lab, which asks nothing about
// them, has a trap address once its machine runs and the UDP 162 rule in its firewall list.
test('the Lab receives traps too: a trap address and a firewall rule, with no question asked', () => {
  const lab = labRunning()
  expect('traps' in lab.monitor).toBe(false)
  expect(trapsInForce(lab)).toBe(true)
  expect(trapAddress(lab)?.address).toMatch(/ UDP 162$/)
  expect(firewallRules(lab).map(({ text }) => text)).toContain('Inbound UDP 162 from the devices (traps)')
  expect(trapsInForce(newLab())).toBe(true)
})

test('the new second setup is the Lab, at step 1', () => {
  const lab = newLab()

  expect(lab).toMatchObject({ id: 'setup-2', name: LAB, status: 'setup', currentStep: 'install' })
})

// Each setup has its own step 1, so the Lab starts with no region whatever Production has, the fill leaves
// that alone, and its machine joins only in the region picked there. The region is then locked.
test("the Lab's region is its own: none at first, and its machine joins in the one picked there", () => {
  const lab = newLab()

  expect(production().install.region).toBe('US')
  expect(lab.install.region).toBeNull()
  expect(connectAgentNow(lab)).toBe(lab)
  expect(fillSampleMonitor(lab).install.region).toBeNull()

  const connected = connectAgentNow(setInstallRegion(fillSampleMonitor(lab), 'EU'))
  expect(connected.install.region).toBe('EU')
  expect(connected.machines.map(({ name }) => name)).toEqual(['lab-netagent-01'])
  expect(regionLocked(connected)).toBe(true)
  expect(setInstallRegion(connected, 'JP')).toBe(connected)
  expect(production().install.region).toBe('US')
})

test('in a second setup Fill in gives the Lab sample', () => {
  const lab = newLab()
  const filled = fillSampleMonitor(connectInRegion(lab))

  // The Lab's two ranges, the sample's credentials, no flow or syslog and no volumes to ask for.
  expect(filled.monitor).toEqual({
    targetsText: LAB_TARGETS_TEXT,
    neverScanText: '',
    credentials: SAMPLE_CREDENTIALS,
    nextCredentialSeq: 3,
    flow: false,
    syslog: false,
    flowRate: '',
    syslogRate: '',
    clusters: [],
    nextClusterSeq: 1,
    secretManager: { kind: 'aws', vaultName: '', projectId: '' },
  })
  expect(LAB_TARGETS_TEXT).toBe('10.10.30.0/24\n10.10.24.9-10.10.24.12')
  // Nothing on Never scan and no rule: the Lab monitors everything it finds.
  expect(filled.review.rules).toEqual([])
  // SNMP every 300 s, Ping as the defaults (every 60 s).
  expect(filled.polling.defaults).toEqual({
    ping: { on: true, seconds: 60 }, snmp: { on: true, seconds: 300 },
  })
  // Step 2 can start discovery as it stands, and the state holds copies of the sample's credentials.
  expect(startDiscoveryProblem(filled)).toBeNull()
  expect(filled.monitor.credentials[0]).not.toBe(SAMPLE_CREDENTIALS[0])
  expect(fillSampleMonitor(filled)).toBe(filled)
  // The state that went in is not changed.
  expect(lab.monitor).toEqual(initialState().monitor)
})

test('in an advanced second setup the Lab sample keeps cred-2 in the secret manager too', () => {
  const filled = fillSampleMonitor(connectInRegion(setSetupMode(newLab(), 'advanced')))
  expect(filled.monitor.targetsText).toBe(LAB_TARGETS_TEXT)
  expect(filled.monitor.credentials).toEqual([
    SAMPLE_CREDENTIALS[0], { id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' },
  ])
  expect(filled.monitor.secretManager).toEqual({ kind: 'aws', vaultName: '', projectId: '' })
  expect(startDiscoveryProblem(filled)).toBeNull()
  expect(fillSampleMonitor(filled)).toBe(filled)
})

test('only the first setup gets the Production sample; any other gets the Lab sample', () => {
  const first = fillSampleMonitor(started('setup-1'))
  expect(first.monitor).toMatchObject({ targetsText: SAMPLE_TARGETS_TEXT, flow: true, syslog: true })
  // Production's Never scan is the lab's /24; step 4's rules are made in step 4, or by the Demo's own control.
  expect(first.monitor.neverScanText).toBe(SAMPLE_NEVER_SCAN)
  expect(first.review.rules).toEqual([])
  expect(first.polling).toEqual(initialState().polling)

  for (const id of ['setup-2', 'setup-3', 'setup-12']) {
    expect(fillSampleMonitor(started(id)).monitor).toMatchObject({
      targetsText: LAB_TARGETS_TEXT, flow: false, syslog: false,
    })
  }
  // An id that is not setup-N is the first setup's, as it is for the names of its machines.
  expect(fillSampleMonitor(started('mine')).monitor.targetsText).toBe(SAMPLE_TARGETS_TEXT)
})

test('the Lab fill leaves the setup\'s clusters and their counter as they are', () => {
  const clustered = withCluster(
    withCluster(started('setup-2'), testCluster('a', 'A', '10.1.0.0/24')), testCluster('b', 'B', '10.2.0.0/24'),
  )
  const { monitor } = fillSampleMonitor(clustered)
  expect(monitor.clusters).toEqual(clustered.monitor.clusters)
  expect(monitor.nextClusterSeq).toBe(3)
})

test("the Lab fill empties step 2's Never scan, keeps step 4's rules, and the counters stay", () => {
  const typed = started('setup-2')
  const messy: NetworkAgentState = {
    ...typed,
    monitor: {
      ...typed.monitor, targetsText: '192.168.0.0/24', neverScanText: '192.168.0.9', flow: true,
      flowRate: '500', syslog: true, syslogRate: '40', nextCredentialSeq: 6,
    },
    review: {
      ...typed.review, nextRuleSeq: 7,
      rules: [
        { id: 'rule-5', kind: 'mac-vendor', value: 'Polycom' },
        { id: 'rule-6', kind: 'hostname', value: 'lab' },
      ],
    },
    polling: { ...typed.polling, defaults: { ping: { on: false, seconds: 30 }, snmp: { on: true, seconds: 30 } } },
  }
  const filled = fillSampleMonitor(messy)

  expect(filled.monitor).toEqual({
    targetsText: LAB_TARGETS_TEXT, neverScanText: '', credentials: SAMPLE_CREDENTIALS,
    nextCredentialSeq: 6, flow: false, syslog: false, flowRate: '', syslogRate: '',
    clusters: [], nextClusterSeq: 1,
    secretManager: { kind: 'aws', vaultName: '', projectId: '' },
  })
  expect(filled.review.rules).toEqual([
    { id: 'rule-5', kind: 'mac-vendor', value: 'Polycom' },
    { id: 'rule-6', kind: 'hostname', value: 'lab' },
  ])
  expect(filled.review.nextRuleSeq).toBe(7)
  expect(filled.polling.defaults).toEqual({
    ping: { on: true, seconds: 60 }, snmp: { on: true, seconds: 300 },
  })
  // Only the Lab's part changed: step 4's rules and what the customer chose for single devices stay.
  expect(filled.review).toEqual(messy.review)
  expect(fillSampleMonitor(filled)).toBe(filled)
  // Like Production's fill, it works only in setup.
  const live: NetworkAgentState = { ...messy, status: 'live' }
  expect(fillSampleMonitor(live)).toBe(live)
})

test('the Lab discovers 68 devices and plans 2 machines', () => {
  const lab = labDiscovered()
  const found = foundDevices(lab)

  // The lab's 64 devices in 10.10.30.0/24, and HQ01's 4 core switches in the second range.
  expect(found).toHaveLength(68)
  expect(idsOf(found).filter((id) => SWITCHES.includes(id))).toEqual(SWITCHES)
  expect(found.filter(({ ip }) => ip.startsWith('10.10.30.'))).toHaveLength(64)
  expect(monitoredDevices(lab)).toBe(68)
  // The Lab the other tests build by hand (labLive) is the one the fill makes.
  expect(idsOf(found)).toEqual(idsOf(foundDevices(labLive())))
  // One SNMP machine and the failover machine: nothing for flow or syslog.
  expect(roleNeeds(lab)).toEqual({ snmp: 1, ping: 0, flow: 0, syslog: 0, failover: 1 })
  expect(totalNeeded(lab)).toBe(2)
  // The machines the Demo joins are the Lab's own, named for it.
  expect(settle(addEveryMachine(lab)).machines.map(({ name }) => name)).toEqual([
    'lab-netagent-01', 'lab-netagent-02',
  ])
})

test('its Integrations row reads 68 devices · 2 machines', () => {
  const rows = agentIntegrations(bothLive())

  expect(rows.map(({ setupId, name }) => ({ setupId, name }))).toEqual([
    { setupId: 'setup-1', name: PRODUCTION },
    { setupId: 'setup-2', name: LAB },
  ])
  expect(rows[1]).toMatchObject({ status: 'running', summary: '68 devices · 2 machines' })
})

test('the filled Lab and Production each show the 4 core switches as also monitored by the other', () => {
  const a = bothLive()

  // Production: the Lab for dev-9 to dev-12, and its 2 devices polled from outside, as from the start.
  expect([...alsoMonitoredBy(a, 'setup-1')]).toEqual([
    ...SWITCHES.map((id) => [id, LAB]),
    ...POLLED_OUTSIDE_IDS.map((id) => [id, OUTSIDE_AGENT]),
  ])
  // The Lab: the same 4 switches, Production's.
  expect([...alsoMonitoredBy(a, 'setup-2')]).toEqual(SWITCHES.map((id) => [id, PRODUCTION]))
})

test("Production's numbers don't move with the Lab beside it", () => {
  const alone = accountOf(production())
  const beside = bothLive()
  const [row] = agentIntegrations(beside)

  expect(monitoredDevices(beside.setups[0])).toBe(9870)
  expect(roleNeeds(beside.setups[0])).toEqual({ snmp: 12, ping: 0, flow: 8, syslog: 2, failover: 1 })
  expect(totalNeeded(beside.setups[0])).toBe(23)
  expect(row.summary).toBe('9,870 devices · 23 machines · flow + syslog')
  expect(row).toEqual(agentIntegrations(alone)[0])
  // Filling in the Lab changed nothing of Production's: its stored setup is the very same object.
  expect(beside.setups[0]).toBe(alone.setups[0])
})
