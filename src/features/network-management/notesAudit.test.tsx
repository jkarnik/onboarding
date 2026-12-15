import { beforeEach, describe, expect, test } from 'vitest'
import { setNotesOn } from '../../components/notes/notesStore'
import { updateAccount, updateState } from '../network-agent/data/networkAgentStore'
import { draftedProfilePath } from '../network-agent/logic/draftedProfile'
import { setSetupMode } from '../network-agent/logic/setup'
import { pickSetup, startNewSetup } from '../network-agent/logic/setups'
import { discovered } from '../network-agent/logic/testStates'
import { networkAgentFeature } from '../network-agent/networkAgent.feature'
import { LIVE_NOTES } from '../network-agent/notes/liveNotes'
import { SETUP_NOTES, setupNote } from '../network-agent/notes/setupNotes'
import type { SetupNoteKey } from '../network-agent/notes/setupNotes'
import { expectPinned, numbersOf, once, renderRoutesAt } from '../network-agent/testing'
import type { NetworkAgentState, SetupMode } from '../network-agent/types'
import { nmStore } from './data/networkManagementStore'
import { networkManagementFeature } from './networkManagement.feature'
import { NM_NOTES } from './notes'
import type { NmNoteKey } from './notes'
import { advanceTopology, runTopologyNow, TOPOLOGY_RUN_TICKS } from './logic/topology'

// The notes audit of NM_NOTES, and of the notes the Network Agent's Profiles page and drafted profile
// screen show. Revision 2's design (§4, "Notes to write", and the additions' notes) lists the notes that
// sit beside the UI. A note is only any use if a screen pins it, so each key of NM_NOTES has a case that
// opens the Network management page state where its element shows, with the notes on, and finds the
// note's card in the page's rail and its pin on the page. The notes of Profiles and of the drafted
// profile screen are the ones of step 5 and of step 3 that show there as well, so each has a case on its
// page too. A key whose element moves, goes or loses its `Noted` fails its case, and an NM_NOTES key
// with no case fails the check at the end. SETUP_NOTES is audited in network-agent/notes/notesAudit.test.tsx
// and LIVE_NOTES in network-agent/notes/notesAudit.live.test.tsx. The helpers are the Network Agent's
// (network-agent/testing.tsx), and the states are built from the Demo's reducers and testStates.ts.

beforeEach(() => {
  localStorage.clear()
  setNotesOn(true)
})

// The first case to open a state builds it, and the Profiles states are built from the whole sample
// (discovery run to its end), which took longer than vitest's 5 s under load on a busy machine, so every
// case has more.
const SLOW_CASE_MS = 30_000

// NM_NOTES: the notes on the two Network management pages.

// A page of Network management, opened as the app mounts it: the feature's own routes, with the state
// the page needs in the store first.
interface NmPage {
  name: string
  path: string
  prepare?: () => void
}

// The tagging rules page holds the two sample rules from the start, and the second one carries the note.
const TAGGING_RULES: NmPage = {
  name: 'the tagging rules page with its two sample rules',
  path: '/network-management/tagging-rules',
}

// The sites page lists no site until the topology job has finished a run, and the note is on the line
// above the list. The run is started and ticked to its end as the Demo's button and the ticker do.
const SITES_AFTER_A_RUN: NmPage = {
  name: 'the sites page once the topology job has run',
  path: '/network-management/sites',
  prepare: () => nmStore.update((s) => {
    let ran = runTopologyNow(s)
    for (let tick = 0; tick < TOPOLOGY_RUN_TICKS; tick++) ran = advanceTopology(ran)
    return ran
  }),
}

interface NmCase {
  key: NmNoteKey
  at: NmPage
}

const NM_CASES: NmCase[] = [
  { key: 'taggingOptics', at: TAGGING_RULES },
  { key: 'siteNames', at: SITES_AFTER_A_RUN },
]

describe('NM_NOTES', () => {
  test.each(NM_CASES)('$key is pinned on $at.name', ({ key, at }) => {
    at.prepare?.()
    renderRoutesAt(networkManagementFeature.routes, at.path)

    expectPinned(NM_NOTES[key])
  }, SLOW_CASE_MS)
})

// The Network Agent's Profiles page and its drafted profile screen. They show notes that step 5 and step 3
// of setup show too (SETUP_NOTES, audited on those steps), since the page is step 5's panel and table on
// a page of their own, and the screen is the same one step 3 and step 5 open. Opened from the Profiles
// page, each must pin them as well. The setup is one whose discovery is done, in each kind of setup, as
// the Profiles page is the empty state before.
const PROFILES_PATH = '/network-agent/profiles'

