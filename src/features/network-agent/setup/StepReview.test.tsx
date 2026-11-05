import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { ProfileEditorPage } from '../editor/ProfileEditorPage'
import { setReviewDeferred } from '../logic/devices'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setFlow } from '../logic/monitor'
import { completeStep, startSetup } from '../logic/setup'
import { liveOver } from '../logic/testStates'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())
// The test that starts in the editor stubs `fetch`, for the OID data the editor page asks for.
afterEach(() => vi.unstubAllGlobals())

const LEAD =
  'Check what discovery found and choose how each device is monitored. Every rule you set here also applies to future discoveries.'
const LATER_NOTE = 'Nothing here blocks go live. You can come back from Devices and Profiles.'
const ROUTER = 'NY-NYC-HQ01-RTR1'
const NEXT_ROUTER = 'NY-NYC-HQ01-RTR2'

// A demo on step 5, Review and customize: the presenter's sample in step 2 (flow on) and discovery run
// to the end, so all 10,214 devices and 37 flow senders are found, and the saved step moved up to Review
// as the four Continue buttons before it would leave it.
function atReview() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (const step of ['install', 'monitor', 'discover', 'exclude'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// Says where the router is (path and query), so a test can read what a click wrote to the address.
function Address() {
  const { pathname, search } = useLocation()
  return <p data-testid="address">{`${pathname}${search}`}</p>
}

// Review and customize at its address, or at another: with a tab named in the query, say. The editor's
// page is in the routes too, for the test that starts in it and comes back.
function renderStep(path = '/network-agent/setup/review') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path="/network-agent/profiles/:profileId/edit" element={<ProfileEditorPage />} />
      </Routes>
      <Address />
    </MemoryRouter>,
  )
}

const tab = (name: string) => screen.getByRole('tab', { name })
// The panel that is open: the others are hidden, which keeps them out of a query by role.
const openPanel = () => screen.getByRole('tabpanel')
const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent)
// A flow card is a group named for its device.
const card = (hostname: string) => screen.getByRole('group', { name: hostname })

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

test('opens on the Devices tab with three tabs', () => {
  atReview()
  renderStep()

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  expect(screen.getByText(LEAD)).toHaveStyle({ color: 'var(--muted)' })

  // Devices, Profiles and Flow, with Devices open.
  expect(screen.getByRole('tablist', { name: 'Review and customize' })).toBeInTheDocument()
  expect(tabNames()).toEqual(['Devices', 'Profiles', 'Flow'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'false')
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'false')

  // The open panel is Devices: the rules card, then the table with its pager.
  const panel = screen.getByRole('tabpanel', { name: 'Devices' })
  expect(panel).toHaveAttribute('id', 'panel-review-devices')
  expect(within(panel).getByRole('heading', { level: 3, name: 'Exclusion rules' })).toBeInTheDocument()
  expect(within(panel).getByRole('table', { name: 'Devices' })).toBeInTheDocument()
  expect(within(panel).getByText('Showing 1–50 of 10,214')).toBeInTheDocument()

  // The other two panels are in the page, hidden, so each tab has the panel it points to.
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  for (const id of ['profiles', 'flow']) {
    expect(document.getElementById(`panel-review-${id}`)).toHaveAttribute('hidden')
    expect(document.getElementById(`panel-review-${id}`)).toHaveAttribute('aria-labelledby', `tab-review-${id}`)
  }
})

test('has Continue as its one solid button, with Back and Do this later as ghosts, and a note', () => {
  atReview()
  renderStep()

  const solid = screen.getAllByRole('button').filter((b) => b.style.background === 'var(--blue)')
  expect(solid).toEqual([screen.getByRole('button', { name: 'Continue' })])
  expect(screen.getByRole('button', { name: 'Back' }).style.background).toBe('transparent')
  expect(screen.getByRole('button', { name: 'Do this later' }).style.background).toBe('transparent')
  expect(screen.getByText(LATER_NOTE)).toHaveStyle({ color: 'var(--muted)' })
})

