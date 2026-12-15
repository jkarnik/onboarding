import { useId, useRef } from 'react'
import type { CSSProperties } from 'react'
import { Noted } from '../../../components/notes/Noted'
import type { Note } from '../../../components/notes/types'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  AUTH_PROTOCOLS, CREDENTIALS_NOTE, PRIV_PROTOCOLS, credentialLabel, credentialProblem, inSecretManager,
  keepCredential, keptIn, type CredentialKeeping, type SnmpCredential,
} from '../logic/credentials'
import { addCredential, moveCredential, removeCredential, replaceCredential } from '../logic/monitor'
import { secretsInOtherLists, secretWhere } from '../logic/secretManagers'
import { SETUP_NOTES } from '../notes/setupNotes'
import type { SecretManagerSettings } from '../types'
import { SECRET_CREDENTIALS_NOTE, SecretFields } from './SecretFields'

type V2cCredential = Extract<SnmpCredential, { version: 'v2c' }>
type V3Credential = Extract<SnmpCredential, { user: string }>

// What a list of credentials can do to itself. The list takes these from its owner, so one editor
// serves the setup's list (saved as it is made) and a cluster's own (a draft on the cluster's screen).
export interface CredentialEdits {
  add(version: SnmpCredential['version']): void
  replace(c: SnmpCredential): void
  move(id: string, by: -1 | 1): void
  remove(id: string): void
}

// Who the setup's list is tried on once the setup has a cluster: the clusters with credentials of
// their own don't use it.
export const SETUP_LIST_USERS =
  "Tried on devices in no cluster, and in clusters that use the setup's credentials."

// The setup's list: every edit goes straight into step 2's saved answers.
const SETUP_EDITS: CredentialEdits = {
  add: (version) => updateState((s) => addCredential(s, version)),
  replace: (credential) => updateState((s) => replaceCredential(s, credential)),
  move: (id, by) => updateState((s) => moveCredential(s, id, by)),
  remove: (id) => updateState((s) => removeCredential(s, id)),
}

// No margin under the card: step 2 puts the 20px on a box outside this card's note (StepMonitor), so the
// note's card, which follows this one inside the note's box, sits 8px under it and not 28.
const PANEL: CSSProperties = {
  padding: '12px 16px',
  background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const SUBHEADING: CSSProperties = { margin: '0 0 8px', fontSize: 15 }

const ROW: CSSProperties = {
  margin: '0 0 12px', padding: '12px 12px 0',
  border: '1px solid var(--border)', borderRadius: 'var(--radius)',
}

const ROW_HEADER: CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 12,
}

// The v3 fields in pairs: a protocol beside the passphrase that goes with it. The columns may
// shrink below the width of their fields, which fill whatever they are given.
const FIELDS: CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 12,
}

const PROBLEM: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

const AUTH_OPTIONS = AUTH_PROTOCOLS.map((protocol) => ({ value: protocol, label: protocol }))
const PRIV_OPTIONS = PRIV_PROTOCOLS.map((protocol) => ({ value: protocol, label: protocol }))

// The protocol in `protocols` that a picker's value names, or undefined if it names none. A picker
// only gives back one of its own options, so this is a check for the types, not a filter.
function pick<T extends string>(protocols: readonly T[], value: string): T | undefined {
  return protocols.find((protocol) => protocol === value)
}

// Every edit puts a new credential in the place of the one with the same id.
type Replace = CredentialEdits['replace']

function CommunityFields({ credential, edit }: { credential: V2cCredential; edit: Replace }) {
  return (
    <TextField
      label="Community string"
      type="password"
      value={credential.community}
      onChange={(community) => edit({ ...credential, community })}
    />
  )
}

function UserFields({ credential, edit }: { credential: V3Credential; edit: Replace }) {
  return (
    <div style={FIELDS}>
      <div style={{ gridColumn: '1 / -1' }}>
        <TextField
          label="User name"
          value={credential.user}
          onChange={(user) => edit({ ...credential, user })}
        />
      </div>
      <Select
        label="Auth protocol"
        value={credential.authProtocol}
        options={AUTH_OPTIONS}
        onChange={(value) => {
          const authProtocol = pick(AUTH_PROTOCOLS, value)
          if (authProtocol !== undefined) edit({ ...credential, authProtocol })
        }}
      />
      <TextField
        label="Auth passphrase"
        type="password"
        value={credential.authPassphrase}
        onChange={(authPassphrase) => edit({ ...credential, authPassphrase })}
      />
      <Select
        label="Privacy protocol"
        value={credential.privProtocol}
        options={PRIV_OPTIONS}
        onChange={(value) => {
          const privProtocol = pick(PRIV_PROTOCOLS, value)
          if (privProtocol !== undefined) edit({ ...credential, privProtocol })
        }}
      />
      <TextField
        label="Privacy passphrase"
        type="password"
        value={credential.privPassphrase}
        onChange={(privPassphrase) => edit({ ...credential, privPassphrase })}
      />
    </div>
  )
}

