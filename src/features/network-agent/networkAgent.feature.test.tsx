import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { resetNetworkAgent, updateState } from './data/networkAgentStore'
import { networkAgentFeature } from './networkAgent.feature'
import { NetworkAgentDemoControls } from './NetworkAgentDemoControls'
import { NetworkAgentRuntime } from './NetworkAgentRuntime'

beforeEach(() => localStorage.clear())

test('network agent manifest exposes its routes and nav section', () => {
  expect(networkAgentFeature.id).toBe('network-agent')
  // Between the Network section (0) and the Integrate section (20).
  expect(networkAgentFeature.order).toBe(10)
  expect(networkAgentFeature.routes.map((r) => r.path)).toEqual([
    '/network-agent',
    '/network-agent/setup/:step',
    '/network-agent/devices',
    '/network-agent/profiles',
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

test.each([
  ['/network-agent/devices', 'Devices', 'Devices appear here after discovery.'],
  ['/network-agent/profiles', 'Profiles', 'Profiles appear here after discovery matches your devices.'],
])('%s shows an empty state until its phase is built', (path, title, message) => {
  renderAt(path)

  expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument()
  expect(screen.getByText(message)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Deploy the Network Agent' })).toBeInTheDocument()
})
