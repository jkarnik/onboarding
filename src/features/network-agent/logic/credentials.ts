// The SNMP credentials a customer lists for discovery. The agent tries them in the order
// listed, and each one is either a v2c community string or an SNMPv3 user. They are plain
// objects of strings, so they save as JSON.

export type AuthProtocol = 'SHA' | 'SHA-256' | 'SHA-512' | 'MD5'
export type PrivProtocol = 'AES' | 'AES-256' | 'DES'

// One credential to try. `id` tells the rows apart when the list is edited or reordered. An SNMPv3 one
// is either typed into New Relic (a user and its passphrases) or kept in a secret manager, where New
// Relic holds only the secret's name and the machines read the rest from there.
export type SnmpCredential =
  | { id: string; version: 'v2c'; community: string }
  | {
      id: string
      version: 'v3'
      user: string
      authProtocol: AuthProtocol
      authPassphrase: string
      privProtocol: PrivProtocol
      privPassphrase: string
    }
  | { id: string; version: 'v3'; secretName: string }

// An SNMPv3 credential kept in a secret manager.
export type SecretCredential = Extract<SnmpCredential, { secretName: string }>

// Whether a credential is kept in a secret manager. A community string never is.
export function inSecretManager(c: SnmpCredential): c is SecretCredential {
  return c.version === 'v3' && 'secretName' in c
}

// Where a credential is kept: in New Relic, encrypted in the customer's account, or in the customer's
// secret manager.
export type CredentialKeeping = 'new-relic' | 'secret-manager'

export function keptIn(c: SnmpCredential): CredentialKeeping {
  return inSecretManager(c) ? 'secret-manager' : 'new-relic'
}

// The protocols to choose from, in the order a picker lists them, which is the order the keys are
// written in. Each list is built from a record keyed by its type, so a protocol added to the type
// and left out of the record fails to compile. A list typed out by hand would still compile, and
// the picker and the check on saved credentials would quietly miss the new protocol.
const AUTH_PROTOCOL_MEMBERS: Record<AuthProtocol, true> = {
  SHA: true, 'SHA-256': true, 'SHA-512': true, MD5: true,
}
const PRIV_PROTOCOL_MEMBERS: Record<PrivProtocol, true> = { AES: true, 'AES-256': true, DES: true }

export const AUTH_PROTOCOLS: readonly AuthProtocol[] =
  Object.keys(AUTH_PROTOCOL_MEMBERS) as AuthProtocol[]
export const PRIV_PROTOCOLS: readonly PrivProtocol[] =
  Object.keys(PRIV_PROTOCOL_MEMBERS) as PrivProtocol[]

// The note shown with the credentials list. Credentials have no other place to be kept.
export const CREDENTIALS_NOTE =
  'Credentials are stored encrypted in your New Relic account. New and replacement machines get them automatically.'

// A new, empty credential of the version asked for. A v3 one starts on SHA and AES, kept in New Relic.
export function newCredential(id: string, version: SnmpCredential['version']): SnmpCredential {
  if (version === 'v2c') return { id, version, community: '' }
  return {
    id,
    version,
    user: '',
    authProtocol: 'SHA',
    authPassphrase: '',
    privProtocol: 'AES',
    privPassphrase: '',
  }
}

// The credential moved to where it is asked to be. Moving an SNMPv3 credential into a secret manager
// drops what was typed, since New Relic keeps none of it there, and moving it back starts it empty. Into
// the manager it starts with `secretName`, the name it had there before, which the screen remembers
// while the row is kept in New Relic, and blank when none is given. A community string, or a credential
// already there, comes back as it is.
export function keepCredential(
  c: SnmpCredential, where: CredentialKeeping, secretName = '',
): SnmpCredential {
  if (c.version === 'v2c' || keptIn(c) === where) return c
  return where === 'secret-manager' ? { id: c.id, version: 'v3', secretName } : newCredential(c.id, 'v3')
}

// SNMPv3 passphrases need at least this many characters.
const MIN_PASSPHRASE_LENGTH = 8

const NEED_COMMUNITY = 'Enter the community string.'
const NEED_SECRET = "Enter the secret's name."
const NEED_USER = 'Enter the user name.'
const NEED_AUTH = `Auth passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters.`
const NEED_PRIV = `Privacy passphrase needs at least ${MIN_PASSPHRASE_LENGTH} characters.`

// What a credential is missing, worded for the customer, or null when it is complete. Only the
// first problem is returned, and a v3 credential is checked in this order: user name, auth
// passphrase, privacy passphrase. A secret needs only its name. Names are trimmed, so spaces alone
// count as empty. Passphrases are counted as typed, because a space can be part of one.
export function credentialProblem(c: SnmpCredential): string | null {
  if (c.version === 'v2c') return c.community.trim() === '' ? NEED_COMMUNITY : null
  if (inSecretManager(c)) return c.secretName.trim() === '' ? NEED_SECRET : null
  if (c.user.trim() === '') return NEED_USER
  if (c.authPassphrase.length < MIN_PASSPHRASE_LENGTH) return NEED_AUTH
  if (c.privPassphrase.length < MIN_PASSPHRASE_LENGTH) return NEED_PRIV
  return null
}

const VERSION_LABEL: Record<SnmpCredential['version'], string> = {
  v2c: 'SNMPv2c community',
  v3: 'SNMPv3 user',
}

// What kind of credential this is, as shown on its row. Both labels spell the protocol "SNMPv…",
// the one spelling used on the screen. An SNMPv3 credential is "SNMPv3 user" wherever it is kept. Only
// the version is read, so a credential that is gone from step 2 can be named from what is left of it.
export function credentialLabel(c: Pick<SnmpCredential, 'version'>): string {
  return VERSION_LABEL[c.version]
}
