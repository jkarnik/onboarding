import { expect, test } from 'vitest'
import { setOverride } from '../logic/polling'
import { nameKey } from '../logic/setupNames'
import type { CustomizedProfile, NetworkAgentAccount, NetworkAgentState } from '../types'
import { initialAccount, initialState } from './initialState'
import { normalizeAccount } from './normalizeAccount'

// The store reads what was saved back from text and gives it to normalizeAccount with a fresh
// initialAccount(), so the tests load a save the same way.
function load(saved: unknown): NetworkAgentAccount {
  return normalizeAccount(JSON.parse(JSON.stringify(saved)), initialAccount())
}

// A profile the customer changed in the editor: what the editor saved, and the counts worked out
// when it was saved.
const RUCKUS: CustomizedProfile = {
  selection: {
    version: 1,
    device: 'RUCKUS ICX 7150-48P',
    sys_object_id: '',
    selected_oids: [],
    extends: ['_general/if-mib.yml'],
    static_tags: [{ tag: 'site', value: 'dal' }],
  },
  metrics: 111,
  customMetrics: 1,
}

// A setup as the account keeps it: the first one, with the id and the name a test gives it.
function setupOf(id: string, name: string, more: Partial<NetworkAgentState> = {}): NetworkAgentState {
  return { ...initialState(), id, name, ...more }
}

// Round 1 saved the one setup alone: no id, no name, no list of setups, no polling of its own, and
// the profiles the customer changed inside it, beside the interval they set for one profile.
function roundOneSave(): Record<string, unknown> {
  const save: Record<string, unknown> = {
    ...initialState(),
    status: 'live',
    profiles: { customized: { 'ruckus-icx': RUCKUS }, polling: { 'ruckus-icx': 120 } },
  }
  delete save.id
  delete save.name
  delete save.polling
  return save
}

test('a round-1 save loads as the first setup, its customized profiles shared', () => {
  const account = load(roundOneSave())

  expect(account.setups).toHaveLength(1)
  expect(account.setups[0]).toMatchObject({
    id: 'setup-1', name: 'Acme Retail – Production', status: 'live',
  })
  expect(account.setups[0].profiles.customized).toEqual({})
  expect(account.localProfiles).toEqual({ 'ruckus-icx': RUCKUS })
  expect(account.pickedId).toBe('setup-1')
  expect(account.nextSetupSeq).toBe(2)
})

// The interval round 1 kept for a profile beside its profiles is an SNMP override of the setup now.
test('a round-1 save loads its profile interval as an override of the setup', () => {
  const [setup] = load(roundOneSave()).setups

  expect(setup.profiles).toEqual({ customized: {} })
  expect(setup.polling).toEqual({
    defaults: initialState().polling.defaults, overrides: { 'ruckus-icx': { snmp: 120 } }, offlineAfter: 3,
  })
})

test('keeps a valid account as it is', () => {
  const valid: NetworkAgentAccount = {
    setups: [
      setupOf('setup-1', 'Acme Retail – Production', { status: 'live' }),
      setupOf('setup-3', 'Lab bench'),
    ],
    pickedId: 'setup-3',
    nextSetupSeq: 4,
    localProfiles: { 'ruckus-icx': RUCKUS },
  }

  expect(load(valid)).toStrictEqual(valid)
})

// A hand-edited save: two setups share an id, a third has none that reads, a name repeats another in
// other letters and spaces, one is blank, and the picked setup is not there.
const REPEATS = {
  setups: [
    { id: 'setup-2', name: 'A' },
    { id: 'setup-2', name: 'a ' },
    { id: 'bad', name: '' },
  ],
  pickedId: 'nope',
}

test('repairs ids, names and the picked setup', () => {
  const account = load(REPEATS)

  expect(account.setups.map((s) => s.id)).toEqual(['setup-2', 'setup-3', 'setup-4'])
  expect(account.setups.map((s) => s.name)).toEqual([
    'A', 'Acme Retail – Setup 3', 'Acme Retail – Setup 4',
  ])
  expect(account.pickedId).toBe('setup-2')
  expect(account.nextSetupSeq).toBe(5)
})

// The second setup is the lab one, so its own number would give the name the first has already.
const LAB_TWICE = {
  setups: [
    { id: 'setup-1', name: 'Acme Retail – Lab' },
    { id: 'setup-2', name: 'acme retail – lab' },
  ],
}

