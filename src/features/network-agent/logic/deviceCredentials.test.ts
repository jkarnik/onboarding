import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_CREDENTIALS, SAMPLE_SECRET } from '../data/sampleData'
import type { Cluster, NetworkAgentState } from '../types'
import type { SnmpCredential } from './credentials'
import { credentialsInForce } from './clusters'
import { skipDiscovery, startDiscovery } from './discovery'
import {
  acceptsCredential, acceptsMatch, allowedCredentials, answeredTo, answeredToLabel, answeredToWithout,
  credentialMatch, matchKey,
} from './deviceCredentials'
import { buildInventory } from './inventory'
import { startSetup } from './setup'
import { inTargets, ipToNumber, parseTargets } from './targets'
import { changeCluster, filledSample, testCluster, withCluster } from './testStates'

beforeEach(() => localStorage.clear())

// Which credential each device answers to, in the sample's own rule (the index's "sample's credential
// rule"): SAMPLE_CREDENTIALS are cred-1, the v2c community acme-ro-7Rq2, and cred-2, the v3 user
// nr-poller.

const host = (h: string) => buildInventory().find((d) => d.hostname === h)!
const setupWith = (clusters: Cluster[] = []) => {
  const s = initialState()
  return { ...s, monitor: { ...s.monitor, credentials: SAMPLE_CREDENTIALS, clusters } }
}
// The first device of a kind in a part of the sample's addresses.
const firstIn = (cidr: string, category?: string) =>
  buildInventory().find((d) =>
    inTargets(parseTargets(cidr).entries, ipToNumber(d.ip)!) && (category === undefined || d.category === category))!
// The two sample credentials by their kind, so a copy of one with another id or name still has a kind.
const COMMUNITY = SAMPLE_CREDENTIALS[0] as Extract<SnmpCredential, { version: 'v2c' }>
const USER = SAMPLE_CREDENTIALS[1] as Extract<SnmpCredential, { user: string }>
const dcPoller: SnmpCredential = { ...USER, id: 'dc-cred', user: 'dc-poller' }
const own: SnmpCredential = { id: 'stores-cred-1', version: 'v2c', community: 'stores-ro-4Lp9' }
const stores = () => testCluster('stores', 'Stores', '10.64.0.0/19', { credentials: 'own', ownCredentials: [own], nextCredentialSeq: 2 })

test('a head office router answers to the SNMPv3 user, a phone to the community', () => {
  const s = setupWith()
  expect(answeredTo(host('NY-NYC-HQ01-RTR1'), s)).toEqual({ credentialId: 'cred-2', position: 2, cluster: null })
  expect(answeredToLabel(answeredTo(host('NY-NYC-HQ01-RTR1'), s)!, SAMPLE_CREDENTIALS[1])).toBe('SNMPv3 user nr-poller')
  // The inventory calls a phone 'ip-phone'.
  const phone = buildInventory().find((d) => d.siteId === host('NY-NYC-HQ01-RTR1').siteId && d.category === 'ip-phone')!
  expect(answeredToLabel(answeredTo(phone, s)!, SAMPLE_CREDENTIALS[0])).toBe('SNMPv2c community 1')
})
test('a cluster with its own list is tried with only that, and its label names it', () => {
  const store = buildInventory().find((d) => d.ip.startsWith('10.64.1.'))!
  const s = setupWith([stores()])
  expect(allowedCredentials(store, s)).toEqual({ list: [own], cluster: s.monitor.clusters[0] })
  expect(answeredToLabel(answeredTo(store, s)!, own)).toBe('Stores · SNMPv2c community 1')
})
test('a data center device accepts both v3 users and no community', () => {
  const sw = host('TX-DAL-DC01-SW1')
  expect(acceptsCredential(sw, SAMPLE_CREDENTIALS[1])).toBe(true)
  expect(acceptsCredential(sw, dcPoller)).toBe(true)
  expect(acceptsCredential(sw, SAMPLE_CREDENTIALS[0])).toBe(false)
})
test('after the Demo\'s change one device switches and one answers none', () => {
  const s = setupWith()
  const sw = host('NY-NYC-HQ01-SW1'), ups = host('NY-NYC-HQ01-UPS1')
  const changed = { ...s, devices: { ...s.devices, credentialChanged: { [sw.id]: 'switched' as const, [ups.id]: 'none' as const } } }
  expect(answeredTo(sw, changed)?.credentialId).toBe('cred-1')
  expect(answeredTo(ups, changed)).toBeNull()
})
test('an incomplete credential is skipped', () => {
  const s = setupWith()
  const blank = { ...s, monitor: { ...s.monitor, credentials: [{ id: 'cred-1', version: 'v2c' as const, community: '' }, SAMPLE_CREDENTIALS[1]] } }
  expect(allowedCredentials(host('NY-NYC-HQ01-RTR1'), blank).list.map((c) => c.id)).toEqual(['cred-2'])
})

