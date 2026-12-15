import type { Cluster, DiscoverySnapshot, NetworkAgentState } from '../types'
import { clustersInForce, credentialsInForce, deviceCluster, savedSnapshot } from './clusters'
import { credentialLabel, credentialProblem, inSecretManager, type SnmpCredential } from './credentials'
import type { Device } from './inventory'
import { inTargets, ipToNumber, parseTargets } from './targets'
import type { TargetEntry } from './targets'

// Which of the setup's credentials each device answers to: the one discovery finds it with, shown
// beside the device and counted when a credential changes. Every function here is pure. The only code
// this file runs from another is clusters.ts, credentials.ts and targets.ts, none of which imports it
// (the type it takes from inventory.ts is erased at build time).

// What the devices of the sample accept, by address, as the index's sample rule says. The data centers
// (DC01 and DC02) accept the SNMPv3 users nr-poller and dc-poller. The head office's routers,
// firewalls and switches accept nr-poller, and everything else at the head office, the lab and every
// store accept the community acme-ro-7Rq2; stores also accept stores-ro-4Lp9. A device at any other
// address is taken as the lab's. A v2c credential matches by its community string, a v3 one by its
// user name, so a credential the sample has not met accepts nothing anywhere. A credential kept in a
// secret manager has no user name here, since New Relic keeps only the secret's name: whatever its name,
// the mock's secret holds the user nr-poller (SAMPLE_SECRET in sampleData.ts), so it matches that one.
const DATA_CENTERS = parseTargets('10.10.0.0/20\n10.10.16.0/21').entries
const HEAD_OFFICE = parseTargets('10.10.24.0/22').entries
const STORES = parseTargets('10.64.0.0/16').entries
const HEAD_OFFICE_GEAR: ReadonlySet<Device['category']> = new Set(['router', 'firewall', 'switch'])

const ACME_COMMUNITY = 'acme-ro-7Rq2'
const STORES_COMMUNITY = 'stores-ro-4Lp9'
const NR_USER = 'nr-poller'
const DC_USER = 'dc-poller'

// Which of the sample's credentials a credential is, by the one thing it matches on, or NO_MATCH for one
// the sample has not met. This is what discovery keeps of a credential in the snapshot (matchKey), a
// name for the sample's credential and never the community string itself, so that a credential edited
// in place after the first discovery moves no device before Save (answeredTo, and the scope in
// discovery.ts, read it).
const ACME_MATCH = 'acme-community'
const STORES_MATCH = 'stores-community'
export const NO_MATCH = 'none'

export function credentialMatch(c: SnmpCredential): string {
  if (c.version === 'v2c') {
    if (c.community === ACME_COMMUNITY) return ACME_MATCH
    return c.community === STORES_COMMUNITY ? STORES_MATCH : NO_MATCH
  }
  if (inSecretManager(c)) return NR_USER
  return c.user === NR_USER || c.user === DC_USER ? c.user : NO_MATCH
}

// The credentials of the sample a device accepts, by their match.
function acceptedBy(device: Device): readonly string[] {
  const address = ipToNumber(device.ip)
  if (address !== null) {
    if (inTargets(DATA_CENTERS, address)) return [NR_USER, DC_USER]
    if (inTargets(HEAD_OFFICE, address) && HEAD_OFFICE_GEAR.has(device.category)) return [NR_USER]
    if (inTargets(STORES, address)) return [ACME_MATCH, STORES_MATCH]
  }
  return [ACME_MATCH]
}

// Whether the device accepts a credential of this match: the sample's rule above, by the device's address.
export function acceptsMatch(device: Device, match: string): boolean {
  return acceptedBy(device).includes(match)
}

// Whether the device accepts the credential, as the credential is now.
export function acceptsCredential(device: Device, c: SnmpCredential): boolean {
  return acceptsMatch(device, credentialMatch(c))
}

// Where the snapshot keeps the match of a credential: the credential's id, for the setup's list, and
// the cluster's id before it for a cluster's own list (the ids of a cluster's own credentials are
// numbered within it).
export function matchKey(clusterId: string | null, credentialId: string): string {
  return clusterId === null ? credentialId : `${clusterId}:${credentialId}`
}

// Which of the sample's credentials the credential is as the last discovery had it: the match the
// snapshot kept once the first discovery is done, so a credential edited in place since moves nothing
// before Save, and the credential as it is now before that, or for a snapshot that kept none.
export function matchInForce(c: SnmpCredential, cluster: Cluster | null, s: NetworkAgentState): string {
  return savedSnapshot(s)?.credentialMatches?.[matchKey(cluster?.id ?? null, c.id)] ?? credentialMatch(c)
}

// Whether the device accepts the credential as the last discovery had it (matchInForce).
function acceptsInForce(
  device: Device, c: SnmpCredential, cluster: Cluster | null, s: NetworkAgentState,
): boolean {
  return acceptsMatch(device, matchInForce(c, cluster, s))
}

