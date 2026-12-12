import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_SECRET } from '../data/sampleData'
import type { NetworkAgentState, SecretManagerSettings } from '../types'
import { addClusterCredential, replaceClusterCredential, setClusterCredentials } from './clusterEdits'
import { keepCredential, type SnmpCredential } from './credentials'
import { discardLiveMonitor, skipDiscovery, startDiscovery } from './discovery'
import { addCredential, removeCredential, replaceCredential } from './monitor'
import {
  commandSecrets, managerWords, SECRET_MANAGERS, SECRET_MANAGER_LABELS, isSecretManagerKind,
  secretCredentials, secretManagerProblem, secretsInOtherLists, secretWhere, setSecretManagerKind,
  setSecretProjectId, setSecretVaultName,
} from './secretManagers'
import { startSetup } from './setup'
import { changeCluster, filledSample, testCluster, withCluster } from './testStates'

// The picker lists the managers in this order and a saved one is only kept if it is on the list. The
// list is built from a record keyed by its type, so a manager added to the type and not to the record
// fails to compile. These pin what the list holds now.
test('lists the secret managers in order, each with the name its provider gives it', () => {
  expect(SECRET_MANAGERS).toEqual(['aws', 'azure', 'gcp'])
  expect(SECRET_MANAGERS.map((kind) => SECRET_MANAGER_LABELS[kind])).toEqual([
    'AWS Secrets Manager', 'Azure Key Vault', 'GCP Secret Manager',
  ])
})

test('knows a secret manager from anything else', () => {
  for (const kind of SECRET_MANAGERS) expect(isSecretManagerKind(kind)).toBe(true)
  for (const other of ['vault', 'AWS', '', 7, null, undefined, ['aws']]) {
    expect(isSecretManagerKind(other)).toBe(false)
  }
})

// The presenter's sample in step 2: a community string, cred-1, and an SNMPv3 user typed into New Relic,
// cred-2. Nothing is kept in a secret manager yet.
const ready = (): NetworkAgentState => filledSample(startSetup(initialState()))

const cred = (s: NetworkAgentState, id: string): SnmpCredential =>
  s.monitor.credentials.find((c) => c.id === id)!

// The state with the credential moved into the secret manager, as step 2's choice moves it (nothing
// typed yet, the name is blank).
const keptIn = (s: NetworkAgentState, id: string): NetworkAgentState =>
  replaceCredential(s, keepCredential(cred(s, id), 'secret-manager'))

// A secret named `name`, with the id a cluster's own list gives its credential.
const secret = (id: string, name: string): SnmpCredential => ({ id, version: 'v3', secretName: name })

// The sample with a cluster, "Data center", holding one secret of its own, on the setup's list until
// `own` says otherwise.
const withClusterSecret = (own: boolean): NetworkAgentState =>
  withCluster(ready(), testCluster('data-center', 'Data center', '10.10.0.0/20', {
    credentials: own ? 'own' : 'setup',
    ownCredentials: [secret('data-center-cred-1', 'snmp/dc-v3')],
    nextCredentialSeq: 2,
  }))

const AWS: SecretManagerSettings = { kind: 'aws', vaultName: '', projectId: '' }

test('a new setup keeps nothing in a secret manager, so its commands carry no settings', () => {
  for (const s of [initialState(), startSetup(initialState()), ready()]) {
    expect(secretCredentials(s)).toEqual([])
    expect(commandSecrets(s)).toBeNull()
    expect(secretManagerProblem(s)).toBeNull()
  }
  expect(initialState().monitor.secretManager).toEqual(AWS)
})

test('a secret in the own list of a cluster that uses the setup\'s credentials counts for nothing', () => {
  const s = withClusterSecret(false)
  expect(secretCredentials(s)).toEqual([])
  expect(commandSecrets(s)).toBeNull()
  // Nor does the unused secret hold anything back, even on a manager that needs a vault.
  expect(secretManagerProblem(setSecretManagerKind(s, 'azure'))).toBeNull()
})

