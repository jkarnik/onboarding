import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, installCommand } from '../data/sampleData'
import { setMonitorMode, setPolling } from '../logic/devices'
import { foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { failMachine } from '../logic/failover'
import { STARTING_TICKS, startMonitoring } from '../logic/golive'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { planHeader, sizingNotes, startLabel } from '../logic/planText'
import { REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { SETUP_SUMMARY_PATH, completeStep, startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { running } from '../logic/testStates'
import { SetupPage } from './SetupPage'

beforeEach(() => localStorage.clear())

const STEP_6 = '/network-agent/setup/go-live'

// The sample's words, as the brief for this screen has them.
const HEADER = '9,870 devices · 12 SNMP collectors + flow + syslog · needs ~12 vCPU on 3 machines'
const START = 'Start monitoring what fits now (2,280 devices)'
const STARTED = 'Monitoring has started. Collectors on machines that join later start on their own.'
const COPY = 'Copy install command for more machines'
const DASHBOARD = 'Go to the network dashboard'
const STILL_RUNNING = 'Discovery is still running.'
const NO_DEVICES = 'There are no devices to monitor. Choose what to monitor in Review and customize.'

// Ticks the demo until a tick changes nothing, so that after this the only ticks that change it are
// the collectors'. The cap makes a demo that never settles fail the test and not hang it.
function settle() {
  for (let i = 0; i < 500; i++) {
    const before = getState()
    updateState(advance)
    if (getState() === before) return
  }
  throw new Error('the demo never settled')
}

// A demo in setup with the agent connected, the presenter's sample in step 2 and discovery started.
function discovering() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
}

// The five steps before this one finished as their Continue buttons would, so setup is saved on
// step 6.
function reachStep6() {
  for (const step of ['install', 'monitor', 'discover', 'exclude', 'review'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// A demo on step 6 with discovery run to the end, so all 10,214 devices are found and the 9,870 the
// sample's rules leave are monitored, in 12 collectors, and only the first machine has joined.
function atGoLive() {
  discovering()
  updateState(skipDiscovery)
  reachStep6()
  settle()
}

// Says where the router is (path and query), so a test can read where a link took it.
function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

const where = () => screen.getByTestId('where').textContent

// The setup page at step 6, with the dashboard's address and the setup summary's beside it for the links
// and Back to land on.
function renderStep6() {
  return render(
    <MemoryRouter initialEntries={[STEP_6]}>
      <Routes>
        <Route path="/" element={<div>dashboard</div>} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path={SETUP_SUMMARY_PATH} element={<div>setup summary</div>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const collectorsTable = () => screen.getByRole('table', { name: 'Collectors' })

// The rows of the collector table's body, in order. The header is its first row.
const bodyRows = () => within(collectorsTable()).getAllByRole('row').slice(1)

// `count` ticks of the ticker, with the page open.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

test('shows the plan', () => {
  atGoLive()
  renderStep6()

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Go live' })).toBeInTheDocument()
  // The plan header is one bold line.
  expect(screen.getByText(HEADER)).toHaveStyle({ fontWeight: 700 })

  // How it was sized: the five notes of the plan, in its order, under their own heading.
  expect(screen.getByRole('heading', { level: 3, name: 'How this was sized' })).toBeInTheDocument()
  const notes = within(screen.getByRole('list', { name: 'How this was sized' })).getAllByRole('listitem')
  expect(notes).toHaveLength(5)
  expect(notes.map((note) => note.textContent)).toEqual(sizingNotes(getState()))

  // The machines: the one that has joined, the two the plan still needs, and the one for failover.
  // Each card is a region named by its title, which is a heading one level under "Machines".
  expect(screen.getByRole('heading', { level: 3, name: 'Machines' })).toBeInTheDocument()
  for (const name of [
    'nyc-netagent-01', 'Machine 2 · needs 4 vCPU / 8 GB', 'Machine 3 · needs 4 vCPU / 8 GB',
    'Extra machine for failover (recommended)',
  ]) {
    expect(screen.getByRole('heading', { level: 4, name })).toBeInTheDocument()
    expect(screen.getByRole('region', { name })).toBeInTheDocument()
  }

  // The collectors: a row for each of the plan's 12.
  expect(screen.getByRole('heading', { level: 3, name: 'Collectors' })).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(12)

  // There is nothing after this step to continue to, so its Continue is the start, named for what it starts.
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
})

test('lays the page out from the heading down to the footer', () => {
  atGoLive()
  renderStep6()

  const inOrder = [
    screen.getByRole('heading', { level: 2, name: 'Go live' }),
    screen.getByText(HEADER),
    screen.getByRole('heading', { level: 3, name: 'How this was sized' }),
    screen.getByRole('list', { name: 'How this was sized' }),
    screen.getByRole('link', { name: 'Change polling or metrics' }),
    screen.getByRole('heading', { level: 3, name: 'Machines' }),
    screen.getByRole('region', { name: 'nyc-netagent-01' }),
    screen.getByRole('heading', { level: 3, name: 'Collectors' }),
    collectorsTable(),
    screen.getByRole('button', { name: COPY }),
    screen.getByRole('button', { name: 'Back' }),
    screen.getByRole('button', { name: START }),
  ]
  inOrder.slice(1).forEach((part, i) => {
    expect(inOrder[i].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

test('starts what fits now', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()

  // Starting is the one solid button on the page, and it is on, with a machine for three collectors.
  const start = screen.getByRole('button', { name: START })
  expect(start).toBeEnabled()
  const solid = screen.getAllByRole('button').filter((b) => b.style.background === 'var(--blue)')
  expect(solid).toEqual([start])
  expect(screen.queryByRole('link', { name: DASHBOARD })).not.toBeInTheDocument()
  // The status region is on the page before the start, with nothing in it: a screen reader
  // announces what is written into a region, not a region that arrives already filled.
  const status = screen.getByRole('status')
  expect(status).toBeEmptyDOMElement()

  await user.click(start)

  // Setup is done. The same region says what happens next, and the way on is the dashboard, which
  // is now the solid one. The start is not offered a second time, and copying the command stays.
  expect(getState().status).toBe('live')
  expect(screen.getByRole('status')).toBe(status)
  expect(status).toHaveTextContent(STARTED)
  const dashboard = screen.getByRole('link', { name: DASHBOARD })
  expect(dashboard).toHaveAttribute('href', '/')
  expect(dashboard.style.background).toBe('var(--blue)')
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: COPY })).toBeInTheDocument()

  // The three collectors on the first machine are starting, and the rest wait for a machine.
  for (const row of bodyRows().slice(0, 3)) expect(within(row).getByText('Starting')).toBeInTheDocument()
  tick(STARTING_TICKS)
  const rows = bodyRows()
  for (const row of rows.slice(0, 3)) {
    expect(within(row).getByText('Running')).toBeInTheDocument()
    expect(within(row).getByText('First data received')).toBeInTheDocument()
  }
  for (const row of rows.slice(3)) {
    expect(within(row).getByText('Waiting for machine')).toBeInTheDocument()
  }
})

// The start is the step's main action, so it stands where Continue stands on the other steps: in the footer,
// after Back, worded by what it starts, and off with its reason beside it until it can start something.
test("Start monitoring is the footer's Continue: after Back, off with its reason beside it", async () => {
  const user = userEvent.setup()
  discovering()
  reachStep6()
  renderStep6()

  const back = screen.getByRole('button', { name: 'Back' })
  const start = screen.getByRole('button', { name: startLabel(getState()) })
  const footer = back.parentElement as HTMLElement
  expect(within(footer).getAllByRole('button')).toEqual([back, start])
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  // Discovery is still running, so the start is off and the reason is right after it. The button points to it.
  expect(start).toBeDisabled()
  expect(start.nextElementSibling).toHaveTextContent(STILL_RUNNING)
  expect(start).toHaveAccessibleDescription(STILL_RUNNING)

  // Back opens the step before and starts nothing.
  await user.click(back)
  expect(where()).toBe('/network-agent/setup/review')
  expect(getState().golive.started).toBe(false)
})

// Nothing comes after the last step, so once monitoring has started the footer is Back and nothing else. The
// ways on, the dashboard and copying the command for more machines, stay in the page above it.
test('after go live step 6 has Back only', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()

  await user.click(screen.getByRole('button', { name: START }))

  const footer = screen.getByRole('button', { name: 'Back to setup summary' }).parentElement as HTMLElement
  expect(footer.children).toHaveLength(1)
  expect(within(footer).getAllByRole('button')).toHaveLength(1)
  expect(footer).not.toContainElement(screen.getByRole('link', { name: DASHBOARD }))
  expect(footer).not.toContainElement(screen.getByRole('button', { name: COPY }))
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()

  // Monitoring has started, so Back returns to the setup summary and not to the step before.
  await user.click(screen.getByRole('button', { name: 'Back to setup summary' }))
  expect(where()).toBe(SETUP_SUMMARY_PATH)
  expect(screen.getByText('setup summary')).toBeInTheDocument()
})

// The link takes the look of the solid button it stands in for: the same colours, border, room around
// the words and corners.
test('the dashboard link looks like the Start button it replaces', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()
  const start = screen.getByRole('button', { name: START })
  const looks = ['background', 'color', 'border', 'padding', 'borderRadius'] as const
  const startLook = looks.map((property) => start.style[property])
  expect(startLook[0]).toBe('var(--blue)')

  await user.click(start)

  const dashboard = screen.getByRole('link', { name: DASHBOARD })
  expect(looks.map((property) => dashboard.style[property])).toEqual(startLook)
})

test('the dashboard link leads to the dashboard', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()
  await user.click(screen.getByRole('button', { name: START }))

  await user.click(screen.getByRole('link', { name: DASHBOARD }))

  expect(where()).toBe('/')
  expect(screen.getByText('dashboard')).toBeInTheDocument()
})

// Monitoring is started once. A customer who comes back to this step finds it started, not a second
// start to press.
test('a demo that has started opens with its status and no start button', () => {
  atGoLive()
  updateState(startMonitoring)
  renderStep6()

  expect(screen.getByRole('status')).toHaveTextContent(STARTED)
  expect(screen.getByRole('link', { name: DASHBOARD })).toHaveAttribute('href', '/')
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: COPY })).toBeInTheDocument()
  // The footer is Back alone, and Back returns to the setup summary.
  expect(screen.getByRole('button', { name: 'Back to setup summary' }).parentElement?.children).toHaveLength(1)
})

// Start takes itself off the page when it is used, and the button that has the focus goes with it. The
// focus goes to the link that takes its place, so a keyboard user does not lose their place on the
// page's main action.
test('pressing Start from the keyboard moves the focus to the dashboard link', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()
  screen.getByRole('button', { name: START }).focus()

  await user.keyboard('{Enter}')

  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: DASHBOARD })).toHaveFocus()
})

