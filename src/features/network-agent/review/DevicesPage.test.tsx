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
const ROUTER = 'NY-NYC-HQ01-RTR1'
const NEXT_ROUTER = 'NY-NYC-HQ01-RTR2'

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
const search = () => screen.getByLabelText('Search devices')

// The words on the options of a picker, top to bottom.
const optionsOf = (picker: HTMLElement) =>
  within(picker).getAllByRole('option').map((option) => option.textContent)

// A device's row in the table, and what it says in its last three columns: how it is monitored,
// how often it polls, its status.
const rowOf = (hostname: string) =>
  screen.getByRole('checkbox', { name: `Select ${hostname}` }).closest('tr') as HTMLElement
const lastThree = (row: HTMLElement) =>
  within(row).getAllByRole('cell').slice(5).map((cell) => cell.textContent)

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

test('shows the devices once discovery is done', () => {
  discovered()
  renderAt('/network-agent/devices')

  expect(screen.getByRole('heading', { level: 1, name: 'Devices' })).toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()

  // Devices and Flow, with Devices open. Profiles has its own page, so it is not a tab here.
  expect(screen.getByRole('tablist', { name: 'Devices' })).toBeInTheDocument()
  expect(tabNames()).toEqual(['Devices', 'Flow'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Flow')).toHaveAttribute('aria-selected', 'false')

  // The open panel is the Devices tab as Review and customize has it: the rules card, the Show list
  // with every device counted, the table and its pager.
  const panel = screen.getByRole('tabpanel', { name: 'Devices' })
  expect(panel).toHaveAttribute('id', 'panel-devices-devices')
  expect(within(panel).getByRole('heading', { level: 3, name: 'Exclusion rules' })).toBeInTheDocument()
  expect(optionsOf(within(panel).getByLabelText('Show'))[0]).toBe('All devices (10,214)')
  expect(within(panel).getByRole('table', { name: 'Devices' })).toBeInTheDocument()
  expect(within(panel).getByText('Showing 1–50 of 10,214')).toBeInTheDocument()

  // Flow's panel is in the page, hidden, so its tab has the panel it points to.
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(document.getElementById('panel-devices-flow')).toHaveAttribute('hidden')
  expect(document.getElementById('panel-devices-flow')).toHaveAttribute('aria-labelledby', 'tab-devices-flow')
})

test('goes from the h1 to the h3 through a heading for the open tab', () => {
  discovered()
  renderAt('/network-agent/devices')

  // The page's h1, the open tab's h2 (which only a screen reader sees), then the rules card's h3.
  const headings = screen.getAllByRole('heading').map((h) => [h.tagName, h.textContent])
  expect(headings.slice(0, 3)).toEqual([['H1', 'Devices'], ['H2', 'Devices'], ['H3', 'Exclusion rules']])
  // Each panel can be reached with the Tab key, the one hidden too, for when it opens.
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toHaveAttribute('tabindex', '0')
  expect(document.getElementById('panel-devices-flow')).toHaveAttribute('tabindex', '0')
})

test('opens the tab that the address names', () => {
  discovered()
  renderAt('/network-agent/devices?tab=flow')

  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
})

test('opens on Devices when the address names Flow and flow is off', () => {
  discovered()
  updateState((s) => applyLiveMonitor(setFlow(s, false)))
  renderAt('/network-agent/devices?tab=flow')

  expect(tabNames()).toEqual(['Devices'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('table', { name: 'Devices' })).toBeInTheDocument()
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
  expect(tabNames()).toEqual(['Devices', 'Flow'])
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
})

test('hides Flow when flow is off', () => {
  discovered()
  updateState((s) => applyLiveMonitor(setFlow(s, false)))
  renderAt('/network-agent/devices')

  // Devices is the one tab, and open. No Flow panel is in the page, hidden or not.
  expect(tabNames()).toEqual(['Devices'])
  expect(screen.queryByRole('tab', { name: 'Flow' })).not.toBeInTheDocument()
  expect(document.getElementById('panel-devices-flow')).toBeNull()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toHaveAttribute('id', 'panel-devices-devices')
  expect(screen.getByRole('table', { name: 'Devices' })).toBeInTheDocument()
})

test('once live, Flow follows the flow that is saved, not an unsaved edit of step 2', () => {
  updateState(() => liveOver())
  updateState((s) => setFlow(s, false))
  renderAt('/network-agent/devices')

  expect(tabNames()).toEqual(['Devices', 'Flow'])
  act(() => updateState(applyLiveMonitor))
  expect(tabNames()).toEqual(['Devices'])
})

test('a choice made here shows in Review and customize', async () => {
  const user = userEvent.setup()
  atReview()
  const page = renderAt('/network-agent/devices')

  // Ping only for one router: tick it in the table, then use the bar over the table.
  expect(lastThree(rowOf(ROUTER))).toEqual(['SNMP', '60 s', 'Ready'])
  await user.click(screen.getByRole('checkbox', { name: `Select ${ROUTER}` }))
  await user.click(screen.getByRole('button', { name: 'Monitor with Ping only' }))
  expect(lastThree(rowOf(ROUTER))).toEqual(['Ping only', '60 s', 'Ready'])
  page.unmount()

  // Review and customize reads the same saved demo: the router is on ping only there, and the Show list
  // counts it.
  renderAt('/network-agent/setup/review')
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  expect(lastThree(rowOf(ROUTER))).toEqual(['Ping only', '60 s', 'Ready'])
  expect(optionsOf(screen.getByLabelText('Show'))).toContain('Ping only (1)')
})

test("shows the Flow tab's devices", async () => {
  const user = userEvent.setup()
  discovered()
  renderAt('/network-agent/devices')

  await user.click(tab('Flow'))

  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  const panel = screen.getByRole('tabpanel', { name: 'Flow' })
  expect(panel).toHaveAttribute('id', 'panel-devices-flow')
  expect(
    within(panel).getByText('Flow from 37 devices arrives at 10.20.0.15 UDP 9995'),
  ).toBeInTheDocument()
  expect(within(panel).getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
  expect(within(panel).getAllByRole('group')).toHaveLength(37)
  expect(within(card(ROUTER)).getByText('6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(within(card(ROUTER)).getByRole('checkbox', { name: 'Keep flow' })).toBeChecked()
  // Devices is out of view, though still in the page.
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
})

test("keeps the Devices tab's work while Flow is open", async () => {
  const user = userEvent.setup()
  discovered()
  renderAt('/network-agent/devices')

  // Devices: search for one router and select it.
  await user.click(search())
  await user.paste(NEXT_ROUTER)
  await user.click(screen.getByRole('checkbox', { name: `Select ${NEXT_ROUTER}` }))
  expect(screen.getByText('1 selected')).toBeInTheDocument()

  // Flow: open the interfaces of another router's card. With Devices out of view its search is
  // still in the page, still holding the text.
  await user.click(tab('Flow'))
  await user.click(
    within(card(ROUTER)).getByRole('button', { name: `Show interfaces for ${ROUTER}` }),
  )
  expect(search()).toHaveValue(NEXT_ROUTER)

  await user.click(tab('Devices'))
  expect(search()).toHaveValue(NEXT_ROUTER)
  expect(screen.getByText('1 selected')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: `Select ${NEXT_ROUTER}` })).toBeChecked()

  await user.click(tab('Flow'))
  expect(
    within(card(ROUTER)).getByRole('button', { name: `Hide interfaces for ${ROUTER}` }),
  ).toBeInTheDocument()
})

test('falls back to Devices when flow is turned off with Flow open', async () => {
  const user = userEvent.setup()
  discovered()
  renderAt('/network-agent/devices')
  await user.click(tab('Flow'))
  expect(screen.getByRole('tabpanel', { name: 'Flow' })).toBeInTheDocument()

  act(() => updateState((s) => applyLiveMonitor(setFlow(s, false))))

  // Flow goes and Devices opens in its place, so the row of tabs still has a stop for the Tab key.
  expect(tabNames()).toEqual(['Devices'])
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('tabindex', '0')
  expect(screen.getByRole('tabpanel', { name: 'Devices' })).toBeInTheDocument()
  expect(document.getElementById('panel-devices-flow')).toBeNull()
})