test('a credential kept in the secret manager puts the manager\'s settings in the commands, in either mode', () => {
  const s = keptIn(ready(), 'cred-2')
  expect(secretCredentials(s)).toEqual([{ id: 'cred-2', version: 'v3', secretName: '' }])
  for (const mode of ['simple', 'advanced'] as const) {
    expect(commandSecrets({ ...s, mode })).toEqual(AWS)
  }
  // A secret that has no name yet already changes the command, which is what the customer sees next.
  expect(commandSecrets(replaceCredential(s, secret('cred-2', SAMPLE_SECRET.name)))).toEqual(AWS)
  // Moved back to New Relic, nothing is kept there.
  const back = replaceCredential(s, keepCredential(cred(s, 'cred-2'), 'new-relic'))
  expect(commandSecrets(back)).toBeNull()
})

test('a cluster\'s own secret counts, after the setup\'s, in cluster order', () => {
  const dc = withClusterSecret(true)
  expect(secretCredentials(dc).map((c) => c.id)).toEqual(['data-center-cred-1'])
  expect(commandSecrets(dc)).toEqual(AWS)

  // The setup's secrets come first, then each cluster's, in the order the clusters are listed.
  const two = withCluster(dc, testCluster('west', 'West', '10.64.0.0/22', {
    credentials: 'own', ownCredentials: [secret('west-cred-1', 'snmp/west-v3')], nextCredentialSeq: 2,
  }))
  const all = secretCredentials(keptIn(two, 'cred-2')).map((c) => c.id)
  expect(all).toEqual(['cred-2', 'data-center-cred-1', 'west-cred-1'])
  // A cluster back on the setup's list leaves its own secrets out.
  const west = setClusterCredentials(keptIn(two, 'cred-2'), 'data-center', 'setup')
  expect(secretCredentials(west).map((c) => c.id)).toEqual(['cred-2', 'west-cred-1'])
})

test('the manager is the setup\'s one, whichever credential keeps a secret there', () => {
  const azure = setSecretVaultName(setSecretManagerKind(withClusterSecret(true), 'azure'), ' acme-netops ')
  // As typed: the commands read it trimmed where they use it.
  expect(commandSecrets(azure)).toEqual({ kind: 'azure', vaultName: ' acme-netops ', projectId: '' })
  const gcp = setSecretProjectId(setSecretManagerKind(keptIn(ready(), 'cred-2'), 'gcp'), 'acme-net-prod')
  expect(commandSecrets(gcp)).toEqual({ kind: 'gcp', vaultName: '', projectId: 'acme-net-prod' })
})

test('the setters keep what was typed and give back the same state when nothing changes', () => {
  const s = ready()
  const azure = setSecretManagerKind(s, 'azure')
  expect(azure.monitor.secretManager).toEqual({ ...AWS, kind: 'azure' })
  expect(setSecretManagerKind(azure, 'azure')).toBe(azure)
  expect(s.monitor.secretManager).toEqual(AWS) // the state that went in is not changed

  const vault = setSecretVaultName(azure, '  acme-netops ')
  expect(vault.monitor.secretManager.vaultName).toBe('  acme-netops ')
  expect(setSecretVaultName(vault, '  acme-netops ')).toBe(vault)
  const project = setSecretProjectId(vault, 'acme-net-prod')
  expect(project.monitor.secretManager).toEqual({ kind: 'azure', vaultName: '  acme-netops ', projectId: 'acme-net-prod' })
  expect(setSecretProjectId(project, 'acme-net-prod')).toBe(project)

  // The vault and the project stay when the manager changes, as a volume stays when its answer goes back to No.
  expect(setSecretManagerKind(project, 'gcp').monitor.secretManager.vaultName).toBe('  acme-netops ')
  // Nothing else of step 2 moves.
  expect({ ...project.monitor, secretManager: AWS }).toEqual({ ...s.monitor, secretManager: AWS })
})

