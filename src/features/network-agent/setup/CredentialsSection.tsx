import type { CSSProperties } from 'react'
import { Button } from '../../../components/ui/Button'
import { Select } from '../../../components/ui/Select'
import { TextField } from '../../../components/ui/TextField'
import { updateState, useNetworkAgent } from '../data/networkAgentStore'
import {
  AUTH_PROTOCOLS, CREDENTIALS_NOTE, PRIV_PROTOCOLS, credentialLabel, credentialProblem,
  type SnmpCredential,
} from '../logic/credentials'
import { addCredential, moveCredential, removeCredential, replaceCredential } from '../logic/monitor'

type V2cCredential = Extract<SnmpCredential, { version: 'v2c' }>
type V3Credential = Extract<SnmpCredential, { version: 'v3' }>

const PANEL: CSSProperties = {
  margin: '0 0 20px', padding: '12px 16px',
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

// Every edit puts a new credential in the place of the one with the same id.
const edit = (credential: SnmpCredential) => updateState((s) => replaceCredential(s, credential))

// The protocol in `protocols` that a picker's value names, or undefined if it names none. A picker
// only gives back one of its own options, so this is a check for the types, not a filter.
function pick<T extends string>(protocols: readonly T[], value: string): T | undefined {
  return protocols.find((protocol) => protocol === value)
}

function CommunityFields({ credential }: { credential: V2cCredential }) {
  return (
    <TextField
      label="Community string"
      type="password"
      value={credential.community}
      onChange={(community) => edit({ ...credential, community })}
    />
  )
}

function UserFields({ credential }: { credential: V3Credential }) {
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

// One credential in the list: its place and kind, the buttons that move or remove it, its fields,
// and what it still needs while it is incomplete. The buttons are named by kind and place, like
// "Move up SNMPv3 user 2", so a screen reader can tell the rows apart. A credential at either
// end of the list can't move further that way, so that button is off.
function CredentialRow({ credential, position, count }: {
  credential: SnmpCredential
  position: number
  count: number
}) {
  const kind = credentialLabel(credential)
  const name = `${kind} ${position}`
  const problem = credentialProblem(credential)

  return (
    <li style={ROW}>
      <div style={ROW_HEADER}>
        <span style={{ fontWeight: 600 }}>{`${position}. ${kind}`}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            variant="ghost"
            aria-label={`Move up ${name}`}
            disabled={position === 1}
            onClick={() => updateState((s) => moveCredential(s, credential.id, -1))}
          >
            ↑
          </Button>
          <Button
            variant="ghost"
            aria-label={`Move down ${name}`}
            disabled={position === count}
            onClick={() => updateState((s) => moveCredential(s, credential.id, 1))}
          >
            ↓
          </Button>
          <Button
            variant="ghost"
            aria-label={`Remove ${name}`}
            onClick={() => updateState((s) => removeCredential(s, credential.id))}
          >
            ✕
          </Button>
        </div>
      </div>
      {credential.version === 'v2c' ? (
        <CommunityFields credential={credential} />
      ) : (
        <UserFields credential={credential} />
      )}
      {problem !== null && <p style={PROBLEM}>{problem}</p>}
    </li>
  )
}

// What step 2 tries on each device: the SNMPv2c community strings and SNMPv3 users, in the order
// listed. Every change is saved as it is made. The secrets are masked, and the note under the
// fields says where they are kept.
export function CredentialsSection() {
  const { credentials } = useNetworkAgent().monitor

  return (
    <section style={PANEL}>
      <h3 style={SUBHEADING}>SNMP credentials to try, in order</h3>
      <p style={{ margin: '0 0 12px', color: 'var(--muted)' }}>
        Discovery uses the first one that works for each device.
      </p>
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
            />
          ))}
        </ol>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="ghost" onClick={() => updateState((s) => addCredential(s, 'v2c'))}>
          + Add SNMPv2c community
        </Button>
        <Button variant="ghost" onClick={() => updateState((s) => addCredential(s, 'v3'))}>
          + Add SNMPv3 user
        </Button>
      </div>
      <p style={{ margin: '12px 0 0', color: 'var(--muted)', fontSize: 13 }}>{CREDENTIALS_NOTE}</p>
    </section>
  )
}
