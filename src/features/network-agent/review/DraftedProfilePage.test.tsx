import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { setNotesOn } from '../../../components/notes/notesStore'
import { updateState } from '../data/networkAgentStore'
import { draftedProfilePath } from '../logic/draftedProfile'
import { mergeDraftPr } from '../logic/drafts'
import { backLabelFor, backPathFrom, editorPath, saveCustomizedProfile } from '../logic/profileEditor'
import { setSetupMode } from '../logic/setup'
import { customizedOf, discovered } from '../logic/testStates'
import type { DraftStage } from '../types'
import { DraftedProfilePage } from './DraftedProfilePage'

// Notes are on until someone turns them off, and their cards are notes too, so the tests that are not
// about notes start with them off. The notes test turns them on.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const R = 'ruckus-icx-8200-48pf'
const DISCOVER_BACK = '/network-agent/setup/discover?model=ruckus-icx-8200-48pf'
const SAVED = 'Saved to your account'
// The router's v7 behaviour, which keeps its warnings out of the test output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }
const IN_REVIEW = 'Raised automatically · public profile library · #482 · In review'
const NOT_YET_RAISED = 'A pull request is raised automatically once the draft is in use.'

// Where the router has taken the customer: the address with its query, and the state of its entry.
function Where() {
  const { pathname, search, state } = useLocation()
  return (
    <>
      <p data-testid="where">{`${pathname}${search}`}</p>
      <p data-testid="entry-state">{JSON.stringify(state)}</p>
    </>
  )
}

const where = () => screen.getByTestId('where').textContent
const entryState = () => screen.getByTestId('entry-state').textContent

// The editor, as far as these tests go: a marker, the one way back that the real editor's top bar has
// (backPathFrom, named by backLabelFor), and a Save that leads back with the notice, as the real one does.
function EditorStandIn() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const back = backPathFrom(params.get('back'))
  return (
    <>
      <p>The editor</p>
      <Link to={back}>{backLabelFor(back)}</Link>
      <button type="button" onClick={() => navigate(back, { state: { notice: SAVED } })}>Save</button>
    </>
  )
}

