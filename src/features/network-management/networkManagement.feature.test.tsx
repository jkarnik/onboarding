import { beforeEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../test/router'
import { DemoControls } from '../../components/DemoControls/DemoControls'
import { nmStore, resetNetworkManagement } from './data/networkManagementStore'
import { networkManagementFeature } from './networkManagement.feature'
import { NetworkManagementDemoControls } from './NetworkManagementDemoControls'
import { NetworkManagementRuntime } from './NetworkManagementRuntime'

beforeEach(() => localStorage.clear())

test('network management manifest exposes its routes and nav section', () => {
  expect(networkManagementFeature.id).toBe('network-management')
  // Between the Network Agent section (10) and the Integrate section (20).
  expect(networkManagementFeature.order).toBe(15)
  expect(networkManagementFeature.routes.map((r) => r.path)).toEqual([
    '/network-management/tagging-rules',
    '/network-management/sites',
  ])
  expect(networkManagementFeature.nav).toHaveLength(1)
  const section = networkManagementFeature.nav[0]
  expect(section.kind).toBe('section')
  if (section.kind === 'section') {
    expect(section.label).toBe('Network management')
    expect(section.links.map((l) => l.label)).toEqual(['Tagging rules', 'Sites & topology'])
    expect(section.links.map((l) => l.to)).toEqual([
      '/network-management/tagging-rules',
      '/network-management/sites',
    ])
  }
})

test('network management manifest adds its background ticker and its Demo controls section', () => {
  expect(networkManagementFeature.background).toBe(NetworkManagementRuntime)
  expect(networkManagementFeature.demo?.label).toBe('Network management')
  expect(networkManagementFeature.demo?.Controls).toBe(NetworkManagementDemoControls)
  // The panel's "Reset demo to empty" must clear this feature's saved state.
  expect(networkManagementFeature.demo?.reset).toBe(resetNetworkManagement)
})

test('the shared Demo controls panel starts the job, and Reset demo to empty clears it', async () => {
  const user = userEvent.setup()
  const { demo } = networkManagementFeature
  render(<DemoControls sections={demo ? [demo] : []} />)

  await user.click(screen.getByRole('button', { name: /demo controls/i }))
  expect(screen.getByText('Network management')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Run the topology job' }))
  expect(nmStore.get().topology.status).toBe('running')

  await user.click(screen.getByRole('button', { name: 'Reset demo to empty' }))
  await user.click(screen.getByRole('button', { name: 'Reset' }))

  expect(nmStore.get().topology).toEqual({ status: 'never', runTicks: 0, runs: 0 })
  expect(screen.getByRole('button', { name: 'Run the topology job' })).toBeEnabled()
})

// Renders the manifest's own routes, so each route's element is what the manifest says it is.
function renderAt(path: string) {
  return render(
    <TestRouter initialEntries={[path]}>
      <Routes>
        {networkManagementFeature.routes.map((r) => (
          <Route key={r.path} path={r.path} element={r.element} />
        ))}
      </Routes>
    </TestRouter>,
  )
}

test('/network-management/tagging-rules shows the tagging rules page', () => {
  renderAt('/network-management/tagging-rules')

  expect(screen.getByRole('heading', { level: 1, name: 'Tagging rules' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Add rule' })).toBeInTheDocument()
})

test('/network-management/sites shows the Sites & topology page', () => {
  renderAt('/network-management/sites')

  expect(screen.getByRole('heading', { level: 1, name: 'Sites & topology' })).toBeInTheDocument()
  // The job has not run yet, so the page asks for the first run.
  expect(screen.getByText('Sites appear after the topology job runs')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Run now' })).toHaveLength(2)
})