test('a repeated name whose default is taken gets the id after it', () => {
  expect(load(LAB_TWICE).setups.map((s) => s.name)).toEqual([
    'Acme Retail – Lab', 'Acme Retail – Lab (setup-2)',
  ])
})

// Each row is a one-value tuple, so a row that is itself a list is given to the test as one value.
test.each<[setups: unknown]>([
  [[]],
  [[1, 'x']],
])('a save with no usable setups loads as one empty setup: %j', (setups) => {
  expect(load({ setups })).toStrictEqual(initialAccount())
})

// Every field is the wrong kind, and the one setup is an empty object.
const JUNK = { setups: [{}], pickedId: 4, nextSetupSeq: 'x', localProfiles: 5 }

test('junk in every field still loads', () => {
  const account = load(JUNK)

  // The setup has no mode, so it loads as advanced, not as the simple a new setup starts at.
  expect(account.setups).toStrictEqual([{ ...initialState(), mode: 'advanced' }])
  expect(account.pickedId).toBe('setup-1')
  expect(account.nextSetupSeq).toBe(2)
  expect(account.localProfiles).toEqual({})
})

test('the counter stays past every id', () => {
  expect(load({ setups: [{ id: 'setup-7' }], nextSetupSeq: 3 }).nextSetupSeq).toBe(8)
  expect(load({ setups: [{ id: 'setup-7' }], nextSetupSeq: 10 }).nextSetupSeq).toBe(10)
})

// Alone, a setup with an id that does not read comes out as setup-1. That does not make it the setup
// that has the id, so the one that really has it keeps it and the other gets the next one.
test('a setup with a bad id does not take setup-1 from the setup that has it', () => {
  const account = load({ setups: [{ id: 'bad', name: 'Lab' }, { id: 'setup-1', name: 'Plant' }] })

  expect(account.setups.map((s) => [s.id, s.name])).toEqual([['setup-2', 'Lab'], ['setup-1', 'Plant']])
  expect(account.pickedId).toBe('setup-2')
})

// The per-setup repair puts the first setup's name in place of a blank one, so the account decides
// from the saved text that the name was blank, and names the setup for its own number.
test.each<[what: string, name: unknown]>([
  ['an empty name', ''],
  ['only spaces', '   '],
  ['a tab and a new line', '\t\n'],
  ['no name', undefined],
  ['a number', 7],
  ['null', null],
])('%s is blank, so the setup is named for its own number', (_what, name) => {
  const account = load({ setups: [{ id: 'setup-1', name: 'Plant' }, { id: 'setup-3', name }] })

  expect(account.setups.map((s) => s.name)).toEqual(['Plant', 'Acme Retail – Setup 3'])
})

// `setup-007` has a leading zero, so it is not an id, though seqPastIds would count it as 7. The ids
// are repaired first, and the counter is taken from the ones they come out as.
test('the counter is taken from the repaired ids', () => {
  const alone = load({ setups: [{ id: 'setup-007' }] })
  const beside = load({ setups: [{ id: 'setup-007' }, { id: 'setup-3' }] })

  expect(alone.setups.map((s) => s.id)).toEqual(['setup-1'])
  expect(alone.nextSetupSeq).toBe(2)
  expect(beside.setups.map((s) => s.id)).toEqual(['setup-4', 'setup-3'])
  expect(beside.nextSetupSeq).toBe(5)
})

test('a name is kept as it was typed', () => {
  const account = load({ setups: [{ id: 'setup-1', name: ' Plant 7 ' }] })

  expect(account.setups[0].name).toBe(' Plant 7 ')
})

// The account holds the one copy of the customized profiles, in localProfiles. A setup that is saved
// with some of its own keeps its polling and loses the profiles.
test('keeps no customized profiles in a setup, and the local ones from the account', () => {
  const profiles = { customized: { 'ruckus-icx': RUCKUS } }
  const { polling } = setOverride(initialState(), 'ruckus-icx', 'snmp', 30)
  const account = load({
    setups: [setupOf('setup-1', 'Lab', { profiles, polling })],
    localProfiles: { 'northlink-lte-200': RUCKUS },
  })

  expect(account.setups[0].profiles).toEqual({ customized: {} })
  expect(account.setups[0].polling).toEqual(polling)
  expect(account.localProfiles).toEqual({ 'northlink-lte-200': RUCKUS })
})

