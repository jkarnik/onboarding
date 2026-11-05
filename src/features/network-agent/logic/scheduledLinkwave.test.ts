import { expect, test } from 'vitest'
import { PROFILES_IN_USE } from '../data/profiles'
import type { NetworkAgentState } from '../types'
import { includeDevice } from './exclusions'
import { profileRows } from './profiles'
import { addScheduled, ignoreScheduled } from './scheduled'
import { LINKWAVE_IDS, eventFound, settle } from './testStates'
import { noticeText, unrecognizedCards } from './unrecognized'

// Where the Linkwave AX3000, the one model only a scheduled discovery finds, reaches step 5's cards and
// the Profiles table. These run unrecognized.ts and profiles.ts on the decisions about the event's
// devices. The event, its review list and the decisions themselves are tested in scheduled.test.ts.

// The Linkwave AX3000 is a model with no profile. It gets one automatically, the way the models of step 5
// do, from the moment the event finds a router. Its card on step 5 waits for the customer to decide about
// a router, and its row on the Profiles page for a router that is monitored.
const LINKWAVE = 'linkwave-ax3000'
const linkwaveCard = (s: NetworkAgentState) => unrecognizedCards(s).find(({ id }) => id === LINKWAVE)
const linkwaveRow = (s: NetworkAgentState) => profileRows(s).find(({ id }) => id === LINKWAVE)

test('until the customer decides about a Linkwave router it has no card on step 5 and no row on the Profiles page', () => {
  const s = settle(eventFound())

  expect(s.drafts[LINKWAVE].stage).toBe('monitoring') // the draft is built while the customer decides
  expect(linkwaveCard(s)).toBeUndefined()
  expect(linkwaveRow(s)).toBeUndefined()
  expect(unrecognizedCards(s)).toHaveLength(3)
  expect(profileRows(s)).toHaveLength(PROFILES_IN_USE)
})

// Ignoring the routers excludes them, and an excluded device is found, so step 5 has the card for the type
// they were found as. The Profiles table lists the profiles in use, and a device that is excluded uses none.
test('ignoring the two routers gives step 5 the card but the Profiles page no row, as neither is monitored', () => {
  const s = settle(ignoreScheduled(eventFound(), LINKWAVE_IDS))

  expect(linkwaveCard(s)).toMatchObject({ devices: 2, rangesText: '2 devices in 10.10.40.0/24', pr: 485 })
  expect(linkwaveRow(s)).toBeUndefined()
  expect(profileRows(s)).toHaveLength(PROFILES_IN_USE)
})

test('a router ignored and then included in step 4 is monitored, so the Profiles page gets the row for the draft', () => {
  const s = includeDevice(settle(ignoreScheduled(eventFound(), LINKWAVE_IDS)), LINKWAVE_IDS[0])

  expect(linkwaveRow(s)).toMatchObject({ id: LINKWAVE, devices: 1, source: 'draft', draftPr: 485 })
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
    id: LINKWAVE, name: 'Linkwave AX3000 (draft)', devices: 2, model: 'AX3000',
    source: 'draft', draftPr: 485, sourceText: 'Draft · PR #485 open · your account',
  })
  expect(profileRows(s)).toHaveLength(PROFILES_IN_USE + 1)
})

test('a router added before its draft is built shows the card and the row with the draft being built', () => {
  const s = addScheduled(eventFound(), LINKWAVE_IDS)

  expect(linkwaveCard(s)).toMatchObject({ devices: 2, pr: 485, canView: false })
  expect(linkwaveRow(s)).toMatchObject({ devices: 2, draftPr: null, sourceText: 'Draft · being built' })
})
