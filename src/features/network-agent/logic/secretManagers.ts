import type { SecretManagerKind } from '../types'

// The secret managers a customer can keep an SNMPv3 credential in, instead of typing it into New
// Relic. Community strings are always kept in New Relic.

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