// A save with no list of setups is a round-1 save, whatever else the `setups` key holds.
test.each<[what: string, setups: unknown]>([
  ['no list', undefined],
  ['null', null],
  ['text', 'x'],
  ['a number', 5],
  ['an object', { 0: { id: 'setup-3' } }],
])('a save whose setups are %s is read as the one setup of round 1', (_what, setups) => {
  const account = load({ ...roundOneSave(), setups })

  expect(account.setups).toHaveLength(1)
  expect(account.setups[0]).toMatchObject({ id: 'setup-1', status: 'live' })
  expect(account.localProfiles).toEqual({ 'ruckus-icx': RUCKUS })
})

// A name that repeats another, whose default is taken, and whose default with its id after it is
// taken too, gets the id after it again, so that no two setups share a name.
test('a repeated name keeps getting its id until no setup has it', () => {
  const account = load({
    setups: [
      { id: 'setup-1', name: 'Acme Retail – Setup 3 (setup-3)' },
      { id: 'setup-2', name: 'Acme Retail – Setup 3' },
      { id: 'setup-3', name: 'ACME RETAIL – SETUP 3' },
    ],
  })

  expect(account.setups[2].name).toBe('Acme Retail – Setup 3 (setup-3) (setup-3)')
})

// Names are repaired in two passes, the typed names first, so a name that was typed is never given up
// for one that was made up. Here setup-2 has no name, so its own number would name it for the lab,
// and setup-3, after it, has typed that name in other letters with spaces round it.
const TYPED_AFTER_BLANK = {
  setups: [
    { id: 'setup-1', name: 'Plant' },
    { id: 'setup-2', name: '' },
    { id: 'setup-3', name: ' acme retail – lab ' },
  ],
}

test('a typed name is never replaced by a generated one', () => {
  const account = load(TYPED_AFTER_BLANK)

  // Setup-3 keeps what it typed, letters and spaces too. It is setup-2, which has no name, that gets
  // its id after the default.
  expect(account.setups.map((s) => s.name)).toEqual([
    'Plant', 'Acme Retail – Lab (setup-2)', ' acme retail – lab ',
  ])
})

// Setup-2 and setup-4 repeat setup-1's name in other letters and with spaces round it. The name
// setup-2 would be given, the lab's, is one that setup-3 has typed.
const REPEATS_BESIDE_TYPED = {
  setups: [
    { id: 'setup-1', name: 'Plant' },
    { id: 'setup-2', name: ' PLANT' },
    { id: 'setup-3', name: 'acme retail – lab' },
    { id: 'setup-4', name: 'plant ' },
  ],
}

test('a repeat keeps the first and renames the later', () => {
  const account = load(REPEATS_BESIDE_TYPED)

  expect(account.setups.map((s) => s.name)).toEqual([
    'Plant', 'Acme Retail – Lab (setup-2)', 'acme retail – lab', 'Acme Retail – Setup 4',
  ])
})

// Setups 1, 4 and 5 have no usable name: spaces, none saved, and null. The default for setup-1 and for
// setup-4 is a name that another setup has typed, setup-2 after setup-1 and setup-3 before setup-4.
// Nothing is in the way of setup-5's.
const BLANKS_BESIDE_TYPED = {
  setups: [
    { id: 'setup-1', name: ' ' },
    { id: 'setup-2', name: 'acme retail – production' },
    { id: 'setup-3', name: 'Acme Retail – Setup 4' },
    { id: 'setup-4' },
    { id: 'setup-5', name: null },
  ],
}

test('blank names get unused generated ones', () => {
  const names = load(BLANKS_BESIDE_TYPED).setups.map((s) => s.name)

  expect(names).toEqual([
    'Acme Retail – Production (setup-1)', 'acme retail – production', 'Acme Retail – Setup 4',
    'Acme Retail – Setup 4 (setup-4)', 'Acme Retail – Setup 5',
  ])
  // However the names were typed, no two setups have the same one.
  expect(new Set(names.map(nameKey)).size).toBe(names.length)
})

// What loads is saved, and the next load runs it through here again, so an account that was repaired
// has to come back as it is.
test.each<[what: string, saved: unknown]>([
  ['repeated ids and names', REPEATS],
  ['a repeated name whose default is taken', LAB_TWICE],
  ['a typed name after a blank one', TYPED_AFTER_BLANK],
  ['repeats beside a typed name', REPEATS_BESIDE_TYPED],
  ['blank names beside typed ones', BLANKS_BESIDE_TYPED],
  ['junk in every field', JUNK],
  ['a round-1 save', roundOneSave()],
])('an account repaired for %s loads again as it is', (_what, saved) => {
  const repaired = load(saved)

  expect(load(repaired)).toStrictEqual(repaired)
})
