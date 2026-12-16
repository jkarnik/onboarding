import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { ProfileEditorPage } from '../editor/ProfileEditorPage'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { collectorPlan } from '../logic/plan'
import { PING_ALWAYS_ON } from '../logic/polling'
import { completeStep, setSetupMode, setupPath, startSetup } from '../logic/setup'
import { connectInRegion, filledSample, liveOver } from '../logic/testStates'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())
// The test that starts in the editor stubs `fetch`, for the OID data the editor page asks for.
afterEach(() => vi.unstubAllGlobals())

const LEAD = 'Check the profiles in use and choose how often each one polls.'
const LEAD_SIMPLE = 'Check the profiles in use and how often devices are polled.'
const LATER_NOTE = 'Nothing here blocks go live. You can come back from Devices and Profiles.'
const DEFAULTS = 'How every device is monitored, unless its profile says otherwise'
const DEFAULTS_SIMPLE = 'How every device is monitored'
const REVIEW = setupPath('review')

// A demo on step 5, Review and customize: the presenter's sample in step 2 (flow on) and discovery run
// to the end, so all 10,214 devices and 37 flow senders are found, and the saved step moved up to Review
// as the four Continue buttons before it would leave it. A new setup is simple, so `atReviewSimple` is the
// step of a simple setup, which has no lists and no customizing on its profiles; `atReview` is the advanced
// one.
function atReviewSimple() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (const step of ['install', 'monitor', 'discover', 'exclude'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

function atReview() {
  atReviewSimple()
  updateState((s) => setSetupMode(s, 'advanced'))
}

// Says where the router is (path and query), so a test can read what a click wrote to the address.
function Address() {
  const { pathname, search } = useLocation()
  return <p data-testid="address">{`${pathname}${search}`}</p>
}

// Review and customize at its address, or at another: with a tab named in the query, say. The editor's
// page is in the routes too, for the tests that go to it or start in it. The notes are off, so the
// cards of the setup frame's notes layout are not in the page, where their long words could match a
// query. The test of the notes turns them on.
function renderStep(path = REVIEW) {
  setNotesOn(false)
  return render(
    <TestRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<ProfileEditorPage />} />
      </Routes>
      <Address />
    </TestRouter>,
  )
}

const profilesTable = () => screen.getByRole('table', { name: 'Profiles' })

// The profiles of the table: a row group each, after the header's.
const profileGroups = () => within(profilesTable()).getAllByRole('rowgroup').slice(1)

// The profile of the table with this name, which is the first line of its first cell.
function profileOf(name: string): HTMLElement {
  const found = profileGroups().find((group) => within(group).getAllByRole('cell')[0].firstElementChild?.textContent === name)
  if (found === undefined) throw new Error(`The table has no profile ${name}`)
  return found
}

// Whether each element comes after the one before it on the page.
function expectInOrder(...elements: Element[]) {
  elements.slice(1).forEach((later, i) => {
    expect(elements[i].compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
}

// A small stand-in for the OID data file the editor page fetches, and the selection the editor saves
// for it: two device OIDs, the data picks one of them and the customer adds the other. Never the real
// file, which is 30,000 lines.
const DATA = [
  { mib: 'IF-MIB', group: 'ifTable', oids: [
    { name: 'ifInOctets', oid: '1.3.6.1.2.1.2.2.1.10', suggested_role: 'metric', auto_selected: true },
    { name: 'ifInMulticastPkts', oid: '1.3.6.1.2.1.31.1.1.1.2', suggested_role: 'metric' },
  ] },
]
const SELECTION = {
  version: 1,
  device: 'RUCKUS ICX 7150-48P',
  sys_object_id: '',
  selected_oids: [
    { oid: '1.3.6.1.2.1.2.2.1.10', role: 'metric', selected: true },
    { oid: '1.3.6.1.2.1.31.1.1.1.2', role: 'metric', selected: true },
  ],
  extends: [],
  static_tags: [],
}

// A message as the browser delivers it to the page: from the editor's frame, at the page's origin.
function fromEditor(frame: HTMLIFrameElement, data: unknown) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', { data, origin: window.location.origin, source: frame.contentWindow }),
    )
  })
}

