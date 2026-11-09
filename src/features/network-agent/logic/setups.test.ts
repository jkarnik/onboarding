import { expect, test } from 'vitest'
import { initialAccount, initialState } from '../data/initialState'
import { normalizeAccount } from '../data/normalizeAccount'
import type { CustomizedProfile, NetworkAgentAccount, NetworkAgentState } from '../types'
import { setOverride } from './polling'
import {
  deleteSetup, pickSetup, pickedSetup, renameSetup, setupNameProblem, setupView, startNewSetup,
  withSetup,
} from './setups'

// A profile the customer changed in the editor: what the editor saved, and the counts worked out
// when it was saved.
const profileOf = (device: string, metrics: number): CustomizedProfile => ({
  selection: {
    version: 1, device, sys_object_id: '', selected_oids: [], extends: [], static_tags: [],
  },
  metrics,
  customMetrics: 0,
})
const RUCKUS = profileOf('RUCKUS ICX 7150-48P', 111)
const NORTHLINK = profileOf('Northlink LTE 200', 40)

// A setup as the account stores it: the first one, with the id and the name a test gives it. Its
// `profiles.customized` is empty, because the account keeps the one copy of those.
function setupOf(
  id: string,
  name: string,
  more: Partial<NetworkAgentState> = {},
): NetworkAgentState {
  return { ...initialState(), id, name, ...more }
}

// Two setups, the lab one picked, and a profile of the customer's that both can use. It is built
// directly so these tests don't depend on the functions they test.
function twoSetups(): NetworkAgentAccount {
  return {
    setups: [
      setupOf('setup-1', 'Acme Retail – Production', { status: 'live', currentStep: 'go-live' }),
      setupOf('setup-2', 'Acme Retail – Lab', { status: 'setup', currentStep: 'monitor' }),
    ],
    pickedId: 'setup-2',
    nextSetupSeq: 3,
    localProfiles: { 'ruckus-icx': RUCKUS },
  }
}

// Three setups with the last one picked, so the first one left after it is deleted is not the one
// beside it.
function threeSetups(): NetworkAgentAccount {
  const a = twoSetups()
  return {
    ...a,
    setups: [...a.setups, setupOf('setup-3', 'Acme Retail – Setup 3', { status: 'setup' })],
    pickedId: 'setup-3',
    nextSetupSeq: 4,
  }
}

test('pickedSetup is the setup the account picked', () => {
  const a = twoSetups()

  expect(pickedSetup(a)).toBe(a.setups[1])
  expect(pickedSetup({ ...a, pickedId: 'setup-1' })).toBe(a.setups[0])
})

// The account always picks one of its setups. This is for an account that somehow does not.
test('pickedSetup is the first setup when the picked id names none', () => {
  const a = twoSetups()

  expect(pickedSetup({ ...a, pickedId: 'setup-9' })).toBe(a.setups[0])
})

test("setupView shows the account's local profiles", () => {
  const a = twoSetups()
  const lab = setOverride(a.setups[1], 'ruckus-icx', 'snmp', 300)
  const view = setupView(a, lab)

  expect(view.profiles.customized).toBe(a.localProfiles)
  expect(view.polling).toEqual({ ...lab.polling, overrides: { 'ruckus-icx': { snmp: 300 } } })
  expect(view).toEqual({ ...lab, profiles: { customized: { 'ruckus-icx': RUCKUS } } })
  expect(lab.profiles.customized).toEqual({}) // the stored setup is not changed
})

test('withSetup writes a view back and shares its local profiles', () => {
  const a = twoSetups()
  const view = setupView(a, a.setups[1])
  const customized = { ...view.profiles.customized, 'northlink-lte-200': NORTHLINK }
  const changed = renameSetup(
    { ...setOverride(view, 'ruckus-icx', 'snmp', 120), profiles: { customized } },
    'Lab bench',
  )
  const written = withSetup(a, changed)

  // The setup is renamed and keeps its own polling override. It is stored with no profiles of its
  // own, because the account keeps them.
  expect(written.setups[1]).toEqual({
    ...a.setups[1],
    name: 'Lab bench',
    profiles: { customized: {} },
    polling: { ...a.setups[1].polling, overrides: { 'ruckus-icx': { snmp: 120 } } },
  })
  expect(written.localProfiles).toEqual({ 'ruckus-icx': RUCKUS, 'northlink-lte-200': NORTHLINK })
  // The other setup is the object it was, and the rest of the account is as it was.
  expect(written.setups).toHaveLength(2)
  expect(written.setups[0]).toBe(a.setups[0])
  expect(written).toMatchObject({ pickedId: 'setup-2', nextSetupSeq: 3 })
  expect(a).toEqual(twoSetups()) // the account that went in is not changed
})

