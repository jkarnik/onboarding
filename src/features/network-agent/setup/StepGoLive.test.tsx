import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { CONTAINER_START_TICKS, startRoles, startRolesLabel } from '../logic/containers'
import { clusterPlans } from '../logic/clusterPlan'
import { deviceCluster } from '../logic/clusters'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { moveToPingOnly } from '../logic/exclusions'
import { failMachine } from '../logic/failover'
import { addEveryMachine, joinMachine } from '../logic/joining'
import { setFlow, setSyslog } from '../logic/monitor'
import { setDefault } from '../logic/polling'
import { REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { SETUP_SUMMARY_PATH, completeStep, startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { provisionHeader, sizingText, totalNeeded } from '../logic/sizing'
import {
  connectInRegion, dcJoined, filledSample, pollEvery, running, snmpOff, withClusters, withDataCenter,
} from '../logic/testStates'
import { boxOfPin, pin } from '../testing'
import type { NetworkAgentState } from '../types'
import { SetupPage } from './SetupPage'

// The notes are on unless someone turns them off, and they add a pin and a card to the blocks they
// mark. Only the tests about the notes want them, so the others start with them off.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const STEP_6 = '/network-agent/setup/go-live'

// The sample's words, as the brief for this screen has them: 12 SNMP polling machines, 8 flow, 2
// syslog and 1 for failover, and with only the first machine in, 710 devices fit.
const HEADER = 'Provision 23 machines · 1 vCPU / 1 GB each'
const START = 'Start monitoring what fits now (710 devices)'
// With every SNMP polling machine in, all 9,870 devices fit, but flow and syslog still wait for theirs.
const START_SNMP = 'Start monitoring what fits now (9,870 devices)'
const START_ALL = 'Start monitoring (9,870 devices)'
const STARTED = 'Monitoring has started. Machines that join later start on their own.'
const DASHBOARD = 'Go to the network dashboard'
const STILL_RUNNING = 'Discovery is still running.'
const NO_MACHINE = 'Connect a machine first.'
const SAME_COMMAND = "It's the same command for all of them."

// Ticks the demo until a tick changes nothing, so that after this the only ticks that change it are
// the containers'. The cap makes a demo that never settles fail the test and not hang it.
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
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
}

// The five steps before this one finished as their Continue buttons would, so setup is saved on
// step 6.
function reachStep6() {
  for (const step of ['install', 'monitor', 'discover', 'exclude', 'review'] as const) {
    updateState((s) => completeStep(s, step))
  }
}

// A demo on step 6 with discovery run to the end: the 9,870 devices the sample's rules leave are
// monitored, the plan asks for 23 machines, and only the first has joined and been given its role
// (SNMP polling) by the ticks.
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
    <TestRouter initialEntries={[STEP_6]}>
      <Routes>
        <Route path="/" element={<div>dashboard</div>} />
        <Route path="/network-agent/setup/:step" element={<SetupPage />} />
        <Route path={SETUP_SUMMARY_PATH} element={<div>setup summary</div>} />
      </Routes>
      <Where />
    </TestRouter>,
  )
}

// `count` ticks of the ticker, with the page open.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The parts of the page that are looked at by name: the command, whose Copy button says only "Copy"
// (the two diagrams' name their address once it is live), and the card of a machine.
const commandBlock = () => screen.getByRole('region', { name: 'Run this on each machine' })
const diagram = (kind: 'flow' | 'syslog') =>
  screen.getByRole('region', { name: `How ${kind} reaches New Relic` })
const cardOf = (name: string) => screen.getByText(name).closest('li') as HTMLElement
const groupCards = (name: RegExp) =>
  within(screen.getByRole('list', { name })).getAllByRole('listitem')

