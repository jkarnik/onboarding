import { expect, test } from 'vitest'
import type { HistoryState } from '../types'
import { normalizeHistory } from './normalizeHistory'

// What a save falls back on is a copy of the versions in `initial`, so the state that loads and the
// one `initial` came from never share a list or a version. The store tests load with an `initial`
// that has no versions, so the rows here use one that has, to show that it is `initial`'s that are
// taken.
const INITIAL: HistoryState = {
  versions: [
    { step: 'installed', key: 'installed', what: 'Installed the agent on nyc-netagent-01', today: false },
  ],
}

test.each<[string, unknown]>([
  ['nothing', undefined],
  ['null', null],
  ['text', 'x'],
  ['a number', 5],
  ['a bare list of versions', INITIAL.versions],
  ['an object with no versions', {}],
  ['an object with versions that are not a list', { versions: 'x' }],
])('%s takes the versions of initial, as a copy', (_what, saved) => {
  const loaded = normalizeHistory(saved, INITIAL)

  expect(loaded).toEqual(INITIAL)
  expect(loaded.versions).not.toBe(INITIAL.versions)
  expect(loaded.versions[0]).not.toBe(INITIAL.versions[0])
})

// A list that is saved is the saved history, even when it is empty: none of initial's is added to it.
test('a saved list of versions takes none of initial', () => {
  expect(normalizeHistory({ versions: [] }, INITIAL)).toEqual({ versions: [] })
})

// The entries a JSON save cannot hold are still entries that are not versions, and none of them
// throws.
test('entries that are undefined, or lists, are dropped without throwing', () => {
  const saved = { versions: [undefined, [], [[]], () => 1, NaN, ...INITIAL.versions] }

  expect(normalizeHistory(saved, { versions: [] })).toEqual(INITIAL)
})
