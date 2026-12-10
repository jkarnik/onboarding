import type { Cluster, NetworkAgentState } from '../types'
import { credentialsInForce, deviceCluster } from './clusters'
import { credentialLabel, credentialProblem, type SnmpCredential } from './credentials'
import type { Device } from './inventory'
import { inTargets, ipToNumber, parseTargets } from './targets'

// Which of the setup's credentials each device answers to: the one discovery finds it with, shown
// beside the device and counted when a credential changes. Every function here is pure. The only code
// this file runs from another is clusters.ts, credentials.ts and targets.ts, none of which imports it
// (the type it takes from inventory.ts is erased at build time).

// What the devices of the sample accept, by address, as the index's sample rule says. The data centers
// (DC01 and DC02) accept the SNMPv3 users nr-poller and dc-poller. The head office's routers,
// firewalls and switches accept nr-poller, and everything else at the head office, the lab and every
// store accept the community acme-ro-7Rq2; stores also accept stores-ro-4Lp9. A device at any other
// address is taken as the lab's. A v2c credential matches by its community string, a v3 one by its
// user name, so a credential the sample has not met accepts nothing anywhere.
const DATA_CENTERS = parseTargets('10.10.0.0/20\n10.10.16.0/21').entries
const HEAD_OFFICE = parseTargets('10.10.24.0/22').entries
const STORES = parseTargets('10.64.0.0/16').entries
const HEAD_OFFICE_GEAR: ReadonlySet<Device['category']> = new Set(['router', 'firewall', 'switch'])

const ACME_COMMUNITY = 'acme-ro-7Rq2'
const STORES_COMMUNITY = 'stores-ro-4Lp9'
const NR_USER = 'nr-poller'
const DC_USER = 'dc-poller'

// The community strings and v3 user names a device accepts.
function acceptedBy(device: Device): { communities: readonly string[]; users: readonly string[] } {
  const address = ipToNumber(device.ip)
  if (address !== null) {
    if (inTargets(DATA_CENTERS, address)) return { communities: [], users: [NR_USER, DC_USER] }
    if (inTargets(HEAD_OFFICE, address) && HEAD_OFFICE_GEAR.has(device.category)) {
      return { communities: [], users: [NR_USER] }
    }
    if (inTargets(STORES, address)) return { communities: [ACME_COMMUNITY, STORES_COMMUNITY], users: [] }
  }
  return { communities: [ACME_COMMUNITY], users: [] }
}

// Whether the device accepts the credential: the sample's rule above, by the device's address.
export function acceptsCredential(device: Device, c: SnmpCredential): boolean {
  const accepted = acceptedBy(device)
  return c.version === 'v2c' ? accepted.communities.includes(c.community) : accepted.users.includes(c.user)
}

// The list a device is tried with, and the cluster whose own list that is, null when it is the setup's.
// The cluster is read as deviceCluster has it and the setup's list as credentialsInForce has it, so both
// are as last saved once the first discovery is done: a credential or a cluster added in step 2, or one
// moved, moves no device before Save, while one removed leaves the lists at once and Discard doesn't
// bring it back. (A credential's value edited in place is read as edited: the snapshot keeps no secrets.)
// `shown` is the same list as step 2 shows it now, every credential in it, the incomplete ones too: the
// snapshot behind the lists in force keeps only the complete ones, and a label names the place step 2
// numbers. Every credential in `all` is in `shown`, since a credential step 2 no longer lists is out of
// the lists in force.
function listFor(device: Device, s: NetworkAgentState): {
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

// The first allowed credential the device accepts, or null when it accepts none. After the Demo has
// changed the device's credential, a device that is 'switched' answers the first allowed credential
// other than the one it answered before (none, when it had none to leave or there is no other), and
// one that is 'none' answers nothing.
export function answeredTo(device: Device, s: NetworkAgentState): AnsweredTo | null {
  const { all, shown, cluster } = listFor(device, s)
  const allowed = all.filter((c) => credentialProblem(c) === null)
  const usual = allowed.find((c) => acceptsCredential(device, c))
  const change: 'switched' | 'none' | undefined = s.devices.credentialChanged[device.id]
  if (change === 'none' || usual === undefined) return null
  const answered = change === 'switched' ? allowed.find((c) => c !== usual) : usual
  if (answered === undefined) return null
  const position = shown.findIndex((c) => c.id === answered.id) + 1
  return { credentialId: answered.id, position, cluster }
}

// What a device's credential is called on screen: "SNMPv3 user nr-poller", or "SNMPv2c community 2"
// for a community, by its place in the list, so a community string is never shown. A cluster's own
// list adds the cluster's name before it: "Stores · SNMPv2c community 1". `c` is the credential
// `a.credentialId` names.
export function answeredToLabel(a: AnsweredTo, c: SnmpCredential): string {
  const what = `${credentialLabel(c)} ${c.version === 'v3' ? c.user : a.position}`
  return a.cluster === null ? what : `${a.cluster.name} · ${what}`
}
