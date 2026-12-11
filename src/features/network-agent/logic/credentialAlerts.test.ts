import { beforeEach, expect, test } from 'vitest'
import { SAMPLE_CREDENTIALS } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { deviceCluster } from './clusters'
import type { SnmpCredential } from './credentials'
import { changeDeviceCredentials, credentialAlerts } from './credentialAlerts'
import { deviceStatus } from './deviceStatus'
import { pingRespondersFound } from './discovery'
import { problems } from './fleetAlerts'
import { buildInventory } from './inventory'
import { monitoredLoads } from './load'
import { cutSecretAccess } from './secretAccess'
import { changeCluster, live, secretLive, withClustersLive, withPingOnly } from './testStates'

beforeEach(() => localStorage.clear())

// The tests of the sample read live(), the whole fleet, built on first use and shared: none of them
// changes a state in place.
let builtLive: NetworkAgentState | undefined
function lived(): NetworkAgentState {
  if (builtLive === undefined) builtLive = live()
  return builtLive
}

const host = (hostname: string) => buildInventory().find((d) => d.hostname === hostname)!
const SWITCHED = 'NY-NYC-HQ01-SW1 stopped answering to SNMPv3 user nr-poller. ' +
  'It answers to SNMPv2c community 1, which polling now uses.'
const NONE = "NY-NYC-HQ01-UPS1 no longer answers to any of the setup's credentials."

// The state with the Demo's events on devices laid over its own: these devices' credentials changed.
const withChanges = (
  s: NetworkAgentState, credentialChanged: NetworkAgentState['devices']['credentialChanged'],
): NetworkAgentState => ({ ...s, devices: { ...s.devices, credentialChanged } })

test('one device switches credential and one answers none, each with its alert', () => {
  const s = changeDeviceCredentials(lived())
  expect(credentialAlerts(s).map((a) => a.text)).toEqual([SWITCHED, NONE])
  expect(problems(s).some((p) => p.text === NONE)).toBe(true)
})

test('the device that answers none stays online from ping', () => {
  const s = changeDeviceCredentials(lived())
  expect(deviceStatus(host('NY-NYC-HQ01-UPS1').id, s)).toBe('online')
})

test('each alert is for its device and says whether polling switched', () => {
  const alerts = credentialAlerts(changeDeviceCredentials(lived()))
  expect(alerts.map(({ deviceId, switched }) => ({ deviceId, switched }))).toEqual([
    { deviceId: host('NY-NYC-HQ01-SW1').id, switched: true },
    { deviceId: host('NY-NYC-HQ01-UPS1').id, switched: false },
  ])
})

// Only the device that answers none is a problem: the one that switched is polled all the same, and
// its alert is all there is to say.
test('the device that switched is no device problem, and nothing is said before the change', () => {
  expect(problems(changeDeviceCredentials(lived())).filter((p) => p.text.includes('NY-NYC-HQ01-SW1')))
    .toEqual([])
  expect(credentialAlerts(lived())).toEqual([])
  expect(problems(lived()).some((p) => p.text.includes('no longer answers'))).toBe(false)
})

test('the alerts of a state are worked out once and kept', () => {
  const s = changeDeviceCredentials(lived())
  expect(credentialAlerts(s)).toBe(credentialAlerts(s))
})

// One cause, one alert: the machine's own (secretAlerts, secretAccess.ts) says the devices moved on, so the
// per-device alerts and problems, which read what each device answered to before, say nothing of them.
test('a machine cut off from its secret raises no credential alert or device problem of its own', () => {
  const s = secretLive()
  const cut = cutSecretAccess(s)
  expect(cut.fleet.secretUnreadable).toHaveLength(1)
  expect(credentialAlerts(cut)).toEqual(credentialAlerts(s))
  expect(credentialAlerts(cut)).toEqual([])
  expect(problems(cut).filter(({ kind }) => kind === 'device')).toEqual(
    problems(s).filter(({ kind }) => kind === 'device'),
  )
})

test('the Demo records one device as switched and one as answering none, and keeps the others', () => {
  const sw = host('NY-NYC-HQ01-SW1'), ups = host('NY-NYC-HQ01-UPS1')
  const s = changeDeviceCredentials(withChanges(lived(), { 'dev-1': 'none' }))
  expect(s.devices.credentialChanged).toEqual({ 'dev-1': 'none', [sw.id]: 'switched', [ups.id]: 'none' })
})

test('the Demo changes nothing before monitoring has started, and nothing the second time', () => {
  const changed = changeDeviceCredentials(lived())
  const notStarted = { ...lived(), golive: { ...lived().golive, started: false } }
  expect(changeDeviceCredentials(notStarted)).toBe(notStarted)
  expect(credentialAlerts({ ...changed, golive: notStarted.golive })).toEqual([])

  expect(changeDeviceCredentials(changed)).toBe(changed)
})