// Step 5 has no tabs: the devices are step 4's, and flow is kept or dropped on the Flow page once it
// arrives. The step is the defaults, then the profiles in their table, then the footer, and Continue is
// always on.
test('has the defaults and the profiles, no tabs', () => {
  atReview()
  renderStep()

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  const title = screen.getByRole('heading', { level: 2, name: 'Review and customize' })
  expect(screen.getByText(LEAD)).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.queryByRole('tab')).not.toBeInTheDocument()
  expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
  // Flow is on in the sample, and nothing of it is on the step.
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name: 'Keep flow' })).not.toBeInTheDocument()

  // The defaults, then the heading Profiles over the table of the 31 profiles in use, then the footer.
  const defaults = screen.getByRole('heading', { level: 3, name: DEFAULTS })
  const heading = screen.getByRole('heading', { level: 3, name: 'Profiles' })
  expect(profileGroups()).toHaveLength(31)
  expectInOrder(title, defaults, heading, profilesTable(), stuckBar())
  expect(screen.getByText(PING_ALWAYS_ON)).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'SNMP' })).toBeChecked()
  expect(screen.getByRole('combobox', { name: 'SNMP interval' })).toHaveDisplayValue('1 min')

  // The table of devices and Do this later went with the Devices tab: the footer is Back and Continue,
  // and Continue is on.
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Do this later' })).not.toBeInTheDocument()
  expect(screen.queryByText(LATER_NOTE)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
  expect(within(stuckBar()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Back', 'Continue'])
})

// A simple setup's step 5 is the same screen without what a simple setup lacks: its lead leaves out choosing
// how often each profile polls, and its table has no lists, no Customize, Edit or Reset to standard and no
// note on them. The defaults are all there, the offline count too.
test('in a simple setup the step has the defaults and a table with no lists or customizing', () => {
  atReviewSimple()
  expect(getState().mode).toBe('simple')
  renderStep()

  expect(screen.getByText(LEAD_SIMPLE)).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByText(LEAD)).not.toBeInTheDocument()
  const title = screen.getByRole('heading', { level: 2, name: 'Review and customize' })
  const defaults = screen.getByRole('heading', { level: 3, name: DEFAULTS_SIMPLE })
  const heading = screen.getByRole('heading', { level: 3, name: 'Profiles' })
  expectInOrder(title, defaults, heading, profilesTable(), stuckBar())
  expect(screen.getByRole('checkbox', { name: 'SNMP' })).toBeChecked()
  expect(screen.getByRole('combobox', { name: 'SNMP interval' })).toHaveDisplayValue('1 min')
  expect(screen.getByRole('combobox', { name: 'Missed pings before offline' })).toHaveDisplayValue('3 missed pings')

  expect(profileGroups()).toHaveLength(31)
  expect(screen.queryAllByRole('combobox', { name: /^(Ping|SNMP) for / })).toEqual([])
  for (const name of ['Customize', 'Edit', 'Reset to standard']) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  }
  expect(within(stuckBar()).getAllByRole('button').map((b) => b.textContent)).toEqual(['Back', 'Continue'])
})

test("in a simple setup the step's notes leave out the one on Customize and Local profiles", () => {
  atReviewSimple()
  renderStep()
  act(() => setNotesOn(true))

  expect(screen.getAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))).toEqual([
    'Note 1: Ping and SNMP: one entity',
    'Note 2: Defaults',
    'Note 3: Ping always on',
    'Note 4: Offline after missed pings',
    'Note 5: Drafted profiles',
  ])
})

// A simple setup has no polling per profile, so the notes on the defaults say nothing of a profile's own
// interval or override, or of SNMP turned off for a profile.
test('in a simple setup the notes on the defaults say nothing of polling per profile', () => {
  atReviewSimple()
  renderStep()
  act(() => setNotesOn(true))

  for (const name of ['Note 1: Ping and SNMP: one entity', 'Note 2: Defaults', 'Note 3: Ping always on', 'Note 4: Offline after missed pings']) {
    expect(screen.getByLabelText(name).textContent, name).not.toMatch(/profile|override|own interval|per profile/i)
  }
  expect(screen.getByLabelText('Note 3: Ping always on')).toHaveTextContent(
    'SNMP can still be off by default, which makes devices ping only.',
  )
})

