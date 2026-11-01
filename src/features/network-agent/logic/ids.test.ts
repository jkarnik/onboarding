import { expect, test } from 'vitest'
import { seqPastIds } from './ids'

// The first counter value past every `<prefix>-<n>` id: 1 when none counts, else the largest n + 1.
test.each<[what: string, ids: string[], prefix: string, past: number]>([
  ['no ids', [], 'rule', 1],
  ['one id', ['rule-7'], 'rule', 8],
  ['ids of another prefix, and an id with no number', ['rule-x', 'cred-3'], 'rule', 1],
  ['the same ids under one prefix', ['cred-3', 'rule-7'], 'cred', 4],
  ['the same ids under the other prefix', ['cred-3', 'rule-7'], 'rule', 8],
  ['gaps in the numbers', ['rule-1', 'rule-5', 'rule-2'], 'rule', 6],
  ['any order', ['rule-7', 'rule-2', 'rule-9', 'rule-4'], 'rule', 10],
  ['a repeated id', ['rule-3', 'rule-3'], 'rule', 4],
  ['leading zeros', ['rule-007'], 'rule', 8],
  ['15 digits, the most that counts', ['rule-999999999999999'], 'rule', 1e15],
  ['16 digits, too many to add to', ['rule-1234567890123456'], 'rule', 1],
  ['text after the prefix', ['rule-5x', 'rule-', 'rule-4-1', 'rule--3', 'rule-+3'], 'rule', 1],
  ['another case, text before, another dash', ['Rule-40', 'xrule-9', 'rule_9'], 'rule', 1],
  ['a space or a new line around the id', [' rule-9', 'rule-9 ', 'rule-9\n'], 'rule', 1],
  ['a prefix that is text, not a pattern', ['rule-9', 'r.le-2'], 'r.le', 3],
])('seqPastIds: %s', (_what, ids, prefix, past) => {
  expect(seqPastIds(ids, prefix)).toBe(past)
})