test('lays out the plan, the diagrams, the command and the machines', () => {
  atGoLive()
  renderStep6()

  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'Go live' })).toBeInTheDocument()
  // The plan: one bold line, the table by role, and how it was sized under it.
  const header = screen.getByText(HEADER)
  expect(header).toHaveStyle({ fontWeight: 700 })
  const table = screen.getByRole('table', { name: 'What to provision' })
  expect(within(table).getAllByRole('row')).toHaveLength(5)
  const sized = screen.getByRole('list', { name: 'How this was sized' })
  expect(within(sized).getAllByRole('listitem').map((item) => item.textContent)).toEqual(
    sizingText(getState()),
  )
  const resize = screen.getByRole('link', { name: 'Change polling or profiles' })
  // Round 1's own heading, list and link are gone: the table carries them, and there is one of each.
  expect(screen.getAllByRole('heading', { name: 'How this was sized' })).toHaveLength(1)
  expect(screen.getAllByRole('link', { name: /^Change polling/ })).toHaveLength(1)
  expect(screen.queryByRole('heading', { name: 'Collectors' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Collectors' })).not.toBeInTheDocument()

  // The two diagrams, one for each kind of data the sample turns on.
  const flow = diagram('flow')
  const syslog = diagram('syslog')
  expect(within(flow).getByText(/^How flow reaches New Relic · 12,000 records a second$/)).toBeInTheDocument()
  expect(within(syslog).getByText(/^How syslog reaches New Relic · 3,000 messages a second$/)).toBeInTheDocument()

  // The command, whole, with its own Copy. The token is masked on the screen.
  const command = commandBlock()
  const commandHeading = screen.getByRole('heading', { level: 3, name: 'Run this on each machine' })
  expect(within(command).getByText(SAME_COMMAND)).toBeInTheDocument()
  const pre = command.querySelector('pre') as HTMLElement
  expect(pre.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(within(command).getByRole('button', { name: 'Copy' })).toBeInTheDocument()

  // The machines: the heading counts them, then a group for each role with its cards. The first
  // machine is in, and the 22 the plan still needs are dashed.
  const machines = screen.getByRole('heading', { level: 3, name: 'Machines · 1 of 23 connected' })
  expect(screen.queryByRole('heading', { level: 3, name: 'Machines' })).not.toBeInTheDocument()
  const groups = [
    [/^SNMP polling · 1 of 12$/, 12], [/^Flow · 0 of 8$/, 8], [/^Syslog · 0 of 2$/, 2],
    [/^Failover · 0 of 1$/, 1],
  ] as const
  for (const [name, count] of groups) expect(groupCards(name)).toHaveLength(count)
  expect(within(cardOf('nyc-netagent-01')).getByText('Connected')).toBeInTheDocument()

  // From the heading down to the footer, in this order.
  const inOrder = [
    screen.getByRole('heading', { level: 2, name: 'Go live' }), header, table,
    screen.getByRole('heading', { level: 3, name: 'How this was sized' }), sized, resize, flow, syslog,
    commandHeading, within(command).getByText(SAME_COMMAND), pre, machines,
    screen.getByRole('list', { name: /^SNMP polling/ }),
    screen.getByRole('button', { name: 'Back' }), screen.getByRole('button', { name: START }),
  ]
  inOrder.slice(1).forEach((part, i) => {
    expect(inOrder[i].compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

test('Continue starts what fits now and stays', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()

  // The start is the footer's Continue, worded for the one machine that is in: 710 devices fit.
  // It is the one solid button on the page, and it is on.
  const start = screen.getByRole('button', { name: START })
  expect(start).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
  const solid = screen.getAllByRole('button').filter((b) => b.style.background === 'var(--blue)')
  expect(solid).toEqual([start])
  expect(screen.queryByRole('link', { name: DASHBOARD })).not.toBeInTheDocument()
  // Nothing has started, so no card says anything of a container. The status region is on the page
  // with nothing in it: a screen reader announces what is written into a region, not a region that
  // arrives already filled.
  expect(within(cardOf('nyc-netagent-01')).queryByText(/Starting|Running/)).not.toBeInTheDocument()
  const status = screen.getByRole('status')
  expect(status).toBeEmptyDOMElement()

  await user.click(start)

  // Setup is done and the step stays. The same region says what happens next, the way on is the
  // dashboard (now the solid button), and the start is not offered a second time.
  expect(getState().status).toBe('live')
  expect(getState().golive.started).toBe(true)
  expect(screen.getByRole('status')).toBe(status)
  expect(status).toHaveTextContent(STARTED)
  const dashboard = screen.getByRole('link', { name: DASHBOARD })
  expect(dashboard).toHaveAttribute('href', '/')
  expect(dashboard.style.background).toBe('var(--blue)')
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  // Nothing comes after the last step, so the footer is Back alone.
  const footer = screen.getByRole('button', { name: 'Back to setup summary' }).parentElement as HTMLElement
  expect(footer.children).toHaveLength(1)
  expect(within(footer).getAllByRole('button')).toHaveLength(1)
  expect(screen.getByText(/^Step 6 of 6/)).toBeInTheDocument()

  // The container of the first machine is starting, then running. The machines still to join have
  // nothing to start.
  expect(within(cardOf('nyc-netagent-01')).getByText('Starting…')).toBeInTheDocument()
  tick(CONTAINER_START_TICKS)
  expect(within(cardOf('nyc-netagent-01')).getByText('Running · first data received')).toBeInTheDocument()
  expect(screen.getAllByText(/Waiting · needs 1 vCPU \/ 1 GB$/)).toHaveLength(22)

  // Monitoring has started, so Back returns to the setup summary and not to the step before.
  await user.click(screen.getByRole('button', { name: 'Back to setup summary' }))
  expect(where()).toBe(SETUP_SUMMARY_PATH)
  expect(screen.getByText('setup summary')).toBeInTheDocument()
})

test('Continue is off before discovery is done, and says so', async () => {
  const user = userEvent.setup()
  discovering()
  reachStep6()
  renderStep6()

  // The plan is still being found, so nothing is to be provisioned yet and the start is off. The
  // reason is right after the button, and the button points to it.
  const start = screen.getByRole('button', { name: /^Start monitoring/ })
  const footer = screen.getByRole('button', { name: 'Back' }).parentElement as HTMLElement
  expect(within(footer).getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Back' }), start])
  expect(start).toBeDisabled()
  expect(start).toHaveAccessibleDescription(STILL_RUNNING)
  expect(screen.getByText(STILL_RUNNING)).toBeInTheDocument()
  expect(screen.getByText('The machines to provision appear here after discovery.')).toBeInTheDocument()
  expect(screen.getByText('Machines appear here after discovery.')).toBeInTheDocument()
  await user.click(start)
  expect(getState().golive.started).toBe(false)
  expect(getState().status).toBe('setup')

  // When discovery ends with the page open, the plan appears, the reason goes and the button comes
  // on once the ticks have given the first machine its role.
  act(() => updateState(skipDiscovery))
  tick(1)
  expect(screen.queryByText(STILL_RUNNING)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: START })).toBeEnabled()
  expect(screen.getByText(HEADER)).toBeInTheDocument()
})

// Nothing fits when no machine that is in can take work: here the only machine is down. The reason is
// not about discovery, which is done, and the plan is on the page all the same.
test('Continue is off when nothing fits, and says to connect a machine', async () => {
  const user = userEvent.setup()
  atGoLive()
  updateState((s) => ({ ...s, machines: s.machines.map((m) => ({ ...m, status: 'offline' as const })) }))
  renderStep6()

  const start = screen.getByRole('button', { name: 'Start monitoring what fits now (0 devices)' })
  expect(start).toBeDisabled()
  expect(start).toHaveAccessibleDescription(NO_MACHINE)
  expect(screen.queryByText(STILL_RUNNING)).not.toBeInTheDocument()
  expect(screen.getByText(HEADER)).toBeInTheDocument()
  await user.click(start)
  expect(getState().golive.started).toBe(false)

  // The machine comes back and the button comes on, with its reason gone.
  act(() => updateState((s) => ({ ...s, machines: s.machines.map((m) => ({ ...m, status: 'connected' as const })) })))
  expect(screen.queryByText(NO_MACHINE)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: START })).toBeEnabled()
})

// The notes: found by their labels ("Note 1: What to provision") and by their pins, which are images
// named "Note 1". A pin on a block sits in a corner span in the block's box, and one on a button
// follows the button.
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

const GO_LIVE_NOTES = [
  'Note 1: What to provision', 'Note 2: An address per flow and syslog machine',
  'Note 3: Trap addresses', 'Note 4: The trap addresses', 'Note 5: One command for every machine',
  'Note 6: Addresses to allow', 'Note 7: Start monitoring',
]

// The sizing is Note 1, the two diagrams together Note 2 (the engineering note, which is blue), the setup's
// trap address Note 3 and the row of its address in it Note 4 (blue too), the command Note 5, the lists of
// addresses to allow Note 6 and the start Note 7: the order the page reads in, not the order of the note
// file. Traps are always received where a device is polled over SNMP, so with the first machine connected
// the setup's trap address is there. With no cluster and no ping-only device, that is all there is.
test('pins its seven notes', async () => {
  const user = userEvent.setup()
  setNotesOn(true)
  atGoLive()
  renderStep6()

  expect(cardNames()).toEqual(GO_LIVE_NOTES)
  // The table, with its line and its sentences, is one block with Note 1.
  expect(boxOfPin(1)).toContainElement(screen.getByRole('table', { name: 'What to provision' }))
  expect(boxOfPin(1)).toContainElement(screen.getByRole('list', { name: 'How this was sized' }))
  // The row of both diagrams is one block with Note 2, so the diagrams keep their places in the row.
  expect(boxOfPin(2)).toContainElement(diagram('flow'))
  expect(boxOfPin(2)).toContainElement(diagram('syslog'))
  expect(pin(2)).toHaveStyle({ background: 'var(--blue)' })
  // The setup's trap address is a block with Note 3, and the row that gives the address in it has Note 4.
  expect(boxOfPin(3)).toContainElement(screen.getByRole('region', { name: SETUP_TRAPS }))
  expect(boxOfPin(3)).toContainElement(boxOfPin(4))
  expect(pin(4)).toHaveStyle({ background: 'var(--blue)' })
  expect(boxOfPin(5)).toContainElement(commandBlock())
  // The start is a button, so its pin follows it.
  const start = screen.getByRole('button', { name: START })
  expect(start.nextElementSibling).toBe(pin(7))
  // The lists of addresses to allow are one block with Note 6.
  expect(boxOfPin(6)).toContainElement(screen.getByRole('region', { name: 'Addresses your devices must allow' }))
  // Nothing is pinned inside a table, and nothing but those seven.
  expect(within(screen.getByRole('table', { name: 'What to provision' })).queryByRole('img')).toBeNull()
  expect(screen.getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(7)

  // The start is gone once monitoring has started, and its note with it.
  await user.click(start)
  expect(cardNames()).toEqual(GO_LIVE_NOTES.slice(0, 6))
  expect(pin(7)).not.toBeInTheDocument()
})

test('notes off take the pins and cards away and leave the page as it is', () => {
  setNotesOn(true)
  atGoLive()
  renderStep6()
  const start = screen.getByRole('button', { name: START })
  const flow = diagram('flow')
  expect(cardNames()).toEqual(GO_LIVE_NOTES)

  act(() => setNotesOn(false))

  expect(cardNames()).toEqual([])
  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(0)
  expect(screen.getByRole('button', { name: START })).toBe(start)
  expect(diagram('flow')).toBe(flow)
})

const TIP = 'Tip: give each address a DNS name or a virtual IP, so devices never need re-pointing.'
// The diagrams' Copy buttons say which address they copy: the first flow machine's and the first
// syslog machine's.
const COPY_FLOW = 'Copy 10.20.0.31'
const COPY_SYSLOG = 'Copy 10.20.0.41'
const connectedCount = (n: number, of = 23) => `Machines · ${n} of ${of} connected`

// The Demo's "Add every machine the plan needs" queues the 22 machines still to join and the ticker
// joins one a tick, in the order of the roles: 12 SNMP polling, 8 flow, 2 syslog, then failover.
test('machines joining turn their cards Connected in order, and the start grows to the plan', () => {
  atGoLive()
  renderStep6()
  expect(within(diagram('flow')).queryByRole('button')).not.toBeInTheDocument()

  act(() => updateState(addEveryMachine))
  tick(1)
  expect(screen.getByRole('heading', { level: 3, name: connectedCount(2) })).toBeInTheDocument()
  expect(groupCards(/^SNMP polling · 2 of 12$/)).toHaveLength(12)
  expect(within(cardOf('nyc-netagent-02')).getByText('Connected')).toBeInTheDocument()
  expect(within(cardOf('nyc-netagent-02')).getByText(/devices$/)).toBeInTheDocument()

  // -13 is the first flow machine, so it holds the first flow address, 10.20.0.31: the card says
  // so, and the diagram shows the address with its Copy and the tip. Until the next flow machine
  // joins it takes all 12,000 records a second. Syslog has no machine yet.
  tick(11)
  expect(screen.getByRole('heading', { level: 3, name: connectedCount(13) })).toBeInTheDocument()
  expect(within(cardOf('nyc-netagent-13')).getByText('12,000 records a second')).toBeInTheDocument()
  expect(within(cardOf('nyc-netagent-13')).getByText('holds 10.20.0.31 UDP 9995')).toBeInTheDocument()
  expect(within(diagram('flow')).getByRole('button', { name: COPY_FLOW })).toBeInTheDocument()
  expect(within(diagram('flow')).getByText(TIP)).toBeInTheDocument()
  expect(within(diagram('syslog')).queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: START_SNMP })).toBeInTheDocument()

  // The 22nd machine is the last that does work, so the start now counts the whole plan. The failover
  // machine is not needed for it.
  tick(8)
  expect(within(diagram('syslog')).getByRole('button', { name: COPY_SYSLOG })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: START_SNMP })).toBeInTheDocument()
  tick(1)
  expect(screen.getByRole('button', { name: START_ALL })).toBeEnabled()
  tick(1)
  expect(screen.getByRole('heading', { level: 3, name: connectedCount(23) })).toBeInTheDocument()
  expect(getState().fleet.joining).toBe(0)
})

