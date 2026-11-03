import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  MemoryRouter, Route, Routes, useLocation, useNavigationType, useParams,
} from 'react-router-dom'
import {
  NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState,
} from '../data/networkAgentStore'
import { SETUP_STEPS, startSetup } from '../logic/setup'
import { joined, liveOver } from '../logic/testStates'
import type { SetupStepKey } from '../types'
import { AreaEmptyState } from './AreaEmptyState'
import { OverviewPage } from './OverviewPage'

beforeEach(() => localStorage.clear())

// Shows how the router got to the current page and where it is, e.g. "REPLACE /network-agent".
// POP is the first page, PUSH a link or button, REPLACE a redirect.
function Where() {
  const type = useNavigationType()
  const { pathname } = useLocation()
  return <div data-testid="where">{`${type} ${pathname}`}</div>
}

const where = () => screen.getByTestId('where').textContent

// Stands in for the setup page, which has its own tests: here it only shows which step opened.
function StepStub() {
  const { step } = useParams()
  return <div>{`setup step: ${step}`}</div>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent" element={<OverviewPage />} />
        <Route path="/network-agent/setup/:step" element={<StepStub />} />
        <Route
          path="/network-agent/devices"
          element={<AreaEmptyState title="Devices" message="Devices appear here after discovery." />}
        />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

// Puts the demo into setup, with the customer's saved progress at `currentStep`.
function startAt(currentStep: SetupStepKey) {
  updateState((s) => ({ ...s, status: 'setup', currentStep }))
}

const INTRO =
  'SNMP polling, NetFlow and syslog from one agent. Run one command on a machine with Docker, tell us what to monitor, and do everything else here.'
const TIME_TO_DATA = 'Hands-on time to first data: about 30 minutes. Discovery runs in the background.'

test('shows the empty state and starts setup', async () => {
  const user = userEvent.setup()
  renderAt('/network-agent')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.getByText(INTRO)).toBeInTheDocument()
  expect(screen.getByText(TIME_TO_DATA)).toBeInTheDocument()
  // An ordered list of the six steps, in order, each with its time target.
  const list = screen.getByRole('list')
  expect(list.tagName).toBe('OL')
  const items = screen.getAllByRole('listitem')
  expect(items).toHaveLength(SETUP_STEPS.length)
  SETUP_STEPS.forEach((step, i) => {
    expect(items[i]).toHaveTextContent(step.label)
    expect(items[i]).toHaveTextContent(step.target)
  })
  expect(getState().status).toBe('empty')

  await user.click(screen.getByRole('button', { name: 'Start setup' }))

  expect(getState().status).toBe('setup')
  expect(getState().currentStep).toBe('install')
  expect(screen.getByText('setup step: install')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent/setup/install')
})

test('start setup opens the first step even when setup was already started elsewhere', async () => {
  const user = userEvent.setup()
  renderAt('/network-agent')
  // Another tab starts setup. This tab isn't told, so it still shows the empty state.
  localStorage.setItem(
    NETWORK_AGENT_KEY,
    JSON.stringify({ ...getState(), status: 'setup', currentStep: 'monitor' }),
  )

  await user.click(screen.getByRole('button', { name: 'Start setup' }))

  // startSetup leaves a demo that has started alone, so only the button's own navigation can
  // take the customer to the first step.
  expect(getState().currentStep).toBe('monitor')
  expect(screen.getByText('setup step: install')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent/setup/install')
})

test('resumes the current step during setup', () => {
  startAt('discover')
  renderAt('/network-agent')

  expect(screen.getByText('setup step: discover')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent/setup/discover')
  // The empty state is gone: nothing to start, nothing to deploy.
  expect(screen.queryByRole('heading', { name: 'Deploy the Network Agent' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
})

test('resumes at the first step when the saved step is not a step', () => {
  // Saved state can hold anything, and the store repairs it when it loads, so this goes into
  // storage as a customer's browser would hold it. updateState would skip the repair.
  localStorage.setItem(NETWORK_AGENT_KEY, JSON.stringify({ status: 'setup', currentStep: 'bogus' }))
  renderAt('/network-agent')

  expect(screen.getByText('setup step: install')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent/setup/install')
})

test('a live demo shows the overview', () => {
  updateState(() => joined(liveOver(), 3))
  renderAt('/network-agent')

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.getByText('9,870 devices · 3 machines · flow + syslog')).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Discovery schedule' })).toHaveDisplayValue('Every 6 hours')
  // Nothing of the empty state is left, and the page was not sent on to a step.
  expect(screen.queryByRole('heading', { name: 'Deploy the Network Agent' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
  expect(where()).toBe('POP /network-agent')
})

test('a live demo with nothing monitored yet still shows the overview', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  renderAt('/network-agent')

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
  expect(where()).toBe('POP /network-agent')
})

test('area empty state sends an empty demo to the overview to deploy', async () => {
  const user = userEvent.setup()
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.getByText('Devices appear here after discovery.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Resume setup' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Deploy the Network Agent' }))

  expect(where()).toBe('PUSH /network-agent')
  expect(screen.getByText(INTRO)).toBeInTheDocument()
})

test('area empty state offers to resume setup', async () => {
  const user = userEvent.setup()
  startAt('monitor')
  renderAt('/network-agent/devices')

  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deploy the Network Agent' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Resume setup' }))

  // The overview sends a demo in setup on to its current step.
  expect(screen.getByText('setup step: monitor')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent/setup/monitor')
})

test('area empty state follows the demo as it changes', () => {
  renderAt('/network-agent/devices')
  expect(screen.getByRole('button', { name: 'Deploy the Network Agent' })).toBeInTheDocument()

  act(() => updateState(startSetup))
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()

  // Reset from the Demo controls panel while on an area page.
  act(() => resetNetworkAgent())
  expect(screen.getByRole('button', { name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Resume setup' })).not.toBeInTheDocument()
})