// What each part of the sample's addresses accepts: the two communities and the two v3 users.
const CREDENTIALS: Record<string, SnmpCredential> = {
  acme: SAMPLE_CREDENTIALS[0],
  nr: SAMPLE_CREDENTIALS[1],
  dc: dcPoller,
  stores: own,
}
const acceptedBy = (d: ReturnType<typeof host>) =>
  Object.keys(CREDENTIALS).filter((name) => acceptsCredential(d, CREDENTIALS[name]))
test.each([
  ['a head office router', () => firstIn('10.10.24.0/22', 'router'), ['nr']],
  ['a head office firewall', () => firstIn('10.10.24.0/22', 'firewall'), ['nr']],
  ['a head office switch', () => firstIn('10.10.24.0/22', 'switch'), ['nr']],
  ['a head office UPS', () => firstIn('10.10.24.0/22', 'ups'), ['acme']],
  ['a head office phone', () => firstIn('10.10.24.0/22', 'ip-phone'), ['acme']],
  ['a lab switch', () => firstIn('10.10.30.0/24', 'switch'), ['acme']],
  ['a data center 1 router', () => firstIn('10.10.0.0/20', 'router'), ['nr', 'dc']],
  ['a data center 2 firewall', () => firstIn('10.10.16.0/21', 'firewall'), ['nr', 'dc']],
  ['a store router', () => firstIn('10.64.0.0/16', 'router'), ['acme', 'stores']],
  ['a store phone', () => firstIn('10.64.0.0/16', 'ip-phone'), ['acme', 'stores']],
  ['a device anywhere else, as the lab', () => ({ ...host('NY-NYC-HQ01-RTR1'), ip: '192.0.2.5' }), ['acme']],
])('%s accepts %j', (_name, device, accepted) => expect(acceptedBy(device())).toEqual(accepted))
test('a setup with revision 2\'s two credentials finds every device in the sample', () => {
  const s = setupWith()
  expect(buildInventory().filter((d) => answeredTo(d, s) === null)).toEqual([])
})
test('a device answers to the first allowed credential it accepts, and the position counts every credential', () => {
  const blank: SnmpCredential = { id: 'cred-1', version: 'v2c', community: '' }
  const third: SnmpCredential = { ...COMMUNITY, id: 'cred-3' }
  const s = setupWith()
  const withBlank = { ...s, monitor: { ...s.monitor, credentials: [blank, SAMPLE_CREDENTIALS[1], third] } }
  const phone = firstIn('10.10.24.0/22', 'ip-phone')
  expect(answeredTo(phone, withBlank)).toEqual({ credentialId: 'cred-3', position: 3, cluster: null })
  expect(answeredToLabel(answeredTo(phone, withBlank)!, third)).toBe('SNMPv2c community 3')
  expect(answeredTo(host('NY-NYC-HQ01-RTR1'), withBlank)?.position).toBe(2)
})
test('a device none of the credentials is accepted by answers to none', () => {
  const s = setupWith()
  const onlyV3 = { ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[1]] } }
  expect(answeredTo(firstIn('10.10.24.0/22', 'ups'), onlyV3)).toBeNull()
})
test('a switched device answers the first allowed credential other than its usual one, and none when there is none', () => {
  const s = setupWith()
  const rtr = host('NY-NYC-HQ01-RTR1')
  const switched = (state: NetworkAgentState) =>
    ({ ...state, devices: { ...state.devices, credentialChanged: { [rtr.id]: 'switched' as const } } })
  const third: SnmpCredential = { ...COMMUNITY, id: 'cred-3', community: 'other' }
  const three = { ...s, monitor: { ...s.monitor, credentials: [third, ...SAMPLE_CREDENTIALS] } }
  expect(answeredTo(rtr, switched(three))).toEqual({ credentialId: 'cred-3', position: 1, cluster: null })
  const onlyV3 = { ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[1]] } }
  expect(answeredTo(rtr, onlyV3)?.credentialId).toBe('cred-2')
  expect(answeredTo(rtr, switched(onlyV3))).toBeNull()
})
test('a cluster on the setup\'s credentials gives the setup\'s list and no cluster name', () => {
  const north = testCluster('north', 'Stores north', '10.64.0.0/19')
  const store = firstIn('10.64.0.0/19', 'router')
  const s = setupWith([north])
  expect(allowedCredentials(store, s)).toEqual({ list: SAMPLE_CREDENTIALS, cluster: null })
  expect(answeredToLabel(answeredTo(store, s)!, SAMPLE_CREDENTIALS[0])).toBe('SNMPv2c community 1')
})
test('a cluster with its own list never falls back to the setup\'s, and skips its incomplete credentials', () => {
  const blank: SnmpCredential = { id: 'stores-cred-2', version: 'v2c', community: '' }
  const store = firstIn('10.64.0.0/19', 'router')
  const onlyBlank = setupWith([testCluster('stores', 'Stores', '10.64.0.0/19', { credentials: 'own', ownCredentials: [blank] })])
  expect(allowedCredentials(store, onlyBlank).list).toEqual([])
  expect(answeredTo(store, onlyBlank)).toBeNull()
  const mixed = setupWith([testCluster('stores', 'Stores', '10.64.0.0/19', { credentials: 'own', ownCredentials: [blank, own] })])
  expect(answeredTo(store, mixed)).toMatchObject({ credentialId: 'stores-cred-1', position: 2 })
})

