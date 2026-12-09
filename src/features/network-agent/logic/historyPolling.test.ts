import { beforeEach, expect, test } from 'vitest'
import type { NetworkAgentState } from '../types'
import { mergeDraftPr } from './drafts'
import { startMonitoring } from './golive'
import { recordVersions, setupHistory } from './history'
import { setDefault, setOverride } from './polling'
import { advance } from './simulation'
import { readyToStart, recorded } from './testStates'
import type { Change } from './testStates'

// How the setup polls, in step 5, is a version of the setup history (the `polling` step of history.ts):
// a default that is given another setting ("Set the Ping default to every 2 min") and a profile's own
// polling ("Gave Cisco Catalyst 9300 its own SNMP polling: every 1 min"), which the profile gives up
// again ("Cisco Catalyst 9300 follows the SNMP default again"). Each change of what a default or an
// override says is one version. The tests run on the presenter's sample and use the reducers of step 5
// (setDefault, setOverride).

beforeEach(() => localStorage.clear())

// What the versions say, oldest first.
const whats = (s: NetworkAgentState): string[] => setupHistory(s).map(({ what }) => what)

// The newest version.
function newest(s: NetworkAgentState) {
  const history = setupHistory(s)
  return history[history.length - 1]
}

// The sample up to the press of Start monitoring: a draft, which saves nothing. And the same once
// monitoring has started, with every change recorded as the store records it. States are never
// changed, so the tests share these.
const draft = readyToStart()
const live = recorded(draft, startMonitoring)
const before = setupHistory(live)

// Profiles of the sample: a standard profile, and the one the sample customizes.
const CATALYST = 'cisco-catalyst-9300'
const RUCKUS = 'ruckus-icx'

// The versions that changes added to the history of a live state, oldest first.
const addedBy = (from: NetworkAgentState, ...changes: Change[]) =>
  whats(recorded(from, ...changes)).slice(whats(from).length)

test('a changed default adds a version', () => {
  const ping = recorded(live, (s) => setDefault(s, 'ping', { on: true, seconds: 120 }))

  expect(newest(ping)).toEqual({
    version: before.length + 1, what: 'Set the Ping default to every 2 min', when: 'today',
  })
  // The versions before it keep their numbers, texts and dates, and it is saved in the log under its
  // step and its key.
  expect(setupHistory(ping).slice(0, before.length)).toEqual(before)
  expect(ping.history.versions[ping.history.versions.length - 1]).toEqual({
    step: 'polling', key: 'default:ping', what: 'Set the Ping default to every 2 min', today: true,
  })
  // SNMP has a default of its own and a version of its own.
  const both = recorded(ping, (s) => setDefault(s, 'snmp', { on: true, seconds: 300 }))
  expect(whats(both).slice(before.length)).toEqual([
    'Set the Ping default to every 2 min', 'Set the SNMP default to every 5 min',
  ])
})

test('a default turned off is a version, and so is turning it on with the interval it kept', () => {
  const slow = recorded(live, (s) => setDefault(s, 'snmp', { on: true, seconds: 300 }))
  // The box of the panel turns a kind off, or on, and keeps the interval it has.
  const off = recorded(
    slow, (s) => setDefault(s, 'snmp', { on: false, seconds: s.polling.defaults.snmp.seconds }),
  )
  expect(newest(off).what).toBe('Set the SNMP default to off')

  const on = recorded(
    off, (s) => setDefault(s, 'snmp', { on: true, seconds: s.polling.defaults.snmp.seconds }),
  )
  expect(on.polling.defaults.snmp).toEqual({ on: true, seconds: 300 })
  expect(whats(on).slice(before.length)).toEqual([
    'Set the SNMP default to every 5 min',
    'Set the SNMP default to off',
    'Set the SNMP default to every 5 min',
  ])
})

test('a change that leaves a default as it is saves nothing', () => {
  // The same setting again, and the last kind that is on turned off, are passed over by setDefault.
  expect(recorded(live, (s) => setDefault(s, 'ping', { on: true, seconds: 60 }))).toBe(live)
  const snmpOff = recorded(live, (s) => setDefault(s, 'snmp', { on: false, seconds: 60 }))
  expect(recorded(snmpOff, (s) => setDefault(s, 'ping', { on: false, seconds: 60 }))).toBe(snmpOff)

  // An interval given to a kind that is off is kept for when it is turned on, but nothing is monitored
  // differently, so it is no version.
  const retimed = recorded(snmpOff, (s) => setDefault(s, 'snmp', { on: false, seconds: 120 }))
  expect(retimed.polling.defaults.snmp).toEqual({ on: false, seconds: 120 })
  expect(retimed.history).toBe(snmpOff.history)
})

