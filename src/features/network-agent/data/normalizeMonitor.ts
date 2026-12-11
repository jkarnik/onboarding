import { AUTH_PROTOCOLS, PRIV_PROTOCOLS, type SnmpCredential } from '../logic/credentials'
import { isSecretManagerKind } from '../logic/secretManagers'
import { hasText, nameKey } from '../logic/setupNames'
import type { Cluster, MonitorState, SecretManagerSettings } from '../types'
import { booleanOr, isOneOf, isRecord, nextSeqOr, stringOr } from './normalizeHelpers'

// The monitor part of the saved state: what the customer told us on step 2. The rules every
// normalizer follows are in normalize.ts.

// The credential a saved value stands for, built again from its known fields, or null when it is
// not whole. credentialProblem and credentialLabel trust the shape they are given, so a value with
// a field missing or of the wrong kind, or with a version or protocol that is not on the lists,
// would crash or mislead the screen. Fields that are not part of a credential are not kept: a v3
// credential with a secret name is one kept in a secret manager, and loads as the secret alone.
function normalizeCredential(v: unknown): SnmpCredential | null {
  if (!isRecord(v)) return null
  const { id, version, community, secretName, user, authPassphrase, privPassphrase } = v
  if (typeof id !== 'string') return null
  if (version === 'v2c') return typeof community === 'string' ? { id, version, community } : null
  if (version !== 'v3') return null
  if (secretName !== undefined) return typeof secretName === 'string' ? { id, version, secretName } : null
  const { authProtocol, privProtocol } = v
  if (
    typeof user !== 'string' ||
    typeof authPassphrase !== 'string' ||
    typeof privPassphrase !== 'string' ||
    !isOneOf(AUTH_PROTOCOLS, authProtocol) ||
    !isOneOf(PRIV_PROTOCOLS, privProtocol)
  ) {
    return null
  }
  return { id, version, user, authProtocol, authPassphrase, privProtocol, privPassphrase }
}

// The credentials that are whole, in their saved order. One whose id an earlier one already has is
// left out too: the id is what tells the rows apart when the list is edited or reordered.
function normalizeCredentials(saved: unknown, initial: SnmpCredential[]): SnmpCredential[] {
  if (!Array.isArray(saved)) return initial
  const seen = new Set<string>()
  const credentials: SnmpCredential[] = []
  for (const item of saved) {
    const credential = normalizeCredential(item)
    if (credential !== null && !seen.has(credential.id)) {
      seen.add(credential.id)
      credentials.push(credential)
    }
  }
  return credentials
}

// A whole number from 1 up, and past the number in every "cred-3" style id in the list. Without
// the second part, the next credential added could be given an id that is already in use.
function normalizeSeq(saved: unknown, initial: number, credentials: SnmpCredential[]): number {
  return nextSeqOr(saved, initial, credentials.map(({ id }) => id), 'cred')
}

// A cluster number: a whole number from 1 up that can be counted on and added to. A snapshot's
// cluster (normalizeDiscovery) is read by the same rule.
export function isClusterSeq(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && Number.isSafeInteger(v + 1)
}

// A cluster built again from its known fields, or null when it has no id or no name. Its number is
// 0 when the save has none that can stand, and numberClusters gives it one: 0 is never a number a
// cluster has. The lists, flow and syslog are what a cluster saved before it kept them has none of,
// so they load empty and off. A cluster keeps its flow and syslog as saved even when the setup does
// not collect that kind, since what reads the clusters leaves it out: turning the setup's answer
// back on brings the cluster's back, as a volume typed under a No is kept. Its own credentials are
// read as the setup's are, and its credential counter is past the number in each id, which is the
// cluster's id and "-cred-".
function normalizeCluster(v: unknown): Cluster | null {
  if (!isRecord(v) || typeof v.id !== 'string' || v.id === '' || !hasText(v.name)) return null
  const ownCredentials = normalizeCredentials(v.ownCredentials, [])
  return {
    id: v.id,
    name: v.name,
    seq: isClusterSeq(v.seq) ? v.seq : 0,
    targetsText: stringOr(v.targetsText, ''),
    neverScanText: stringOr(v.neverScanText, ''),
    excludeText: stringOr(v.excludeText, ''),
    credentials: v.credentials === 'own' ? 'own' : 'setup',
    ownCredentials,
    nextCredentialSeq: nextSeqOr(v.nextCredentialSeq, 1, ownCredentials.map(({ id }) => id), `${v.id}-cred`),
    flow: booleanOr(v.flow, false),
    flowRate: stringOr(v.flowRate, ''),
    syslog: booleanOr(v.syslog, false),
    syslogRate: stringOr(v.syslogRate, ''),
  }
}

