import { expect, test } from 'vitest'
import { SECRET_MANAGERS, SECRET_MANAGER_LABELS, isSecretManagerKind } from './secretManagers'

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