// Only the first machine runs at the start. A machine that joins later gets its container on its own,
// and the address of a flow machine shows once that machine connects.
test('a machine that joins after the start starts on its own', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()
  await user.click(screen.getByRole('button', { name: START }))
  tick(CONTAINER_START_TICKS)
  expect(within(cardOf('nyc-netagent-01')).getByText('Running · first data received')).toBeInTheDocument()

  act(() => updateState(addEveryMachine))
  tick(1)
  const second = cardOf('nyc-netagent-02')
  expect(within(second).getByText('Starting…')).toBeInTheDocument()
  tick(CONTAINER_START_TICKS)
  expect(within(second).getByText('Running · first data received')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()

  tick(12 - CONTAINER_START_TICKS - 1)
  expect(within(cardOf('nyc-netagent-13')).getByText('Starting…')).toBeInTheDocument()
  expect(within(diagram('flow')).getByRole('button', { name: COPY_FLOW })).toBeInTheDocument()
})

// The link takes the look of the solid button it stands in for: the same colours, border, room around
// the words and corners.
test('the dashboard link looks like the Start button it replaces and leads to the dashboard', async () => {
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
  await user.click(dashboard)
  expect(where()).toBe('/')
  expect(screen.getByText('dashboard')).toBeInTheDocument()
})