// The clusters that are whole, in their saved order. One whose id or name an earlier one has is left
// out: the id tells them apart and the name is what the customer picks them by, and names are
// compared as the setup's are, without the spaces round them or the case of the letters.
function wholeClusters(saved: readonly unknown[]): Cluster[] {
  const ids = new Set<string>()
  const names = new Set<string>()
  const clusters: Cluster[] = []
  for (const item of saved) {
    const cluster = normalizeCluster(item)
    if (cluster === null || ids.has(cluster.id) || names.has(nameKey(cluster.name))) continue
    ids.add(cluster.id)
    names.add(nameKey(cluster.name))
    clusters.push(cluster)
  }
  return clusters
}

// The clusters with their numbers, and the counter that goes with them. A cluster's number is kept
// when it is valid: a whole number from 1 up that no earlier cluster has. Each one without a valid
// number, in list order, takes the counter's next. The counter starts at the larger of the saved one
// and one past every valid number, so no number given here is one a cluster already holds, and it
// ends past them all and never below the saved one. A number is never reused, and so the counter
// never goes back: a removed cluster's machines may still hold its addresses, which its number
// builds, and a cluster added next must not get them.
function numberClusters(
  clusters: readonly Cluster[], savedNext: number,
): Pick<MonitorState, 'clusters' | 'nextClusterSeq'> {
  const held = new Set<number>()
  const valid = clusters.map(({ seq }) => {
    const ok = seq !== 0 && !held.has(seq)
    if (ok) held.add(seq)
    return ok
  })
  let next = savedNext
  for (const seq of held) next = Math.max(next, seq + 1)
  return {
    clusters: clusters.map((cluster, i) => (valid[i] ? cluster : { ...cluster, seq: next++ })),
    nextClusterSeq: next,
  }
}

// The setup's clusters and their counter. A save without a list of clusters is one from before there
// were any, so it takes `initial`'s, and the counter is the saved one when it can stand and else
// `initial`'s.
function normalizeClusters(
  saved: unknown, savedNext: unknown, initial: Pick<MonitorState, 'clusters' | 'nextClusterSeq'>,
): Pick<MonitorState, 'clusters' | 'nextClusterSeq'> {
  const list = Array.isArray(saved) ? saved : initial.clusters
  return numberClusters(wholeClusters(list), isClusterSeq(savedNext) ? savedNext : initial.nextClusterSeq)
}

// The setup's secret manager. Each of its three fields is repaired on its own: a kind that is not one
// of the managers (isSecretManagerKind) takes `initial`'s, and a vault name or project ID that is not
// text comes back empty. Both are kept as typed, whichever kind is picked, as the volumes are. A save
// from before the secret manager, or one that is not a record, takes `initial`'s.
function normalizeSecretManager(saved: unknown, initial: SecretManagerSettings): SecretManagerSettings {
  if (!isRecord(saved)) return initial
  return {
    kind: isSecretManagerKind(saved.kind) ? saved.kind : initial.kind,
    vaultName: stringOr(saved.vaultName, ''),
    projectId: stringOr(saved.projectId, ''),
  }
}

export function normalizeMonitor(saved: unknown, initial: MonitorState): MonitorState {
  if (!isRecord(saved)) return initial
  const credentials = normalizeCredentials(saved.credentials, initial.credentials)
  const { clusters, nextClusterSeq } = normalizeClusters(saved.clusters, saved.nextClusterSeq, initial)
  return {
    targetsText: stringOr(saved.targetsText, initial.targetsText),
    neverScanText: stringOr(saved.neverScanText, initial.neverScanText),
    credentials,
    nextCredentialSeq: normalizeSeq(saved.nextCredentialSeq, initial.nextCredentialSeq, credentials),
    flow: booleanOr(saved.flow, initial.flow),
    syslog: booleanOr(saved.syslog, initial.syslog),
    // The expected volumes are text as typed. They are kept as they are, even when they are not a
    // number: step 2 says what is wrong with one, which is better than the load dropping it.
    flowRate: stringOr(saved.flowRate, initial.flowRate),
    syslogRate: stringOr(saved.syslogRate, initial.syslogRate),
    clusters,
    nextClusterSeq,
    traps: booleanOr(saved.traps, initial.traps),
    secretManager: normalizeSecretManager(saved.secretManager, initial.secretManager),
  }
}
