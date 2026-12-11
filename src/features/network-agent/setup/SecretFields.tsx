import type { CSSProperties } from 'react'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import type { SecretCredential } from '../logic/credentials'
import {
  NEED_PROJECT_ID, NEED_VAULT_NAME, SECRET_MANAGERS, SECRET_MANAGER_LABELS, isSecretManagerKind,
  setSecretManagerKind, setSecretProjectId, setSecretVaultName,
} from '../logic/secretManagers'
import type { CredentialEdits } from './CredentialsSection'

// What a credential kept in the customer's secret manager tells them, as the row says it. The first line
// goes under the choice, and the second only once two or more credentials are kept in a manager, since
// the manager's fields are the setup's and the same on every row.
export const SECRET_LINE =
  "Every machine's install command now includes this cloud's access settings, to fill in on the machine."
export const ONE_MANAGER_LINE =
  'A setup uses one secret manager, so this applies to every credential kept in one.'

// The note on a list while one of its credentials is kept in the manager, in place of the one that says
// New Relic stores them all.
export const SECRET_CREDENTIALS_NOTE =
  'Community strings and credentials kept in New Relic are stored encrypted in your account. For one in your secret manager, New Relic keeps only where it is, and the machines read it from there.'

// The fields in two columns, as the SNMPv3 user's are. The columns may shrink below the width of their
// fields, which fill whatever they are given.
const FIELDS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 12,
}

const LINE: CSSProperties = { gridColumn: '1 / -1', margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

const MANAGER_OPTIONS = SECRET_MANAGERS.map((kind) => ({ value: kind, label: SECRET_MANAGER_LABELS[kind] }))

// What a credential kept in a secret manager asks for: which manager, which vault or project where the
// manager has one (Azure's key vault, GCP's project), and the secret's name. The manager and its vault or
// project belong to the setup and not to the credential, so every secret row shows the same ones, and a
// change made on any of them is saved at once, from a cluster's own list as from step 2's (the cluster's
// draft holds only its credentials). A blank vault or project is said quietly under its box, as step 2's
// volumes are, since whether it holds Start discovery back is for the footer to say. The secret's name
// goes through `edits`, as the other fields of a row do. `severalKept` is whether two or more credentials,
// in this list and every other, are kept in a manager, which the list works out.
export function SecretFields({ credential, edits, severalKept }: {
  credential: SecretCredential
  edits: Pick<CredentialEdits, 'replace'>
  severalKept: boolean
}) {
  const { kind, vaultName, projectId } = useNetworkAgent().monitor.secretManager

  return (
    <div style={FIELDS}>
      <p style={LINE}>{SECRET_LINE}</p>
      <Select
        label="Secret manager"
        value={kind}
        options={MANAGER_OPTIONS}
        onChange={(value) => {
          if (isSecretManagerKind(value)) updateState((s) => setSecretManagerKind(s, value))
        }}
      />
      {kind === 'azure' && (
        <TextField
          label="Key vault name"
          value={vaultName}
          onChange={(text) => updateState((s) => setSecretVaultName(s, text))}
          placeholder="acme-netops"
          hint={vaultName.trim() === '' ? NEED_VAULT_NAME : undefined}
        />
      )}
      {kind === 'gcp' && (
        <TextField
          label="Project ID"
          value={projectId}
          onChange={(text) => updateState((s) => setSecretProjectId(s, text))}
          placeholder="acme-net-prod"
          hint={projectId.trim() === '' ? NEED_PROJECT_ID : undefined}
        />
      )}
      <div style={{ gridColumn: '1 / -1' }}>
        <TextField
          label="Secret name"
          value={credential.secretName}
          onChange={(secretName) => edits.replace({ ...credential, secretName })}
          placeholder="snmp/acme-retail-v3"
        />
      </div>
      {severalKept && <p style={LINE}>{ONE_MANAGER_LINE}</p>}
    </div>
  )
}