// The store shows the picked setup as its view and writes back whatever the logic returns, so a
// view that nobody changed has to come back as the setup it was made from.
test('withSetup of a view nobody changed gives back an equal account', () => {
  const a = twoSetups()

  expect(withSetup(a, setupView(a, a.setups[0]))).toEqual(a)
  expect(withSetup(a, setupView(a, a.setups[1]))).toEqual(a)
})

// A view of a setup that is not in the account has no setup to replace, and its profiles are not
// the account's to take.
test('withSetup ignores a view whose setup is not in the account', () => {
  const a = twoSetups()
  const stranger = setupOf('setup-9', 'Not here', {
    profiles: { customized: { 'northlink-lte-200': NORTHLINK } },
  })

  expect(withSetup(a, stranger)).toBe(a)
})

test('startNewSetup starts the empty setup first', () => {
  const started = startNewSetup(initialAccount())

  expect(started.setups).toEqual([{ ...initialState(), status: 'setup', currentStep: 'install' }])
  expect(started.pickedId).toBe('setup-1')
  expect(started.nextSetupSeq).toBe(2) // no new id was taken
})

test('startNewSetup adds a setup once the first has started', () => {
  const first = startNewSetup(initialAccount())
  const second = startNewSetup(first)

  expect(second.setups).toHaveLength(2)
  expect(second.setups[0]).toBe(first.setups[0]) // the first setup is the object it was
  expect(second.setups[1]).toEqual({
    ...initialState(),
    id: 'setup-2',
    name: 'Acme Retail – Lab',
    status: 'setup',
    currentStep: 'install',
  })
  expect(second.pickedId).toBe('setup-2')
  expect(second.nextSetupSeq).toBe(3)

  const third = startNewSetup(second)

  expect(third.setups.map(({ id, name }) => [id, name])).toEqual([
    ['setup-1', 'Acme Retail – Production'],
    ['setup-2', 'Acme Retail – Lab'],
    ['setup-3', 'Acme Retail – Setup 3'],
  ])
  expect(third.setups[2]).toMatchObject({ status: 'setup', currentStep: 'install' })
  expect(third.pickedId).toBe('setup-3')
  expect(third.nextSetupSeq).toBe(4)
})

// Only an empty setup is started in place of adding one. This one is not the first and not picked.
test('startNewSetup starts an empty setup wherever it is, and picks it', () => {
  const a: NetworkAgentAccount = {
    setups: [
      setupOf('setup-1', 'Acme Retail – Production', { status: 'live' }),
      setupOf('setup-2', 'Lab'),
    ],
    pickedId: 'setup-1',
    nextSetupSeq: 3,
    localProfiles: {},
  }
  const started = startNewSetup(a)

  expect(started.setups).toHaveLength(2)
  expect(started.setups[0]).toBe(a.setups[0])
  expect(started.setups[1]).toEqual({ ...a.setups[1], status: 'setup', currentStep: 'install' })
  expect(started.pickedId).toBe('setup-2')
  expect(started.nextSetupSeq).toBe(3)
  expect(a.setups[1].status).toBe('empty') // the account that went in is not changed
})

// The customer can name a setup what the next one would be called, and the check allows it. The
// setup added then is not given that name too: it gets the default with its id after it, which is
// also the name the account keeps for it when it loads.
test.each(['Acme Retail – Lab', ' acme retail – LAB '])(
  'startNewSetup never gives the new setup a name in use: the first is called %j',
  (typed) => {
    const first = startNewSetup(initialAccount())
    const renamed = withSetup(first, renameSetup(setupView(first, first.setups[0]), typed))
    const added = startNewSetup(renamed)

    expect(added.setups.map(({ id, name }) => [id, name])).toEqual([
      ['setup-1', typed],
      ['setup-2', 'Acme Retail – Lab (setup-2)'],
    ])
    const loaded = normalizeAccount(JSON.parse(JSON.stringify(added)), initialAccount())
    expect(loaded.setups.map(({ name }) => name)).toEqual(added.setups.map(({ name }) => name))
  },
)