// Monitoring is started once. A customer who comes back to this step finds it started, not a second
// start to press, and the focus stays where the browser puts it.
test('a demo that has started opens with its status and no start button', () => {
  atGoLive()
  updateState(startRoles)
  renderStep6()

  expect(screen.getByRole('status')).toHaveTextContent(STARTED)
  expect(screen.getByRole('link', { name: DASHBOARD })).not.toHaveFocus()
  expect(document.body).toHaveFocus()
  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  // The footer is Back alone, and Back returns to the setup summary.
  expect(screen.getByRole('button', { name: 'Back to setup summary' }).parentElement?.children).toHaveLength(1)
  // The command stays, for the machines that are still to join.
  expect(within(commandBlock()).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
})

// Start takes itself off the page when it is used, and the button that has the focus goes with it. The
// focus goes to the link that takes its place, so a keyboard user keeps their place on the page.
test('pressing Start from the keyboard moves the focus to the dashboard link', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()
  screen.getByRole('button', { name: START }).focus()

  await user.keyboard('{Enter}')

  expect(screen.queryByRole('button', { name: /^Start monitoring/ })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: DASHBOARD })).toHaveFocus()
})

test('copies the install command with the real token, and the token stays off the screen', async () => {
  const user = userEvent.setup()
  atGoLive()
  const { container } = renderStep6()

  // The command's Copy is found in its own region, which says what it copies.
  await user.click(within(commandBlock()).getByRole('button', { name: 'Copy' }))

  expect(await navigator.clipboard.readText()).toBe(installCommand(JOIN_TOKEN))
  expect(await within(commandBlock()).findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(container).not.toHaveTextContent(JOIN_TOKEN)
})

// Once a replacement has been asked for, the token of the first install no longer works, so the command
// that adds machines has the replacement's. The demo is live on its three machines and on its last step.
test("copies the replacement's token once a replacement has been asked for", async () => {
  const user = userEvent.setup()
  const TWO = 'nyc-netagent-02'
  updateState(() => ({
    ...startReplacement(advance(failMachine(running(), TWO)), TWO), currentStep: 'go-live' as const,
  }))
  const { container } = renderStep6()

  await user.click(within(commandBlock()).getByRole('button', { name: 'Copy' }))

  const copied = await navigator.clipboard.readText()
  expect(copied).toBe(installCommand(REPLACEMENT_TOKEN))
  expect(copied).not.toContain(JOIN_TOKEN)
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
})

test('the way to re-size the plan is the table of profiles of Review and customize', async () => {
  const user = userEvent.setup()
  atGoLive()
  renderStep6()

  const link = screen.getByRole('link', { name: 'Change polling or profiles' })
  expect(link).toHaveAttribute('href', '/network-agent/setup/review')

  await user.click(link)

  expect(where()).toBe('/network-agent/setup/review')
  expect(screen.getByText(/^Step 5 of 6/)).toBeInTheDocument()
  expect(screen.getByRole('table', { name: 'Profiles' })).toBeInTheDocument()
})

// Every device polled every 120 s loads a machine half as much, so the plan needs fewer of them.
const pollSlower = () => act(() => updateState((s) => pollEvery(s, 120)))

test('a new polling interval in Review and customize re-sizes the plan on the page', () => {
  atGoLive()
  renderStep6()
  expect(screen.getByText(HEADER)).toBeInTheDocument()

  pollSlower()

  // The line, the sentences, the cards and the start all follow the plan.
  const now = getState()
  expect(provisionHeader(now)).not.toBe(HEADER)
  expect(screen.getByText(provisionHeader(now))).toBeInTheDocument()
  expect(screen.queryByText(HEADER)).not.toBeInTheDocument()
  const sized = within(screen.getByRole('list', { name: 'How this was sized' })).getAllByRole('listitem')
  expect(sized.map((sentence) => sentence.textContent)).toEqual(sizingText(now))
  expect(screen.getByRole('heading', { level: 3, name: connectedCount(1, totalNeeded(now)) })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: startRolesLabel(now) })).toBeEnabled()
  expect(screen.queryByRole('button', { name: START })).not.toBeInTheDocument()
})

