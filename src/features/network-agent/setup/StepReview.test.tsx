import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { setReviewDeferred } from '../logic/devices'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setFlow } from '../logic/monitor'
import { completeStep, startSetup } from '../logic/setup'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())

const LEAD =
  'Check what discovery found and choose how each device is monitored. Every rule you set here also applies to future discoveries.'
const LATER_NOTE = 'Nothing here blocks go live. You can come back from Devices and Profiles.'
const PROFILES_NOTE = 'Profiles in use and the profile editor open here.'
const ROUTER = 'NY-NYC-HQ01-RTR1'
const NEXT_ROUTER = 'NY-NYC-HQ01-RTR2'

// A demo on step 4: the presenter's sample in step 2 (flow on) and discovery run to the end, so all
// 9,870 devices and 37 flow senders are found, and the saved step moved up to Review as the three
// Continue buttons before it would leave it.
function atReview() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  for (const step of ['install', 'monitor', 'discover'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

function renderStep() {
  return render(
    <MemoryRouter initialEntries={['/network-agent/setup/review']}>
      <Routes>
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const tab = (name: string) => screen.getByRole('tab', { name })
// The panel that is open: the others are hidden, which keeps them out of a query by role.
const openPanel = () => screen.getByRole('tabpanel')
const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent)
// A flow card is a group named for its device.
const card = (hostname: string) => screen.getByRole('group', { name: hostname })

test('opens on the Devices tab with three tabs', () => {
  atReview()
  renderStep()

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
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
  expect(panel).toHaveAttribute('id', 'panel-devices')
  expect(within(panel).getByRole('heading', { level: 3, name: 'Exclusion rules' })).toBeInTheDocument()
  expect(within(panel).getByRole('table', { name: 'Devices' })).toBeInTheDocument()
  expect(within(panel).getByText('Showing 1–50 of 9,870')).toBeInTheDocument()

  // The other two panels are in the page, hidden, so each tab has the panel it points to.
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  for (const id of ['profiles', 'flow']) {
    expect(document.getElementById(`panel-${id}`)).toHaveAttribute('hidden')
    expect(document.getElementById(`panel-${id}`)).toHaveAttribute('aria-labelledby', `tab-${id}`)
  }
})

test('has Continue as its one solid button, Do this later beside it and a note', () => {
  atReview()
  renderStep()

  const solid = screen.getAllByRole('button').filter((b) => b.style.background === 'var(--blue)')
  expect(solid).toEqual([screen.getByRole('button', { name: 'Continue' })])
  expect(screen.getByRole('button', { name: 'Do this later' }).style.background).toBe('transparent')
  expect(screen.getByText(LATER_NOTE)).toHaveStyle({ color: 'var(--muted)' })
})

test('hides Flow when flow is off', () => {
  atReview()
  updateState((s) => setFlow(s, false))
  renderStep()

  expect(tabNames()).toEqual(['Devices', 'Profiles'])
  expect(screen.queryByRole('tab', { name: 'Flow' })).not.toBeInTheDocument()
  // No Flow panel is in the page either, hidden or not, and nothing of it is on the screen.
  expect(document.getElementById('panel-flow')).toBeNull()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'true')
  expect(openPanel()).toHaveAttribute('id', 'panel-devices')
})

test('shows the Profiles placeholder', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(tab('Profiles'))

  expect(tab('Profiles')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Devices')).toHaveAttribute('aria-selected', 'false')
  // Profiles is the one panel in view, with its muted line and nothing else of the editor yet.
  const panel = screen.getByRole('tabpanel', { name: 'Profiles' })
  expect(panel).toHaveAttribute('id', 'panel-profiles')
  expect(within(panel).getByText(PROFILES_NOTE)).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(document.getElementById('panel-devices')).toHaveAttribute('hidden')
  expect(screen.queryByRole('table', { name: 'Devices' })).not.toBeInTheDocument()
})

test("shows the Flow tab's devices", async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(tab('Flow'))

  expect(tab('Flow')).toHaveAttribute('aria-selected', 'true')
  const panel = screen.getByRole('tabpanel', { name: 'Flow' })
  expect(panel).toHaveAttribute('id', 'panel-flow')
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

test('Continue moves on to step 5', async () => {
  const user = userEvent.setup()
  atReview()
  // An earlier "Do this later" is cleared by coming back and pressing Continue.
  updateState((s) => setReviewDeferred(s, true))
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(getState().review.deferred).toBe(false)
  expect(getState().currentStep).toBe('unrecognized')
})

test('Do this later moves on and remembers it', async () => {
  const user = userEvent.setup()
  atReview()
  renderStep()

  await user.click(screen.getByRole('button', { name: 'Do this later' }))

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(getState().review.deferred).toBe(true)
  expect(getState().currentStep).toBe('unrecognized')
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
  expect(document.getElementById('panel-flow')).toBeNull()
})

test('the open tab is screen state: a new visit opens on Devices', async () => {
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