// The defaults' controls are named SNMP, Ping interval and SNMP interval (Ping has the word and no box),
// and the lists on the table's rows are named for their profiles, so each of the three names is the
// defaults' alone.
test('the defaults keep their names beside the lists of the profiles', () => {
  atReview()
  renderStep()

  expect(screen.queryByLabelText('Ping')).not.toBeInTheDocument()
  expect(screen.getByLabelText('SNMP')).toBe(screen.getByRole('checkbox', { name: 'SNMP' }))
  expect(screen.getByLabelText('Ping interval')).toBe(screen.getByRole('combobox', { name: 'Ping interval' }))
  expect(screen.getByLabelText('SNMP interval')).toBe(screen.getByRole('combobox', { name: 'SNMP interval' }))
  expect(screen.getAllByRole('combobox', { name: /^Ping for / })).toHaveLength(31)
  expect(screen.getAllByRole('combobox', { name: /^SNMP for / })).toHaveLength(31)
})

// The step in the setup frame, with the notes on. The frame puts the notes layout round the step. jsdom
// does no layout and the layout counts a width it cannot measure as wide, so the cards are in its rail,
// numbered in the order of their elements down the page: the defaults' four, then the table's.
test('numbers its notes from the defaults down', () => {
  atReview()
  renderStep()
  act(() => setNotesOn(true))

  expect(screen.getAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))).toEqual([
    'Note 1: Ping and SNMP: one entity',
    'Note 2: Defaults and overrides',
    'Note 3: Ping always on',
    'Note 4: Offline after missed pings',
    'Note 5: Drafted profiles',
    'Note 6: Customize and Local profiles',
  ])
  // The defaults' pins come before the heading Profiles, and the table's after it.
  const heading = screen.getByRole('heading', { level: 3, name: 'Profiles' })
  expectInOrder(screen.getByRole('img', { name: 'Note 4' }), heading, screen.getByRole('img', { name: 'Note 5' }))
  expect(screen.getByRole('img', { name: 'Note 1' }).compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING)
    .toBeTruthy()
})

test('has Continue as its one solid button, with Back as a ghost', () => {
  atReview()
  renderStep()

  const solid = screen.getAllByRole('button').filter((b) => b.style.background === 'var(--blue)')
  expect(solid).toEqual([screen.getByRole('button', { name: 'Continue' })])
  expect(screen.getByRole('button', { name: 'Back' }).style.background).toBe('transparent')
})

// The step's footer (Back and Continue) is one bar that stays at the foot of the view, so it is in
// reach however far down the table goes. The bar is the box around the footer's row, which Back is a
// direct child of. Once live Back has another name, which the test for that passes.
const footerRow = (back = 'Back') => screen.getByRole('button', { name: back }).parentElement as HTMLElement
const stuckBar = (back = 'Back') => footerRow(back).parentElement as HTMLElement

test('keeps its footer stuck to the bottom of the view', () => {
  atReview()
  renderStep()

  const bar = stuckBar()
  expect(bar).toContainElement(screen.getByRole('button', { name: 'Continue' }))
  expect(bar).toHaveStyle({ position: 'sticky', bottom: '0px' })
  // The page's own background hides what scrolls under it. The page has 24px of padding below the
  // stuck bar that the background does not reach (rows were seen scrolling past in it), so a shadow
  // of the same colour fills those 24px.
  expect(bar.style.background).toBe('var(--bg)')
  expect(bar.style.boxShadow).toBe('0 24px 0 var(--bg)')
  // The line above marks its top: it is the footer row's own, the same as on every other step.
  expect(footerRow().style.borderTop).toBe('1px solid var(--border)')
  // It comes after the table, so at the end of the page it rests under it.
  expectInOrder(profilesTable(), bar)
})

