import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import { mergeDraftPr } from '../logic/drafts'
import { addExclusionRule } from '../logic/exclusions'
import { failMachine } from '../logic/failover'
import { setupHistory } from '../logic/history'
import { saveCustomizedProfile } from '../logic/profileEditor'
import {
  joinReplacement, restoredText, setShareWithSupport, startReplacement,
} from '../logic/recovery'
import { addScheduled, triggerScheduledDiscovery } from '../logic/scheduled'
import { advance } from '../logic/simulation'
import { DC_IDS, HQ_IDS, LINKWAVE_IDS, running } from '../logic/testStates'
import type { CustomizedProfile } from '../types'
import { SavedSetup } from './SavedSetup'

beforeEach(() => localStorage.clear())

const INTRO =
  'Your setup is saved in your New Relic account: ranges, credentials (encrypted), device choices, ' +
  'exclusion rules, profiles and the deployment plan.'
const SWITCH = 'Share with New Relic Support'
const SWITCH_NOTE = 'Gives New Relic Support read-only access to your saved setup.'
const NO_VERSIONS = 'No versions are saved yet.'
const VIEW_ONLY = 'Versions are view-only.'

// A profile as the editor's save gives it: the Ruckus ICX switches, customized.
const CUSTOMIZED: CustomizedProfile = {
  selection: {
    version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics: 113,
  customMetrics: 3,
}

// The sample journey, thirteen versions: the install, step 2, the discovery, the sample's three rules,
// a Polycom rule, the Ruckus ICX profile customized, the Ruckus 8200's pull request merged, the start,
// two more machines and the 14 devices of a scheduled discovery added. The presenter's three machines are already running, so the
// versions that are facts of the state (a rule, a profile, a merge) fall in their place in the list.
function journey() {
  const ruled = addExclusionRule(running(), 'mac-vendor', 'Polycom')
  const customized = saveCustomizedProfile(ruled, 'ruckus-icx', CUSTOMIZED)
  const merged = mergeDraftPr(customized, 'ruckus-icx-8200-48pf')
  return addScheduled(triggerScheduledDiscovery(merged), [...DC_IDS, ...HQ_IDS, ...LINKWAVE_IDS])
}

// The presenter's three machines with the second one replaced: it stopped responding, the customer
// asked for a new one, and it has joined. One tick between the failure and the ask drops the
// collectors saved under its name, as the tick does in the app.
const TWO = 'nyc-netagent-02'
const replaced = () => joinReplacement(startReplacement(advance(failMachine(running(), TWO)), TWO))

// The versions on the page, each line's text, in the order shown.
const versions = () =>
  within(screen.getByRole('list', { name: 'Saved setup versions' }))
    .getAllByRole('listitem')
    .map((line) => line.textContent)

const supportSwitch = () => screen.getByRole('checkbox', { name: SWITCH })

// A reload: what the store saved is read again, as it is when the page opens. Resetting first drops
// the copy the store keeps in memory, so the next read is a real load of the saved string. This is
// the helper of the same name in setup/StepDiscover.test.tsx.
function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

test('says the setup is saved in the New Relic account, and what it holds', () => {
  updateState(() => running())
  render(<SavedSetup />)

  expect(screen.getByText(INTRO)).toBeInTheDocument()
})

test('lists the versions newest first', () => {
  updateState(journey)
  render(<SavedSetup />)

  expect(versions()).toEqual([
    'Version 13 · Added 14 devices · 2 days ago',
    'Version 12 · nyc-netagent-03 joined · 3 days ago',
    'Version 11 · nyc-netagent-02 joined · 4 days ago',
    'Version 10 · Started monitoring · 5 days ago',
    'Version 9 · PR #482 merged: RUCKUS ICX 8200-48PF is a standard profile · 6 days ago',
    'Version 8 · Customized the Ruckus ICX profile · 7 days ago',
    'Version 7 · Excluded phones by MAC vendor Polycom · 8 days ago',
    'Version 6 · Excluded devices by range 10.10.30.0/24 · 9 days ago',
    'Version 5 · Excluded cameras by MAC vendor Axis Communications · 10 days ago',
    'Version 4 · Excluded printers with hostnames containing printer · 11 days ago',
    'Version 3 · Discovered 10,214 devices · 12 days ago',
    'Version 2 · Chose what to monitor: 3 ranges, 2 credentials, flow and syslog · 13 days ago',
    'Version 1 · Installed the agent on nyc-netagent-01 · 14 days ago',
  ])
})

test('turns the list around on a copy, so the history stays oldest first for everyone else', () => {
  updateState(journey)
  const { rerender } = render(<SavedSetup />)
  const newestFirst = versions()

  // A second render of the same state reads the very list the first one read.
  rerender(<SavedSetup />)

  expect(versions()).toEqual(newestFirst)
  expect(setupHistory(getState()).map(({ version }) => version)).toEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  )
})

