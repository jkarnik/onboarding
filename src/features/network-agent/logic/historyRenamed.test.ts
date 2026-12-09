import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { startMonitoring } from './golive'
import { setupHistory } from './history'
import { renameSetup } from './setups'
import { advance } from './simulation'
import { readyToStart, recorded } from './testStates'

// Giving a live setup another name, on the setup summary, is a version of its history (the `renamed`
// step of history.ts): "Renamed the setup to Plant 7". Each rename is one version. The tests run on the
// presenter's sample and use the reducer the summary page saves with (renameSetup).

beforeEach(() => localStorage.clear())

const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The last of a list.
const last = <T>(list: readonly T[]): T => list[list.length - 1]

// The sample up to the press of Start monitoring: a draft, which saves nothing. And the same once
// monitoring has started, with every change recorded as the store records it.
const draft = readyToStart()
const live = recorded(draft, startMonitoring)
const before = whats(live)

test('a rename adds a version, dated today, saved under its step', () => {
  const renamed = recorded(live, (s) => renameSetup(s, 'Plant 7'))

  expect(whats(renamed)).toEqual([...before, 'Renamed the setup to Plant 7'])
  expect(last(setupHistory(renamed))).toEqual({
    version: before.length + 1, what: 'Renamed the setup to Plant 7', when: 'today',
  })
  expect(last(renamed.history.versions)).toEqual({
    step: 'renamed', key: 'name', what: 'Renamed the setup to Plant 7', today: true,
  })
})

test('every rename is a version, and the same name again is none', () => {
  const first = recorded(live, (s) => renameSetup(s, 'Plant 7'))
  const again = recorded(first, (s) => renameSetup(s, 'Plant 7'))
  const second = recorded(first, (s) => renameSetup(s, 'Plant 8'))

  expect(whats(again)).toEqual(whats(first))
  expect(whats(second).slice(before.length)).toEqual([
    'Renamed the setup to Plant 7', 'Renamed the setup to Plant 8',
  ])
})

test('a name saved with spaces around it is worded without them', () => {
  const renamed = recorded(live, (s) => renameSetup(s, '  Plant 7 '))

  expect(last(whats(renamed))).toBe('Renamed the setup to Plant 7')
})

// A name that differs only in the spaces round it reads the same, so it is no new version.
test('a change of the spaces round the name is no version', () => {
  const renamed = recorded(live, (s) => renameSetup(s, 'Plant 7'))
  const spaced = recorded(renamed, (s) => renameSetup(s, ' Plant 7 '))

  expect(spaced.name).toBe(' Plant 7 ')
  expect(whats(spaced)).toEqual(whats(renamed))
})

// A draft keeps no log, and a rename in step 1 is no change to a setup that is monitoring nothing.
test('a rename before go live adds no version', () => {
  const renamed = recorded(draft, (s) => renameSetup(s, 'Plant 7'))

  expect(renamed.history.versions).toEqual([])
  expect(whats(renamed).join('\n')).not.toMatch(/Renamed/)
})

// The ticks and the other changes of a live setup make no version of the name they carry.
test('a change that is not a rename does not mention the name', () => {
  const renamed = recorded(live, (s) => renameSetup(s, 'Plant 7'))
  const after = recorded(renamed, advance)

  expect(whats(after)).toEqual(whats(renamed))
})