// The two places an SNMPv3 credential can be kept, in the order they are offered. New Relic is first, and
// is what a new credential has.
const KEEPING: ReadonlyArray<{ where: CredentialKeeping; label: string }> = [
  { where: 'new-relic', label: 'Kept in New Relic' },
  { where: 'secret-manager', label: 'In your secret manager' },
]

// Where a secret is kept, on a line of its own under the row's header. It is one run of text that can't
// break, so the secret's name is never split across two lines; beside the title it would have only the width
// left by the row's three buttons, and a manager and name wider than that broke inside. A place wider than the
// whole row runs past it, which a vault, project or secret name of any real length never does.
const WHERE: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13, whiteSpace: 'nowrap' }

// What a row with no choice of where it is kept says in the choice's place: the same words as its first
// option, in the muted type of the line above that says where a secret manager's secret is.
const KEPT_IN_NEW_RELIC: CSSProperties = { margin: '0 0 12px', color: 'var(--muted)', fontSize: 13 }

const CHOICE: CSSProperties = { display: 'flex', flexWrap: 'wrap', columnGap: 16, rowGap: 4, margin: '0 0 12px' }

const CHOICE_OPTION: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 }

// Where an SNMPv3 credential is kept, asked of an advanced setup only: in New Relic, where its fields are
// typed, or in the customer's secret manager, where New Relic keeps only the secret's name. The group is
// named by the credential's place and kind, like its buttons. A pick moves the credential at once, and
// what was typed there goes with it (keepCredential), except the secret's name: the row remembers it
// while it is kept in New Relic, so the next pick of the manager gives it back. It is the row's own and
// is not saved, so a reload forgets it.
function KeepChoice({ credential, name, edits }: {
  credential: SnmpCredential
  name: string
  edits: CredentialEdits
}) {
  const id = useId()
  const kept = keptIn(credential)
  const secretName = useRef('')
  const keep = (where: CredentialKeeping) => {
    if (inSecretManager(credential)) secretName.current = credential.secretName
    edits.replace(keepCredential(credential, where, secretName.current))
  }
  return (
    <div role="radiogroup" aria-label={`Where ${name} is kept`} style={CHOICE}>
      {KEEPING.map(({ where, label }) => (
        <label key={where} style={CHOICE_OPTION}>
          <input
            type="radio"
            name={`${id}-keeping`}
            checked={kept === where}
            onChange={() => keep(where)}
          />
          {label}
        </label>
      ))}
    </div>
  )
}