// The page at an address, with the route the manifest gives it, the editor and the pages it leads back to
// stood in for.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}>
      <Routes>
        <Route path="/network-agent/profiles/:profileId/draft" element={<DraftedProfilePage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<EditorStandIn />} />
        <Route path="/network-agent/profiles" element={<p>The Profiles page</p>} />
        <Route path="/network-agent/setup/:step" element={<p>A setup step</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

// The discovered sample, whose RUCKUS ICX 8200-48PF draft is in use, and the page opened from step 3. The
// setup is advanced, which is where the screen offers Edit in profile builder: a new setup is simple,
// and the simple tests below open the page on `discovered()` as it comes.
function openDraft(id: string = R, back: string = DISCOVER_BACK) {
  updateState(() => setSetupMode(discovered(), 'advanced'))
  return renderAt(draftedProfilePath(id, back))
}

// The RUCKUS ICX 8200-48PF draft put at a stage, none of its ticks done and not merged.
const atStage = (stage: DraftStage) =>
  updateState((s) => ({ ...s, drafts: { ...s.drafts, [R]: { stage, ticksInStage: 0, merged: false } } }))

// The names of the stages of the pull request's way, by what a reader of the list is told.
const stages = () =>
  within(screen.getByRole('list', { name: 'Pull request stages' })).getAllByRole('listitem').map((li) => li.textContent)

test('shows the draft, the walk, where it is used and the pull request', () => {
  openDraft()

  expect(screen.getByRole('heading', { level: 1, name: 'Drafted profile: RUCKUS ICX 8200-48PF' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Drafted automatically' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Pull request to the public profile library' })).toBeInTheDocument()
  expect(screen.getByText('From an SNMP walk of FL-TPA-STR173-SW2 (10.64.21.14)')).toBeInTheDocument()
  expect(screen.getByText('Found in the walk: 9 MIBs · 110 metrics · 31 tags')).toBeInTheDocument()
  const metrics = within(screen.getByRole('table', { name: 'Metrics from the walk' }))
  expect(metrics.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Metric', 'MIB'])
  expect(metrics.getAllByRole('row').slice(1).map((row) => row.textContent)).toEqual([
    'snAgGblCpuUtil1MinAvgFOUNDRY-SN-AGENT-MIB',
    'snChasActualTemperatureFOUNDRY-SN-AGENT-MIB',
    'snAgentBrd2ModuleStatusFOUNDRY-SN-AGENT-MIB',
  ])
  expect(screen.getByText('+ 107 more')).toBeInTheDocument()
  expect(screen.getByText('In use now · Local · 48 devices polled with it')).toBeInTheDocument()
  expect(screen.getByText(IN_REVIEW)).toBeInTheDocument()
  expect(stages()).toEqual(['Drafted ✓, done', 'In use ✓, done', 'Pull request raised ✓, done', 'Merged ○, not yet'])
  expect(screen.getByText(
    'When it merges, this profile becomes Standard. If you edit it, it stays Local and keeps working either way.',
  )).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Edit in profile builder' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'View pull request' })).toBeInTheDocument()
})

// A draft still being pulled or drafted has nothing in use, nothing to edit and no pull request yet.
test.each([
  ['walk', 'Pulling the walk…'],
  ['draft', 'Drafting the profile from the walk…'],
] as const)('at the %s stage it says so and offers nothing to open', (stage, working) => {
  openDraft()
  act(() => atStage(stage))

  expect(screen.getByText('From an SNMP walk of FL-TPA-STR173-SW2 (10.64.21.14)')).toBeInTheDocument()
  expect(screen.getByText(working)).toBeInTheDocument()
  expect(screen.queryByText(/^Found in the walk/)).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Metrics from the walk' })).not.toBeInTheDocument()
  expect(screen.queryByText(/^(In|Not in) use now/)).not.toBeInTheDocument()
  expect(screen.getByText(NOT_YET_RAISED)).toBeInTheDocument()
  expect(stages()).toEqual(['Drafted ○, not yet', 'In use ○, not yet', 'Pull request raised ○, not yet', 'Merged ○, not yet'])
  expect(screen.queryByRole('link', { name: 'Edit in profile builder' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'View pull request' })).not.toBeInTheDocument()

  act(() => atStage('monitoring'))

  expect(screen.getByText(IN_REVIEW)).toBeInTheDocument()
  expect(screen.queryByText(working)).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Edit in profile builder' })).toBeInTheDocument()
})

// A simple setup shows none of advanced's parts, and customizing a profile is advanced's. The rest of the
// screen is the same in both: the walk, where the draft is used, the pull request with its stages, View
// pull request and Back. Edit in profile builder is a link, View pull request a button.
test('in a simple setup there is no Edit in profile builder, and the rest of the screen stays', async () => {
  const user = userEvent.setup()
  updateState(() => discovered())
  renderAt(draftedProfilePath(R, DISCOVER_BACK))

  expect(screen.queryByRole('link', { name: 'Edit in profile builder' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit in profile builder' })).not.toBeInTheDocument()
  expect(screen.queryByText('Edit in profile builder')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'Drafted profile: RUCKUS ICX 8200-48PF' })).toBeInTheDocument()
  expect(screen.getByText('From an SNMP walk of FL-TPA-STR173-SW2 (10.64.21.14)')).toBeInTheDocument()
  expect(screen.getByText('Found in the walk: 9 MIBs · 110 metrics · 31 tags')).toBeInTheDocument()
  expect(screen.getByText('In use now · Local · 48 devices polled with it')).toBeInTheDocument()
  expect(screen.getByText(IN_REVIEW)).toBeInTheDocument()
  expect(stages()).toEqual(['Drafted ✓, done', 'In use ✓, done', 'Pull request raised ✓, done', 'Merged ○, not yet'])
  // What happens at the merge names no edit, which this setup is not offered.
  expect(screen.getByText('When it merges, this profile becomes Standard.')).toBeInTheDocument()
  expect(screen.queryByText(/If you edit it/)).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', DISCOVER_BACK)

  await user.click(screen.getByRole('button', { name: 'View pull request' }))

  expect(screen.getByRole('dialog', { name: 'Pull request #482' })).toBeInTheDocument()
})

test('in an advanced setup there are both Edit in profile builder and View pull request', () => {
  openDraft()

  expect(screen.getByRole('link', { name: 'Edit in profile builder' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'View pull request' })).toBeInTheDocument()
})

test('Back returns to where it was opened, named for it', async () => {
  const user = userEvent.setup()
  openDraft()

  const back = screen.getByRole('link', { name: 'Back to Discover' })
  expect(back).toHaveAttribute('href', DISCOVER_BACK)
  expect(screen.getAllByRole('link', { name: /^Back to / })).toEqual([back])

  await user.click(back)

  expect(where()).toBe(DISCOVER_BACK)
})

test('with no way back given, Back goes to the profiles', async () => {
  const user = userEvent.setup()
  updateState(() => discovered())
  renderAt(`/network-agent/profiles/${R}/draft`)

  const back = screen.getByRole('link', { name: 'Back to profiles' })
  expect(back).toHaveAttribute('href', '/network-agent/profiles')

  await user.click(back)

  expect(where()).toBe('/network-agent/profiles')
})

test('Edit in profile builder opens the editor, which leads back here', async () => {
  const user = userEvent.setup()
  openDraft()
  const here = draftedProfilePath(R, DISCOVER_BACK)

  const edit = screen.getByRole('link', { name: 'Edit in profile builder' })
  expect(edit).toHaveAttribute('href', editorPath(R, here))

  await user.click(edit)

  expect(where()).toBe(editorPath(R, here))
  const back = screen.getByRole('link', { name: 'Back to drafted profile' })
  expect(back).toHaveAttribute('href', here)

  await user.click(back)

  expect(where()).toBe(here)
  expect(screen.getByRole('heading', { level: 1, name: 'Drafted profile: RUCKUS ICX 8200-48PF' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', DISCOVER_BACK)
})

test('View pull request shows the pull request in a dialog', async () => {
  const user = userEvent.setup()
  openDraft()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'View pull request' }))

  const dialog = within(screen.getByRole('dialog', { name: 'Pull request #482' }))
  expect(dialog.getByText('Public profile library · In review')).toBeInTheDocument()
  expect(dialog.getByText('Adds the profile drafted for RUCKUS ICX 8200-48PF from an SNMP walk.')).toBeInTheDocument()
  expect(dialog.getByText('It holds only the profile, never the walk data or anything that identifies you.')).toBeInTheDocument()

  // The dialog's own cross is named Close too, and the footer's button is the last of the two.
  const closers = dialog.getAllByRole('button', { name: 'Close' })
  await user.click(closers[closers.length - 1])

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'View pull request' })).toBeInTheDocument()
})