// With discovery done an answer of step 2 counts once step 2 is saved, so these tests save theirs as
// step 2's button does (applyLiveMonitor).
test('saving syslog off in step 2 takes its row, its diagram and its group away', () => {
  atGoLive()
  renderStep6()

  act(() => updateState((s) => applyLiveMonitor(setSyslog(s, false))))

  expect(screen.getByText('Provision 21 machines · 1 vCPU / 1 GB each')).toBeInTheDocument()
  const table = screen.getByRole('table', { name: 'What to provision' })
  expect(within(table).queryByRole('cell', { name: 'Syslog' })).not.toBeInTheDocument()
  expect(within(table).getByRole('cell', { name: 'Flow' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'How syslog reaches New Relic' })).not.toBeInTheDocument()
  expect(diagram('flow')).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: /^Syslog/ })).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: connectedCount(1, 21) })).toBeInTheDocument()
})

// With neither kind on there is no diagram to pin the engineering note to, so it is not shown and the
// notes under it count on from the one before.
test('with flow and syslog both off there is no diagram row and no note for it', () => {
  setNotesOn(true)
  atGoLive()
  updateState((s) => applyLiveMonitor(setSyslog(setFlow(s, false), false)))
  renderStep6()

  expect(screen.queryByRole('region', { name: /^How .* reaches New Relic$/ })).not.toBeInTheDocument()
  expect(cardNames()).toEqual([
    'Note 1: What to provision', 'Note 2: Trap addresses', 'Note 3: The trap addresses',
    'Note 4: One command for every machine', 'Note 5: Addresses to allow', 'Note 6: Start monitoring',
  ])
})