// The list a device is tried with, and the cluster whose own list that is, null when it is the setup's.
// The cluster is read as deviceCluster has it and the setup's list as credentialsInForce has it, so both
// are as last saved once the first discovery is done: a credential or a cluster added in step 2, or one
// moved, moves no device before Save, while one removed leaves the lists at once and Discard doesn't
// bring it back. (A credential's value edited in place is read as edited: the snapshot keeps no secrets.)
// `shown` is the same list as step 2 shows it now, every credential in it, the incomplete ones too: the
// snapshot behind the lists in force keeps only the complete ones, and a label names the place step 2
// numbers. Every credential in `all` is in `shown`, since a credential step 2 no longer lists is out of
// the lists in force. Step 4's table asks for it too, to find the credential an AnsweredTo names in `all`,
// so the rule of which list a device is tried with stays in this one place.
export function listFor(device: Device, s: NetworkAgentState): {
  all: readonly SnmpCredential[]; shown: readonly SnmpCredential[]; cluster: Cluster | null
} {
  const cluster = deviceCluster(device, s)
  if (cluster !== null && cluster.credentials === 'own') {
    const shown = s.monitor.clusters.find((c) => c.id === cluster.id)?.ownCredentials ?? []
    return { all: cluster.ownCredentials, shown, cluster }
  }
  return { all: credentialsInForce(s), shown: s.monitor.credentials, cluster: null }
}

// The credentials the device is tried with, in order, the incomplete ones left out: its cluster's own
// list when the cluster has one (and the cluster, as its label names it), else the setup's (and null).
// A cluster with its own list never falls back to the setup's.
export function allowedCredentials(
  device: Device, s: NetworkAgentState,
): { list: SnmpCredential[]; cluster: Cluster | null } {
  const { all, cluster } = listFor(device, s)
  return { list: all.filter((c) => credentialProblem(c) === null), cluster }
}

// The credential a device answers to: `position` is its place in the list as step 2 shows it now, with
// every credential counted, the incomplete ones too, from 1, found by the credential's id. A credential
// that answers is always in that list: one removed from step 2 is out of the lists in force at once, and
// so answers nothing. `cluster` is the cluster whose own list it is from, null for the setup's.
export interface AnsweredTo {
  credentialId: string
  position: number
  cluster: Cluster | null
}

// The first allowed credential the device accepts, or null when it accepts none. Which credential a
// device accepts is what the last discovery found once it is done (acceptsInForce), as which credentials
// are allowed is. After the Demo has changed the device's credential, a device that is 'switched'
// answers the first allowed credential other than the one it answered before (none, when it had none
// to leave or there is no other), and one that is 'none' answers nothing.
export function answeredTo(device: Device, s: NetworkAgentState): AnsweredTo | null {
  return answeredToWithout(device, s, () => false)
}

// answeredTo with the credentials `skip` names left out of what the device is tried with, as when the
// machine that polls it can't read the secret a credential is kept in (answeredToNow, secretAccess.ts).
// A credential skipped is still counted in `position`, which is its place as step 2 shows the list, and
// a device whose only accepted credential is skipped has no usual one to leave, so it answers nothing.
export function answeredToWithout(
  device: Device, s: NetworkAgentState, skip: (c: SnmpCredential) => boolean,
): AnsweredTo | null {
  const { all, shown, cluster } = listFor(device, s)
  const allowed = all.filter((c) => credentialProblem(c) === null && !skip(c))
  const usual = allowed.find((c) => acceptsInForce(device, c, cluster, s))
  const change: 'switched' | 'none' | undefined = s.devices.credentialChanged[device.id]
  if (change === 'none' || usual === undefined) return null
  const answered = change === 'switched' ? allowed.find((c) => c !== usual) : usual
  if (answered === undefined) return null
  const position = shown.findIndex((c) => c.id === answered.id) + 1
  return { credentialId: answered.id, position, cluster }
}

// What a device's credential is called on screen: "SNMPv3 user nr-poller", "SNMPv3 secret snmp/acme-retail-v3"
// for one kept in a secret manager (New Relic knows the secret, not the user), or "SNMPv2c community 2" for
// a community, by its place in the list, so a community string is never shown. A cluster's own list adds
// the cluster's name before it: "Stores · SNMPv2c community 1". `c` is the credential `a.credentialId` names.
export function answeredToLabel(a: AnsweredTo, c: SnmpCredential): string {
  const what = inSecretManager(c)
    ? `SNMPv3 secret ${c.secretName.trim()}`
    : `${credentialLabel(c)} ${c.version === 'v3' ? c.user : a.position}`
  return a.cluster === null ? what : `${a.cluster.name} · ${what}`
}