// The step's footer (Back, Continue, Do this later and the note) is one bar that stays at the foot of
// the view, so it is in reach however far down the table or the flow cards go. The bar is the box
// around the footer's row, which Back is a direct child of. Once live Back has another name, which the
// test for that passes.
const footerRow = (back = 'Back') => screen.getByRole('button', { name: back }).parentElement as HTMLElement
const stuckBar = (back = 'Back') => footerRow(back).parentElement as HTMLElement

test('keeps its footer stuck to the bottom of the view', () => {
  atReview()
  renderStep()

  const bar = stuckBar()
  expect(bar).toContainElement(screen.getByRole('button', { name: 'Continue' }))
  expect(bar).toContainElement(screen.getByRole('button', { name: 'Do this later' }))
  expect(bar).toContainElement(screen.getByText(LATER_NOTE))
  expect(bar).toHaveStyle({ position: 'sticky', bottom: '0px' })
  // The page's own background hides what scrolls under it. The page has 24px of padding below the
  // stuck bar that the background does not reach (rows were seen scrolling past in it), so a shadow
  // of the same colour fills those 24px.
  expect(bar.style.background).toBe('var(--bg)')
  expect(bar.style.boxShadow).toBe('0 24px 0 var(--bg)')
  // The line above marks its top: it is the footer row's own, the same as on every other step.
  expect(footerRow().style.borderTop).toBe('1px solid var(--border)')
  // It comes after the tabs and their panels, so at the end of the page it rests under them.
  const followsTabs = screen.getByRole('tablist').compareDocumentPosition(bar)
  expect(followsTabs & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('ties the note to Do this later, and only to that button', () => {
  atReview()
  renderStep()

  expect(screen.getByRole('button', { name: 'Do this later' })).toHaveAccessibleDescription(LATER_NOTE)
  expect(screen.getByRole('button', { name: 'Continue' })).not.toHaveAttribute('aria-describedby')
})

// "Do this later" is for a setup in progress. Once monitoring has started the customer got here from the
// setup summary and has nothing to put off, so the step offers Continue alone, and the footer's Back, which
// returns to the summary, takes the place of the way out. Its note goes with the button it describes, and
// the saved "left for later" is not written by a button that is not there.
test('once live, Review and customize has no Do this later and no note for it, and a way back instead', () => {
  updateState(() => ({ ...liveOver(), currentStep: 'go-live' as const }))
  renderStep()

  expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Do this later' })).not.toBeInTheDocument()
  expect(screen.queryByText(LATER_NOTE)).not.toBeInTheDocument()
  // The way back is the footer's, and no link stands above the step.
  expect(screen.queryByRole('link', { name: 'Back to setup summary' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continue' })).not.toHaveAttribute('aria-describedby')
  // The footer is the same bar, with Back to the summary and Continue alone in it.
  const bar = stuckBar('Back to setup summary')
  expect(bar).toHaveStyle({ position: 'sticky', bottom: '0px' })
  expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Back to setup summary', 'Continue',
  ])
})

// Whether the Flow tab is there goes by the flow listener that runs: the saved answer once live, and not an
// edit of step 2 that waits for its save.
test('once live, the Flow tab follows the flow that is saved, not an unsaved edit of step 2', () => {
  updateState(() => ({ ...liveOver(), currentStep: 'go-live' as const }))
  updateState((s) => setFlow(s, false))
  renderStep()

  expect(tabNames()).toEqual(['Devices', 'Profiles', 'Flow'])
  act(() => updateState(applyLiveMonitor))
  expect(tabNames()).toEqual(['Devices', 'Profiles'])
})

test('during setup, Review and customize still has Do this later and its note', () => {
  atReview()
  renderStep()

  expect(screen.getByRole('button', { name: 'Do this later' })).toBeInTheDocument()
  expect(screen.getByText(LATER_NOTE)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Back to setup summary' })).not.toBeInTheDocument()
})

test('opens on the tab the address names', () => {
  atReview()
  renderStep('/network-agent/setup/review?tab=profiles')

  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'false')
  const panel = screen.getByRole('tabpanel', { name: 'Profiles' })
  expect(within(panel).getByRole('table', { name: 'Profiles' })).toBeInTheDocument()
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
})

test('opens on Devices when the address names Flow and flow is off', () => {
  atReview()
  updateState((s) => setFlow(s, false))
  renderStep('/network-agent/setup/review?tab=flow')

  expect(tabNames()).toEqual(['Devices', 'Profiles'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
})

test('writes the open tab to the address, so coming back to the step reopens it', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()
  expect(screen.getByTestId('address').textContent).toBe('/network-agent/setup/review')

  await user.click(tab('Flow'))

  expect(screen.getByTestId('address').textContent).toBe('/network-agent/setup/review?tab=flow')
})

test('hides Flow when flow is off', () => {
  atReview()
  updateState((s) => setFlow(s, false))
  renderStep()

  expect(tabNames()).toEqual(['Devices', 'Profiles'])
  expect(screen.queryByRole('tab', { name: 'Flow' })).not.toBeInTheDocument()
  // No Flow panel is in the page either, hidden or not, and nothing of it is on the screen.
  expect(document.getElementById('panel-review-flow')).toBeNull()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(openPanel()).toHaveAttribute('id', 'panel-review-devices')
})

test('the Profiles tab lists the profiles', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(tab('Profiles'))

  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'false')
  // Profiles is the one panel in view, and holds the table of the 31 profiles in use.
  const panel = screen.getByRole('tabpanel', { name: 'Profiles' })
  expect(panel).toHaveAttribute('id', 'panel-review-profiles')
  const table = within(panel).getByRole('table', { name: 'Profiles' })
  const [, body] = within(table).getAllByRole('rowgroup')
  expect(within(body).getAllByRole('row')).toHaveLength(31)
  // The Ruckus ICX switches row, as the Profiles tab has it: its metrics, its interval, its way in.
  const row = within(table).getByText('Ruckus ICX switches').closest('tr') as HTMLElement
  expect(within(row).getAllByRole('cell')[2]).toHaveTextContent(/^110$/)
  expect(within(row).getByRole('combobox', { name: 'Polling interval for Ruckus ICX switches' }))
    .toHaveValue('60')
  expect(within(row).getByRole('button', { name: 'Customize' })).toBeInTheDocument()
  // The line that held its place before the table was built is gone.
  expect(screen.queryByText('Profiles in use and the profile editor open here.')).not.toBeInTheDocument()
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(document.getElementById('panel-review-devices')).toHaveAttribute('hidden')
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
})

// The editor was opened from Profiles in Review and customize, and saving sends the customer back to
// the tab they left, with the notice, rather than to Devices where a visit to the step opens.
test('back from the editor reopens Profiles with the notice', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => DATA }) as Response))
  atReview()
  const back = encodeURIComponent('/network-agent/setup/review?tab=profiles')
  renderStep(`/network-agent/profiles/ruckus-icx/edit?back=${back}`)
  expect(screen.getByRole('heading', { level: 1, name: 'Ruckus ICX switches' })).toBeInTheDocument()

  // The data arrives, the editor says it is ready and is opened, then the customer saves.
  const frame = screen.getByTitle('SNMP profile editor') as HTMLIFrameElement
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  fromEditor(frame, { source: 'snmp-profile-editor', type: 'ready' })
  fromEditor(frame, { source: 'snmp-profile-editor', type: 'save', selection: SELECTION })

  // Review and customize, with Profiles the open tab and the notice over its table.
  expect(screen.getByTestId('address').textContent).toBe('/network-agent/setup/review?tab=profiles')
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  const panel = screen.getByRole('tabpanel', { name: 'Profiles' })
  expect(within(panel).getByRole('status')).toHaveTextContent('Saved to your account')
  // The profile is the customer's own now: the editor's counts and the Source say so.
  const row = within(panel).getByText('Ruckus ICX switches').closest('tr') as HTMLElement
  expect(row).toHaveTextContent('2 · 1 custom')
  expect(row).toHaveTextContent('Customized · your account')
})

