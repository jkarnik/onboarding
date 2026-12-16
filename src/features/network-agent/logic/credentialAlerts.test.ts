import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_CREDENTIALS } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { deviceCluster } from './clusters'
import type { SnmpCredential } from './credentials'
import { changeDeviceCredentials, credentialAlerts } from './credentialAlerts'
import { acceptsCredential, answeredTo } from './deviceCredentials'
import { deviceStatus } from './deviceStatus'
import { applyLiveMonitor, foundDevices, pingRespondersFound, skipDiscovery, startDiscovery } from './discovery'
import { problems } from './fleetAlerts'
import { buildInventory } from './inventory'
import type { Device } from './inventory'
import { monitoredLoads, snmpLoads } from './load'
import { addCredential, moveCredential, removeCredential, replaceCredential, setSyslog } from './monitor'
import { cutSecretAccess } from './secretAccess'
import { startSetup } from './setup'
import { formatCount } from './targets'
import {
  MONITORING_STARTED, changeCluster, filledSample, live, secretLive, withClustersLive, withPingOnly,
} from './testStates'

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
  // The alert is the one place that says it, with its link to the credentials: it is no device problem.
  expect(problems(s).some((p) => p.text === NONE)).toBe(false)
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
// the alert says that, and it is the one line about the device (no device problem repeats it).
test('a device with no other credential to switch to is told as one that answers none', () => {
  const s = clustered()
  const north = firstIn(s, 'north')!
  const changed = withChanges(s, { [north.id]: 'switched' })
  const text = `${north.hostname} no longer answers to any of North's credentials.`
  expect(credentialAlerts(changed)).toEqual([{ deviceId: north.id, text, switched: false }])
  expect(problems(changed).some((p) => p.text === text)).toBe(false)
})

// Credentials edited after discovery (09 Task 3). A device found stays found whatever the credentials
// answer: it is tried with its allowed list as it stands (answeredTo), and the alerts say what changed since
// monitoring started, one alert with the count for the devices that changed the same way. A removal acts at
// once; an edit in place, an addition or a move waits for Save, so these states save (applyLiveMonitor).
const saved = applyLiveMonitor

// The devices polled with SNMP whose answer by credential id was `was` before and is `now` after `s`.
function whereAnswer(
  s: NetworkAgentState, was: (id: string | null) => boolean, now: (id: string | null) => boolean,
): Device[] {
  return snmpLoads(s).map(({ device }) => device).filter((device) =>
    was(answeredTo(device, lived())?.credentialId ?? null) && now(answeredTo(device, s)?.credentialId ?? null))
}

const NO_ANSWER = (n: number) => `${formatCount(n)} devices no longer answer to any of the setup's credentials.`
const hostnamesOf = (devices: readonly Device[]) => devices.map(({ hostname }) => hostname)

test('removing cred-1 leaves the devices that only it answered with no answer, in one alert with their count', () => {
  const removed = removeCredential(lived(), 'cred-1')
  const none = whereAnswer(removed, (id) => id === 'cred-1', (id) => id === null)
  const phone = buildInventory().find((d) => d.hostname.startsWith('NY-NYC-HQ01') && d.category === 'ip-phone')!
  expect(none.length).toBeGreaterThan(1)
  expect(none.map(({ id }) => id)).toContain(phone.id)

  const alerts = credentialAlerts(removed)
  expect(alerts).toEqual([
    { deviceId: none[0].id, text: NO_ANSWER(none.length), switched: false, devices: hostnamesOf(none) },
  ])
  // The alert is the only line that says it, so it is no device problem as well, and every device is still found.
  expect(problems(removed).some(({ text }) => text === NO_ANSWER(none.length))).toBe(false)
  expect(foundDevices(removed)).toHaveLength(foundDevices(lived()).length)
  // Saving the removal changes nothing more.
  expect(credentialAlerts(saved(removed))).toEqual(alerts)
})

