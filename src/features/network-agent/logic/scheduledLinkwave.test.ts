import { expect, test } from 'vitest'
import { PROFILES_IN_USE } from '../data/profiles'
import type { NetworkAgentState } from '../types'
import { addExclusionRule, excludeDevices, includeDevice } from './exclusions'
import { profileRows } from './profiles'
import { addScheduled, ignoreScheduled } from './scheduled'
import { LINKWAVE_IDS, eventFound, settle } from './testStates'
import { noticeText, unrecognizedCards } from './unrecognized'

// Where the Linkwave AX3000, the one model only a scheduled discovery finds, reaches the cards of
// unrecognizedCards, which the New devices page reads, and the Profiles table. These run
// unrecognized.ts and profiles.ts on the decisions about the event's devices. The event, its review
// list and the decisions themselves are tested in scheduled.test.ts.

// The Linkwave AX3000 is a model with no profile. It gets one automatically, the way the models of the
// first discovery do, from the moment the event finds a router. Its card in unrecognizedCards and its
// row on the Profiles page wait for the customer to add a router. The New devices page shows a card
// for a router that is still waiting in the review list, worked out as if it were added (newTypeCards).
const LINKWAVE = 'linkwave-ax3000'
const linkwaveCard = (s: NetworkAgentState) => unrecognizedCards(s).find(({ id }) => id === LINKWAVE)
const linkwaveRow = (s: NetworkAgentState) => profileRows(s).find(({ id }) => id === LINKWAVE)

test('until a Linkwave router is added it has no card on step 5 and no row on the Profiles page', () => {
  const waiting = settle(eventFound())
  const ignored = settle(ignoreScheduled(eventFound(), LINKWAVE_IDS))

  for (const s of [waiting, ignored]) {
    expect(s.drafts[LINKWAVE].stage).toBe('monitoring') // the draft is built while the customer decides
    expect(linkwaveCard(s)).toBeUndefined()
    expect(linkwaveRow(s)).toBeUndefined()
    expect(unrecognizedCards(s)).toHaveLength(3)
    expect(profileRows(s)).toHaveLength(PROFILES_IN_USE)
  }
})

// Ignoring a router excludes it, so it is found, but it makes its type no card in unrecognizedCards for
// as long as the ignore stands. Included again in step 4 it is monitored, and it counts like a router
// that was added. Only an ignore that stands hides the card: routers that were added keep it when step
// 4 excludes them, by hand or by a rule.
test('ignoring both Linkwave routers leaves step 5 no card, and including one again in step 4 brings it back', () => {
  const ignored = settle(ignoreScheduled(eventFound(), LINKWAVE_IDS))
  expect(linkwaveCard(ignored)).toBeUndefined()

  const included = includeDevice(ignored, LINKWAVE_IDS[0])
  expect(linkwaveCard(included)).toMatchObject({
    devices: 1, rangesText: '1 device in 10.10.40.0/24', pr: 485, canView: true,
  })
  expect(unrecognizedCards(included)).toHaveLength(4)

  const added = settle(addScheduled(eventFound(), LINKWAVE_IDS))
  expect(linkwaveCard(excludeDevices(added, LINKWAVE_IDS))).toMatchObject({ devices: 2 })
  expect(linkwaveCard(addExclusionRule(added, 'hostname', 'lw-ax3000'))).toMatchObject({ devices: 2 })
})

test('a router ignored and then included in step 4 is monitored, so the Profiles page gets the row for the draft', () => {
  const s = includeDevice(settle(ignoreScheduled(eventFound(), LINKWAVE_IDS)), LINKWAVE_IDS[0])

  expect(linkwaveRow(s)).toMatchObject({
    id: LINKWAVE, type: 'local', devices: 1, action: 'edit',
    detail: "drafted for you from an SNMP walk · proposed to New Relic's library",
  })
  expect(profileRows(s)).toHaveLength(PROFILES_IN_USE + 1)
})

test('adding the two routers gives step 5 the card Linkwave AX3000, with pull request #485', () => {
  const card = linkwaveCard(settle(addScheduled(eventFound(), LINKWAVE_IDS)))

  expect(card).toMatchObject({
    id: LINKWAVE, name: 'Linkwave AX3000', sysObjectId: '1.3.6.1.4.1.65003.1.3000',
    devices: 2, rangesText: '2 devices in 10.10.40.0/24', pr: 485, merged: false,
    viewLabel: 'View draft', canView: true,
  })
  expect(card?.lines.map(({ status }) => status)).toEqual(['done', 'done', 'done'])
})

test('one router added makes a card for one device', () => {
  const card = linkwaveCard(addScheduled(eventFound(), [LINKWAVE_IDS[0]]))

  expect(card).toMatchObject({ devices: 1, rangesText: '1 device in 10.10.40.0/24' })
})

test('the Linkwave card is the fourth, and the notice counts its pull request with the others', () => {
  const before = unrecognizedCards(settle(eventFound()))
  const after = unrecognizedCards(settle(addScheduled(eventFound(), LINKWAVE_IDS)))

  expect(before.map(({ pr }) => pr)).toEqual([482, 483, 484])
  expect(after.map(({ pr }) => pr)).toEqual([482, 483, 484, 485])
  expect(noticeText(before)?.first).toMatch(/^3 device models had no profile, so we built profiles/)
  expect(noticeText(after)?.first).toMatch(/^4 device models had no profile, so we built profiles/)
})

test('adding the two routers gives the Profiles page a row for the draft, used by 2 devices', () => {
  const s = settle(addScheduled(eventFound(), LINKWAVE_IDS))

  expect(linkwaveRow(s)).toMatchObject({
    id: LINKWAVE, name: 'Linkwave AX3000', type: 'local', devices: 2, action: 'edit',
    detail: "drafted for you from an SNMP walk · proposed to New Relic's library",
  })
  expect(profileRows(s)).toHaveLength(PROFILES_IN_USE + 1)
})

test('a router added before its draft is built shows the card and the row with the draft being built', () => {
  const s = addScheduled(eventFound(), LINKWAVE_IDS)

  expect(linkwaveCard(s)).toMatchObject({ devices: 2, pr: 485, canView: false })
  expect(linkwaveRow(s)).toMatchObject({
    devices: 2, detail: 'being drafted from an SNMP walk', action: null,
  })
})