// Only a start with the page open moves the focus. A customer who comes back to a step that has
// started, or reloads it, keeps the focus where the browser puts it.
test('a page opened after the start does not take the focus', () => {
  atGoLive()
  updateState(startMonitoring)
  renderStep6()

  expect(screen.getByRole('link', { name: DASHBOARD })).not.toHaveFocus()
  expect(document.body).toHaveFocus()
})

test('copies the install command', async () => {
  const user = userEvent.setup()
  atGoLive()
  const { container } = renderStep6()

  await user.click(screen.getByRole('button', { name: COPY }))

  // The same command as step 1, real token and all, and the token stays off the screen.
  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// Once a replacement has been asked for, the token of the first install no longer works, so the command
// that adds machines has the replacement's. The demo is live on its three machines and on its last step.
test('copies the install command with the replacement\'s token once a replacement has been asked for', async () => {
  const user = userEvent.setup()
  const TWO = 'nyc-netagent-02'
  updateState(() => ({
    ...startReplacement(advance(failMachine(running(), TWO)), TWO), currentStep: 'go-live' as const,
  }))
  const { container } = renderStep6()

  await user.click(screen.getByRole('button', { name: COPY }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('the way to re-size the plan is the Profiles tab of Review and customize', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()

  const link = screen.getByRole('link', { name: 'Change polling or metrics' })
  expect(link).toHaveAttribute('href', '/network-agent/setup/review?tab=profiles')

  await user.click(link)

  expect(where()).toBe('/network-agent/setup/review?tab=profiles')
  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('tab', { name: 'Profiles' })).toHaveAttribute('aria-selected', 'true')
})

test("can't start while discovery is running", async () => {
  const user = userEvent.setup()
  discovering()
  reachStep6()
  renderStep6()

  // The plan is still being found, so the button is off and says why.
  const start = screen.getByRole('button', { name: /^Start monitoring/ })
  expect(start).toBeDisabled()
  expect(screen.getByText(STILL_RUNNING)).toBeInTheDocument()
  expect(start).toHaveAccessibleDescription(STILL_RUNNING)
  // Nothing is found yet, so the plan has no collector, but that is not yet a reason to send the
  // customer to choose what to monitor.
  expect(screen.queryByRole('link', { name: 'Review and customize' })).not.toBeInTheDocument()
  await user.click(start)
  expect(getState().golive.started).toBe(false)
  expect(getState().status).toBe('setup')

  // When discovery ends with the page open, the note goes and the button comes on.
  act(() => updateState(skipDiscovery))
  expect(screen.queryByText(STILL_RUNNING)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: START })).toBeEnabled()
})

test("can't start when every device is ignored", async () => {
  const user = userEvent.setup()
  atGoLive()
  updateState((s) => setMonitorMode(s, foundDevices(s).map(({ id }) => id), 'ignored'))
  renderStep6()

  // Nothing is left to poll, so no collector can start. The table says so under its heading, the
  // note about discovery stays away because discovery is done, and the rest of the page is there.
  const start = screen.getByRole('button', { name: startLabel(getState()) })
  expect(start).toBeDisabled()
  expect(screen.queryByText(STILL_RUNNING)).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'Collectors' })).toBeInTheDocument()
  expect(screen.getByText('No collectors yet: there are no devices to monitor.')).toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'How this was sized' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: COPY })).toBeInTheDocument()

  // The button says why, in words beside it that it points to. The way out is in the words: a link to
  // Review and customize, where the customer chooses what to monitor. The pointing is checked on the
  // attribute and not with toHaveAccessibleDescription, because jsdom puts a space after a link when it
  // works out a description ("customize ."), which a browser does not.
  const choose = screen.getByRole('link', { name: 'Review and customize' })
  const note = choose.parentElement!
  expect(note.textContent).toBe(NO_DEVICES)
  expect(note.id).not.toBe('')
  expect(start).toHaveAttribute('aria-describedby', note.id)
  expect(start.nextElementSibling).toBe(note)
  expect(choose).toHaveAttribute('href', '/network-agent/setup/review')
  await user.click(choose)
  expect(where()).toBe('/network-agent/setup/review')
  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
})