test('pickSetup picks a known setup and ignores an unknown one', () => {
  const a = twoSetups()

  expect(pickSetup(a, 'setup-1')).toEqual({ ...a, pickedId: 'setup-1' })
  expect(pickSetup(a, 'setup-9')).toBe(a)
  expect(pickSetup(a, 'setup-2')).toBe(a) // it is picked already
})

test('deleting the picked setup picks the first remaining one', () => {
  const a = threeSetups()
  const after = deleteSetup(a, 'setup-3')

  expect(after.setups).toHaveLength(2)
  expect(after.setups[0]).toBe(a.setups[0])
  expect(after.setups[1]).toBe(a.setups[1])
  expect(after.pickedId).toBe('setup-1')
  // Ids are not used again and the profiles belong to the account, so neither goes with the setup.
  expect(after.nextSetupSeq).toBe(4)
  expect(after.localProfiles).toBe(a.localProfiles)
})

test('deleting another setup keeps the picked one', () => {
  const a = threeSetups()
  const after = deleteSetup(a, 'setup-1')

  expect(after.setups).toEqual([a.setups[1], a.setups[2]])
  expect(after.pickedId).toBe('setup-3')
})

test('deleting the last setup starts afresh', () => {
  const only: NetworkAgentAccount = {
    setups: [setupOf('setup-4', 'Lab bench', { status: 'live' })],
    pickedId: 'setup-4',
    nextSetupSeq: 5,
    localProfiles: { 'ruckus-icx': RUCKUS },
  }

  expect(deleteSetup(only, 'setup-4')).toStrictEqual(initialAccount())
})

test('deleting an unknown setup changes nothing', () => {
  const a = twoSetups()

  expect(deleteSetup(a, 'setup-9')).toBe(a)
  const only: NetworkAgentAccount = { ...a, setups: [a.setups[0]], pickedId: 'setup-1' }
  expect(deleteSetup(only, 'setup-9')).toBe(only) // the account is not started afresh either
})

test('renameSetup saves the text as typed', () => {
  const s = setupOf('setup-2', 'Acme Retail – Lab')
  const renamed = renameSetup(s, '  Lab bench ')

  expect(renamed).toEqual({ ...s, name: '  Lab bench ' })
  expect(s.name).toBe('Acme Retail – Lab') // the setup that went in is not changed
  expect(renameSetup(s, 'Acme Retail – Lab')).toBe(s) // the same name changes nothing
})

// Each row is a name typed for a setup, and what the check says about it. The lab setup is setup-2
// and the production setup is setup-1.
test.each<[what: string, id: string, typed: string, problem: string | null]>([
  ['nothing', 'setup-2', '', 'Give the setup a name.'],
  ['only spaces', 'setup-2', '   ', 'Give the setup a name.'],
  [
    "another setup's name in other letters and spaces", 'setup-1', 'acme retail – lab ',
    'Another setup is already called acme retail – lab.',
  ],
  ["the setup's own name", 'setup-2', 'Acme Retail – Lab', null],
  ["the setup's own name in other letters", 'setup-2', 'ACME RETAIL – LAB ', null],
  ['a new name', 'setup-2', 'Lab bench', null],
])('setupNameProblem for %s', (_what, id, typed, problem) => {
  expect(setupNameProblem(twoSetups(), id, typed)).toBe(problem)
})

// The check and the account normalizer have to agree on which names are the same. Otherwise a name
// the customer was allowed to save would be changed the next time the account loads. The lab setup
// is given each name in turn, beside the production setup called "Acme Retail – Production".
test.each([
  'Acme Retail – Production',
  'acme retail – production',
  '  Acme Retail – Production ',
  'Acme  Retail – Production',
  'Acme Retail – Production 2',
  '  Lab bench ',
])('setupNameProblem and loading the account agree about %j', (typed) => {
  const a = twoSetups()
  const renamed = withSetup(a, renameSetup(setupView(a, a.setups[1]), typed))
  const loaded = normalizeAccount(JSON.parse(JSON.stringify(renamed)), initialAccount())

  const keptWhenLoaded = loaded.setups[1].name === typed
  const allowed = setupNameProblem(a, 'setup-2', typed) === null
  expect(keptWhenLoaded).toBe(allowed)
})
