import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { updateState } from '../data/networkAgentStore'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setFlow } from '../logic/monitor'
import { completeStep, setupPath, startSetup } from '../logic/setup'
import { liveOver } from '../logic/testStates'
import { SetupPage } from '../setup/SetupPage'
import { DevicesPage } from './DevicesPage'

beforeEach(() => localStorage.clear())

const EMPTY_MESSAGE = 'Devices appear here after discovery.'
const FLOW_OFF_MESSAGE = 'Flow is turned off, so there is no flow to keep or drop.'
const ROUTER = 'NY-NYC-HQ01-RTR1'

// A demo in setup with the presenter's sample in step 2 (flow on) and discovery started: it is
// running, and has found nothing yet.
function discovering() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
}

// The same demo with discovery run to the end, so all 10,214 devices and 37 flow senders are found.
function discovered() {
  discovering()
  updateState(skipDiscovery)
}

// A discovered demo with the saved step moved up to Review, as the four Continue buttons before it
// would leave it, so that Review and customize opens.
function atReview() {
  discovered()
  for (const step of ['install', 'monitor', 'discover', 'exclude'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// The Devices page at its address, and Review and customize at its own for the test that visits both.
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/network-agent/devices" element={<DevicesPage />} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const tab = (name: string) => screen.getByRole('tab', { name })
const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent)
// A flow card is a group named for its device.
const card = (hostname: string) => screen.getByRole('group', { name: hostname })

test('shows the empty state before discovery is done', () => {
  discovering()
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  // Setup is under way, so the way on leads back to it. None of the tabs is in the page.
  expect(screen.getByRole('button', { name: 'Resume setup' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

// The page's one tab is Flow. The table of devices and the rules card were the Devices tab's, and
// went with it: a device has no choices of its own to make here.
test('the Devices page shows only Flow', () => {
  discovered()
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  expect(screen.getByRole('tablist', { name: 'Devices' })).toBeInTheDocument()
  expect(tabNames()).toEqual(['Flow'])
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toHaveAttribute('id', 'panel-devices-flow')
  expect(screen.getByText('Flow from 37 devices arrives at 10.20.0.15 UDP 9995')).toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 3, name: 'Exclusion rules' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Search devices')).not.toBeInTheDocument()
})

test('goes from the h1 to the h2 through a heading for the open tab', () => {
  discovered()
  renderAt('/network-agent/devices')

  // The page's h1, then the open tab's h2, which only a screen reader sees.
  const headings = screen.getAllByRole('heading').map((h) => [h.tagName, h.textContent])
  expect(headings.slice(0, 2)).toEqual([['H1', 'Devices'], ['H2', 'Flow']])
  // The panel can be reached with the Tab key.
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toHaveAttribute('tabindex', '0')
})

test('opens the tab that the address names', () => {
  discovered()
  renderAt('/network-agent/devices?tab=flow')

  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toBeInTheDocument()
})

// The tab the page used to open on is no tab now, and an address that names it opens Flow.
test('opens Flow when the address names the Devices tab, which is gone', () => {
  discovered()
  renderAt('/network-agent/devices?tab=devices')

  expect(tabNames()).toEqual(['Flow'])
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
})

test('says there is no flow to keep when the address names Flow and flow is off', () => {
  discovered()
  updateState((s) => applyLiveMonitor(setFlow(s, false)))
  renderAt('/network-agent/devices?tab=flow')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.getByText(FLOW_OFF_MESSAGE)).toBeInTheDocument()
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
})

test('links back to setup, under the h1, while setup is under way', async () => {
  const user = userEvent.setup()
  atReview()
  renderAt('/network-agent/devices')

  const back = screen.getByRole('link', { name: 'Back to setup' })
  expect(back).toHaveAttribute('href', setupPath('review'))
  // A ghost button's look: an outline on the page, in the text colour.
  expect(back.style.background).toBe('transparent')
  expect(back).toHaveStyle({ color: 'var(--text)' })
  // Between the h1 and the tabs.
  const follows = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
  expect(follows(screen.getByRole('heading', { level: 1 }), back)).toBeTruthy()
  expect(follows(back, screen.getByRole('tablist'))).toBeTruthy()

  await user.click(back)

  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
})

test('links back to the step that setup is saved on', () => {
  discovered()
  updateState((s) => ({ ...s, currentStep: 'discover' }))
  renderAt('/network-agent/devices')

  expect(screen.getByRole('link', { name: 'Back to setup' })).toHaveAttribute('href', setupPath('discover'))
})

test('has no link back to setup once setup is over', () => {
  atReview()
  updateState((s) => ({ ...s, status: 'live' }))
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(tabNames()).toEqual(['Flow'])
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
})

test('says so, in place of Flow, when flow is off', () => {
  discovered()
  updateState((s) => applyLiveMonitor(setFlow(s, false)))
  renderAt('/network-agent/devices')

  // No tab and no Flow panel are in the page, hidden or not, and nothing of Flow is on the screen.
  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.getByText(FLOW_OFF_MESSAGE)).toBeInTheDocument()
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(document.getElementById('panel-devices-flow')).toBeNull()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
})

test('once live, Flow follows the flow that is saved, not an unsaved edit of step 2', () => {
  updateState(() => liveOver())
  updateState((s) => setFlow(s, false))
  renderAt('/network-agent/devices')

  expect(tabNames()).toEqual(['Flow'])
  act(() => updateState(applyLiveMonitor))
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.getByText(FLOW_OFF_MESSAGE)).toBeInTheDocument()
})

test('a choice made here shows in Review and customize', async () => {
  const user = userEvent.setup()
  atReview()
  const page = renderAt('/network-agent/devices')

  // Drop the flow of one router: untick Keep flow on its card.
  const keep = () => within(card(ROUTER)).getByRole('checkbox', { name: 'Keep flow' })
  expect(keep()).toBeChecked()
  await user.click(keep())
  expect(keep()).not.toBeChecked()
  page.unmount()

  // Review and customize reads the same saved demo: the router's flow is dropped there too.
  renderAt('/network-agent/setup/review?tab=flow')
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  expect(keep()).not.toBeChecked()
})

test("shows the Flow tab's devices", () => {
  discovered()
  renderAt('/network-agent/devices')

  const panel = screen.getByRole('tabpanel', { name: 'Flow' })
  expect(panel).toHaveAttribute('id', 'panel-devices-flow')
  expect(
    within(panel).getByText('Flow from 37 devices arrives at 10.20.0.15 UDP 9995'),
  ).toBeInTheDocument()
  expect(within(panel).getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
  expect(within(panel).getAllByRole('group')).toHaveLength(37)
  expect(within(card(ROUTER)).getByText('6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(within(card(ROUTER)).getByRole('checkbox', { name: 'Keep flow' })).toBeChecked()
})

test('the tab goes when flow is turned off with Flow open', () => {
  discovered()
  renderAt('/network-agent/devices')
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toBeInTheDocument()

  act(() => updateState((s) => applyLiveMonitor(setFlow(s, false))))

  expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
  expect(document.getElementById('panel-devices-flow')).toBeNull()
  expect(screen.getByText(FLOW_OFF_MESSAGE)).toBeInTheDocument()
})