// The footer turns Continue off only with a reason, so a start that can't happen for any other reason has
// its own words: here devices are found and the plan has collectors, but no machine has joined to run one.
test("can't start with no machine to run a collector, and says so", () => {
  atGoLive()
  updateState((s) => ({ ...s, machines: [] }))
  renderStep6()

  const start = screen.getByRole('button', { name: startLabel(getState()) })
  expect(start).toBeDisabled()
  expect(start.nextElementSibling).toHaveTextContent('No machine has joined to run the collectors yet.')
  expect(start).toHaveAccessibleDescription('No machine has joined to run the collectors yet.')
})

// The note follows the plan: with a device monitored again it goes, and the button comes on.
test('the note about no devices goes when a device is monitored again', () => {
  atGoLive()
  const ids = foundDevices(getState()).map(({ id }) => id)
  updateState((s) => setMonitorMode(s, ids, 'ignored'))
  renderStep6()
  expect(screen.getByRole('link', { name: 'Review and customize' })).toBeInTheDocument()

  act(() => updateState((s) => setMonitorMode(s, ids, 'snmp')))

  expect(screen.queryByRole('link', { name: 'Review and customize' })).not.toBeInTheDocument()
  const start = screen.getByRole('button', { name: startLabel(getState()) })
  expect(start).toBeEnabled()
  expect(start).not.toHaveAccessibleDescription()
})