// Once the first discovery is done, the credentials and clusters in force are the ones last saved, so
// an addition, a reorder or an edit in place in step 2 moves nothing before Save, while a removal acts at
// once (clustersInForce and credentialsInForce, clusters.ts).
const discovered = (...clusters: Cluster[]) =>
  skipDiscovery(startDiscovery(clusters.reduce((s, c) => withCluster(s, c), filledSample(startSetup(initialState())))))
test('a credential added after the first discovery waits for Save', () => {
  const s = discovered()
  const added: SnmpCredential = { id: 'cred-3', version: 'v2c', community: 'new-ro' }
  const edited = { ...s, monitor: { ...s.monitor, credentials: [added, ...s.monitor.credentials] } }
  const phone = firstIn('10.10.24.0/22', 'ip-phone')
  expect(allowedCredentials(phone, edited).list.map((c) => c.id)).toEqual(['cred-1', 'cred-2'])
  // The credential in force is the same one; its place in the label is the one step 2 shows now.
  expect(answeredTo(phone, edited)).toEqual({ credentialId: 'cred-1', position: 2, cluster: null })
})
test('a cluster\'s own list after the first discovery is the one last saved', () => {
  const s = discovered(stores())
  const store = firstIn('10.64.0.0/19', 'router')
  const added: SnmpCredential = { id: 'stores-cred-2', version: 'v2c', community: 'new-ro' }
  const edited = changeCluster(s, 'stores', { ownCredentials: [added, own], nextCredentialSeq: 3 })
  expect(allowedCredentials(store, edited).list).toEqual([own])
  expect(allowedCredentials(store, edited).cluster?.id).toBe('stores')
})

