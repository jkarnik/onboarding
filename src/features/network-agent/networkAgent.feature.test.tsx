import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { TestRouter } from '../../test/router'
import { resetNetworkAgent, updateState } from './data/networkAgentStore'
import { draftedProfilePath } from './logic/draftedProfile'
import { EXTRA_SCAN_TICKS, skipDiscovery, startDiscovery } from './logic/discovery'
import { completeStep, setSetupMode, startSetup } from './logic/setup'
import { advance } from './logic/simulation'
import {
  connectInRegion, discovered, eventFound, filledSample, readyToStart, running,
} from './logic/testStates'
import { networkAgentFeature } from './networkAgent.feature'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

test('network agent manifest exposes its routes and nav section', () => {
  expect(networkAgentFeature.id).toBe('network-agent')
  // Between the Network section (0) and the Integrate section (20).
  expect(networkAgentFeature.order).toBe(10)
  expect(networkAgentFeature.routes.map((r) => r.path)).toEqual([
    '/network-agent',
    '/network-agent/setup',
    '/network-agent/setup/:step',
    '/network-agent/new-devices',
    '/network-agent/setup-summary',
    '/network-agent/devices',
    '/network-agent/flow',
    '/network-agent/profiles',
    '/network-agent/profiles/:profileId/edit',
    '/network-agent/profiles/:profileId/draft',
  ])
  expect(networkAgentFeature.nav).toHaveLength(1)
  const section = networkAgentFeature.nav[0]
  expect(section.kind).toBe('section')
  if (section.kind === 'section') {
    expect(section.label).toBe('Network Agent')
    // The Devices page and its link are gone. Flow is in the list, and is shown once flow is live.
    expect(section.links.map((l) => l.label)).toEqual(['Overview', 'Profiles', 'Flow'])
    expect(section.links.map((l) => l.to)).toEqual([
      '/network-agent',
      '/network-agent/profiles',
      '/network-agent/flow',
    ])
    // Without `end`, the Overview link would also light up on Profiles and Flow.
    expect(section.links.map((l) => l.end)).toEqual([true, undefined, undefined])
    // `end` also keeps it off the setup pages, the review of new devices and the setup summary, which
    // have no link of their own, so all three are listed as extra paths to stay lit on.
    expect(section.links.map((l) => l.alsoActiveOn)).toEqual([
      ['/network-agent/setup', '/network-agent/new-devices', '/network-agent/setup-summary'],
      undefined,
      undefined,
    ])
    // Only the Flow link comes and goes with the demo.
    expect(section.links.map((l) => l.useShown !== undefined)).toEqual([false, false, true])
  }
})

test('network agent manifest adds its background ticker and its Demo controls section', () => {
  expect(networkAgentFeature.background).toBe(NetworkAgentRuntime)
  expect(networkAgentFeature.demo?.label).toBe('Network Agent')
  expect(networkAgentFeature.demo?.Controls).toBe(NetworkAgentDemoControls)
  // The panel's "Reset demo to empty" must clear this feature's saved state.
  expect(networkAgentFeature.demo?.reset).toBe(resetNetworkAgent)
})

// Renders the manifest's own routes, so each route's element is what the manifest says it is. A test
// about the address passes `Where`, which shows it.
function renderAt(path: string, tracker?: ReactNode) {
  return render(
    <TestRouter initialEntries={[path]}>
      <Routes>
        {networkAgentFeature.routes.map((r) => (
          <Route key={r.path} path={r.path} element={r.element} />
        ))}
      </Routes>
      {tracker}
    </TestRouter>,
  )
}

// Where the router has taken the customer, and how: a redirect REPLACEs the entry it was asked for.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{`${useNavigationType()} ${pathname}${search}`}</p>
}

const where = () => screen.getByTestId('where').textContent

// The Flow page's cards are groups named for their device. While the notes are on the page's rail is a
// group too, named Notes, so the cards are the groups it is not.
const flowCards = () =>
  screen.getAllByRole('group').filter((group) => group.getAttribute('aria-label') !== 'Notes')

