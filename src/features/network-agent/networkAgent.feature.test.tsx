import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { resetNetworkAgent, updateState } from './data/networkAgentStore'
import { skipDiscovery, startDiscovery } from './logic/discovery'
import { connectAgentNow } from './logic/install'
import { fillSampleMonitor } from './logic/monitor'
import { startSetup } from './logic/setup'
import { eventFound, running } from './logic/testStates'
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
    '/network-agent/profiles',
    '/network-agent/profiles/:profileId/edit',
  ])
  expect(networkAgentFeature.nav).toHaveLength(1)
  const section = networkAgentFeature.nav[0]
  expect(section.kind).toBe('section')
  if (section.kind === 'section') {
    expect(section.label).toBe('Network Agent')
    expect(section.links.map((l) => l.label)).toEqual(['Overview', 'Devices', 'Profiles'])
    expect(section.links.map((l) => l.to)).toEqual([
      '/network-agent',
      '/network-agent/devices',
      '/network-agent/profiles',
    ])
    // Without `end`, the Overview link would also light up on Devices and Profiles.
    expect(section.links.map((l) => l.end)).toEqual([true, undefined, undefined])
    // `end` also keeps it off the setup pages, the review of new devices and the setup summary, which
    // have no link of their own, so all three are listed as extra paths to stay lit on.
    expect(section.links.map((l) => l.alsoActiveOn)).toEqual([
      ['/network-agent/setup', '/network-agent/new-devices', '/network-agent/setup-summary'],
      undefined,
      undefined,
    ])
  }
})

test('network agent manifest adds its background ticker and its Demo controls section', () => {
  expect(networkAgentFeature.background).toBe(NetworkAgentRuntime)
  expect(networkAgentFeature.demo?.label).toBe('Network Agent')
  expect(networkAgentFeature.demo?.Controls).toBe(NetworkAgentDemoControls)
  // The panel's "Reset demo to empty" must clear this feature's saved state.
  expect(networkAgentFeature.demo?.reset).toBe(resetNetworkAgent)
})

// Renders the manifest's own routes, so each route's element is what the manifest says it is.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {networkAgentFeature.routes.map((r) => (
          <Route key={r.path} path={r.path} element={r.element} />
        ))}
      </Routes>
    </MemoryRouter>,
  )
}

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
// shows the empty state or resumes the step the customer is on.
test('/network-agent/setup with no step lands on the overview', () => {
  renderAt('/network-agent/setup')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Start setup' })).toBeInTheDocument()
})

test('/network-agent/setup with no step resumes the step setup is on', () => {
  updateState((s) => ({ ...s, status: 'setup', currentStep: 'monitor' }))
  renderAt('/network-agent/setup')

  expect(screen.getByText('Step 2 of 6 · About 3 min')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
})

test.each([
  ['/network-agent/devices', 'Devices', 'Devices appear here after discovery.'],
  ['/network-agent/profiles', 'Profiles', 'Profiles appear here after discovery matches your devices.'],
])('%s shows an empty state while there is nothing to show yet', (path, title, message) => {
  renderAt(path)

  expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  expect(screen.getByText(message)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Deploy the Network Agent' })).toBeInTheDocument()
})

// The empty state has the same h1, so the h1 alone would not tell the Devices page from it. The
// tabs are only on the page, which makes this the proof that the route's element is DevicesPage.
test('/network-agent/devices shows the Devices page once discovery is done', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.getByRole('tablist', { name: 'Devices' })).toBeInTheDocument()
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Devices', 'Flow'])
  expect(screen.queryByText('Devices appear here after discovery.')).not.toBeInTheDocument()
})

// The same for Profiles: the empty state has the page's h1, so the h1 alone would not tell them apart.
// The table is only on the page, which makes this the proof that the route's element is ProfilesPage.
test('/network-agent/profiles shows the Profiles page once discovery is done', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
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
    'Machines', 'What to monitor', 'Devices, profiles and flow', 'Deployment plan',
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