test('a default set back is a version too, and the first one stays', () => {
  const slow = recorded(live, (s) => setDefault(s, 'ping', { on: true, seconds: 300 }))
  const back = recorded(slow, (s) => setDefault(s, 'ping', { on: true, seconds: 60 }))

  expect(whats(back).slice(before.length)).toEqual([
    'Set the Ping default to every 5 min', 'Set the Ping default to every 1 min',
  ])
})

test('an override adds a version, and its removal another', () => {
  const own = recorded(live, (s) => setOverride(s, CATALYST, 'snmp', 60))

  // The profile is named as the history names a profile, less the kind of device that ends its name.
  expect(newest(own)).toEqual({
    version: before.length + 1,
    what: 'Gave Cisco Catalyst 9300 its own SNMP polling: every 1 min',
    when: 'today',
  })
  expect(setupHistory(own).slice(0, before.length)).toEqual(before)
  expect(own.history.versions[own.history.versions.length - 1]).toEqual({
    step: 'polling', key: `override:${CATALYST}:snmp`,
    what: 'Gave Cisco Catalyst 9300 its own SNMP polling: every 1 min', today: true,
  })

  const gone = recorded(own, (s) => setOverride(s, CATALYST, 'snmp', 'default'))
  expect(whats(gone).slice(before.length)).toEqual([
    'Gave Cisco Catalyst 9300 its own SNMP polling: every 1 min',
    'Cisco Catalyst 9300 follows the SNMP default again',
  ])
  expect(newest(gone).when).toBe('today')
  // Taking away what is not there changes nothing, so nothing is saved.
  expect(recorded(gone, (s) => setOverride(s, CATALYST, 'snmp', 'default'))).toBe(gone)
})

test('an override given another value is a version again, for each kind on its own', () => {
  const slow = recorded(live, (s) => setOverride(s, CATALYST, 'snmp', 300))
  const faster = recorded(slow, (s) => setOverride(s, CATALYST, 'snmp', 120))
  const ping = recorded(faster, (s) => setOverride(s, CATALYST, 'ping', 30))
  const off = recorded(ping, (s) => setOverride(s, CATALYST, 'snmp', 'off'))

  expect(whats(off).slice(before.length)).toEqual([
    'Gave Cisco Catalyst 9300 its own SNMP polling: every 5 min',
    'Gave Cisco Catalyst 9300 its own SNMP polling: every 2 min',
    'Gave Cisco Catalyst 9300 its own Ping polling: every 30 s',
    'Gave Cisco Catalyst 9300 its own SNMP polling: off',
  ])
  // Giving up one kind leaves the other, and only the kind given up has a version.
  expect(addedBy(off, (s) => setOverride(s, CATALYST, 'ping', 'default'))).toEqual([
    'Cisco Catalyst 9300 follows the Ping default again',
  ])
  expect(addedBy(off, (s) => setOverride(s, CATALYST, 'snmp', 'default'))).toEqual([
    'Cisco Catalyst 9300 follows the SNMP default again',
  ])
  // Same value again, and an override that would leave the profile with both off, are passed over.
  expect(recorded(off, (s) => setOverride(s, CATALYST, 'snmp', 'off'))).toBe(off)
  expect(recorded(off, (s) => setOverride(s, CATALYST, 'ping', 'off'))).toBe(off)
})

test('a default that moves under an override is a version of the default alone', () => {
  const own = recorded(live, (s) => setOverride(s, CATALYST, 'snmp', 60))
  const moved = recorded(own, (s) => setDefault(s, 'snmp', { on: true, seconds: 120 }))

  // The profile polls every 60 s whatever the default does, and its override has not changed.
  expect(whats(moved).slice(before.length + 1)).toEqual(['Set the SNMP default to every 2 min'])
})

test('an override customizes nothing, and the profile is named as its other versions name it', () => {
  // The sample customizes the Ruckus ICX switches, and setting how they poll is not another save.
  const own = recorded(live, (s) => setOverride(s, RUCKUS, 'ping', 10))

  expect(whats(own).slice(before.length)).toEqual(['Gave Ruckus ICX its own Ping polling: every 10 s'])
  expect(own.profiles).toBe(live.profiles)
  expect(own.history.versions.filter(({ step }) => step === 'customized')).toEqual(
    live.history.versions.filter(({ step }) => step === 'customized'),
  )
})

test("a draft's profile is named a draft until its pull request merges, which saves no override", () => {
  const MODEL = 'northlink-lte-200'
  const own = recorded(live, (s) => setOverride(s, MODEL, 'snmp', 120))
  expect(newest(own).what).toBe('Gave Northlink LTE-200 (draft) its own SNMP polling: every 2 min')

  // The draft turns into the model's standard profile, and its override stays as it is: the merge is the
  // one version, and the words of the override's version are not made again for the new name.
  const merged = recorded(own, (s) => mergeDraftPr(s, MODEL))
  expect(whats(merged).slice(before.length)).toEqual([
    'Gave Northlink LTE-200 (draft) its own SNMP polling: every 2 min',
    'PR #483 merged: Northlink LTE-200 is a standard profile',
  ])
  // Taking the override away is worded with the name the profile has by then.
  expect(addedBy(merged, (s) => setOverride(s, MODEL, 'snmp', 'default'))).toEqual([
    'Northlink LTE-200 follows the SNMP default again',
  ])
})

