import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { IntegrationsPage } from './IntegrationsPage'
import { createIntegration } from './data/integrationsStore'
import { getState, initialState, updateState } from '../network-agent/data/networkAgentStore'
import { FIRST_MACHINE } from '../network-agent/data/sampleData'
import { skipDiscovery, startDiscovery } from '../network-agent/logic/discovery'
import { connectAgentNow } from '../network-agent/logic/install'
import { fillSampleMonitor } from '../network-agent/logic/monitor'
import { startSetup } from '../network-agent/logic/setup'
import type { NetworkAgentState } from '../network-agent/types'

beforeEach(() => localStorage.clear())

const seed = () => createIntegration({
  type: 'juniper-mist', name: 'Live Demo Org',
  connection: { region: 'global', tokenLast4: '1234' },
  scope: { orgIds: ['o1'], siteIds: ['s1'], deviceIds: [] }, taggingRules: [],
})

const NAME = 'Network Agent – Acme Retail Production'

// What the Delete dialog says for each kind of setup, with these numbers.
const LIVE_MESSAGE =
  'This stops monitoring 9,870 devices and disconnects 3 machines. The saved setup and its history are deleted.'
const SETUP_MESSAGE =
  'This stops the setup in progress and disconnects 1 machine. The saved setup and its history are deleted.'

// A demo in setup with the agent connected (one machine) and step 2 filled in with the sample. It
// still stands at step 1.
const settingUp = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo gone live: discovery run to the end (9,870 devices) and three machines.
const live = (): NetworkAgentState => ({
  ...skipDiscovery(startDiscovery(settingUp())),
  status: 'live',
  currentStep: 'go-live',
  machines: ['01', '02', '03'].map((n) => ({ ...FIRST_MACHINE, name: `nyc-netagent-${n}` })),
})

// Shows where the router is, so a test can see where a button took it.
function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

// The page sits outside the routes, so it stays on screen when the location changes and a test can
// see what it did before leaving. The route for /network-agent shows a marker.
const renderPage = () => render(
  <MemoryRouter>
    <IntegrationsPage />
    <Where />
    <Routes>
      <Route path="/network-agent" element={<div>Network Agent page</div>} />
      <Route path="*" element={null} />
    </Routes>
  </MemoryRouter>,
)

test('shows empty state when there are no integrations', () => {
  renderPage()
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('lists integrations when present', () => {
  seed()
  renderPage()
  expect(screen.getByText('Live Demo Org')).toBeInTheDocument()
  expect(screen.getByText('Connected')).toBeInTheDocument()
})

test('clicking Add opens the catalog modal', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  expect(screen.getByText('Add an integration')).toBeInTheDocument()
})

test('delete asks for confirmation, then removes and shows empty state', async () => {
  seed()
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /delete/i }))
  expect(screen.getByText(/this can.?t be undone/i)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^delete$/i }))
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('edit opens the wizard on the Review step prefilled', async () => {
  seed()
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /edit/i }))
  expect(screen.getByText('Edit integration')).toBeInTheDocument()
  expect(screen.getByText(/Live Demo Org/)).toBeInTheDocument() // shown in review summary
})

test('the tile opens the Network Agent', async () => {
  renderPage()
  expect(screen.queryByText('Network Agent page')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /^network agent/i }))
  expect(screen.getByText('Network Agent page')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument() // the catalog closed, no placeholder
})

test('selecting an available integration without a wizard shows the coming-soon placeholder', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /aws vpc flow logs/i }))
  expect(screen.getByText(/setup for aws vpc flow logs is coming soon/i)).toBeInTheDocument()
  expect(screen.queryByText('Network Agent page')).not.toBeInTheDocument()
})

test('selecting Cisco Meraki still opens the real setup wizard', async () => {
  renderPage()
  await userEvent.click(screen.getByRole('button', { name: /add integration/i }))
  await userEvent.click(screen.getByRole('button', { name: /cisco meraki/i }))
  expect(screen.getByText('Set up integration')).toBeInTheDocument()
})

test('lists the Network Agent beside the integrations', () => {
  seed()
  updateState(() => live())
  renderPage()

  // The Network Agent comes first, then the integrations.
  const edits = screen.getAllByRole('button', { name: /^edit /i }).map((b) => b.getAttribute('aria-label'))
  expect(edits).toEqual([`Edit ${NAME}`, 'Edit Live Demo Org'])
  expect(screen.getByText('Running')).toBeInTheDocument()
  expect(screen.getByText('Connected')).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
})

test('shows the row when there is no other integration', () => {
  updateState(() => live())
  renderPage()

  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
  // The empty state's own button is gone, so the header's is the one way to add an integration.
  expect(screen.getByRole('button', { name: /add integration/i })).toBeInTheDocument()
})

test('a setup that has only just started is listed, and Resume opens its step', async () => {
  updateState(startSetup) // step 1, nothing connected: the summary has nothing to say yet
  renderPage()

  expect(screen.getByText('Setting up · step 1 of 6')).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: `Resume ${NAME}` }))

  expect(screen.getByTestId('where')).toHaveTextContent('/network-agent/setup/install')
})

test.each([
  { label: 'a live setup', state: live, message: LIVE_MESSAGE },
  { label: 'a setup in progress', state: settingUp, message: SETUP_MESSAGE },
])('deletes the setup after confirming: $label', async ({ state, message }) => {
  updateState(() => state())
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  const dialog = screen.getByRole('dialog', { name: `Delete ${NAME}?` })
  expect(within(dialog).getByText(message)).toBeInTheDocument()
  expect(getState().status).not.toBe('empty') // asking deletes nothing

  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

  expect(getState()).toEqual(initialState()) // the Network Agent is empty again
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.queryByText(NAME)).not.toBeInTheDocument()
  expect(screen.getByText(/connect your first integration/i)).toBeInTheDocument()
})

test('Cancel keeps it', async () => {
  updateState(() => live())
  const before = getState()
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(getState()).toBe(before) // the setup is exactly as it was
})

test('deleting the Network Agent keeps the integrations listed', async () => {
  seed()
  updateState(() => live())
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: `Delete ${NAME}` }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

  expect(screen.queryByText(NAME)).not.toBeInTheDocument()
  expect(screen.getByText('Live Demo Org')).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
})

test('deleting the last integration leaves the Network Agent, not the empty state', async () => {
  seed()
  updateState(() => live())
  renderPage()

  await userEvent.click(screen.getByRole('button', { name: 'Delete Live Demo Org' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

  expect(screen.queryByText('Live Demo Org')).not.toBeInTheDocument()
  expect(screen.getByText(NAME)).toBeInTheDocument()
  expect(screen.queryByText(/connect your first integration/i)).not.toBeInTheDocument()
  expect(getState().status).toBe('live') // the Network Agent isn't touched
})
