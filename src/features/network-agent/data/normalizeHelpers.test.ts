import { expect, test } from 'vitest'
import { namesOr, nextSeqOr } from './normalizeHelpers'

// Two ids, so a counter has to be 6 or more to be past them.
const IDS = ['rule-3', 'rule-5']

// The counter of a loaded slice: the saved one when it is a whole number from 1 up, else `initial`,
// and either way past every `<prefix>-<n>` id. The store tests only ever load with an `initial`
// of 1, so the rows here use others to show it is `initial` that is taken.
test.each<[what: string, saved: unknown, initial: number, ids: string[], loads: number]>([
  ['a counter past the ids is kept', 40, 1, IDS, 40],
  ['a counter just past the ids is kept', 6, 1, IDS, 6],
  ['a counter behind the ids moves past them', 2, 1, IDS, 6],
  ['a counter with no ids is kept', 9, 3, [], 9],
  ['a counter of 1 is kept', 1, 3, [], 1],
  ['no counter takes initial', undefined, 3, [], 3],
  ['null takes initial', null, 3, [], 3],
  ['text takes initial', '9', 3, [], 3],
  ['0 takes initial', 0, 3, [], 3],
  ['-0 takes initial', -0, 3, [], 3],
  ['a negative number takes initial', -2, 3, [], 3],
  ['a fraction takes initial', 2.5, 3, [], 3],
  ['infinity takes initial', Infinity, 3, [], 3],
  ['a number too large to count on takes initial', 1e300, 3, [], 3],
  ['initial moves past the ids too', 'x', 3, IDS, 6],
  ['ids of another prefix do not count', 'x', 3, ['cred-9'], 3],
  ['an initial below 1 comes out as 1', 'x', 0, [], 1],
])('nextSeqOr: %s', (_what, saved, initial, ids, loads) => {
  expect(nextSeqOr(saved, initial, ids, 'rule')).toBe(loads)
})

test('nextSeqOr counts the ids of the prefix it is given', () => {
  const ids = ['cred-9', 'rule-3']

  expect(nextSeqOr(1, 1, ids, 'cred')).toBe(10)
  expect(nextSeqOr(1, 1, ids, 'rule')).toBe(4)
})

// The names a saved list stands for. Each entry is a name or is dropped, and a name listed twice is
// kept once, where it first is. `initial` is taken only when what was saved is not a list. The store
// tests only ever load with an `initial` of [], so the rows here use another to show it is taken.
const NOBODY_YET = ['nyc-netagent-09']

test.each<[what: string, saved: unknown, names: string[]]>([
  ['names are kept, in their order', ['b', 'a', 'c'], ['b', 'a', 'c']],
  ['an empty list stays empty, and does not take initial', [], []],
  ['entries that are not text are dropped', ['a', 7, null, true, [], {}, 'b'], ['a', 'b']],
  ['empty text is not a name, so it is dropped', ['a', '', 'b'], ['a', 'b']],
  ['a name listed twice is kept once, where it first is', ['b', 'a', 'b', 'c', 'a'], ['b', 'a', 'c']],
  ['a list of nothing but entries that are not names is empty', [7, '', null], []],
  [
    'names an object already has are only names',
    ['__proto__', 'toString', '__proto__'],
    ['__proto__', 'toString'],
  ],
  ['nothing saved takes initial', undefined, NOBODY_YET],
  ['null takes initial', null, NOBODY_YET],
  ['text takes initial', 'a', NOBODY_YET],
  ['an object takes initial', { 0: 'a' }, NOBODY_YET],
])('namesOr: %s', (_what, saved, names) => {
  expect(namesOr(saved, NOBODY_YET)).toEqual(names)
})