// Once monitoring has started the customer got here from the setup summary, so the footer's Back
// returns to the summary and says so, and no link stands above the step. The footer is the same bar,
// with Back to the summary and Continue alone in it.
test('once live, Review and customize has a way back to the setup summary', () => {
  updateState(() => ({ ...liveOver(), currentStep: 'go-live' as const }))
  renderStep()

  expect(screen.queryByRole('link', { name: 'Back to setup summary' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continue' })).not.toHaveAttribute('aria-describedby')
  const bar = stuckBar('Back to setup summary')
  expect(bar).toHaveStyle({ position: 'sticky', bottom: '0px' })
  expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Back to setup summary', 'Continue',
  ])
})

test('during setup, Review and customize has no link back to the setup summary', () => {
  atReview()
  renderStep()

  expect(screen.queryByRole('link', { name: 'Back to setup summary' })).not.toBeInTheDocument()
})

// The table leads to the editor and asks it to lead back here, to the step itself.
test('the table opens the editor, which leads back to the step', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => DATA }) as Response))
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(within(profileOf('Ruckus ICX switches')).getByRole('button', { name: 'Customize' }))

  expect(screen.getByTestId('address').textContent)
    .toBe(`/network-agent/profiles/ruckus-icx/edit?back=${encodeURIComponent(REVIEW)}`)
  expect(screen.getByRole('link', { name: 'Back to Review and customize' })).toHaveAttribute('href', REVIEW)
})

// The editor was opened from the table of Review and customize, and saving sends the customer back to
// the step, with the notice shown once.
test('back from the editor reopens the step with the notice', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => DATA }) as Response))
  atReview()
  renderStep(`/network-agent/profiles/ruckus-icx/edit?back=${encodeURIComponent(REVIEW)}`)
  expect(screen.getByRole('heading', { level: 1, name: 'Ruckus ICX switches' })).toBeInTheDocument()

  // The data arrives, the editor says it is ready and is opened, then the customer saves.
  const frame = screen.getByTitle('SNMP profile editor') as HTMLIFrameElement
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  fromEditor(frame, { source: 'snmp-profile-editor', type: 'ready' })
  fromEditor(frame, { source: 'snmp-profile-editor', type: 'save', selection: SELECTION })

  // Review and customize, with one notice, over the table.
  expect(screen.getByTestId('address').textContent).toBe(REVIEW)
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  const [notice, ...more] = screen.getAllByRole('status')
  expect(more).toEqual([])
  expect(notice).toHaveTextContent(/^Saved to your account$/)
  expectInOrder(notice, profilesTable())
  // The profile is the customer's own now: a Local profile with the editor's counts, and the standard
  // profile it extends is greyed below it.
  const local = profileOf('Ruckus ICX switches (Acme)')
  // The profile ships with 110 metrics and the selection adds 1 to the data's start: 111.
  expect(within(local).getAllByRole('cell')[3].textContent).toBe('111+1 added')
  expect(local).toHaveTextContent('extends Ruckus ICX switches · +1 metric')
  expect(local.nextElementSibling).toBe(profileOf('Ruckus ICX switches'))
  expect(profileOf('Ruckus ICX switches')).toHaveTextContent('customized as Ruckus ICX switches (Acme)')
})

// The step takes no notice of a tab named in its address, which old links and bookmarks still carry.
test.each(['profiles', 'flow', 'devices'])('a link to its old %s tab opens the one screen', (name) => {
  atReview()
  renderStep(`${REVIEW}?tab=${name}`)

  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: DEFAULTS })).toBeInTheDocument()
  expect(profileGroups()).toHaveLength(31)
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
})

// The defaults on the step are the saved ones: one changed here re-sizes the plan, and a profile that
// follows the defaults still says Default.
test('a default changed on the step re-sizes the plan', async () => {
  const user = userEvent.setup()
  atReview()
  const before = collectorPlan(getState())
  renderStep()

  await user.selectOptions(screen.getByRole('combobox', { name: 'SNMP interval' }), '2 min')

  expect(getState().polling.defaults.snmp).toEqual({ on: true, seconds: 120 })
  expect(collectorPlan(getState()).load).toBeLessThan(before.load)
  expect(within(profileOf('Poly VVX phones')).getByRole('combobox', { name: 'SNMP for Poly VVX phones' }))
    .toHaveDisplayValue('Default')
})

test('Continue moves on to step 6', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(getState().currentStep).toBe('go-live')
})

// Back only opens step 4. Unlike Continue it saves nothing, so the saved step stays as it was.
test('Back opens step 4 and changes nothing that is saved', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(getState().currentStep).toBe('review')
})