test('replacing cred-1 with a community they do not accept does the same, once it is saved', () => {
  const other = { ...COMMUNITY, community: 'another-ro-2031' }
  const edited = replaceCredential(lived(), other)
  // An edit in place waits for Save: until then nothing moves.
  expect(credentialAlerts(edited)).toEqual([])
  const replaced = saved(edited)
  const none = whereAnswer(replaced, (id) => id === 'cred-1', (id) => id === null)
  expect(none.length).toBeGreaterThan(1)
  expect(credentialAlerts(replaced).map(({ text }) => text)).toEqual([NO_ANSWER(none.length)])
  expect(credentialAlerts(replaced)[0].devices).toEqual(hostnamesOf(none))
  expect(foundDevices(replaced)).toHaveLength(foundDevices(lived()).length)
})

// The data center devices accept both users and the head office's routers, firewalls and switches only
// nr-poller, so one alert says the first moved and another that the second answer none.
test('replacing cred-2 with the user dc-poller moves the data center to it and leaves the head office with none', () => {
  const dcPoller = { ...USER, user: 'dc-poller' }
  const replaced = saved(replaceCredential(lived(), dcPoller))
  const [moved, none] = [
    whereAnswer(replaced, (id) => id === 'cred-2', (id) => id === 'cred-2'),
    whereAnswer(replaced, (id) => id === 'cred-2', (id) => id === null),
  ]
  expect(moved.every((d) => acceptsCredential(d, dcPoller))).toBe(true)
  expect(none.some((d) => d.hostname === 'NY-NYC-HQ01-RTR1')).toBe(true)
  expect(moved.length).toBeGreaterThan(1)

  const SWITCH = `${formatCount(moved.length)} devices stopped answering to SNMPv3 user nr-poller. ` +
    'They answer to user dc-poller, which polling now uses.'
  const alerts = credentialAlerts(replaced)
  expect(alerts.map(({ text }) => text).sort()).toEqual([NO_ANSWER(none.length), SWITCH].sort())
  expect(alerts.find(({ switched }) => switched)?.devices).toEqual(hostnamesOf(moved))
  expect(alerts.find(({ switched }) => !switched)?.devices).toEqual(hostnamesOf(none))
})

// A credential that is new in the list is a different credential, even with the user a removed one had
// replaced: the data center devices still say they moved from cred-2 to it.
test('removing cred-2 and adding a new credential for dc-poller says the same as replacing it', () => {
  const dcPoller: SnmpCredential = DC_USER
  const added = addCredential(removeCredential(lived(), 'cred-2'), 'v3')
  expect(added.monitor.credentials.map((c) => c.id)).toEqual(['cred-1', 'cred-3'])
  const swapped = saved(replaceCredential(added, dcPoller))
  const replaced = saved(replaceCredential(lived(), { ...USER, user: 'dc-poller' }))
  expect(credentialAlerts(swapped)).toHaveLength(2)
  expect(credentialAlerts(swapped).map(({ text }) => text).sort())
    .toEqual(credentialAlerts(replaced).map(({ text }) => text).sort())
})

// The two credentials answer for different devices (the head office's gear and the data centers take the
// user, everything else the community), so the order changes no device's answer.
test('moving cred-2 above cred-1 changes no device\'s answer and raises nothing', () => {
  const moved = saved(moveCredential(lived(), 'cred-2', -1))
  expect(moved.discovery.snapshot?.credentialIds).toEqual(['cred-2', 'cred-1'])
  const answers = (s: NetworkAgentState) =>
    snmpLoads(s).map(({ device }) => answeredTo(device, s)?.credentialId ?? null)
  expect(answers(moved)).toEqual(answers(lived()))
  expect(credentialAlerts(moved)).toEqual([])
  expect(problems(moved).some((p) => p.text.includes('answer to any of'))).toBe(false)
})

