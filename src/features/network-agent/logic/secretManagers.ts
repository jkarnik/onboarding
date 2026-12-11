import type { Cluster, NetworkAgentState, SecretManagerKind, SecretManagerSettings } from '../types'
import { clustersInForce, credentialsInForce } from './clusters'
import { inSecretManager, type SecretCredential, type SnmpCredential } from './credentials'

// The secret managers a customer can keep an SNMPv3 credential in, instead of typing it into New
// Relic. Community strings are always kept in New Relic. A setup uses one secret manager, for every
// credential kept in one. This file imports clusters.ts and credentials.ts and nothing of monitor.ts,
// which imports this file (startDiscoveryProblem), so the setters below patch the state themselves.

// The managers to choose from, in the order a picker lists them, which is the order the keys are
// written in. The list is built from a record keyed by its type, so a manager added to the type and
// left out of the record fails to compile. A list typed out by hand would still compile, and the
// picker and the check on a saved manager would quietly miss the new one.
const SECRET_MANAGER_MEMBERS: Record<SecretManagerKind, true> = { aws: true, azure: true, gcp: true }

export const SECRET_MANAGERS: readonly SecretManagerKind[] =
  Object.keys(SECRET_MANAGER_MEMBERS) as SecretManagerKind[]

// What each provider calls its secret manager, as the customer reads it on step 2.
export const SECRET_MANAGER_LABELS: Record<SecretManagerKind, string> = {
  aws: 'AWS Secrets Manager',
  azure: 'Azure Key Vault',
  gcp: 'GCP Secret Manager',
}

// Whether a saved value is one of the managers. It takes `unknown`, because a saved value can be
// anything.
export function isSecretManagerKind(v: unknown): v is SecretManagerKind {
  return SECRET_MANAGERS.some((kind) => kind === v)
}

// The credentials of a setup's list and of the clusters' own lists that are kept in a secret manager:
// the setup's first, then each cluster's own where it uses its own list, in cluster order. A cluster on
// the setup's list holds none of its own that count.
function secretsIn(
  credentials: readonly SnmpCredential[], clusters: readonly Cluster[],
): SecretCredential[] {
  const own = clusters.flatMap((c) => (c.credentials === 'own' ? c.ownCredentials : []))
  return [...credentials, ...own].filter(inSecretManager)
}

// The credentials kept in a secret manager that are in force, which is what every command and the
// screens outside step 2 read, as everything outside step 2 does (credentialsInForce, clustersInForce):
// step 2's own until the first discovery is done, and then as last saved. A credential added since, or a
// cluster, isn't in force until step 2 is saved. A credential moved into the manager or back, and a
// manager changed, act at once and Discard doesn't undo them, as an in-place edit of a credential already
// does: the snapshot keeps a credential's id and fingerprint, not where it is kept, and not the manager.
export function secretCredentials(s: NetworkAgentState): SecretCredential[] {
  return secretsIn(credentialsInForce(s), clustersInForce(s))
}

// How many credentials kept in a secret manager are in the lists other than the one being edited, as step
// 2's own answers hold them (the draft, as secretManagerProblem reads it). `editing` is the list on the
// screen: null for the setup's, or the id of the cluster whose own list it is, '' for a new cluster, which
// no saved cluster has. A cluster's saved list isn't counted against its own edit, and a cluster on the
// setup's list holds none of its own that count. The screen adds the list's own secrets, as typed, to this.
export function secretsInOtherLists(s: NetworkAgentState, editing: string | null): number {
  const others = s.monitor.clusters.filter((c) => c.id !== editing)
  return secretsIn(editing === null ? [] : s.monitor.credentials, others).length
}

// The access settings every machine's install command carries, which are the setup's manager's while any
// credential in force is kept in one, in simple and advanced alike, and none otherwise.
export function commandSecrets(s: NetworkAgentState): SecretManagerSettings | null {
  return secretCredentials(s).length > 0 ? s.monitor.secretManager : null
}

// The state with `change` laid over the setup's secret manager, or the very state it was handed when
// the manager already holds every value in `change`, so the store can skip the save.
function patchManager(
  s: NetworkAgentState, change: Partial<SecretManagerSettings>,
): NetworkAgentState {
  const current = s.monitor.secretManager
  const keys = Object.keys(change) as Array<keyof SecretManagerSettings>
  if (keys.every((key) => current[key] === change[key])) return s
  return { ...s, monitor: { ...s.monitor, secretManager: { ...current, ...change } } }
}

// "Secret manager": which cloud the setup's credentials are kept in. The vault's name and the project's
// ID stay as typed when the cloud changes, so they are there if the customer goes back.
export function setSecretManagerKind(s: NetworkAgentState, kind: SecretManagerKind): NetworkAgentState {
  return patchManager(s, { kind })
}

// "Key vault name" (Azure) and "Project ID" (GCP): the text as typed, whatever it says. The commands and
// the screens read it trimmed.
export function setSecretVaultName(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchManager(s, { vaultName: text })
}

export function setSecretProjectId(s: NetworkAgentState, text: string): NetworkAgentState {
  return patchManager(s, { projectId: text })
}

export const NEED_VAULT_NAME = "Enter the key vault's name."
export const NEED_PROJECT_ID = 'Enter the project ID.'

// What the manager is missing, worded for the customer, or null when nothing is kept in it or it has
// all it needs: Azure needs the vault's name and GCP the project's ID, AWS neither. It serves step 2's
// Start discovery and Save, so it reads step 2's own answers, the draft, and not the ones in force: a
// customer who has kept a credential in the manager, in the setup's list or a cluster's own, has to
// say which vault or project before saving it. Names are trimmed, so spaces alone count as empty.
export function secretManagerProblem(s: NetworkAgentState): string | null {
  if (secretsIn(s.monitor.credentials, s.monitor.clusters).length === 0) return null
  const { kind, vaultName, projectId } = s.monitor.secretManager
  if (kind === 'azure' && vaultName.trim() === '') return NEED_VAULT_NAME
  if (kind === 'gcp' && projectId.trim() === '') return NEED_PROJECT_ID
  return null
}

// The manager as the customer reads it: the provider's name, then the one name that goes with it, the
// vault's (`Azure Key Vault acme-netops`) or the project's (`GCP Secret Manager, project
// acme-net-prod`). The provider's name alone while that name is blank, and for AWS, which has none.
export function managerWords(m: SecretManagerSettings): string {
  const label = SECRET_MANAGER_LABELS[m.kind]
  const vault = m.vaultName.trim()
  const project = m.projectId.trim()
  if (m.kind === 'azure' && vault !== '') return `${label} ${vault}`
  if (m.kind === 'gcp' && project !== '') return `${label}, project ${project}`
  return label
}

// Where a credential kept in the manager is, as its row and the summary say it: the manager, then the
// secret's name, trimmed (`AWS Secrets Manager · snmp/acme-retail-v3`). A secret with no name yet is
// shown by its manager alone.
export function secretWhere(c: SecretCredential, m: SecretManagerSettings): string {
  const name = c.secretName.trim()
  return name === '' ? managerWords(m) : `${managerWords(m)} · ${name}`
}
