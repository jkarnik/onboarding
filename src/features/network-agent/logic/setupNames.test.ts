import { expect, test } from 'vitest'
import { defaultSetupName, nameKey, setupId, setupIdNumber } from './setupNames'

// The first setup is the production one, the second the lab, and the rest are numbered. The dash is
// an en dash with a space either side, as in the account names.
test('defaultSetupName gives Production, Lab, then numbered names', () => {
  expect(defaultSetupName(1)).toBe('Acme Retail – Production')
  expect(defaultSetupName(2)).toBe('Acme Retail – Lab')
  expect(defaultSetupName(3)).toBe('Acme Retail – Setup 3')
  expect(defaultSetupName(12)).toBe('Acme Retail – Setup 12')
})

test('setupId makes setup-N, and setupIdNumber reads the N back', () => {
  expect(setupId(1)).toBe('setup-1')
  expect(setupId(12)).toBe('setup-12')
  expect(setupIdNumber(setupId(7))).toBe(7)
})

test('setupIdNumber reads setup-N', () => {
  expect(setupIdNumber('setup-1')).toBe(1)
  expect(setupIdNumber('setup-12')).toBe(12)
  expect(setupIdNumber('setup-999999999999999')).toBe(999999999999999) // 15 digits, the most that counts
})

// A whole number from 1, with no leading zero and nothing around the id. Anything that is not text
// reads as no id too, because a saved value can be anything.
test.each<[what: string, id: unknown]>([
  ['zero', 'setup-0'],
  ['a leading zero', 'setup-01'],
  ['no number', 'setup-'],
  ['another name', 'lab'],
  ['a number', 7],
  ['a negative number', 'setup--1'],
  ['a plus sign', 'setup-+1'],
  ['a fraction', 'setup-1.5'],
  ['an exponent', 'setup-1e3'],
  ['another case', 'Setup-1'],
  ['a space before', ' setup-1'],
  ['a space after', 'setup-1 '],
  ['a new line after', 'setup-1\n'],
  ['16 digits, too many to add to', 'setup-1234567890123456'],
  ['null', null],
  ['nothing', undefined],
  ['an object', { id: 'setup-1' }],
])('setupIdNumber reads %s as no id', (_what, id) => {
  expect(setupIdNumber(id)).toBeNull()
})

// Two names are the same when they differ only in the case of their letters and in the spaces round
// them. The account normalizer and the check on a name the customer types both compare by this key.
test('nameKey ignores the case of the letters and the spaces round a name', () => {
  expect(nameKey('  Acme Retail – Lab ')).toBe('acme retail – lab')
  expect(nameKey('ACME RETAIL – LAB')).toBe(nameKey('Acme Retail – Lab'))
  // The spaces inside a name still tell two names apart.
  expect(nameKey('Lab  bench')).not.toBe(nameKey('Lab bench'))
})