// Every device polled every 120 s loads a collector half as much, so the plan needs fewer of them.
const pollSlower = () =>
  act(() => updateState((s) => setPolling(s, foundDevices(s).map(({ id }) => id), 120)))

test('a new polling interval in Review and customize re-sizes the plan on the page', () => {
  atGoLive()
  renderStep6()
  expect(bodyRows()).toHaveLength(12)

  pollSlower()

  // The header, the notes, the start button and the table all follow the plan.
  const now = getState()
  expect(planHeader(now)).not.toBe(HEADER)
  expect(screen.getByText(planHeader(now))).toBeInTheDocument()
  const notes = within(screen.getByRole('list', { name: 'How this was sized' })).getAllByRole('listitem')
  expect(notes.map((note) => note.textContent)).toEqual(sizingNotes(now))
  expect(screen.getByRole('button', { name: startLabel(now) })).toBeInTheDocument()
  expect(bodyRows().length).toBeLessThan(12)
})

test('a re-size after the start brings the collectors it changed up again', () => {
  atGoLive()
  updateState(startMonitoring)
  for (let i = 0; i < STARTING_TICKS; i++) updateState(advance)
  renderStep6()
  expect(within(bodyRows()[0]).getByText('Running')).toBeInTheDocument()

  pollSlower()

  // The first collector takes other ranges now, so it is a new one and starts again. The start is
  // still not offered a second time.
  expect(within(bodyRows()[0]).getByText('Starting')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  tick(STARTING_TICKS)
  expect(within(bodyRows()[0]).getByText('Running')).toBeInTheDocument()
})