test('Azure needs the vault\'s name and GCP the project\'s ID once a credential is kept in the manager', () => {
  const kept = keptIn(ready(), 'cred-2')
  // AWS needs neither: its access settings come from the machine.
  expect(secretManagerProblem(kept)).toBeNull()

  const azure = setSecretManagerKind(kept, 'azure')
  expect(secretManagerProblem(azure)).toBe("Enter the key vault's name.")
  expect(secretManagerProblem(setSecretVaultName(azure, '   '))).toBe("Enter the key vault's name.")
  expect(secretManagerProblem(setSecretVaultName(azure, 'acme-netops'))).toBeNull()
  // The project's ID is not what Azure needs.
  expect(secretManagerProblem(setSecretProjectId(azure, 'acme-net-prod'))).toBe("Enter the key vault's name.")

  const gcp = setSecretManagerKind(kept, 'gcp')
  expect(secretManagerProblem(gcp)).toBe('Enter the project ID.')
  expect(secretManagerProblem(setSecretProjectId(gcp, ' ' ))).toBe('Enter the project ID.')
  expect(secretManagerProblem(setSecretProjectId(gcp, 'acme-net-prod'))).toBeNull()
  expect(secretManagerProblem(setSecretVaultName(gcp, 'acme-netops'))).toBe('Enter the project ID.')

  // A manager that needs a field asks for nothing while no credential is kept there.
  expect(secretManagerProblem(setSecretManagerKind(ready(), 'azure'))).toBeNull()
  expect(secretManagerProblem(setSecretManagerKind(ready(), 'gcp'))).toBeNull()
})

test('a cluster\'s own secret needs the manager\'s field too, and one on the setup\'s list does not', () => {
  const own = setSecretManagerKind(withClusterSecret(true), 'azure')
  expect(secretManagerProblem(own)).toBe("Enter the key vault's name.")
  expect(secretManagerProblem(setSecretVaultName(own, 'acme-netops'))).toBeNull()
  expect(secretManagerProblem(setSecretManagerKind(withClusterSecret(false), 'azure'))).toBeNull()
})

test('says where a secret is kept, with the vault or project once it is typed', () => {
  const secretOf = (name: string) => ({ id: 'cred-2', version: 'v3' as const, secretName: name })
  const aws: SecretManagerSettings = AWS
  const azure: SecretManagerSettings = { kind: 'azure', vaultName: ' acme-netops ', projectId: 'ignored' }
  const gcp: SecretManagerSettings = { kind: 'gcp', vaultName: 'ignored', projectId: ' acme-net-prod ' }

  expect(managerWords(aws)).toBe('AWS Secrets Manager')
  expect(managerWords(azure)).toBe('Azure Key Vault acme-netops')
  expect(managerWords(gcp)).toBe('GCP Secret Manager, project acme-net-prod')
  // The label alone while the vault or the project is blank.
  expect(managerWords({ ...azure, vaultName: '  ' })).toBe('Azure Key Vault')
  expect(managerWords({ ...gcp, projectId: '' })).toBe('GCP Secret Manager')

  expect(secretWhere(secretOf(` ${SAMPLE_SECRET.name} `), aws)).toBe('AWS Secrets Manager · snmp/acme-retail-v3')
  expect(secretWhere(secretOf('snmp/acme-retail-v3'), azure)).toBe('Azure Key Vault acme-netops · snmp/acme-retail-v3')
  expect(secretWhere(secretOf('snmp/acme-retail-v3'), gcp))
    .toBe('GCP Secret Manager, project acme-net-prod · snmp/acme-retail-v3')
  expect(secretWhere(secretOf('snmp/acme-retail-v3'), { ...gcp, projectId: '' }))
    .toBe('GCP Secret Manager · snmp/acme-retail-v3')
  // A secret with no name yet is shown by its manager alone, not with a bare separator.
  expect(secretWhere(secretOf('  '), aws)).toBe('AWS Secrets Manager')
})

// Once the first discovery is done, the commands, like everything outside step 2, read the credentials
// as step 2 was last saved (credentialsInForce, clustersInForce). A credential moved in place and a
// manager changed act at once, and Discard doesn't undo them, as an in-place edit of a credential
// already doesn't. A credential or cluster added since, and not saved, isn't in force.
const done = (s: NetworkAgentState): NetworkAgentState => {
  const found = skipDiscovery(startDiscovery(s))
  if (found.discovery.status !== 'done') throw new Error('the demo could not finish its discovery')
  return found
}

