import { AUTH_PROTOCOLS, PRIV_PROTOCOLS, type SnmpCredential } from '../logic/credentials'
import type { MonitorState } from '../types'
import { booleanOr, isOneOf, isRecord, nextSeqOr, stringOr } from './normalizeHelpers'

// The monitor part of the saved state: what the customer told us on step 2. The rules every
// normalizer follows are in normalize.ts.

// The credential a saved value stands for, built again from its known fields, or null when it is
// not whole. credentialProblem and credentialLabel trust the shape they are given, so a value with
// a field missing or of the wrong kind, or with a version or protocol that is not on the lists,
// would crash or mislead the screen. Fields that are not part of a credential are not kept.
function normalizeCredential(v: unknown): SnmpCredential | null {
  if (!isRecord(v)) return null
  const { id, version, community, user, authPassphrase, privPassphrase } = v
  if (typeof id !== 'string') return null
  if (version === 'v2c') return typeof community === 'string' ? { id, version, community } : null
  if (version !== 'v3') return null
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

export function normalizeMonitor(saved: unknown, initial: MonitorState): MonitorState {
  if (!isRecord(saved)) return initial
  const credentials = normalizeCredentials(saved.credentials, initial.credentials)
  return {
    targetsText: stringOr(saved.targetsText, initial.targetsText),
    neverScanText: stringOr(saved.neverScanText, initial.neverScanText),
    credentials,
    nextCredentialSeq: normalizeSeq(saved.nextCredentialSeq, initial.nextCredentialSeq, credentials),
    flow: booleanOr(saved.flow, initial.flow),
    syslog: booleanOr(saved.syslog, initial.syslog),
    // Step 2 no longer asks about the extra flow listener, so it is off whatever a save says. A save made
    // before the question went must not bring back a listener that nothing can turn off now.
    extraFlowListener: false,
    // The expected volumes are text as typed. They are kept as they are, even when they are not a
    // number: step 2 says what is wrong with one, which is better than the load dropping it.
    flowRate: stringOr(saved.flowRate, initial.flowRate),
    syslogRate: stringOr(saved.syslogRate, initial.syslogRate),
    traps: booleanOr(saved.traps, initial.traps),
  }
}