test('says which happened when the Demo merges it', () => {
  openDraft()

  act(() => updateState((s) => mergeDraftPr(s, R)))

  expect(screen.getByText('Raised automatically · public profile library · #482 · Merged')).toBeInTheDocument()
  expect(stages()).toEqual(['Drafted ✓, done', 'In use ✓, done', 'Pull request raised ✓, done', 'Merged ✓, done'])
  expect(screen.getByText('Merged: this profile is Standard now, and its local copy was removed.')).toBeInTheDocument()
  // The type the profile has now, not the Local it was.
  expect(screen.getByText('In use now · Standard · 48 devices polled with it')).toBeInTheDocument()
  expect(screen.queryByText(/stays Local and keeps working either way/)).not.toBeInTheDocument()
})

test('says it stays Local when the draft was changed before the Demo merges it', () => {
  updateState(() => saveCustomizedProfile(discovered(), R, customizedOf(112, 2)))
  renderAt(draftedProfilePath(R, DISCOVER_BACK))

  act(() => updateState((s) => mergeDraftPr(s, R)))

  expect(screen.getByText('Merged: you had edited this profile, so it stays Local and keeps working.')).toBeInTheDocument()
  expect(screen.getByText('In use now · Local · 48 devices polled with it')).toBeInTheDocument()
  expect(stages()[3]).toBe('Merged ✓, done')
})

test("says there's no drafted profile at an address with none", () => {
  updateState(() => discovered())
  const { unmount } = renderAt(draftedProfilePath('ruckus-icx', DISCOVER_BACK))

  expect(screen.getByText("There's no drafted profile at this address.")).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', DISCOVER_BACK)
  expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
  unmount()

  // A model whose walk has not started, as no device of it is found, has no screen either.
  renderAt(draftedProfilePath('linkwave-ax3000', DISCOVER_BACK))

  expect(screen.getByText("There's no drafted profile at this address.")).toBeInTheDocument()
})

test('shows Saved to your account once after the editor saves', async () => {
  const user = userEvent.setup()
  openDraft()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: 'Edit in profile builder' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(screen.getByRole('status')).toHaveTextContent(SAVED)
  // The notice is taken out of the history entry, so a reload or a return to the entry lacks it.
  expect(entryState()).toBe('null')
})

// The pull request panel carries the note. The pin is found by its name and the card by its label, and
// notes off takes both away and leaves the panel as it was.
test('pins its note on the pull request panel, and notes off takes it away', () => {
  setNotesOn(true)
  openDraft()
  const heading = screen.getByRole('heading', { level: 2, name: 'Pull request to the public profile library' })

  const pin = screen.getByRole('img', { name: 'Note 1' })
  expect(screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))).toEqual([
    'Note 1: Drafted profile',
  ])
  // The box a Noted puts round a block holds the pin, in its corner span, and the panel.
  expect(pin.parentElement!.parentElement).toContainElement(heading)
  expect(screen.queryByRole('img', { name: 'Note 2' })).not.toBeInTheDocument()

  act(() => setNotesOn(false))

  expect(screen.queryByRole('img', { name: 'Note 1' })).not.toBeInTheDocument()
  expect(screen.queryAllByLabelText(/^Note \d+: /)).toEqual([])
  expect(screen.getByRole('heading', { level: 2, name: 'Pull request to the public profile library' })).toBe(heading)
})