test('after the first discovery a credential moved into the manager acts at once, like the manager', () => {
  const saved = done(ready())
  expect(commandSecrets(saved)).toBeNull()

  const moved = keptIn(saved, 'cred-2')
  expect(secretCredentials(moved).map((c) => c.id)).toEqual(['cred-2'])
  expect(commandSecrets(moved)).toEqual(AWS)
  const azure = setSecretVaultName(setSecretManagerKind(moved, 'azure'), 'acme-netops')
  expect(commandSecrets(azure)).toEqual({ kind: 'azure', vaultName: 'acme-netops', projectId: '' })

  // Discard puts back what was saved of step 2's answers, and neither of these is one of them.
  const discarded = discardLiveMonitor(azure)
  expect(commandSecrets(discarded)).toEqual(commandSecrets(azure))
  expect(secretCredentials(discarded).map((c) => c.id)).toEqual(['cred-2'])
  // One removed acts at once as well.
  expect(secretCredentials(removeCredential(moved, 'cred-2'))).toEqual([])
})

test('after the first discovery a credential added since and not saved is not in force', () => {
  const added = keptIn(addCredential(done(ready()), 'v3'), 'cred-3')
  expect(added.monitor.credentials.map((c) => c.id)).toEqual(['cred-1', 'cred-2', 'cred-3'])
  expect(secretCredentials(added)).toEqual([])
  expect(commandSecrets(added)).toBeNull()
  // Step 2 reads its own draft, so Start discovery and Save still ask for what the manager needs.
  expect(secretManagerProblem(setSecretManagerKind(added, 'azure'))).toBe("Enter the key vault's name.")
})

test('after the first discovery a cluster is read as it was saved, and step 2 as it stands', () => {
  const saved = done(withClusterSecret(true))
  expect(secretCredentials(saved).map((c) => c.id)).toEqual(['data-center-cred-1'])
  expect(commandSecrets(saved)).toEqual(AWS)

  // A secret added to its own list since isn't in force, and one in place already is.
  const added = changeCluster(saved, 'data-center', {
    ownCredentials: [...saved.monitor.clusters[0].ownCredentials, secret('data-center-cred-2', 'snmp/new')],
  })
  expect(secretCredentials(added).map((c) => c.id)).toEqual(['data-center-cred-1'])

  // The cluster taking the setup's list since isn't in force either: the saved cluster still has its own.
  // Step 2's draft has no secret left, so the manager has nothing to ask for.
  const setups = setClusterCredentials(saved, 'data-center', 'setup')
  expect(secretCredentials(setups).map((c) => c.id)).toEqual(['data-center-cred-1'])
  expect(secretManagerProblem(setSecretManagerKind(setups, 'azure'))).toBeNull()
  expect(secretManagerProblem(setSecretManagerKind(saved, 'azure'))).toBe("Enter the key vault's name.")

  // A secret edited in place, such as one named now, stays as edited.
  const named = replaceClusterCredential(saved, 'data-center', secret('data-center-cred-1', 'snmp/renamed'))
  expect(secretCredentials(named)).toEqual([secret('data-center-cred-1', 'snmp/renamed')])
  // A secret added through the cluster's own screen is no different from one added in the state.
  expect(secretCredentials(addClusterCredential(saved, 'data-center', 'v3'))).toHaveLength(1)
})

test("the secrets in every list but the one being edited are counted from step 2's own answers", () => {
  // The sample's cred-2 kept in the manager, and a cluster with a secret of its own.
  const both = keptIn(withClusterSecret(true), 'cred-2')
  // Editing the setup's list: the cluster's own list is the only other.
  expect(secretsInOtherLists(both, null)).toBe(1)
  // Editing the cluster's list: the setup's list is the other, and the cluster's saved self is not counted.
  expect(secretsInOtherLists(both, 'data-center')).toBe(1)
  // A new cluster has no id yet, so every saved cluster's own list is another list.
  expect(secretsInOtherLists(both, '')).toBe(2)

  // A cluster on the setup's list holds none of its own that count.
  expect(secretsInOtherLists(keptIn(withClusterSecret(false), 'cred-2'), null)).toBe(0)
  // Nothing is kept anywhere.
  expect(secretsInOtherLists(ready(), null)).toBe(0)
  expect(secretsInOtherLists(ready(), 'data-center')).toBe(0)
})
