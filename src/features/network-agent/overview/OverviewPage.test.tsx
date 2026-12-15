import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import {
  NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateAccount, updateSetup, updateState,
} from '../data/networkAgentStore'
import { SETUP_STEPS, startSetup } from '../logic/setup'
import { pickSetup, startNewSetup } from '../logic/setups'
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

// The browser's Back button: one entry back in the history.
function BrowserBack() {
  const navigate = useNavigate()
  return <button onClick={() => navigate(-1)}>Browser back</button>
}

// Stands in for the setup page, which has its own tests: here it only shows which step opened.
function StepStub() {
  const { step } = useParams()
  return <div>{`setup step: ${step}`}</div>
}

function renderAt(path: string) {
  return render(
    <TestRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent" element={<OverviewPage />} />
        <Route path="/network-agent/setup/:step" element={<StepStub />} />
        <Route
          path="/network-agent/devices"
          element={<AreaEmptyState title="Devices" message="Devices appear here after discovery." />}
        />
      </Routes>
      <Where />
      <BrowserBack />
    </TestRouter>,
  )
}

// Puts the demo into setup, with the customer's saved progress at `currentStep`.
function startAt(currentStep: SetupStepKey) {
  updateState((s) => ({ ...s, status: 'setup', currentStep }))
}

const INTRO =
  'SNMP polling, NetFlow and syslog from one agent. Run one command on a machine with Docker, tell us what to monitor, and do everything else here.'
const TIME_TO_DATA = 'Hands-on time to first data: about 30 minutes. Discovery runs in the background.'

// The pitch: the heading, the intro, the six steps in order, each with its time target, and the time to
// first data. A demo that has not started and one that has started both show it.
function expectPitch() {
  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.getByText(INTRO)).toBeInTheDocument()
  expect(screen.getByText(TIME_TO_DATA)).toBeInTheDocument()
  const list = screen.getByRole('list')
  expect(list.tagName).toBe('OL')
  const items = screen.getAllByRole('listitem')
  expect(items).toHaveLength(SETUP_STEPS.length)
  SETUP_STEPS.forEach((step, i) => {
    expect(items[i]).toHaveTextContent(step.label)
    expect(items[i]).toHaveTextContent(step.target)
  })
}

test('shows the empty state and starts setup', async () => {
  const user = userEvent.setup()
  renderAt('/network-agent')

  expectPitch()
  // Nothing has started, so there is nothing to resume.
  expect(screen.queryByRole('button', { name: 'Resume setup' })).not.toBeInTheDocument()
  expect(getState().status).toBe('empty')

  await user.click(screen.getByRole('button', { name: 'Start setup' }))

  expect(getState().status).toBe('setup')
  expect(getState().currentStep).toBe('install')
  expect(screen.getByText('setup step: install')).toBeInTheDocument()
  // A push and not a replace, so the browser's Back returns to the Overview.
  expect(where()).toBe('PUSH /network-agent/setup/install')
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
  expect(where()).toBe('PUSH /network-agent/setup/install')
})

test('a started setup shows the empty state with Resume setup', async () => {
  const user = userEvent.setup()
  startAt('discover')
  renderAt('/network-agent')

  // The pitch and the six steps, as for an empty demo, and the page was not sent on to the step.
  expectPitch()
  expect(where()).toBe('POP /network-agent')
  // Resume setup stands where Start setup did: the setup has started, so it is not started again.
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Resume setup' }))

  expect(screen.getByText('setup step: discover')).toBeInTheDocument()
  // A push and not a replace, so the browser's Back returns to the Overview.
  expect(where()).toBe('PUSH /network-agent/setup/discover')
  // Resuming only opens the step: the saved progress stays where it was.
  expect(getState().status).toBe('setup')
  expect(getState().currentStep).toBe('discover')

  await user.click(screen.getByRole('button', { name: 'Browser back' }))

  expect(where()).toBe('POP /network-agent')
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
})

test('Resume opens the first step when the saved step is not a step', async () => {
  const user = userEvent.setup()
  // Saved state can hold anything, and the store repairs it when it loads, so this goes into
  // storage as a customer's browser would hold it. updateState would skip the repair.
  localStorage.setItem(NETWORK_AGENT_KEY, JSON.stringify({ status: 'setup', currentStep: 'bogus' }))
  renderAt('/network-agent')

  await user.click(screen.getByRole('button', { name: 'Resume setup' }))

  expect(screen.getByText('setup step: install')).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/install')
})

test('the Overview follows the demo from not started to started and back', () => {
  renderAt('/network-agent')
  expect(screen.getByRole('button', { name: 'Start setup' })).toBeInTheDocument()

  // Setup starts elsewhere, such as the Demo controls panel: the open page changes its button and
  // stays where it is.
  act(() => updateState(startSetup))
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
  expect(where()).toBe('POP /network-agent')

  act(() => resetNetworkAgent())
  expect(screen.getByRole('button', { name: 'Start setup' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Resume setup' })).not.toBeInTheDocument()
})

test('a live demo shows the overview', () => {
  updateState(() => joined(liveOver(), 3))
  renderAt('/network-agent')

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.getByText('9,870 devices · 3 machines · flow + syslog')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Discovery' })).toBeInTheDocument()
  // Nothing of the empty state is left, not even Resume setup, and the page was not sent on to a step.
  expect(screen.queryByRole('heading', { name: 'Deploy the Network Agent' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Resume setup' })).not.toBeInTheDocument()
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

  // One press opens the step setup is on. It does not go by way of the overview, whose own Resume
  // setup would be a second press for the same thing.
  expect(screen.getByText('setup step: monitor')).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/monitor')
  expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
  // Opening the step saves nothing: the progress stays where it was.
  expect(getState().status).toBe('setup')
  expect(getState().currentStep).toBe('monitor')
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

// The page shows the picked setup, so with several setups it may be the pitch of one that has not
// gone live while another has. The title row of the pitch has the setup picker, which is the way back
// to the one that is live. Production is live and the Lab, picked, has started setup.
test("the pitch of a picked setup that is not live has the picker, to get back to one that is", async () => {
  const user = userEvent.setup()
  setNotesOn(false)
  updateAccount((a) => pickSetup(startNewSetup(startNewSetup(a)), 'setup-2'))
  updateSetup('setup-1', (s) => ({ ...joined(liveOver(), 3), id: s.id, name: s.name }))
  renderAt('/network-agent')

  expectPitch()
  const list = screen.getByRole('combobox', { name: 'Setup' })
  expect(list).toHaveDisplayValue('Acme Retail – Lab')
  expect(screen.getByRole('heading', { level: 1 }).parentElement).toContainElement(list)
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()

  await user.selectOptions(list, 'Acme Retail – Production')

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.queryByText(INTRO)).not.toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Setup' })).toHaveDisplayValue('Acme Retail – Production')
  expect(where()).toBe('POP /network-agent')
})

test('with one setup the pitch has no picker', () => {
  renderAt('/network-agent')

  expect(screen.queryByRole('combobox', { name: 'Setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a setup' })).not.toBeInTheDocument()
})