// The place a label names is the one step 2 shows, every credential counted. The snapshot behind the
// credentials in force keeps only the complete ones, so the place is looked up in step 2's own list by
// the credential's id (a cluster's own list for a cluster's own credential).
const discoveredBlankFirst = () => {
  const s = filledSample(startSetup(initialState()))
  const [community, user] = s.monitor.credentials
  const blank: SnmpCredential = { id: 'cred-3', version: 'v2c', community: '' }
  return skipDiscovery(startDiscovery({ ...s, monitor: { ...s.monitor, credentials: [blank, user, community] } }))
}
test('after the first discovery a blank credential is still counted in the label\'s place, as step 2 numbers it', () => {
  const s = discoveredBlankFirst()
  expect(credentialsInForce(s).map((c) => c.id)).toEqual(['cred-2', 'cred-1'])
  const phone = firstIn('10.10.24.0/22', 'ip-phone')
  expect(answeredTo(phone, s)).toEqual({ credentialId: 'cred-1', position: 3, cluster: null })
  expect(answeredToLabel(answeredTo(phone, s)!, COMMUNITY)).toBe('SNMPv2c community 3')
  expect(answeredTo(host('NY-NYC-HQ01-RTR1'), s)).toEqual({ credentialId: 'cred-2', position: 2, cluster: null })
})
test('the same holds for a cluster\'s own list after the first discovery', () => {
  const blank: SnmpCredential = { id: 'stores-cred-2', version: 'v2c', community: '' }
  const s = discovered(testCluster('stores', 'Stores', '10.64.0.0/19',
    { credentials: 'own', ownCredentials: [blank, own], nextCredentialSeq: 3 }))
  const answered = answeredTo(firstIn('10.64.0.0/19', 'router'), s)!
  expect(answered).toMatchObject({ credentialId: 'stores-cred-1', position: 2 })
  expect(answeredToLabel(answered, own)).toBe('Stores · SNMPv2c community 2')
})
test('a credential removed from step 2 after the first discovery stops answering, and the rest keep step 2\'s places', () => {
  const s = discoveredBlankFirst()
  const removed = { ...s, monitor: { ...s.monitor, credentials: s.monitor.credentials.filter((c) => c.id !== 'cred-1') } }
  expect(answeredTo(firstIn('10.10.24.0/22', 'ip-phone'), removed)).toBeNull()
  expect(answeredTo(host('NY-NYC-HQ01-RTR1'), removed)).toMatchObject({ credentialId: 'cred-2', position: 2 })
})

// What discovery keeps of a credential: the name of the sample's credential it is, never its secret, by
// a key that tells a cluster's own credentials from the setup's.
test('a credential is named by the sample\'s credential it is, and a stranger by none', () => {
  expect(SAMPLE_CREDENTIALS.map(credentialMatch)).toEqual(['acme-community', 'nr-poller'])
  expect(credentialMatch(own)).toBe('stores-community')
  expect(credentialMatch(dcPoller)).toBe('dc-poller')
  expect(credentialMatch({ ...COMMUNITY, community: 'rotated-ro-2027' })).toBe('none')
  expect(credentialMatch({ ...USER, user: 'someone-else' })).toBe('none')
})
test('a device accepts a match as it accepts the credential that has it, and never "none"', () => {
  const [router, phone, store, dc] = [host('NY-NYC-HQ01-RTR1'), firstIn('10.10.24.0/22', 'ip-phone'),
    firstIn('10.64.0.0/16'), host('TX-DAL-DC01-SW1')]
  const credentials = [...SAMPLE_CREDENTIALS, own, dcPoller, { ...USER, id: 'other', user: 'someone-else' }]
  for (const device of [router, phone, store, dc]) {
    for (const c of credentials) expect(acceptsMatch(device, credentialMatch(c))).toBe(acceptsCredential(device, c))
    expect(acceptsMatch(device, 'none')).toBe(false)
  }
})
test('the key of a credential names its cluster, and the setup\'s has none', () => {
  expect(matchKey(null, 'cred-1')).toBe('cred-1')
  expect(matchKey('stores', 'stores-cred-1')).toBe('stores:stores-cred-1')
})

// A secret holds, in the mock, the SNMPv3 user of the sample's secret (Decision 1): New Relic keeps its
// name only, so a device accepts a secret when it accepts that user, whatever the secret is called.
const SECRET: SnmpCredential = { id: 'cred-2', version: 'v3', secretName: SAMPLE_SECRET.name }
const withSecret = () => {
  const s = initialState()
  return { ...s, monitor: { ...s.monitor, credentials: [SAMPLE_CREDENTIALS[0], SECRET] } }
}

test('a secret is the sample\'s v3 user to a device, and its label names the secret', () => {
  const s = withSecret()
  const router = host('NY-NYC-HQ01-RTR1')
  expect(answeredTo(router, s)).toEqual({ credentialId: 'cred-2', position: 2, cluster: null })
  expect(answeredToLabel(answeredTo(router, s)!, SECRET)).toBe('SNMPv3 secret snmp/acme-retail-v3')
  // The name is shown trimmed, and a cluster's own secret follows the cluster's name.
  const padded: SnmpCredential = { ...SECRET, secretName: '  snmp/acme-retail-v3 ' }
  expect(answeredToLabel({ credentialId: 'cred-2', position: 2, cluster: null }, padded)).toBe('SNMPv3 secret snmp/acme-retail-v3')
  const cluster = stores()
  expect(answeredToLabel({ credentialId: 'cred-2', position: 1, cluster }, SECRET)).toBe('Stores · SNMPv3 secret snmp/acme-retail-v3')
})