// Step 6 for a setup with clusters: `state` is a demo in setup, discovered, taken through the five steps
// before this one as their Continue buttons would.
function atGoLiveWith(state: NetworkAgentState) {
  updateState(() => state)
  reachStep6()
  settle()
}

const NO_CLUSTER_HEADING = 'Run this on each machine for devices in no cluster'

test('with clusters the command is for devices in no cluster, and each cluster has its own under it', () => {
  atGoLiveWith(withClusters())
  renderStep6()

  // The heading has no period, the line under it stays, and the command is the setup's, with no cluster.
  const command = screen.getByRole('region', { name: NO_CLUSTER_HEADING })
  expect(screen.getByRole('heading', { level: 3, name: NO_CLUSTER_HEADING })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Run this on each machine' })).not.toBeInTheDocument()
  expect(within(command).getByText(SAME_COMMAND)).toBeInTheDocument()
  expect((command.querySelector('pre') as HTMLElement).textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  // Each cluster's command is under it, before the machines.
  const clusters = screen.getByRole('region', { name: 'Machines for clusters' })
  expect(within(clusters).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
    'West', 'North',
  ])
  expect((within(clusters).getAllByRole('listitem')[0].querySelector('pre') as HTMLElement).textContent)
    .toBe(installCommand(MASKED_JOIN_TOKEN, { clusters: ['west'] }))
  const machines = screen.getByRole('heading', { level: 3, name: /^Machines · / })
  expect(command.compareDocumentPosition(clusters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(clusters.compareDocumentPosition(machines) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test("Data center's row counts its flow and syslog machines and says what each machine takes", () => {
  const s = withDataCenter()
  atGoLiveWith(s)
  renderStep6()

  const clusters = screen.getByRole('region', { name: 'Machines for clusters' })
  expect(within(clusters).getByText(`${clusterPlans(s)[0].machines + 4} machines`)).toBeInTheDocument()
  expect(within(clusters).getByText(
    "Run it on each of Data center's machines. Each takes its role as it connects: SNMP polling, then flow, then syslog.",
  )).toBeInTheDocument()
  expect(within(clusters).queryByText(/Small enough to share/)).not.toBeInTheDocument()
})

test('with no clusters step 6 has no commands for clusters and its heading as before', () => {
  atGoLive()
  renderStep6()

  expect(screen.getByRole('heading', { level: 3, name: 'Run this on each machine' })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Machines for clusters' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: NO_CLUSTER_HEADING })).not.toBeInTheDocument()
})

// The trap addresses: the setup's, under its diagrams, and Data center's, under its row (it keeps flow
// and syslog on machines of its own). Each shows once the SNMP polling machine holding it is connected.
const SETUP_TRAPS = "Point your devices' SNMP traps here (UDP 162)"
const DC_TRAPS = "Point Data center's SNMP traps here (UDP 162)"
const trapBlock = (title: string) => screen.getByRole('region', { name: title })

test('step 6 shows both trap addresses once their machines connect', () => {
  atGoLiveWith(dcJoined())
  renderStep6()

  expect(screen.getByText(SETUP_TRAPS)).toBeInTheDocument()
  expect(screen.getByText(DC_TRAPS)).toBeInTheDocument()
  expect(screen.getByText('10.20.0.23 UDP 162')).toBeInTheDocument()
  expect(screen.getByText('10.30.1.23 UDP 162')).toBeInTheDocument()
  // Each holder's card says so, one line each, and the machines that hold neither say nothing of it.
  expect(screen.getByText('Also holds the trap address')).toBeInTheDocument()
  expect(screen.getByText("Also holds Data center's trap address")).toBeInTheDocument()
  expect(screen.getAllByText(/^Also holds /)).toHaveLength(2)
  // Each block has Copy named for its address and the DNS-name tip.
  for (const [title, ip] of [[SETUP_TRAPS, '10.20.0.23'], [DC_TRAPS, '10.30.1.23']]) {
    expect(within(trapBlock(title)).getByRole('button', { name: `Copy ${ip}` })).toBeInTheDocument()
    expect(within(trapBlock(title)).getByText(/^Tip: give each address a DNS name/)).toBeInTheDocument()
  }
})

test('the trap blocks follow the diagrams: the setup, its traps, then each cluster and its traps', () => {
  atGoLiveWith(dcJoined())
  renderStep6()

  const order = [
    diagram('flow'), trapBlock(SETUP_TRAPS),
    screen.getByRole('region', { name: "How Data center's flow reaches New Relic" }),
    screen.getByRole('region', { name: "How Data center's syslog reaches New Relic" }),
    trapBlock(DC_TRAPS),
    screen.getByRole('region', { name: 'Run this on each machine for devices in no cluster' }),
  ]
  for (let i = 1; i < order.length; i++) {
    expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
})

test("copies a trap address by its Copy, and Data center's block waits for its machine", async () => {
  const user = userEvent.setup()
  atGoLiveWith(withDataCenter())
  renderStep6()

  // Only the first machine has joined, which polls for the setup: the setup's address is live, and
  // Data center's has no machine to be on yet.
  await user.click(within(trapBlock(SETUP_TRAPS)).getByRole('button', { name: 'Copy 10.20.0.23' }))
  expect(await navigator.clipboard.readText()).toBe('10.20.0.23 UDP 162')
  expect(screen.queryByText(DC_TRAPS)).not.toBeInTheDocument()
  expect(screen.queryByText("Also holds Data center's trap address")).not.toBeInTheDocument()

  act(() => updateState((s) => joinMachine(s, { clusters: ['data-center'] })))
  expect(trapBlock(DC_TRAPS)).toBeInTheDocument()
  expect(screen.getByText('10.30.1.23 UDP 162')).toBeInTheDocument()
  expect(screen.getByText("Also holds Data center's trap address")).toBeInTheDocument()
})

test('with SNMP off for every device step 6 has no trap address, and it is back, live, with SNMP', () => {
  const on = dcJoined()
  const snmp = on.polling.defaults.snmp
  atGoLiveWith(setDefault(on, 'snmp', { ...snmp, on: false }))
  renderStep6()

  expect(screen.queryByText(SETUP_TRAPS)).not.toBeInTheDocument()
  expect(screen.queryByText(DC_TRAPS)).not.toBeInTheDocument()
  expect(screen.queryByText(/^Also holds .*trap address$/)).not.toBeInTheDocument()

  // Turning SNMP back on, as step 5 does, brings the answer back into force: the machines hold the
  // addresses again and the blocks are back, live.
  act(() => {
    updateState((s) => setDefault(s, 'snmp', snmp))
    settle()
  })
  expect(trapBlock(SETUP_TRAPS)).toBeInTheDocument()
  expect(trapBlock(DC_TRAPS)).toBeInTheDocument()
  expect(screen.getByText('Also holds the trap address')).toBeInTheDocument()
})

test('with SNMP off everywhere step 6 has no trap address', () => {
  atGoLiveWith(snmpOff(dcJoined()))
  renderStep6()

  expect(screen.queryByText(SETUP_TRAPS)).not.toBeInTheDocument()
  expect(screen.queryByText(DC_TRAPS)).not.toBeInTheDocument()
  expect(screen.queryByText(/trap address$/)).not.toBeInTheDocument()
})

test('with flow and syslog both off the setup keeps its trap address, where the diagrams were', () => {
  atGoLiveWith(dcJoined())
  updateState((s) => applyLiveMonitor(setSyslog(setFlow(s, false), false)))
  renderStep6()

  expect(screen.queryByRole('region', { name: /^How .* reaches New Relic$/ })).not.toBeInTheDocument()
  expect(trapBlock(SETUP_TRAPS)).toBeInTheDocument()
  // No cluster keeps either kind any more, so none has a trap address of its own.
  expect(screen.queryByText(DC_TRAPS)).not.toBeInTheDocument()
  expect(screen.getByText('Also holds the trap address')).toBeInTheDocument()
})

// Step 6's notes for clusters, ping only, traps and the access lists. Data center keeps its flow and
// syslog on machines of its own, so every one of them shows, and a device of the HQ, in no cluster,
// is moved to ping only so that the Ping only row, and with it the cards' heading, is there (a
// cluster's ping-only devices count on its own machines, and have no row). "Ping only" is also a
// cell of the table, so each title is looked for among the notes' cards and nowhere else.
const noteTitles = () => cardNames().map((name) => name!.replace(/^Note \d+: /, ''))

function dcJoinedWithPingOnly(): NetworkAgentState {
  const s = dcJoined()
  const device = foundDevices(s).find(
    (d) => d.siteId === 'site-hq01' && deviceCluster(d, s) === null,
  )!
  return moveToPingOnly(s, [device.id])
}

const CLUSTER_NOTES = [
  "Clusters' machines", "Clusters' rows and commands", 'Trap addresses', 'The trap addresses',
  'Ping only', 'Addresses to allow',
]

test('step 6 pins the six notes for clusters, ping only, traps and the access lists, in page order', () => {
  setNotesOn(true)
  atGoLiveWith(dcJoinedWithPingOnly())
  renderStep6()

  const titles = noteTitles()
  for (const title of CLUSTER_NOTES) expect(titles).toContain(title)
  expect(titles).toEqual([
    'What to provision', 'An address per flow and syslog machine', 'Trap addresses',
    'The trap addresses', "Clusters' machines", 'One command for every machine',
    "Clusters' rows and commands", 'Addresses to allow', 'Ping only', 'Start monitoring',
  ])
})

const noteNumber = (title: string) => noteTitles().indexOf(title) + 1
const clustersBlock = () => screen.getByRole('region', { name: 'Machines for clusters' })
const pinsIn = (box: HTMLElement) => within(box).queryAllByRole('img', { name: /^Note \d+$/ })

test("each note sits on its own block: the trap block and its address row, the diagrams' block, the lists", () => {
  setNotesOn(true)
  atGoLiveWith(dcJoinedWithPingOnly())
  renderStep6()

  // The setup's trap block has the behaviour note, and its address row inside it the engineering one
  // (blue), so the pin of "The trap addresses" is in the row and not beside the block.
  const traps = boxOfPin(noteNumber('Trap addresses'))
  expect(traps).toContainElement(trapBlock(SETUP_TRAPS))
  const row = boxOfPin(noteNumber('The trap addresses'))
  expect(traps).toContainElement(row)
  expect(row).toContainElement(screen.getByText('10.20.0.23 UDP 162'))
  expect(row).not.toContainElement(screen.getByText(SETUP_TRAPS))
  expect(pin(noteNumber('The trap addresses'))).toHaveStyle({ background: 'var(--blue)' })
  expect(pin(noteNumber('Trap addresses'))).not.toHaveStyle({ background: 'var(--blue)' })
  // Data center keeps flow and syslog, so the engineering note on its machines is on the block of its
  // diagrams and its trap address, and not on the heading of the machines' commands.
  const diagrams = boxOfPin(noteNumber("Clusters' machines"))
  expect(diagrams).toContainElement(
    screen.getByRole('region', { name: "How Data center's flow reaches New Relic" }),
  )
  expect(diagrams).toContainElement(trapBlock(DC_TRAPS))
  expect(diagrams).not.toContainElement(trapBlock(SETUP_TRAPS))
  expect(pin(noteNumber("Clusters' machines"))).toHaveStyle({ background: 'var(--blue)' })
  // Each cluster's trap block is the one of this note, with no other pin of its own.
  expect(pinsIn(trapBlock(DC_TRAPS))).toHaveLength(0)
})

test('the machines for clusters, the access lists and the Ping only cards have their notes on their blocks', () => {
  setNotesOn(true)
  atGoLiveWith(dcJoinedWithPingOnly())
  renderStep6()

  const rows = boxOfPin(noteNumber("Clusters' rows and commands"))
  expect(rows).toContainElement(clustersBlock())
  expect(rows).not.toContainElement(screen.getByRole('region', { name: NO_CLUSTER_HEADING }))
  // Data center keeps flow and syslog, so the heading of its block has no note of its own.
  expect(pinsIn(clustersBlock())).toHaveLength(0)
  const allow = boxOfPin(noteNumber('Addresses to allow'))
  expect(allow).toContainElement(screen.getByRole('region', { name: 'Addresses your devices must allow' }))
  // The Ping only note is on the heading of its cards, which is not a table cell.
  const ping = boxOfPin(noteNumber('Ping only'))
  expect(ping).toContainElement(screen.getByRole('heading', { level: 4, name: /^Ping only · / }))
  expect(ping).not.toContainElement(screen.getByRole('table', { name: 'What to provision' }))
  expect(pin(noteNumber('Ping only'))).not.toHaveStyle({ background: 'var(--blue)' })
  // Nothing is pinned inside the table.
  expect(pinsIn(screen.getByRole('table', { name: 'What to provision' }))).toHaveLength(0)
})

// With clusters that keep neither flow nor syslog there are no diagrams of theirs, so the engineering
// note on the clusters' machines moves to the heading of the machines for clusters, inside the block of
// the behaviour note and after it. The heading's pin follows its words, so the two don't sit on one spot.
test("with no cluster keeping flow or syslog, the clusters' machines note is on the heading", () => {
  setNotesOn(true)
  atGoLiveWith(withClusters())
  renderStep6()

  expect(noteTitles()).toEqual([
    'What to provision', 'An address per flow and syslog machine', 'Trap addresses',
    'The trap addresses', 'One command for every machine', "Clusters' rows and commands",
    "Clusters' machines", 'Addresses to allow', 'Start monitoring',
  ])
  const heading = screen.getByRole('heading', { level: 3, name: 'Machines for clusters' })
  const rows = boxOfPin(noteNumber("Clusters' rows and commands"))
  expect(rows).toContainElement(clustersBlock())
  expect(rows).toContainElement(pin(noteNumber("Clusters' machines")))
  expect(heading.parentElement).toBe(pin(noteNumber("Clusters' machines"))!.parentElement)
  expect(pin(noteNumber("Clusters' machines"))).toHaveStyle({ background: 'var(--blue)' })
  // The pin of the block is not the heading's: its box is the whole block.
  expect(boxOfPin(noteNumber("Clusters' rows and commands"))).not.toBe(heading.parentElement)
})

test("a cluster's ping-only device is on its machines, so there is no Ping only note", () => {
  setNotesOn(true)
  const s = withClusters()
  const inWest = foundDevices(s).find((d) => deviceCluster(d, s)?.id === 'west')!
  atGoLiveWith(moveToPingOnly(s, [inWest.id]))
  renderStep6()

  expect(screen.queryByRole('heading', { name: /^Ping only/ })).not.toBeInTheDocument()
  expect(noteTitles()).not.toContain('Ping only')
})

test('with SNMP off everywhere the trap notes go, and the clusters\' machines note stays on its diagrams', () => {
  setNotesOn(true)
  atGoLiveWith(snmpOff(dcJoined()))
  renderStep6()

  const titles = noteTitles()
  expect(titles).not.toContain('Trap addresses')
  expect(titles).not.toContain('The trap addresses')
  expect(titles).toContain("Clusters' machines")
  expect(titles).toContain("Clusters' rows and commands")
})