// A device that the setup excludes or only pings, and a device that answers only ping, has no credential
// it answers to, so a change to it has nothing to alert about.
test('a device the setup does not poll with SNMP has no alert', () => {
  const pingOnly = withPingOnly(lived(), 3)
  const pinged = monitoredLoads(pingOnly).find(({ mode }) => mode === 'ping')!.device
  const [responder] = pingRespondersFound(pingOnly)
  const monitored = new Set(monitoredLoads(pingOnly).map(({ device }) => device.id))
  const excluded = buildInventory().find((d) => !monitored.has(d.id))!
  const changes = { [pinged.id]: 'none' as const, [responder.id]: 'none' as const, [excluded.id]: 'switched' as const }
  expect(credentialAlerts(withChanges(pingOnly, changes))).toEqual([])
})

// A setup with two clusters that have lists of their own, on live monitoring: West, renamed West
// stores, with two communities, and North with one; the setup's own list is two SNMPv3 users. Built on
// first use and shared.
const COMMUNITY = SAMPLE_CREDENTIALS[0] as Extract<SnmpCredential, { version: 'v2c' }>
const USER = SAMPLE_CREDENTIALS[1] as Extract<SnmpCredential, { version: 'v3' }>
const STORES_COMMUNITY: SnmpCredential = { id: 'own-1', version: 'v2c', community: 'stores-ro-4Lp9' }
const DC_USER: SnmpCredential = { ...USER, id: 'cred-3', user: 'dc-poller' }
let builtClusters: NetworkAgentState | undefined
function clustered(): NetworkAgentState {
  if (builtClusters === undefined) {
    builtClusters = withClustersLive((s) => {
      const west = changeCluster(s, 'west', {
        name: 'West stores', credentials: 'own', nextCredentialSeq: 3,
        ownCredentials: [STORES_COMMUNITY, { ...COMMUNITY, id: 'own-2' }],
      })
      const north = changeCluster(west, 'north', {
        credentials: 'own', nextCredentialSeq: 2, ownCredentials: [STORES_COMMUNITY],
      })
      return { ...north, monitor: { ...north.monitor, credentials: [USER, DC_USER] } }
    })
  }
  return builtClusters
}

// The first device the setup polls with SNMP in the cluster, or in none when `id` is null.
const firstIn = (s: NetworkAgentState, id: string | null, skip = 0) =>
  monitoredLoads(s)
    .filter(({ device, mode }) => mode === 'snmp' && deviceCluster(device, s)?.id === (id ?? undefined))
    .map(({ device }) => device)[skip]

// Ruling Q12: the second credential is in the same list as the first, so it leaves out the cluster's
// name and, when it is of the same version, the version: spec §5's "It answers to community 2".
test("a cluster's own list names the cluster once, and the second credential only its place", () => {
  const s = clustered()
  const [a, b] = [firstIn(s, 'west')!, firstIn(s, 'west', 1)!]
  const changed = withChanges(s, { [a.id]: 'switched', [b.id]: 'none' })
  expect(credentialAlerts(changed).map((alert) => alert.text)).toEqual([
    `${a.hostname} stopped answering to West stores · SNMPv2c community 1. ` +
      'It answers to community 2, which polling now uses.',
    `${b.hostname} no longer answers to any of West stores' credentials.`,
  ])
})

test("a setup's list names the second user, and a cluster not ending in s takes 's", () => {
  const s = clustered()
  const [north, dc] = [firstIn(s, 'north')!, host('TX-DAL-DC01-SW1')]
  expect(deviceCluster(dc, s)).toBeNull()
  const changed = withChanges(s, { [dc.id]: 'switched', [north.id]: 'none' })
  expect(credentialAlerts(changed).map((alert) => alert.text)).toEqual([
    'TX-DAL-DC01-SW1 stopped answering to SNMPv3 user nr-poller. ' +
      'It answers to user dc-poller, which polling now uses.',
    `${north.hostname} no longer answers to any of North's credentials.`,
  ])
})

// With one credential in the list there is none to switch to: polling stops, as when none works, so
// the alert says that, and the device is a problem.
test('a device with no other credential to switch to is told as one that answers none', () => {
  const s = clustered()
  const north = firstIn(s, 'north')!
  const changed = withChanges(s, { [north.id]: 'switched' })
  const text = `${north.hostname} no longer answers to any of North's credentials.`
  expect(credentialAlerts(changed)).toEqual([{ deviceId: north.id, text, switched: false }])
  expect(problems(changed).some((p) => p.text === text)).toBe(true)
})