interface AgentPage {
  name: string
  mode: SetupMode
  path: string
  state: () => NetworkAgentState
  // The account has a second setup, as the setup picker needs to show.
  second?: boolean
}

const simpleDiscovered = once(discovered)
const advancedDiscovered = once(() => setSetupMode(discovered(), 'advanced'))

const PROFILES_SIMPLE: AgentPage = {
  name: "a simple setup's Profiles page", mode: 'simple', path: PROFILES_PATH, state: simpleDiscovered,
}
const PROFILES_ADVANCED: AgentPage = {
  name: "an advanced setup's Profiles page", mode: 'advanced', path: PROFILES_PATH, state: advancedDiscovered,
}
// The drafted profile of Ruckus's switch, opened from the Profiles table: its Back leads to the Profiles
// page. The screen is the same in both kinds of setup, but an advanced one has Edit in profile builder.
const draftFromProfiles = draftedProfilePath('ruckus-icx-8200-48pf', PROFILES_PATH)
const DRAFT_SIMPLE: AgentPage = {
  name: "a simple setup's drafted profile screen, opened from Profiles",
  mode: 'simple', path: draftFromProfiles, state: simpleDiscovered,
}
const DRAFT_ADVANCED: AgentPage = {
  name: "an advanced setup's drafted profile screen, opened from Profiles",
  mode: 'advanced', path: draftFromProfiles, state: advancedDiscovered,
}
// Two setups in the account, the first picked, so the Profiles page has the setup picker in its title row.
const PROFILES_TWO_SETUPS: AgentPage = {
  ...PROFILES_ADVANCED, name: 'the Profiles page of an account with two setups', second: true,
}

// Puts the page on the screen: the picked setup in the state, the second setup added to the account when
// the page needs one, then the Network Agent's own routes opened at its address.
function showAgentPage(page: AgentPage) {
  updateState(() => page.state())
  if (page.second) updateAccount((a) => pickSetup(startNewSetup(a), 'setup-1'))
  renderRoutesAt(networkAgentFeature.routes, page.path)
}

// A key of SETUP_NOTES and the page where it shows too. The notes of the panel of defaults (the entity
// per device, the defaults, Ping always and the offline count) are on the Profiles page in both kinds of
// setup, in the wording of the kind, and so is the note on the drafts, on the line above the table. The
// note on Customize, Edit and Reset to standard is round the table of an advanced setup only, as a simple
// one has no such buttons. The drafted profile screen has its one note on the pull request's panel.
interface SetupCase {
  key: SetupNoteKey
  at: AgentPage
}
const on = (at: AgentPage, ...keys: SetupNoteKey[]): SetupCase[] => keys.map((key) => ({ key, at }))
const PANEL_OF_DEFAULTS: SetupNoteKey[] = [
  'reviewEntity', 'reviewDefaults', 'reviewPingAlways', 'reviewOfflineAfter',
]

const PROFILES_CASES: SetupCase[] = [
  ...on(PROFILES_SIMPLE, ...PANEL_OF_DEFAULTS, 'reviewDrafts'),
  ...on(PROFILES_ADVANCED, ...PANEL_OF_DEFAULTS, 'reviewDrafts', 'reviewCustomize'),
  ...on(DRAFT_SIMPLE, 'discoverDraftedProfile'),
  ...on(DRAFT_ADVANCED, 'discoverDraftedProfile'),
]

describe('the notes of step 5 and step 3 that show on Profiles and the drafted profile screen', () => {
  test.each(PROFILES_CASES)('$key is pinned on $at.name', ({ key, at }) => {
    showAgentPage(at)

    expectPinned(setupNote(key, at.mode))
  }, SLOW_CASE_MS)

  test("a simple setup's Profiles page has no note on Customize, as it has no such buttons", () => {
    showAgentPage(PROFILES_SIMPLE)

    // The page's notes are there, else the next line proves nothing.
    expectPinned(setupNote('reviewDrafts', 'simple'))
    expect(numbersOf(SETUP_NOTES.reviewCustomize)).toEqual([])
  }, SLOW_CASE_MS)

  test('the setup picker of an account with two setups pins headerPicker of LIVE_NOTES', () => {
    showAgentPage(PROFILES_TWO_SETUPS)

    expectPinned(LIVE_NOTES.headerPicker)
  }, SLOW_CASE_MS)
})

// The last check of the file: NM_NOTES has no key that no case audits, so a note added to it later with
// no pin on a screen is noticed here, and a case for a key it lost is too.
test('every key of NM_NOTES has a case, and no case is for a key the list lacks', () => {
  expect(NM_CASES.length).toBeGreaterThan(0) // else the comparison below proves nothing
  expect([...new Set(NM_CASES.map(({ key }) => key))].sort()).toEqual(Object.keys(NM_NOTES).sort())
})