test('the versions are view-only: nothing in the list can be pressed', () => {
  updateState(journey)
  render(<SavedSetup />)

  const list = screen.getByRole('list', { name: 'Saved setup versions' })
  expect(within(list).queryByRole('button')).not.toBeInTheDocument()
  expect(within(list).queryByRole('link')).not.toBeInTheDocument()
  expect(within(list).queryByRole('checkbox')).not.toBeInTheDocument()
  // The Support switch is the only control in the section.
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('from top to bottom: what is saved, the versions, the Support switch and what it does', () => {
  updateState(journey)
  render(<SavedSetup />)

  const list = screen.getByRole('list', { name: 'Saved setup versions' })
  expect(follows(screen.getByText(INTRO), list)).toBe(true)
  expect(follows(list, supportSwitch())).toBe(true)
  expect(follows(supportSwitch(), screen.getByText(SWITCH_NOTE))).toBe(true)
})

test('says under the list that the versions are view-only', () => {
  updateState(journey)
  render(<SavedSetup />)

  const note = screen.getByText(VIEW_ONLY)
  expect(follows(screen.getByRole('list', { name: 'Saved setup versions' }), note)).toBe(true)
  // It stands between the list and the Support switch, and it is words, not a line of the list.
  expect(follows(note, supportSwitch())).toBe(true)
  expect(note.closest('li')).toBeNull()
  expect(within(screen.getByRole('list', { name: 'Saved setup versions' })).queryByText(VIEW_ONLY))
    .not.toBeInTheDocument()
})

test('a setup with no versions says so and shows no empty list', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  render(<SavedSetup />)

  expect(screen.getByText(NO_VERSIONS)).toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  // The note is for the list, so with no list it has nothing to say.
  expect(screen.queryByText(VIEW_ONLY)).not.toBeInTheDocument()
  // What is saved and the Support switch are there all the same.
  expect(screen.getByText(INTRO)).toBeInTheDocument()
  expect(supportSwitch()).toBeInTheDocument()
})

test('a replacement is the newest version, saved today, and the version it restored from is below', () => {
  updateState(replaced)
  render(<SavedSetup />)

  const [newest, below] = versions()
  expect(newest).toBe('Version 10 · Replaced nyc-netagent-02 · today')
  expect(below).toBe('Version 9 · nyc-netagent-03 joined · 2 days ago')
  // The screen says it restored version 9, saved 2 days ago: the same line as the list has.
  expect(restoredText(getState())).toBe(
    'Restored from your saved setup (version 9, saved 2 days ago). No re-discovery needed.',
  )
})

test('the Support switch is off until the customer turns it on, and says what it does', () => {
  updateState(() => running())
  render(<SavedSetup />)

  expect(supportSwitch()).not.toBeChecked()
  expect(screen.getByText(SWITCH_NOTE)).toBeInTheDocument()
  expect(getState().recovery.shareWithSupport).toBe(false)
})

test('the Support switch is described by the sentence under it, and its name stays its own words', () => {
  updateState(() => running())
  render(<SavedSetup />)

  // A screen reader reads the sentence after the name, so the sentence is tied to the switch.
  expect(supportSwitch()).toHaveAccessibleDescription(SWITCH_NOTE)
  expect(supportSwitch()).toHaveAccessibleName(SWITCH)
  expect(supportSwitch()).toHaveAttribute('aria-describedby', screen.getByText(SWITCH_NOTE).id)
  expect(screen.getByText(SWITCH_NOTE).id).not.toBe('')
})

test('two saved setups on a page each point their switch at their own sentence', () => {
  updateState(() => setShareWithSupport(running(), true))
  render(<><SavedSetup /><SavedSetup /></>)

  // Each section ties its switch to its own sentence: the ids are not shared.
  const [first, second] = screen.getAllByRole('checkbox', { name: SWITCH })
  const [firstNote, secondNote] = screen.getAllByText(SWITCH_NOTE)
  expect(first).toBeChecked()
  expect(first).toHaveAccessibleDescription(SWITCH_NOTE)
  expect(second).toHaveAccessibleDescription(SWITCH_NOTE)
  expect(first.getAttribute('aria-describedby')).toBe(firstNote.id)
  expect(second.getAttribute('aria-describedby')).toBe(secondNote.id)
  expect(firstNote.id).not.toBe(secondNote.id)
})

test('turning the Support switch on saves it, and turning it off saves that', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  render(<SavedSetup />)
  const before = versions()

  await user.click(supportSwitch())

  expect(supportSwitch()).toBeChecked()
  expect(getState().recovery.shareWithSupport).toBe(true)
  // Saved in the browser, not only on the screen.
  const saved = JSON.parse(localStorage.getItem(NETWORK_AGENT_KEY) ?? '{}').setups[0]
  expect(saved.recovery.shareWithSupport).toBe(true)

  await user.click(supportSwitch())

  expect(supportSwitch()).not.toBeChecked()
  expect(getState().recovery.shareWithSupport).toBe(false)
  // Sharing is no change to the setup, so it is no version either way.
  expect(versions()).toEqual(before)
})

test('a reload keeps the Support switch on', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  const { unmount } = render(<SavedSetup />)
  await user.click(supportSwitch())
  const saved = getState()
  unmount()

  // The page opens again: the state is read from what was saved, a new object, and drawn afresh.
  expect(reload()).not.toBe(saved)
  render(<SavedSetup />)

  expect(getState().recovery.shareWithSupport).toBe(true)
  expect(supportSwitch()).toBeChecked()
})

test('a reload keeps the switch off too, and the versions as they were', () => {
  updateState(journey)
  const { unmount } = render(<SavedSetup />)
  const before = versions()
  unmount()

  reload()
  render(<SavedSetup />)

  expect(supportSwitch()).not.toBeChecked()
  expect(versions()).toEqual(before)
})

test('the switch shows what is saved, also when the saved setup is changed elsewhere', () => {
  updateState(() => running())
  render(<SavedSetup />)

  act(() => updateState((s) => setShareWithSupport(s, true)))
  expect(supportSwitch()).toBeChecked()

  act(() => updateState((s) => setShareWithSupport(s, false)))
  expect(supportSwitch()).not.toBeChecked()
})