test('an override for an id that is no profile saves nothing', () => {
  // Only a save edited by hand can hold one: step 5 sets overrides on profiles.
  const stray = recorded(live, (s) => ({
    ...s, polling: { ...s.polling, overrides: { 'no-such-profile': { snmp: 120 as const } } },
  }))

  expect(stray.history).toBe(live.history)
})

test("before go live they are part of the setup's first version", () => {
  const chosen = recorded(
    draft,
    (s) => setDefault(s, 'ping', { on: true, seconds: 120 }),
    (s) => setOverride(s, CATALYST, 'snmp', 60),
  )
  const names = [
    'Set the Ping default to every 2 min', 'Gave Cisco Catalyst 9300 its own SNMP polling: every 1 min',
  ]

  // A draft saves nothing. Its history is worked out from the state, where they come after the profile
  // the customer customized and before the pull request that merged.
  expect(chosen.history.versions).toEqual([])
  const worked = whats(chosen)
  const customized = worked.indexOf('Customized the Ruckus ICX profile')
  expect(worked.slice(customized + 1, customized + 3)).toEqual(names)
  expect(worked.indexOf('Started monitoring')).toBe(-1)

  // Start monitoring saves them with the other versions it saves, dated like those and not today's.
  const started = recorded(chosen, startMonitoring)
  expect(started.history.versions.filter(({ step }) => step === 'polling')).toEqual([
    { step: 'polling', key: 'default:ping', what: names[0], today: false },
    { step: 'polling', key: `override:${CATALYST}:snmp`, what: names[1], today: false },
  ])
  expect(setupHistory(started).filter(({ when }) => when === 'today')).toEqual([])
  expect(setupHistory(started)).toEqual(setupHistory(startMonitoring(chosen)))
  // The next change is a version of its own, whatever the first versions hold: here the default of
  // Ping set back to what it was when the setup began.
  expect(addedBy(started, (s) => setDefault(s, 'ping', { on: true, seconds: 60 }))).toEqual([
    'Set the Ping default to every 1 min',
  ])
})

test('a draft that polls as it ships, or is set back to it, has no polling version', () => {
  const polling = (s: NetworkAgentState) =>
    whats(s).filter((what) => what.startsWith('Set the ') || what.startsWith('Gave '))
  const changed = recorded(
    draft,
    (s) => setDefault(s, 'snmp', { on: true, seconds: 300 }),
    (s) => setOverride(s, RUCKUS, 'snmp', 30),
  )
  expect(polling(draft)).toEqual([])
  expect(polling(changed)).toHaveLength(2)

  // Both set back, in the draft: nothing is left in the state, so nothing is told.
  const back = recorded(
    changed,
    (s) => setDefault(s, 'snmp', { on: true, seconds: 60 }),
    (s) => setOverride(s, RUCKUS, 'snmp', 'default'),
  )
  expect(polling(back)).toEqual([])
  expect(whats(back)).toEqual(whats(draft))
})

test("round 1's polling versions are gone", () => {
  // Round 1 told how many devices a choice of their own changed: "Changed how 214 devices are
  // monitored". A device has no choice of its own now, and a polling change is the one version about
  // the default or the override, not that one as well.
  const changes: Change[] = [
    (s) => setDefault(s, 'snmp', { on: true, seconds: 120 }),
    (s) => setOverride(s, CATALYST, 'ping', 30),
  ]
  const polled = recorded(live, ...changes)

  expect(whats(polled).slice(before.length)).toEqual([
    'Set the SNMP default to every 2 min', 'Gave Cisco Catalyst 9300 its own Ping polling: every 30 s',
  ])
  expect(whats(polled).filter((what) => what.startsWith('Changed how'))).toEqual([])
  expect(polled.history.versions.map(({ step }) => step)).not.toContain('reconfigured')
  expect(whats(recorded(draft, ...changes)).filter((what) => what.startsWith('Changed how'))).toEqual([])
})

test('a tick saves nothing for how the setup polls', () => {
  const decided = recorded(
    live,
    (s) => setDefault(s, 'ping', { on: true, seconds: 120 }),
    (s) => setOverride(s, CATALYST, 'snmp', 60),
  )
  const ticked = advance(decided)

  // Every tick goes through recordVersions, which hands the state back as it is when it saves nothing.
  expect(ticked).not.toBe(decided)
  expect(recordVersions(decided, ticked)).toBe(ticked)
})