// One credential in the list: its place and kind, the buttons that move or remove it, its fields,
// and what it still needs while it is incomplete. The buttons are named by kind and place, like
// "Move up SNMPv3 user 2", so a screen reader can tell the rows apart. A credential at either
// end of the list can't move further that way, so that button is off. An advanced setup's SNMPv3
// credential also has the choice of where it is kept, under the header, with the list's note on it when the
// row is given one (`choiceNote`, the first SNMPv3 row of the setup's list). Every other row, the community
// strings of both setup types and a simple setup's SNMPv3 users, has no choice and says "Kept in New
// Relic" in its place. One kept in the secret manager has the manager's fields in place of the user's,
// and its header says where it is once it has a name.
function CredentialRow({ credential, position, count, edits, advanced, manager, severalKept, choiceNote }: {
  credential: SnmpCredential
  position: number
  count: number
  edits: CredentialEdits
  advanced: boolean
  manager: SecretManagerSettings
  severalKept: boolean
  choiceNote?: Note
}) {
  const kind = credentialLabel(credential)
  const name = `${kind} ${position}`
  const problem = credentialProblem(credential)
  const where =
    inSecretManager(credential) && credential.secretName.trim() !== '' ? secretWhere(credential, manager) : null
  const choice = credential.version === 'v3' && advanced
    ? <KeepChoice credential={credential} name={name} edits={edits} />
    : null

  return (
    <li style={ROW}>
      <div style={where === null ? ROW_HEADER : { ...ROW_HEADER, marginBottom: 4 }}>
        <span style={{ fontWeight: 600, minWidth: 0 }}>{`${position}. ${kind}`}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            variant="ghost"
            aria-label={`Move up ${name}`}
            disabled={position === 1}
            onClick={() => edits.move(credential.id, -1)}
          >
            ↑
          </Button>
          <Button
            variant="ghost"
            aria-label={`Move down ${name}`}
            disabled={position === count}
            onClick={() => edits.move(credential.id, 1)}
          >
            ↓
          </Button>
          <Button
            variant="ghost"
            aria-label={`Remove ${name}`}
            onClick={() => edits.remove(credential.id)}
          >
            ✕
          </Button>
        </div>
      </div>
      {where !== null && <div style={WHERE}>{where}</div>}
      {choice === null ? (
        <p style={KEPT_IN_NEW_RELIC}>Kept in New Relic</p>
      ) : choiceNote === undefined ? (
        choice
      ) : (
        <Noted note={choiceNote}>{choice}</Noted>
      )}
      {credential.version === 'v2c' ? (
        <CommunityFields credential={credential} edit={edits.replace} />
      ) : inSecretManager(credential) ? (
        <SecretFields credential={credential} edits={edits} severalKept={severalKept} />
      ) : (
        <UserFields credential={credential} edit={edits.replace} />
      )}
      {problem !== null && <p style={PROBLEM}>{problem}</p>}
    </li>
  )
}

// A list of credentials, tried in the order listed: its rows, the two buttons that add one, and the
// note on where the secrets are kept, which says so while one of this list's credentials is kept in the
// secret manager. The secrets are masked. The list changes only through `edits`. `secretsElsewhere` is how
// many credentials in the setup's other lists are kept in the manager (secretsInOtherLists), which the
// owner knows and the list doesn't: a row says the manager is the setup's once two or more are kept in it.
// `choiceNote` is pinned to the choice of where the first SNMPv3 credential is kept, in an advanced setup:
// only the setup's own list is given one, so a cluster's list has no second pin.
export function CredentialList({ credentials, edits, secretsElsewhere = 0, choiceNote }: {
  credentials: readonly SnmpCredential[]
  edits: CredentialEdits
  secretsElsewhere?: number
  choiceNote?: Note
}) {
  const { mode, monitor } = useNetworkAgent()
  const kept = credentials.filter(inSecretManager).length
  const firstV3 = credentials.findIndex((c) => c.version === 'v3')
  return (
    <>
      {credentials.length === 0 ? (
        <p style={{ margin: '0 0 12px', color: 'var(--muted)' }}>No credentials yet.</p>
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {credentials.map((credential, i) => (
            <CredentialRow
              key={credential.id}
              credential={credential}
              position={i + 1}
              count={credentials.length}
              edits={edits}
              advanced={mode === 'advanced'}
              manager={monitor.secretManager}
              severalKept={kept + secretsElsewhere >= 2}
              choiceNote={i === firstV3 ? choiceNote : undefined}
            />
          ))}
        </ol>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="ghost" onClick={() => edits.add('v2c')}>
          + Add SNMPv2c community
        </Button>
        <Button variant="ghost" onClick={() => edits.add('v3')}>
          + Add SNMPv3 user
        </Button>
      </div>
      <p style={{ margin: '12px 0 0', color: 'var(--muted)', fontSize: 13 }}>
        {kept > 0 ? SECRET_CREDENTIALS_NOTE : CREDENTIALS_NOTE}
      </p>
    </>
  )
}

// What step 2 tries on each device: the SNMPv2c community strings and SNMPv3 users, in the order
// listed. Every change is saved as it is made. Once the setup has clusters, the line under the
// heading says whose devices the list is tried on, as some clusters may keep credentials of their own.
export function CredentialsSection() {
  const state = useNetworkAgent()
  const { credentials, clusters } = state.monitor

  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>SNMP credentials to try, in order</h3>
      <p style={{ margin: '0 0 12px', color: 'var(--muted)' }}>
        {clusters.length > 0
          ? SETUP_LIST_USERS
          : 'Discovery uses the first one that works for each device.'}
      </p>
      <CredentialList
        credentials={credentials}
        edits={SETUP_EDITS}
        secretsElsewhere={secretsInOtherLists(state, null)}
        choiceNote={SETUP_NOTES.monitorSecretManager}
      />
    </section>
  )
}
