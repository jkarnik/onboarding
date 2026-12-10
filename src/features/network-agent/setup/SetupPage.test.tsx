import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState } from '../data/networkAgentStore'
import { SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { PREFLIGHT_CHECKS, setInstallRegion } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { advance } from '../logic/simulation'
import { connectInRegion, liveOver } from '../logic/testStates'
import type { SetupStepKey } from '../types'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())

// Ticks for the whole checklist: two per check, and a setup with New Relic's registry runs every check
// but the registry one, which is the company's.
const ALL_CHECKS_TICKS = PREFLIGHT_CHECKS.filter(({ id }) => id !== 'registry').length * 2

// Shows how the router got to the current page and where it is, e.g. "REPLACE /network-agent".
// POP is the first page, PUSH a link or button, REPLACE a redirect.
function Where() {
  const type = useNavigationType()
  const { pathname } = useLocation()
  return <div data-testid="where">{`${type} ${pathname}`}</div>
}

const where = () => screen.getByTestId('where').textContent

function renderAt(step: string) {
  return render(
    <MemoryRouter initialEntries={[`/network-agent/setup/${step}`]}>
      <Routes>
        <Route path="/network-agent" element={<div>overview</div>} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path={SETUP_SUMMARY_PATH} element={<div>setup summary</div>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

// Puts the demo into setup, with the customer's saved progress at `currentStep`.
function startAt(currentStep: SetupStepKey) {
  updateState((s) => ({ ...s, status: 'setup', currentStep }))
}

// The progress indicator's items, found by their data-active marker. A step's own view can repeat
// a step's label in its heading and can have lists of its own, so don't search by text or by list.
const stepItems = () => screen.getAllByRole('listitem').filter((li) => li.hasAttribute('data-active'))
const stepItem = (label: string) => stepItems().find((li) => li.textContent?.endsWith(label))!

test("redirects to the overview when setup hasn't started", () => {
  renderAt('install')

  expect(screen.getByText('overview')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent')
  // The guard runs before the shell: no heading, no step view, no Continue.
  expect(screen.queryByRole('heading', { name: 'Deploy the Network Agent' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
})

test('shows the current step, the progress indicator and the target time', () => {
  startAt('install')
  const { container } = renderAt('install')

  expect(screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })).toBeInTheDocument()
  expect(screen.getByText('Step 1 of 6 · About 2 min')).toBeInTheDocument()
  expect(
    screen.getByText('Setup saves as you go. You can leave and come back to this step.'),
  ).toBeInTheDocument()
  expect(stepItems()).toHaveLength(6)
  // The step's own heading can also say "Install", so find the active item by its marker.
  const active = container.querySelectorAll('[data-active="true"]')
  expect(active).toHaveLength(1)
  expect(active[0]).toHaveTextContent('Install')
  expect(where()).toBe('POP /network-agent/setup/install')
})

test('the first step shows the install view', () => {
  startAt('install')
  renderAt('install')

  expect(screen.getByRole('heading', { level: 2, name: 'Install the agent' })).toBeInTheDocument()
  expect(screen.getByLabelText('Setup name')).toHaveValue('Acme Retail – Production')
  // The agent is waited for from the press of Copy, so there is no waiting line yet.
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

// Step 4 is Exclude devices, which took the place of Unrecognized devices. The indicator lists the six
// steps in their order, and has no step of the old name.
test('step 4 shows Exclude devices', () => {
  startAt('exclude')
  renderAt('exclude')

  expect(screen.getByText('Step 4 of 6 · About 5 min')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Exclude devices' })).toBeInTheDocument()
  expect(stepItems().map((li) => li.textContent)).toEqual([
    '1Install', '2What to monitor', '3Discover', '4Exclude devices', '5Review and customize', '6Go live',
  ])
  expect(stepItem('Exclude devices')).toHaveAttribute('data-active', 'true')
  expect(where()).toBe('POP /network-agent/setup/exclude')
})

test('redirects an unreached or unknown step to the current step', () => {
  startAt('monitor')

  for (const step of ['go-live', 'nope']) {
    const { unmount } = renderAt(step)

    expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()
    expect(where()).toBe('REPLACE /network-agent/setup/monitor')
    unmount()
  }
})

test('continue moves to the next step and remembers it', async () => {
  const user = userEvent.setup()
  startAt('monitor')
  // Step 2 continues with Start discovery, which needs ranges and a credential first.
  updateState(fillSampleMonitor)
  renderAt('monitor')
  expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Start discovery' }))

  expect(screen.getByText(/^Step 3 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Discover' })).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/discover')
  expect(getState().currentStep).toBe('discover')
})

test('continue on an earlier step opens the next step and keeps the saved progress', async () => {
  const user = userEvent.setup()
  startAt('review')
  // Step 3 continues from its banner, which shows once a discovery has run to the end.
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderAt('discover')

  await user.click(screen.getByRole('button', { name: 'Continue to Exclude devices' }))

  expect(screen.getByText(/^Step 4 of 6/)).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/exclude')
  expect(getState().currentStep).toBe('review')
})

// Step 4 has nothing to wait for, so its Continue is on. It saves Review and customize as the step
// reached, which is what the next visit resumes on.
test('Continue on step 4 opens Review and customize and saves it as the step reached', async () => {
  const user = userEvent.setup()
  startAt('exclude')
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderAt('exclude')

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/review')
  expect(getState().currentStep).toBe('review')
})

// Back only opens the step: it saves nothing, so the steps reached stay open.
test('Back opens the step before', async () => {
  const user = userEvent.setup()
  startAt('review')
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  renderAt('discover')

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/monitor')
  expect(getState().currentStep).toBe('review')
  // What was entered in step 2 is still there.
  expect(screen.getByRole('textbox', { name: /^IP ranges and individual IPs/ })).toHaveValue(
    SAMPLE_TARGETS_TEXT,
  )
})

// Step 1 has no step before it. Back opens the Overview, and the setup stays as it was.
test('Back on step 1 opens the Overview', async () => {
  const user = userEvent.setup()
  startAt('install')
  renderAt('install')

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(screen.getByText('overview')).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent')
  expect(getState()).toMatchObject({ status: 'setup', currentStep: 'install' })
})

test('clicking a reached step in the progress indicator opens it; unreached steps do nothing', async () => {
  const user = userEvent.setup()
  startAt('monitor')
  renderAt('monitor')

  // The step already open and a step further ahead: nothing happens, not even a history entry.
  await user.click(stepItem('What to monitor'))
  await user.click(stepItem('Discover'))
  expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()
  expect(where()).toBe('POP /network-agent/setup/monitor')

  // An earlier step opens, and the saved progress stays where it was.
  await user.click(stepItem('Install'))
  expect(screen.getByText(/^Step 1 of 6/)).toBeInTheDocument()
  expect(stepItem('Install')).toHaveAttribute('data-active', 'true')
  expect(where()).toBe('PUSH /network-agent/setup/install')
  expect(getState().currentStep).toBe('monitor')
})

test('shows reached steps as done when an earlier step is open', () => {
  startAt('discover')
  renderAt('install')

  // Install is open. What to monitor is behind the saved step, so it is done. Discover is the
  // saved step itself, which the customer hasn't finished.
  expect(stepItem('Install')).toHaveAttribute('data-active', 'true')
  expect(stepItem('What to monitor')).toHaveStyle({ color: 'var(--green)' })
  expect(stepItem('Discover')).toHaveStyle({ color: 'var(--muted)' })
})

test('reset while on a setup page lands on the overview', () => {
  startAt('review')
  renderAt('review')
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()

  act(() => resetNetworkAgent())

  expect(screen.getByText('overview')).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent')
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
})

test('the last step has no Continue button', () => {
  startAt('go-live')
  renderAt('go-live')

  expect(
    screen.getByText('Step 6 of 6 · About 2 min, plus about 2 min per extra machine'),
  ).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Go live' })).toBeInTheDocument()
  // The step's own view is there, with its start button. This demo has found nothing, so the button
  // is off.
  expect(screen.getByRole('button', { name: /^Start monitoring/ })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
})

test('treats a saved step that is not a step as the first step', async () => {
  const user = userEvent.setup()
  localStorage.setItem(NETWORK_AGENT_KEY, JSON.stringify({ status: 'setup', currentStep: 'bogus' }))

  // Every address ends on step 1, a real step, so the redirect cannot repeat.
  for (const step of ['bogus', 'nope', 'monitor']) {
    const { unmount } = renderAt(step)

    expect(screen.getByText(/^Step 1 of 6/)).toBeInTheDocument()
    expect(where()).toBe('REPLACE /network-agent/setup/install')
    unmount()
  }

  // The first step itself opens as it is, with no redirect.
  renderAt('install')

  expect(screen.getByText(/^Step 1 of 6/)).toBeInTheDocument()
  expect(where()).toBe('POP /network-agent/setup/install')

  // Continue still works from the repaired step: once the agent has connected and every check has
  // run, it saves step 2.
  act(() => {
    updateState(connectInRegion)
    for (let i = 0; i < ALL_CHECKS_TICKS; i++) updateState(advance)
  })
  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 2 of 6/)).toBeInTheDocument()
  expect(getState().currentStep).toBe('monitor')
})

// A demo that an older version saved on its step "Unrecognized devices", which no longer exists. Review
// and customize is the fifth step now, so both the old address and the saved step lead there. The save
// has a finished discovery, as a step past step 2 needs.
test('a save left on the old Unrecognized devices step opens Review and customize', () => {
  startAt('review')
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
  localStorage.setItem(NETWORK_AGENT_KEY, JSON.stringify({ ...getState(), currentStep: 'unrecognized' }))

  renderAt('unrecognized')

  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Review and customize' })).toBeInTheDocument()
  expect(where()).toBe('REPLACE /network-agent/setup/review')
  expect(getState().currentStep).toBe('review')
})

// A demo whose monitoring has started, as the customer left it at the last step: the saved step is Go
// live, so every step opens, as it does from the setup summary's links.
function startLive() {
  updateState(() => ({ ...liveOver(), currentStep: 'go-live' as const }))
}

const BACK = 'Back to setup summary'
const BACK_STEPS = ['install', 'monitor', 'discover', 'exclude', 'review', 'go-live'] as const

// Every step is opened from the setup summary once monitoring has started, so the Back at the foot of the
// step returns there, and says so, in place of the step before. That is where step 1's Back led to the
// Overview, step 2's to Install and step 6's to Review and customize. The page has no link above the step
// for this any more: the footer's Back does the job, and saves nothing.
test.each(BACK_STEPS)("once live, step %s's Back returns to the setup summary, and no link stands above", async (step) => {
  const user = userEvent.setup()
  startLive()
  renderAt(step)

  expect(screen.queryByRole('link', { name: BACK })).not.toBeInTheDocument()
  // The footer's Back is the one button of that name, and the plain "Back" is gone with it.
  expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
  const back = screen.getByRole('button', { name: BACK })
  // It stands after the step's own content, in the footer, whatever the step is.
  const firstHeading = screen.getAllByRole('heading', { level: 2 })[0]
  expect(firstHeading.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  await user.click(back)

  expect(screen.getByText('setup summary')).toBeInTheDocument()
  expect(where()).toBe(`PUSH ${SETUP_SUMMARY_PATH}`)
  expect(getState().currentStep).toBe('go-live')
})

test.each(BACK_STEPS)('during setup, step %s has no way back to the setup summary', (step) => {
  startAt(step)
  renderAt(step)

  expect(screen.getByText(/^Step \d of 6/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: BACK })).not.toBeInTheDocument()
  // Back is plain Back until monitoring has started.
  expect(screen.queryByRole('button', { name: BACK })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
})

// The summary is for a setup that is live. Before that, step 2's Back opens step 1 as it always did.
test('before go live, Back on step 2 still opens step 1', async () => {
  const user = userEvent.setup()
  startAt('monitor')
  renderAt('monitor')

  await user.click(screen.getByRole('button', { name: 'Back' }))

  expect(screen.getByText(/^Step 1 of 6/)).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/install')
})

// Once live, step 2's footer is a plain Continue while nothing is waiting to be saved. Like any earlier
// step it opens the next one and leaves the saved step at Go live.
test('once live, Continue on step 2 opens step 3 and keeps the saved progress', async () => {
  const user = userEvent.setup()
  startLive()
  renderAt('monitor')

  await user.click(screen.getByRole('button', { name: 'Continue' }))

  expect(screen.getByText(/^Step 3 of 6/)).toBeInTheDocument()
  expect(where()).toBe('PUSH /network-agent/setup/discover')
  expect(getState().currentStep).toBe('go-live')
})

// A note's card is found by its label, "Note 1: Copy", and not by a role: its role is not what these tests are
// about. A pin is labelled "Note 1" alone, with no colon, so this does not match a pin.
const CARD = /^Note \d+: /

// The title row is the heading and, at its right, the Notes switch, on every step. The "Step 1 of 6" line is
// under the row, not in it. jsdom does no layout, so "at its right" is read from the style that does it.
test.each(BACK_STEPS)('setup page %s has the Notes switch in the title row', (step) => {
  startAt(step)
  renderAt(step)

  const title = screen.getByRole('heading', { level: 1, name: 'Deploy the Network Agent' })
  const notes = screen.getByRole('button', { name: 'Notes: On' })
  const row = title.parentElement!
  expect(notes).toHaveAttribute('aria-pressed', 'true')
  expect(notes.parentElement).toBe(row)
  expect(title.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(row).toHaveStyle({ display: 'flex', justifyContent: 'space-between' })
  expect(row).not.toContainElement(screen.getByText(/^Step \d of 6/))
})

// The notes of step 1 for a simple setup with a region picked and Copy pressed, in the order of their pins.
const STEP_1_CARDS = [
  'Note 1: Simple or advanced', 'Note 2: Firewall rules', 'Note 3: Data region', 'Note 4: Proxy',
  'Note 5: Config from the control plane', 'Note 6: Copy', 'Note 7: Waiting to connect',
]

// The step view is in the notes layout: its notes are listed in the rail, in the order of their pins, and
// the step's own content is in the column the rail stands beside. The title and the indicator above it are
// not in the column, so they keep the whole width.
test('the step sits in the notes layout, with its notes in the rail beside it', async () => {
  const user = userEvent.setup()
  startAt('install')
  updateState((s) => setInstallRegion(s, 'US')) // Copy is there once a region is picked
  renderAt('install')
  await user.click(screen.getByRole('button', { name: 'Copy' }))

  const rail = screen.getByLabelText('Notes')
  const cards = within(rail).getAllByLabelText(CARD).map((card) => card.getAttribute('aria-label'))
  expect(cards).toEqual(STEP_1_CARDS)
  const column = rail.previousElementSibling
  expect(column).toContainElement(screen.getByRole('heading', { level: 2, name: 'Install the agent' }))
  expect(column).not.toContainElement(screen.getByRole('heading', { level: 1 }))
  expect(column).not.toContainElement(stepItems()[0])
})

// The switch in the title row is the page's: off takes the pins, the cards and the rail off the step, and on
// puts them back, and the step is the same either way.
test("the Notes switch hides the step's notes and brings them back", async () => {
  const user = userEvent.setup()
  startAt('install')
  updateState((s) => setInstallRegion(s, 'US')) // Copy is there once a region is picked
  renderAt('install')
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(screen.getAllByLabelText(CARD)).toHaveLength(STEP_1_CARDS.length)

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByRole('img', { name: /^Note \d+$/ })).not.toBeInTheDocument()
  expect(screen.queryAllByLabelText(CARD)).toHaveLength(0)
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Waiting for the agent to connect…')

  await user.click(screen.getByRole('button', { name: 'Notes: Off' }))

  expect(screen.getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(STEP_1_CARDS.length)
  expect(screen.getAllByLabelText(CARD)).toHaveLength(STEP_1_CARDS.length)
})