test("shows the Flow tab's devices", async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(tab('Flow'))

  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  const panel = screen.getByRole('tabpanel', { name: 'Flow' })
  expect(panel).toHaveAttribute('id', 'panel-review-flow')
  expect(
    within(panel).getByText('Flow from 37 devices arrives at 10.20.0.15 UDP 9995'),
  ).toBeInTheDocument()
  expect(within(panel).getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
  expect(within(panel).getAllByRole('group')).toHaveLength(37)
  const first = within(panel).getByRole('group', { name: ROUTER })
  expect(within(first).getByText('6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(within(first).getByRole('checkbox', { name: 'Keep flow' })).toBeChecked()
  // Devices is out of view, though still in the page.
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
})

test('Continue moves on to step 6', async () => {
  const user = userEvent.setup()
  atReview()
  // An earlier "Do this later" is cleared by coming back and pressing Continue.
  updateState((s) => setReviewDeferred(s, true))
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(getState().review.deferred).toBe(false)
  expect(getState().currentStep).toBe('go-live')
})

// Back only opens step 4. Unlike Continue and Do this later it saves nothing, so the saved step and
// "left for later" stay as they were.
test('Back opens step 4 and changes nothing that is saved', async () => {
  const user = userEvent.setup()
  atReview()
  updateState((s) => setReviewDeferred(s, true))
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(getState().review.deferred).toBe(true)
  expect(getState().currentStep).toBe('review')
})

test('Do this later moves on and remembers it', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Do this later' }))

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(getState().review.deferred).toBe(true)
  expect(getState().currentStep).toBe('go-live')
})

test("keeps each tab's work while another tab is open", async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()
  const search = () => screen.getByLabelText('Search devices')
  const interfaces = () => screen.getByRole('list', { name: `Interfaces of ${ROUTER}` })

  // Devices: search for one router and select it.
  await user.click(search())
  await user.paste(NEXT_ROUTER)
  await user.click(screen.getByRole('checkbox', { name: `Select ${NEXT_ROUTER}` }))
  expect(screen.getByText('1 selected')).toBeInTheDocument()

  // Flow: open the interfaces of another router's card.
  await user.click(tab('Flow'))
  await user.click(
    within(card(ROUTER)).getByRole('button', { name: `Show interfaces for ${ROUTER}` }),
  )
  expect(interfaces()).toBeInTheDocument()

  // With Devices out of view its search is still in the page, still holding the text.
  expect(search()).toHaveValue(NEXT_ROUTER)
  await user.click(tab('Profiles'))
  await user.click(tab('Devices'))

  expect(search()).toHaveValue(NEXT_ROUTER)
  expect(screen.getByText('1 selected')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: `Select ${NEXT_ROUTER}` })).toBeChecked()

  await user.click(tab('Flow'))

  expect(interfaces()).toBeInTheDocument()
  expect(
    within(card(ROUTER)).getByRole('button', { name: `Hide interfaces for ${ROUTER}` }),
  ).toBeInTheDocument()
})

test('falls back to Devices when flow is turned off with Flow open', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()
  await user.click(tab('Flow'))
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toBeInTheDocument()

  act(() => updateState((s) => setFlow(s, false)))

  // Flow goes and Devices opens in its place, so the row of tabs still has a stop for the Tab key.
  expect(tabNames()).toEqual(['Devices', 'Profiles'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('tabindex', '0')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
  expect(document.getElementById('panel-review-flow')).toBeNull()
})

// The open tab lives in the address (?tab=), not in storage: a visit to the step with no ?tab=
// opens on Devices, whatever tab the last visit left open.
test('a new visit to the step opens on Devices', async () => {
  const user = userEvent.setup()
  atReview()
  const first = renderStep()
  await user.click(tab('Flow'))
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  first.unmount()

  renderStep()

  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
})
