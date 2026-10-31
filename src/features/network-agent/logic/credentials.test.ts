import { expect, test } from 'vitest'
import {
  AUTH_PROTOCOLS, CREDENTIALS_NOTE, PRIV_PROTOCOLS, credentialLabel, credentialProblem, newCredential,
  type SnmpCredential,
} from './credentials'

const NEED_COMMUNITY = 'Enter the community string.'
const NEED_USER = 'Enter the user name.'
const NEED_AUTH = 'Auth passphrase needs at least 8 characters.'
const NEED_PRIV = 'Privacy passphrase needs at least 8 characters.'

type V3Credential = Extract<SnmpCredential, { version: 'v3' }>

// A v2c credential with the community string a test passes in.
const v2cCredential = (community: string): SnmpCredential => ({ id: 'c1', version: 'v2c', community })

// A complete v3 credential. A test passes only the fields it wants to change.
const v3Credential = (change: Partial<V3Credential> = {}): SnmpCredential => ({
  id: 'u1',
  version: 'v3',
  user: 'nr-poller',
  authProtocol: 'SHA',
  authPassphrase: 'auth-pass-1',
  privProtocol: 'AES',
  privPassphrase: 'priv-pass-1',
  ...change,
})

// What is wrong with a v3 credential that is complete except for the fields passed in.
const v3Problem = (change: Partial<V3Credential>): string | null => credentialProblem(v3Credential(change))

test('new credentials start empty with SHA and AES', () => {
  expect(newCredential('cred-1', 'v2c')).toStrictEqual({ id: 'cred-1', version: 'v2c', community: '' })
  expect(newCredential('cred-2', 'v3')).toStrictEqual({
    id: 'cred-2',
    version: 'v3',
    user: '',
    authProtocol: 'SHA',
    authPassphrase: '',
    privProtocol: 'AES',
    privPassphrase: '',
  })

  // They are saved as JSON, so a round trip through JSON must not change them.
  for (const c of [newCredential('a', 'v2c'), newCredential('b', 'v3')]) {
    expect(JSON.parse(JSON.stringify(c))).toStrictEqual(c)
  }
})

test('explains what a credential is missing', () => {
  // v2c needs the community string, and a name made only of spaces is still missing.
  expect(credentialProblem(newCredential('c1', 'v2c'))).toBe(NEED_COMMUNITY)
  expect(credentialProblem(v2cCredential('   '))).toBe(NEED_COMMUNITY)
  expect(credentialProblem(v2cCredential('\t \n'))).toBe(NEED_COMMUNITY)

  // v3 is checked in order: the user name, then the auth passphrase, then the privacy passphrase.
  // Each case below is missing its own field and everything after it, so the first one is reported.
  expect(credentialProblem(newCredential('u1', 'v3'))).toBe(NEED_USER)
  expect(v3Problem({ user: '   ', authPassphrase: '', privPassphrase: '' })).toBe(NEED_USER)
  expect(v3Problem({ authPassphrase: '', privPassphrase: '' })).toBe(NEED_AUTH)
  expect(v3Problem({ privPassphrase: '' })).toBe(NEED_PRIV)

  // A passphrase of 7 characters is too short, in either field.
  expect(v3Problem({ authPassphrase: '1234567' })).toBe(NEED_AUTH)
  expect(v3Problem({ privPassphrase: '1234567' })).toBe(NEED_PRIV)
  expect(v3Problem({ authPassphrase: '1234567', privPassphrase: '1234567' })).toBe(NEED_AUTH)
})

test('a complete credential has no problem', () => {
  expect(credentialProblem(v2cCredential('acme-ro-7Rq2'))).toBeNull()
  expect(credentialProblem(v3Credential())).toBeNull()

  // Names are trimmed before the check, so spaces around a real name do no harm.
  expect(credentialProblem(v2cCredential('  public  '))).toBeNull()
  expect(v3Problem({ user: '  nr-poller  ' })).toBeNull()

  // Passphrases are counted as typed, never trimmed: 8 characters is enough, spaces included.
  // 'abcd    ' would be 4 characters if it were trimmed.
  expect(v3Problem({ authPassphrase: '12345678', privPassphrase: 'abcd    ' })).toBeNull()

  // Any auth protocol goes with any privacy protocol.
  for (const authProtocol of AUTH_PROTOCOLS) {
    for (const privProtocol of PRIV_PROTOCOLS) {
      expect(v3Problem({ authProtocol, privProtocol }), `${authProtocol} + ${privProtocol}`).toBeNull()
    }
  }
})

test('labels each version', () => {
  // Both read "SNMPv…", one spelling for the whole screen.
  expect(credentialLabel(newCredential('c1', 'v2c'))).toBe('SNMPv2c community')
  expect(credentialLabel(newCredential('c2', 'v3'))).toBe('SNMPv3 user')
  // The label follows the version, not what has been filled in.
  expect(credentialLabel(v2cCredential('acme-ro-7Rq2'))).toBe('SNMPv2c community')
  expect(credentialLabel(v3Credential())).toBe('SNMPv3 user')
})

// The pickers list the protocols in this order, and a saved credential is only kept if its protocol
// is on its list. Each list is built from a record keyed by its type, so a protocol added to the type
// and not to the record fails to compile. These pin what the lists hold now.
test('lists the auth protocols in order', () => {
  expect(AUTH_PROTOCOLS).toEqual(['SHA', 'SHA-256', 'SHA-512', 'MD5'])
})

test('lists the privacy protocols in order', () => {
  expect(PRIV_PROTOCOLS).toEqual(['AES', 'AES-256', 'DES'])
})

test('says where credentials are stored', () => {
  expect(CREDENTIALS_NOTE).toBe(
    'Credentials are stored encrypted in your New Relic account. New and replacement machines get them automatically.',
  )
})