test('whatever its name, a secret matches as the user the sample\'s secret holds, which is nr-poller', () => {
  // The file's own constant for the user and the sample's secret must name the same one.
  expect(credentialMatch(SECRET)).toBe(SAMPLE_SECRET.user)
  expect(credentialMatch(SECRET)).toBe(credentialMatch(SAMPLE_CREDENTIALS[1]))
  expect(credentialMatch({ ...SECRET, secretName: 'another/secret' })).toBe('nr-poller')
  const [router, phone, store, dc] = [host('NY-NYC-HQ01-RTR1'), firstIn('10.10.24.0/22', 'ip-phone'),
    firstIn('10.64.0.0/16'), host('TX-DAL-DC01-SW1')]
  for (const device of [router, phone, store, dc]) {
    expect(acceptsCredential(device, SECRET)).toBe(acceptsCredential(device, SAMPLE_CREDENTIALS[1]))
  }
  expect(acceptsCredential(router, SECRET)).toBe(true)
  expect(acceptsCredential(phone, SECRET)).toBe(false)
})

test('a secret still being named is left out of the list, and keeps its place in the numbering', () => {
  const s = withSecret()
  const blank = { ...s, monitor: { ...s.monitor, credentials: [{ ...SECRET, secretName: '  ' }, SAMPLE_CREDENTIALS[0]] } }
  const [router, phone] = [host('NY-NYC-HQ01-RTR1'), firstIn('10.10.24.0/22', 'ip-phone')]
  expect(allowedCredentials(router, blank).list).toEqual([SAMPLE_CREDENTIALS[0]])
  expect(answeredTo(router, blank)).toBeNull()
  expect(answeredTo(phone, blank)).toEqual({ credentialId: 'cred-1', position: 2, cluster: null })
})

// A credential skipped in answeredToWithout is left out of what the device is tried with, which is how
// a machine that can't read a secret is told from one that can (answeredToNow, secretAccess.ts). The
// credentials are still numbered as step 2 shows them, the skipped one too.
const keptInManager = (c: SnmpCredential) => c.version === 'v3' && 'secretName' in c

test('answeredToWithout answers the next credential the device accepts, and answeredTo skips none', () => {
  const s = withSecret()
  const [router, phone] = [host('NY-NYC-HQ01-RTR1'), firstIn('10.10.24.0/22', 'ip-phone')]
  expect(answeredToWithout(router, s, () => false)).toEqual(answeredTo(router, s))
  expect(answeredToWithout(router, s, keptInManager)).toBeNull()
  // A device that never answered to the skipped credential is not moved.
  expect(answeredToWithout(phone, s, keptInManager)).toEqual(answeredTo(phone, s))

  // A data center device accepts nr-poller and dc-poller: with the secret skipped it answers to the
  // user kept in New Relic, which is the third of the list as step 2 numbers it.
  const credentials = [...s.monitor.credentials, { ...dcPoller, id: 'cred-3' }]
  const three = { ...s, monitor: { ...s.monitor, credentials } }
  const dc = host('TX-DAL-DC01-SW1')
  expect(answeredTo(dc, three)?.credentialId).toBe('cred-2')
  expect(answeredToWithout(dc, three, keptInManager)).toEqual({ credentialId: 'cred-3', position: 3, cluster: null })
})

test('answeredToWithout still reads a switched device, among the credentials it keeps', () => {
  const s = withSecret()
  const rtr = host('NY-NYC-HQ01-RTR1')
  const switched = { ...s, devices: { ...s.devices, credentialChanged: { [rtr.id]: 'switched' as const } } }
  // Nothing is skipped: the router moves to the first credential other than the secret it answered to.
  expect(answeredToWithout(rtr, switched, () => false)).toEqual({ credentialId: 'cred-1', position: 1, cluster: null })
  // The secret is skipped, so the router has no usual credential to leave, and answers nothing.
  expect(answeredToWithout(rtr, switched, keptInManager)).toBeNull()
  const none = { ...s, devices: { ...s.devices, credentialChanged: { [rtr.id]: 'none' as const } } }
  expect(answeredToWithout(rtr, none, keptInManager)).toBeNull()
})