test('/network-agent shows the overview', () => {
  renderAt('/network-agent')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Start setup' })).toBeInTheDocument()
})

test('/network-agent/setup/:step shows the setup page', () => {
  updateState((s) => ({ ...s, status: 'setup', currentStep: 'install' }))
  renderAt('/network-agent/setup/install')

  expect(screen.getByText('Step 1 of 6 · About 2 min')).toBeInTheDocument()
})

// A trimmed address, or a bookmark of one, must not be a blank page: it goes to the overview, which
// shows the empty state, with Resume setup once setup has started.
test('/network-agent/setup with no step lands on the overview', () => {
  renderAt('/network-agent/setup')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Start setup' })).toBeInTheDocument()
})

test('/network-agent/setup with no step lands on the overview, which offers to resume setup', async () => {
  const user = userEvent.setup()
  updateState((s) => ({ ...s, status: 'setup', currentStep: 'monitor' }))
  renderAt('/network-agent/setup')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
  expect(screen.queryByText('Step 2 of 6 · About 3 min')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Resume setup' }))

  expect(screen.getByText('Step 2 of 6 · About 3 min')).toBeInTheDocument()
})

// Back on the first step leaves setup for the overview, which now has Resume setup in place of Start
// setup, and Resume setup opens the first step again. The pages have tests of their own with the other
// one stood in for; this is the two together.
test('Back on step 1 lands on the overview, and Resume setup opens step 1 again', async () => {
  const user = userEvent.setup()
  renderAt('/network-agent')
  await user.click(screen.getByRole('button', { name: 'Start setup' }))
  expect(screen.getByText('Step 1 of 6 · About 2 min')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(screen.queryByText('Step 1 of 6 · About 2 min')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Resume setup' }))

  expect(screen.getByText('Step 1 of 6 · About 2 min')).toBeInTheDocument()
})

test.each([
  ['/network-agent/flow', 'Flow', 'Flow appears here once flow is arriving.'],
  ['/network-agent/profiles', 'Profiles', 'Profiles appear here after discovery matches your devices.'],
])('%s shows an empty state while there is nothing to show yet', (path, title, message) => {
  renderAt(path)

  expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  expect(screen.getByText(message)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Deploy the Network Agent' })).toBeInTheDocument()
})

// The empty state has the same h1, so the h1 alone would not tell the Flow page from it. The cards
// are only on the page, which makes this the proof that the route's element is FlowPage.
test('/network-agent/flow shows the Flow page once flow is live', () => {
  updateState(() => running())
  renderAt('/network-agent/flow')

  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  // Three machines are in, none of them a flow machine yet: the line gives no address.
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(flowCards()).toHaveLength(37)
  expect(screen.queryByText('Flow appears here once flow is arriving.')).not.toBeInTheDocument()
})

// The Devices page is gone. An old link to it, a bookmark or an entry of the history, opens the Flow
// page when it asked for the Flow tab, and the Overview otherwise. The redirect replaces the entry, so
// the browser's Back does not return to the address that redirects.
test.each([
  ['/network-agent/devices?tab=flow', '/network-agent/flow'],
  ['/network-agent/devices?x=1&tab=flow', '/network-agent/flow'],
  ['/network-agent/devices', '/network-agent'],
  ['/network-agent/devices?tab=devices', '/network-agent'],
  ['/network-agent/devices?tab=profiles', '/network-agent'],
  ['/network-agent/devices?tab=', '/network-agent'],
])('old Devices links redirect: %s opens %s', (old, now) => {
  renderAt(old, <Where />)

  expect(where()).toBe(`REPLACE ${now}`)
})

// Flow is not arriving yet, so the page the old link reaches is its empty state and not a blank page.
test("an old link to the Devices page's Flow tab, before flow is live, opens the Flow page's empty state", () => {
  renderAt('/network-agent/devices?tab=flow', <Where />)

  expect(where()).toBe('REPLACE /network-agent/flow')
  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  expect(screen.getByText('Flow appears here once flow is arriving.')).toBeInTheDocument()
})

test("an old link to the Devices page's Flow tab, once flow is live, opens the Flow page", () => {
  updateState(() => running())
  renderAt('/network-agent/devices?tab=flow')

  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  expect(flowCards()).toHaveLength(37)
})

test('an old link to the Devices page with no Flow tab opens the Overview, and nothing of Devices is left', () => {
  updateState(() => running())
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Devices' })).not.toBeInTheDocument()
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
})

// The same for Profiles: the empty state has the page's h1, so the h1 alone would not tell them apart.
// The table is only on the page, which makes this the proof that the route's element is ProfilesPage.
test('/network-agent/profiles shows the Profiles page once discovery is done', () => {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderAt('/network-agent/profiles')

  expect(screen.getByRole('heading', { level: 1, name: 'Profiles' })).toBeInTheDocument()
  expect(screen.getByRole('table', { name: 'Profiles' })).toBeInTheDocument()
  expect(
    screen.queryByText('Profiles appear here after discovery matches your devices.'),
  ).not.toBeInTheDocument()
})

// The review of the new devices is reached from the overview's alert. With the scheduled discovery run,
// the table is only on the page, which makes this the proof that the route's element is NewDevicesPage.
test('/network-agent/new-devices shows the new devices page once the scheduled discovery has run', () => {
  updateState(() => eventFound())
  renderAt('/network-agent/new-devices')

  expect(screen.getByRole('heading', { level: 1, name: 'New devices' })).toBeInTheDocument()
  expect(screen.getByRole('table', { name: 'New devices' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to overview' })).toHaveAttribute('href', '/network-agent')
})

// A bookmark of the page, or Back to it after everything is decided about, is not an error.
test('/network-agent/new-devices says there is nothing to review when the scheduled discovery has not run', () => {
  renderAt('/network-agent/new-devices')

  expect(screen.getByRole('heading', { level: 1, name: 'New devices' })).toBeInTheDocument()
  expect(screen.getByText('No new devices to review.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

// The setup summary is the page behind Edit, for a setup that is live. Its sections are only on the page,
// which makes this the proof that the route's element is SetupSummaryPage.
test('/network-agent/setup-summary shows the setup summary once monitoring has started', () => {
  updateState(() => running())
  renderAt('/network-agent/setup-summary')

  expect(screen.getByRole('heading', { level: 1, name: 'Setup summary' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Name', 'Install', 'Machines', 'What to monitor', 'Excluded devices', 'Profiles and polling', 'Flow',
    'Deployment plan',
  ])
})

// A bookmark of the page from before the agent is live, or after a reset, is not an error: it goes to
// the overview.
test('/network-agent/setup-summary before go live lands on the overview', () => {
  renderAt('/network-agent/setup-summary')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Setup summary' })).not.toBeInTheDocument()
})

// The editor page has tests of its own. Here it is only shown that the route reaches it, with a
// fetch that never answers so that the page stays as it first renders.
test('/network-agent/profiles/:profileId/edit shows the profile editor in a frame', () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  renderAt('/network-agent/profiles/ruckus-icx/edit')

  expect(screen.getByRole('heading', { level: 1, name: 'Ruckus ICX switches' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to profiles' })).toHaveAttribute('href', '/network-agent/profiles')
  expect(screen.getByTitle('SNMP profile editor')).toHaveAttribute('src', '/profile-editor/editor.html')
})

// The drafted profile screen has tests of its own. Here the route is shown to reach it at the address
// draftedProfilePath makes, which is the shape the editor's Back names a drafted profile by, so the
// editor opened from the screen leads back to it and calls it so, through the real routes and the real
// editor.
test('/network-agent/profiles/:profileId/draft shows the drafted profile, and the editor leads back to it', async () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  const user = userEvent.setup()
  // Advanced, where the screen offers Edit in profile builder.
  updateState(() => setSetupMode(discovered(), 'advanced'))
  const back = '/network-agent/setup/discover?model=ruckus-icx-8200-48pf'
  const here = draftedProfilePath('ruckus-icx-8200-48pf', back)
  renderAt(here, <Where />)

  expect(where()).toBe(`POP ${here}`)
  expect(screen.getByRole('heading', { level: 1, name: 'Drafted profile: RUCKUS ICX 8200-48PF' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Pull request to the public profile library' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Back to Discover' })).toHaveAttribute('href', back)

  await user.click(screen.getByRole('link', { name: 'Edit in profile builder' }))

  expect(where()).toMatch(/^PUSH \/network-agent\/profiles\/ruckus-icx-8200-48pf\/edit\?back=/)
  const backLink = screen.getByRole('link', { name: 'Back to drafted profile' })
  expect(backLink).toHaveAttribute('href', here)

  await user.click(backLink)

  expect(where()).toBe(`PUSH ${here}`)
  expect(screen.getByRole('heading', { level: 1, name: 'Drafted profile: RUCKUS ICX 8200-48PF' })).toBeInTheDocument()
})

// The journey of an edit through the real routes, which the page tests walk a hop at a time against
// stand-ins: the summary's Edit, step 2 in the setup frame while live, a range added, Discover the new
// ranges, and the summary again with the scan, which ends on the ticks. A real setup ends on step 6,
// and the setup page admits only the steps up to the one the setup is on, so the demo is on its last
// step.
const live = () => ({ ...running(), currentStep: 'go-live' as const })
const summarySection = (title: string) => within(screen.getByRole('region', { name: title }))

test('the journey of an edit: the summary, Edit, a range added, Discover the new ranges, the scan, its result', async () => {
  const user = userEvent.setup()
  updateState(live)
  renderAt('/network-agent/setup-summary')

  await user.click(screen.getByRole('link', { name: 'Edit what to monitor' }))

  // Step 2 opens in the setup frame, with the saved answers in its boxes and nothing yet to save, so the
  // footer's button is plain Continue.
  expect(screen.getByText('Step 2 of 6 · About 3 min')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  const ranges = screen.getByRole('textbox', { name: /^IP ranges and individual IPs/ })
  await user.clear(ranges)
  await user.click(ranges)
  await user.paste(`${running().monitor.targetsText}\n10.20.0.0/16`)
  await user.click(screen.getByRole('button', { name: 'Discover the new ranges' }))

  // The summary opens on the saved change: the added range is among the ranges and its scan is running.
  // Step 2's button passes { focus: 'monitor' } with the router, so the focus is on the heading of the
  // section that was edited. (The page's side of that is tested in SetupSummaryPage.test.tsx.)
  expect(screen.getByRole('heading', { level: 1, name: 'Setup summary' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'What to monitor' })).toHaveFocus()
  expect(summarySection('What to monitor').getAllByRole('listitem')[0]).toHaveTextContent(
    '4 ranges: 10.10.0.0/16, 10.64.0.0/16, 10.200.0.0/16, 10.20.0.0/16',
  )
  expect(summarySection('What to monitor').getByRole('status')).toHaveTextContent(
    'Discovering new devices in 10.20.0.0/16…',
  )

  for (let i = 0; i < EXTRA_SCAN_TICKS; i++) act(() => updateState(advance))

  expect(summarySection('What to monitor').getByRole('status')).toHaveTextContent(
    'No new devices in 10.20.0.0/16.',
  )
  expect(screen.queryByText('Discovering new devices in 10.20.0.0/16…')).not.toBeInTheDocument()
})

// The summary's other links, through the real routes. The excluded devices and the profiles and polling
// are edited in their steps, in the setup frame; flow is edited on the live Flow page, with no setup
// frame around it; and the way back under the heading lands on the live Overview, which links to the
// summary again.
test.each([
  ['Edit excluded devices', 'Step 4 of 6 · About 5 min', 'Exclude devices'],
  ['Edit profiles and polling', 'Step 5 of 6 · About 10 min', 'Review and customize'],
])('the summary, %s: the setup frame opens on its step', async (link, step, title) => {
  const user = userEvent.setup()
  updateState(live)
  renderAt('/network-agent/setup-summary')

  await user.click(screen.getByRole('link', { name: link }))

  expect(screen.getByText(step)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument()
})

test('the summary, Edit flow: the live Flow page opens, with no setup frame', async () => {
  const user = userEvent.setup()
  updateState(live)
  renderAt('/network-agent/setup-summary')

  await user.click(screen.getByRole('link', { name: 'Edit flow' }))

  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  expect(flowCards()).toHaveLength(37)
  expect(screen.queryByText(/^Step \d of 6/)).not.toBeInTheDocument()
})

test('the summary, Back to overview: the live Overview opens, and Edit setup leads to the summary again', async () => {
  const user = userEvent.setup()
  updateState(live)
  renderAt('/network-agent/setup-summary')

  await user.click(screen.getByRole('link', { name: 'Back to overview' }))

  expect(screen.queryByRole('heading', { name: 'Setup summary' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Edit setup' })).toHaveAttribute('href', '/network-agent/setup-summary')
})

// A discovered demo in setup, with the saved step moved up to Review and customize as the four Continue
// buttons before it would leave it, so that the step opens. A new setup is simple, which has no Customize
// button on its table, so this one is advanced.
function atReview() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (const step of ['install', 'monitor', 'discover', 'exclude'] as const) {
    updateState((s) => completeStep(s, step))
  }
  updateState((s) => setSetupMode(s, 'advanced'))
}

// The editor, opened from the table of step 5 or of the Profiles page, leads back to the page it was
// opened from and not to the other. The tables, the editor and the pages are the real ones.
test.each([
  ['the Profiles page', '/network-agent/profiles', 'Back to profiles', 1, 'Profiles'],
  ['step 5', '/network-agent/setup/review', 'Back to Review and customize', 2, 'Review and customize'],
])("the editor's Back returns to where it was opened from: %s", async (_name, page, back, level, title) => {
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  const user = userEvent.setup()
  atReview()
  renderAt(page, <Where />)

  const table = within(screen.getByRole('table', { name: 'Profiles' }))
  await user.click(table.getAllByRole('button', { name: 'Customize' })[0])

  expect(where()).toMatch(/^PUSH \/network-agent\/profiles\/.+\/edit\?back=/)
  // The editor's one way back is the page it was opened from, named as that page.
  const backLink = screen.getByRole('link', { name: back })
  expect(backLink).toHaveAttribute('href', page)
  expect(screen.getAllByRole('link', { name: /^Back to / })).toEqual([backLink])

  await user.click(backLink)

  expect(where()).toBe(`PUSH ${page}`)
  expect(screen.getByRole('heading', { level, name: title })).toBeInTheDocument()
})

// A demo in setup with everything decided, on step 6 with its Start monitoring still to press.
const atGoLive = () => ({ ...readyToStart(), currentStep: 'go-live' as const })

// Step 5 and the Profiles page have no tabs, so no link of the section goes to one, nor does the setup
// summary, whose links lead to the steps and the Flow page. The pages are checked as a live demo shows
// them, and step 6, which holds the link that resizes the plan from step 5, as a demo in setup does too.
test.each([
  ['the Overview', '/network-agent', live],
  ['Profiles', '/network-agent/profiles', live],
  ['Flow', '/network-agent/flow', live],
  ['the setup summary', '/network-agent/setup-summary', live],
  ['step 5', '/network-agent/setup/review', live],
  ['step 6, live', '/network-agent/setup/go-live', live],
  ['step 6, in setup', '/network-agent/setup/go-live', atGoLive],
])('no link goes to a ?tab= of step 5: %s', (_name, path, arrange) => {
  updateState(arrange)
  renderAt(path)

  const hrefs = Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'))
  expect(hrefs.filter((href) => href?.includes('tab='))).toEqual([])
})