// A removal is undone by adding the same community back: it is a new credential in the list (a new id,
// and at the end of it), but the devices answer to the same community in the same list, so none of them
// changed what it answers to and the Overview blames none. Answers are told apart by the list and the
// credential's match, not by its id (09 phase review M1).
test('removing community 1 and adding the same community back raises nothing once saved, and neither does Move up', () => {
  const removed = saved(removeCredential(lived(), 'cred-1'))
  expect(credentialAlerts(removed).map(({ switched }) => switched)).toEqual([false])
  const added = saved(replaceCredential(addCredential(removed, 'v2c'), { ...COMMUNITY, id: 'cred-3' }))
  expect(added.monitor.credentials.map((c) => c.id)).toEqual(['cred-2', 'cred-3'])
  expect(credentialAlerts(added)).toEqual([])
  const first = saved(moveCredential(added, 'cred-3', -1))
  expect(first.monitor.credentials.map((c) => c.id)).toEqual(['cred-3', 'cred-2'])
  expect(credentialAlerts(first)).toEqual([])
  expect(problems(first).some((p) => p.text.includes('stopped answering'))).toBe(false)
})

// A credential kept in a secret manager matches as the user the secret holds (the sample's nr-poller), and
// answers are told apart by list and match, so moving a live credential into or out of the manager changes no
// device's answer and raises no "stopped answering" or credential-switch alert, once saved (09's rule with 16's).
test('moving cred-2 into a secret manager, and out of it again, raises no credential alert once saved', () => {
  const secret: SnmpCredential = { id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3' }
  const noAlert = (s: NetworkAgentState) => {
    expect(credentialAlerts(s)).toEqual([])
    expect(problems(s).some((p) => p.text.includes('stopped answering') || p.text.includes('answer to any of')))
      .toBe(false)
  }

  const into = saved(replaceCredential(lived(), secret))
  expect(into.monitor.credentials[1]).toEqual(secret)
  expect(into.discovery.snapshot).not.toBe(lived().discovery.snapshot) // the save did apply
  noAlert(into)

  const out = saved(replaceCredential(into, USER))
  expect(out.monitor.credentials[1]).toEqual(USER)
  expect(out.discovery.snapshot).not.toBe(into.discovery.snapshot)
  noAlert(out)
  // Nor does the sample that starts in the manager, moved to a typed user the secret holds.
  noAlert(saved(replaceCredential(secretLive(), USER)))
})

test('a credential re-added and then edited in place to another community is a switch', () => {
  const removed = saved(removeCredential(lived(), 'cred-1'))
  const added = saved(replaceCredential(addCredential(removed, 'v2c'), { ...COMMUNITY, id: 'cred-3' }))
  const edited = saved(replaceCredential(added, { ...COMMUNITY, id: 'cred-3', community: STORES_COMMUNITY.community }))
  const text = credentialAlerts(edited).map((a) => a.text)
  expect(text.length).toBeGreaterThan(0)
  expect(text.some((line) => line.includes('stopped answering to SNMPv2c community 1'))).toBe(true)
})

// A device that answers none is only pinged, so one that drops ping too (the data center's firewalls)
// has nothing left to say it is up: with cred-2 gone it reads offline, while the data center's switch,
// which answers ping, stays online.
test('a device that blocks ping and answers none reads offline, and one that answers ping stays online', () => {
  const removed = removeCredential(lived(), 'cred-2')
  const [firewall, switchOf] = [host('TX-DAL-DC01-FW1'), host('TX-DAL-DC01-SW1')]
  expect(deviceStatus(firewall.id, lived())).toBe('online')
  expect(answeredTo(firewall, removed)).toBeNull()
  expect(deviceStatus(firewall.id, removed)).toBe('offline')
  expect(deviceStatus(switchOf.id, removed)).toBe('online')
  expect(credentialAlerts(removed).flatMap(({ devices }) => devices ?? [])).toContain(firewall.hostname)
})

// A cluster that takes the setup's list: its stores are tried with the users now, which no store accepts.
test("a cluster switching to the setup's list sends its devices back through that list", () => {
  const s = clustered()
  const before = firstIn(s, 'north')!
  const switched = saved(changeCluster(s, 'north', { credentials: 'setup' }))
  expect(deviceCluster(before, switched)?.credentials).toBe('setup')
  const [alert] = credentialAlerts(switched)
  expect(credentialAlerts(switched)).toHaveLength(1)
  expect(alert.switched).toBe(false)
  expect(alert.text).toMatch(/^[\d,]+ devices no longer answer to any of the setup's credentials\.$/)
  expect(alert.devices).toContain(before.hostname)
  expect(alert.devices).not.toContain(firstIn(s, 'west')!.hostname)
})

// Fix round 1 (09 Task 3 review). Removing both credentials leaves every device with no answer, and the
// devices that answer none are one alert whatever they answered to before: cred-1's and cred-2's devices
// alike, not one alert for each.
test('removing both credentials raises one alert with the count of every device', () => {
  const both = removeCredential(removeCredential(lived(), 'cred-1'), 'cred-2')
  const none = whereAnswer(both, (id) => id !== null, (id) => id === null)
  expect(none.length).toBe(snmpLoads(both).length)
  expect(credentialAlerts(both)).toEqual([
    { deviceId: none[0].id, text: NO_ANSWER(none.length), switched: false, devices: hostnamesOf(none) },
  ])
  expect(problems(both).filter((p) => p.text.includes('answer to any of'))).toEqual([])
})

// A setup that went live polling with the community alone, so the data centers and the head office's gear
// have no answer and are not found: the user is added after go live, and saving makes them found.
function communityOnly(): NetworkAgentState {
  const ready = removeCredential(filledSample(startSetup(initialState())), 'cred-2')
  const discovered = skipDiscovery(startDiscovery(ready))
  const golive = { ...MONITORING_STARTED.golive, baseline: discovered.discovery.snapshot }
  return { ...discovered, ...MONITORING_STARTED, golive }
}

// A device found after go live answered when it was found, so a credential that found it, taken out again,
// leaves it found and in the one alert for the devices that answer none. The baseline holds none of them.
test('a credential added after go live, then removed, leaves its devices found and in the none alert', () => {
  const before = communityOnly()
  const withUser = addCredential(before, 'v3')
  const added = saved(replaceCredential(withUser, { ...USER, id: 'cred-3' }))
  const foundBy = foundDevices(added)
  expect(foundBy.length).toBeGreaterThan(foundDevices(before).length)
  expect(credentialAlerts(added)).toEqual([])

  const removed = saved(removeCredential(added, 'cred-3'))
  expect(foundDevices(removed).map(({ id }) => id)).toEqual(foundBy.map(({ id }) => id))
  const none = snmpLoads(removed).map(({ device }) => device).filter(
    (d) => answeredTo(d, added) !== null && answeredTo(d, removed) === null)
  expect(none.length).toBeGreaterThan(1)
  expect(none.some((d) => d.hostname === 'TX-DAL-DC01-SW1')).toBe(true)
  expect(credentialAlerts(removed)).toEqual([
    { deviceId: none[0].id, text: NO_ANSWER(none.length), switched: false, devices: hostnamesOf(none) },
  ])
  // A further Save keeps them too.
  const again = saved(setSyslog(removed, false))
  expect(again.discovery.snapshot).not.toBe(removed.discovery.snapshot)
  expect(foundDevices(again).map(({ id }) => id)).toEqual(foundBy.map(({ id }) => id))
  expect(credentialAlerts(again)).toEqual(credentialAlerts(removed))
})

// What a snapshot keeps of a credential it no longer lists is for the list it was in: West's second
// community taken out keeps the devices of West's list found, and finds no device of the setup's list.
test("a credential taken out of a cluster's own list is kept for that list alone", () => {
  const s = clustered()
  const trimmed = saved(changeCluster(s, 'west', { ownCredentials: [STORES_COMMUNITY] }))
  expect(trimmed.discovery.snapshot?.foundWith).toEqual(['west|acme-community'])
  expect(foundDevices(trimmed).map(({ id }) => id)).toEqual(foundDevices(s).map(({ id }) => id))
})