// What a device answers to, as two answers are told apart and worded: `identity` is the list the
// credential is in and the sample's credential it matches (`${owner}|${match}`), and not its id, so a
// credential moved in the list is the same answer, and so is the same credential put back under a new
// id after it was removed, while one edited in place to another match is not; `owner` is the cluster
// whose own list it is from, null for the setup's; `kind` is "SNMPv2c community 2", "SNMPv3 user
// nr-poller" or, for a credential kept in a secret manager, "SNMPv3 secret snmp/acme-retail-v3", the
// place counted in that list so a community string is never shown, and `label` has the cluster's name
// before it when the list is a cluster's ("Stores · SNMPv2c community 1").
export interface Answer {
  identity: string
  owner: string | null
  version: SnmpCredential['version']
  kind: string
  label: string
}

function answerOf(
  match: string, version: SnmpCredential['version'], kind: string,
  owner: { id: string; name: string } | null,
): Answer {
  return {
    identity: `${owner?.id ?? ''}|${match}`, owner: owner?.id ?? null, version, kind,
    label: owner === null ? kind : `${owner.name} · ${kind}`,
  }
}

// The credential the device answers to now, as an Answer, or null when it answers none: the answer
// answeredTo gives, so the Demo's changes are in it, with the match in force (matchInForce).
export function answerNow(device: Device, s: NetworkAgentState): Answer | null {
  const answered = answeredTo(device, s)
  const credential = answered === null ? undefined
    : listFor(device, s).all.find((c) => c.id === answered.credentialId)
  if (answered === null || credential === undefined) return null
  const { cluster } = answered
  // A credential kept in a secret manager is named by its secret (answeredToLabel), not by a user.
  return answerOf(
    matchInForce(credential, cluster, s), credential.version,
    answeredToLabel({ ...answered, cluster: null }, credential), cluster,
  )
}

// The clusters of the baseline of go live with their ranges read, once for each baseline.
type BaselineCluster = Readonly<{ id: string; own: readonly string[] | null; entries: TargetEntry[] }>
const baselineClusters = new WeakMap<DiscoverySnapshot, readonly BaselineCluster[]>()

function clustersOfBaseline(baseline: DiscoverySnapshot): readonly BaselineCluster[] {
  let kept = baselineClusters.get(baseline)
  if (kept === undefined) {
    kept = (baseline.clusters ?? []).map(({ id, credentialIds, targetsText }) => (
      { id, own: credentialIds, entries: parseTargets(targetsText).entries }))
    baselineClusters.set(baseline, kept)
  }
  return kept
}

// The name of a cluster by its id, in step 2 or, once it is removed, in the machines that were set up for
// it, and its id when no name is left.
function clusterName(id: string, s: NetworkAgentState): string {
  return s.monitor.clusters.find((c) => c.id === id)?.name ?? s.fleet.removedClusters[id]?.name ?? id
}

// The credential step 2 still lists for a key of the baseline's matches: the setup's, or the own list of
// the cluster that owns it. Undefined once it, or its cluster, is gone.
function listedCredential(s: NetworkAgentState, owner: string | null, id: string): SnmpCredential | undefined {
  if (owner === null) return credentialsInForce(s).find((c) => c.id === id)
  return clustersInForce(s).find((c) => c.id === owner)?.ownCredentials.find((c) => c.id === id)
}

// What the device answered to when monitoring started: the first credential of the list the baseline
// (`golive.baseline`) tried it with, its cluster's own list or the setup's, that it accepts by the
// matches the baseline kept, as discovery found its devices (answersToCredential in discovery.ts).
// The credential may be gone from step 2 since, so it is named from its match, a community by its
// place in the baseline's list and a user by its name, unless step 2 still lists it kept in a secret
// manager, which names it by its secret as answeredToLabel does. Null when the device accepted none,
// and for a baseline that kept no matches or none at all (a save made before they were kept).
export function answerAtBaseline(device: Device, s: NetworkAgentState): Answer | null {
  const { baseline } = s.golive
  const matches = baseline?.credentialMatches
  const address = ipToNumber(device.ip)
  if (baseline === null || matches === undefined || address === null) return null
  const own = clustersOfBaseline(baseline).find(({ entries }) => inTargets(entries, address))
  const [list, cluster] = own?.own ? [own.own, own] : [baseline.credentialIds, null]
  const i = list.findIndex((id) => acceptsMatch(device, matches[matchKey(cluster?.id ?? null, id)] ?? ''))
  if (i < 0) return null
  const match = matches[matchKey(cluster?.id ?? null, list[i])]
  const owner = cluster === null ? null : { id: cluster.id, name: clusterName(cluster.id, s) }
  const listed = listedCredential(s, cluster?.id ?? null, list[i])
  const v3 = listed !== undefined && inSecretManager(listed)
    ? `SNMPv3 secret ${listed.secretName.trim()}` : `${credentialLabel({ version: 'v3' })} ${match}`
  return match === NR_USER || match === DC_USER
    ? answerOf(match, 'v3', v3, owner)
    : answerOf(match, 'v2c', `${credentialLabel({ version: 'v2c' })} ${i + 1}`, owner)
}
