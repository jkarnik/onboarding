import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { initialState } from '../data/initialState'
import { getState, updateAccount, updateState } from '../data/networkAgentStore'
import { applyLiveMonitor, skipDiscovery, startDiscovery } from '../logic/discovery'
import { fillSampleMonitor, setFlow } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { startRoles } from '../logic/containers'
import { accountOf, connectInRegion, filledSample, labLive, liveOver, settle } from '../logic/testStates'
import { FlowPage } from './FlowPage'

// The switch says what it is now, so the notes are on for every test, as they are in a new demo.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(true)
})

const EMPTY_MESSAGE = 'Flow appears here once flow is arriving.'
// What a setup that is live with flow off says: flow isn't set up for it, and how to add it.
const NOT_SET_UP =
  "Flow isn't set up for this setup. To add it, go to the Overview, choose Edit setup, then Edit " +
  'under What to monitor, and set "Collect flow from your devices?" to Yes.'
const ROUTER = 'NY-NYC-HQ01-RTR1'
const GUEST_WIFI = 'GigabitEthernet0/0/5'
const SAVES = 'Dropping these at the edge saves about'

// A demo in setup with the presenter's sample in step 2 (flow on) and discovery started.
function discovering() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
}

// The Flow page at its address, with a stand-in for the overview that the empty state's button can lead to.
function renderPage() {
  return render(
    <TestRouter initialEntries={['/network-agent/flow']}>
      <Routes>
        <Route path="/network-agent/flow" element={<FlowPage />} />
        <Route path="/network-agent" element={<p>The overview</p>} />
      </Routes>
    </TestRouter>,
  )
}

// A flow card is a group named for its device. The rail of the notes layout is a group too, named
// Notes, while the notes are on, so the cards are the groups it is not.
const card = (hostname: string) => screen.getByRole('group', { name: hostname })
const cards = () => screen.getAllByRole('group').filter((group) => group.getAttribute('aria-label') !== 'Notes')
const deviceBox = (hostname: string) =>
  within(card(hostname)).getByRole('checkbox', { name: 'Keep flow' })
const interfaceBox = (hostname: string, name: string) =>
  within(card(hostname)).getByRole('checkbox', { name: `Keep flow from ${name} on ${hostname}` })

// Flow is not arriving until monitoring has started, whatever step 2 and discovery have found.
test.each<[string, () => void, string]>([
  ['an empty demo', () => {}, 'Deploy the Network Agent'],
  ['a setup that has only begun', () => { updateState(startSetup) }, 'Resume setup'],
  ['a setup whose discovery is running', discovering, 'Resume setup'],
  [
    'a setup whose discovery is done, with monitoring not started',
    () => { discovering(); updateState(skipDiscovery) },
    'Resume setup',
  ],
])('before flow is live the Flow page says so: %s', (_name, arrange, button) => {
  arrange()
  renderPage()

  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: button })).toBeInTheDocument()
  // Nothing of the flow page itself is there: no cards, no figures.
  expect(screen.queryByRole('group')).not.toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
})

test('once flow is live the Flow page lists the flow senders under its title row', () => {
  updateState(() => liveOver())
  renderPage()

  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  // The title row holds the heading and the Notes switch.
  const h1 = screen.getByRole('heading', { level: 1, name: 'Flow' })
  expect(within(h1.parentElement as HTMLElement).getByRole('button', { name: 'Notes: On' }))
    .toHaveAttribute('aria-pressed', 'true')
  // Only the first machine is in, and no flow machine yet: the line gives no address.
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
  expect(cards()).toHaveLength(37)
  expect(within(card(ROUTER)).getByText('6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  // Setup is over, so there is no way back to a step.
  expect(screen.queryByRole('link', { name: 'Back to setup' })).not.toBeInTheDocument()
})

test('the Flow page keeps or drops flow per device', async () => {
  const user = userEvent.setup()
  updateState(() => liveOver())
  renderPage()
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()

  await user.click(deviceBox(ROUTER))

  expect(deviceBox(ROUTER)).not.toBeChecked()
  expect(within(card(ROUTER)).getByText('6 interfaces · all 2.4 TB a month dropped')).toBeInTheDocument()
  expect(screen.getByText(`${SAVES} 2.4 TB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 76.5 TB a month')).toBeInTheDocument()
  // The choice is made on the saved demo.
  expect(getState().review.droppedInterfaces).toEqual([1, 2, 3, 4, 5, 6].map((n) => `dev-1:${n}`))

  await user.click(deviceBox(ROUTER))

  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
  expect(getState().review.droppedInterfaces).toEqual([])
})

test('the Flow page keeps or drops flow per interface, and the choice is there when the page opens again', async () => {
  const user = userEvent.setup()
  updateState(() => liveOver())
  const { unmount } = renderPage()

  await user.click(screen.getByRole('button', { name: `Show interfaces for ${ROUTER}` }))
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))

  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(within(card(ROUTER)).getByText('6 interfaces · 2.2 TB of 2.4 TB a month kept')).toBeInTheDocument()
  expect(screen.getByText(`${SAVES} 180 GB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.7 TB a month')).toBeInTheDocument()

  unmount()
  renderPage()

  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(screen.getByText(`${SAVES} 180 GB of ingest a month`)).toBeInTheDocument()
})

// Flow turned off in step 2 and saved is flow not arriving: the page says what it says before the
// start, and has its cards back when flow is turned on and saved again.
test('the Flow page follows the flow that is saved', () => {
  updateState(() => liveOver())
  renderPage()
  expect(cards()).toHaveLength(37)

  // An edit of step 2 that is not saved changes nothing.
  act(() => updateState((s) => setFlow(s, false)))
  expect(cards()).toHaveLength(37)

  act(() => updateState(applyLiveMonitor))
  expect(screen.getByText(NOT_SET_UP)).toBeInTheDocument()
  expect(screen.queryByRole('group')).not.toBeInTheDocument()

  act(() => updateState((s) => applyLiveMonitor(setFlow(s, true))))
  expect(screen.queryByText(NOT_SET_UP)).not.toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  expect(cards()).toHaveLength(37)
})

// A demo that is live has deployed the agent already, so with flow turned off and saved the way on from
// the empty state is back to the overview, which is its fleet, and not "Deploy the Network Agent".
test('with flow saved off on a live demo, the empty state leads back to the overview', async () => {
  const user = userEvent.setup()
  updateState(() => applyLiveMonitor(setFlow(liveOver(), false)))
  renderPage()

  expect(screen.getByText(NOT_SET_UP)).toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deploy the Network Agent' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Resume setup' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Back to overview' }))

  expect(screen.getByText('The overview')).toBeInTheDocument()
})

// The Lab set up by hand (Add a setup, Fill in, go live): the Lab's fill answers No to flow and syslog on
// purpose, as the small sample (one SNMP machine and the failover machine), so flow never goes live for it,
// as the nav's Flow link, which waits for flow too, says. The page says that flow isn't set up for it and
// how to add it, and not that flow will appear. Production's Flow page, beside it, is the list.
test('the Lab set up by hand has flow off, so its Flow page says flow is not set up and how to add it', () => {
  const lab = { ...initialState(), id: 'setup-2', name: LAB }
  const filled = fillSampleMonitor(connectInRegion(startSetup(lab)))
  expect(filled.monitor.flow).toBe(false)
  const live = settle(startRoles(settle(skipDiscovery(startDiscovery(filled)))))
  expect(live.golive.started).toBe(true)
  updateAccount(() => ({ ...accountOf(liveOver(), live), pickedId: 'setup-2' }))
  renderPage()

  expect(setupList()).toHaveDisplayValue(LAB)
  expect(screen.getByText(NOT_SET_UP)).toBeInTheDocument()
  expect(screen.queryByText(EMPTY_MESSAGE)).not.toBeInTheDocument()
  expect(screen.queryByText(/arrives at/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Back to overview' })).toBeInTheDocument()
})

test('the Notes switch in the title row turns the notes off and on', async () => {
  const user = userEvent.setup()
  updateState(() => liveOver())
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  // The page has no notes of its own: the cards and figures are as they were.
  expect(cards()).toHaveLength(37)
})

// Production live beside the Lab, which is live too: the picker is in the title row of each.
const LAB = 'Acme Retail – Lab'
const setupList = () => screen.getByRole('combobox', { name: 'Setup' })
const titleRow = () => screen.getByRole('heading', { level: 1, name: 'Flow' }).parentElement as HTMLElement

test('with several setups the title row holds the picker, Add a setup and the Notes switch at its far end', () => {
  updateAccount(() => accountOf(liveOver(), labLive()))
  renderPage()

  const row = titleRow()
  const controls = row.lastElementChild as HTMLElement
  expect(row).toHaveStyle({ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between' })
  expect(row.firstElementChild).toBe(screen.getByRole('heading', { level: 1, name: 'Flow' }))
  expect(row.children).toHaveLength(2)
  // The group never wraps inside itself: the row decides where it goes, the picker's name gives way.
  expect(controls).toHaveStyle({ display: 'flex', flexWrap: 'nowrap' })
  expect(controls).toContainElement(setupList())
  expect(controls).toContainElement(screen.getByRole('button', { name: 'Add a setup' }))
  expect(controls).toContainElement(screen.getByRole('button', { name: 'Notes: On' }))
  // The picker comes before the switch, as on the Overview.
  expect(setupList().compareDocumentPosition(screen.getByRole('button', { name: 'Notes: On' })))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING)
})

// The empty state's title row is the heading and, after it, the picker, which the heading's auto margin
// pushes to the far end of the row.
test('the picker is in the title row of the empty state too, after the heading', () => {
  // Production is live and the Lab is picked while it is still in setup, so its Flow page is empty.
  const second = { ...startSetup(initialState()), id: 'setup-2', name: LAB }
  updateAccount(() => ({ ...accountOf(liveOver(), second), pickedId: 'setup-2' }))
  renderPage()

  const row = titleRow()
  expect(screen.getByText(EMPTY_MESSAGE)).toBeInTheDocument()
  expect(row).toContainElement(setupList())
  expect(setupList()).toHaveDisplayValue(LAB)
  expect(row).toHaveStyle({ display: 'flex', flexWrap: 'wrap' })
  expect(row.firstElementChild).toBe(screen.getByRole('heading', { level: 1, name: 'Flow' }))
  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toHaveStyle({ marginRight: 'auto' })
  expect(row.lastElementChild).toContainElement(setupList())
  expect(row.children).toHaveLength(2)
})

test('with one setup the title row has the Notes switch and neither the list nor Add a setup', () => {
  updateState(() => liveOver())
  renderPage()

  expect(titleRow()).toContainElement(screen.getByRole('button', { name: 'Notes: On' }))
  expect(screen.queryByRole('combobox', { name: 'Setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a setup' })).not.toBeInTheDocument()
})

// With one setup there is no picker and so no note, and a notes layout would only reserve an empty rail
// and cut the title row to a column, which stranded the Notes switch in the middle of the page with the
// notes on. The title row is bare then, as before the picker: the heading at the start and the switch
// at the end of a row that has the page's whole width, notes on or off, and the cards in the same box.
test('with one setup the title row is not in a notes layout, with the notes on or off', async () => {
  const user = userEvent.setup()
  updateState(() => liveOver())
  renderPage()

  const row = titleRow()
  const heading = screen.getByRole('heading', { level: 1, name: 'Flow' })
  const switchButton = () => screen.getByRole('button', { name: /^Notes: / })
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(row.parentElement).toContainElement(card(ROUTER))
  expect(row).toHaveStyle({ display: 'flex', justifyContent: 'space-between' })
  expect(row.firstElementChild).toBe(heading)
  expect(row.lastElementChild).toContainElement(switchButton())
  expect(row.children).toHaveLength(2)

  await user.click(switchButton())

  expect(screen.getByRole('button', { name: 'Notes: Off' })).toBeInTheDocument()
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(titleRow().parentElement).toContainElement(card(ROUTER))
  expect(titleRow().lastElementChild).toContainElement(switchButton())
})

// The layout comes with the picker: with a second setup the title row is inside it, and so is the
// switch, which is then in the layout's column beside the rail.
test('with two setups the title row is in a notes layout', () => {
  updateAccount(() => accountOf(liveOver(), labLive()))
  renderPage()

  const column = screen.getByLabelText('Notes').previousElementSibling as HTMLElement
  expect(column).toContainElement(titleRow())
  expect(column).toContainElement(screen.getByRole('button', { name: 'Notes: On' }))
})

// The picker's note is the page's only note. The notes layout holds the title row and not the list: it
// puts the card in a rail beside the title row, and the list keeps the whole width its rows need.
test("the picker's note is Note 1, in a layout that holds the title row and not the list", () => {
  updateAccount(() => accountOf(liveOver(), labLive()))
  renderPage()

  expect(within(titleRow()).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(screen.getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(1)
  expect(screen.getByLabelText('Note 1: Setups')).toBeInTheDocument()
  const column = screen.getByLabelText('Notes').previousElementSibling as HTMLElement
  expect(column).toContainElement(screen.getByRole('heading', { level: 1, name: 'Flow' }))
  expect(column).not.toContainElement(card(ROUTER))
})

// The layout is not where the page ends, so its rail keeps no room for the Demo button under it: the
// list starts right under the title row, with no gap the rail's room would leave.
test("the picker's rail leaves no room under it for the Demo button", () => {
  updateAccount(() => accountOf(liveOver(), labLive()))
  renderPage()

  expect(screen.getByLabelText('Notes')).toHaveStyle({ marginBottom: '0px' })
})

test('with the notes off the picker stays and its note goes', async () => {
  const user = userEvent.setup()
  updateAccount(() => accountOf(liveOver(), labLive()))
  renderPage()

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(screen.queryByRole('img', { name: /^Note \d+$/ })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(titleRow()).toContainElement(setupList())
  expect(cards()).toHaveLength(37)
})

test('the picker changes the setup the page shows', async () => {
  const user = userEvent.setup()
  updateAccount(() => accountOf(liveOver(), labLive()))
  renderPage()
  expect(screen.getByText('Flow from 37 devices')).toBeInTheDocument()

  await user.selectOptions(setupList(), LAB)

  // The Lab sends no flow, and its page says so: the line that only its page shows. A page left blank
  // would also lack the Production's line.
  expect(setupList()).toHaveDisplayValue(LAB)
  expect(screen.getByText('No flow senders found.')).toBeInTheDocument()
  expect(screen.queryByText('Flow from 37 devices')).not.toBeInTheDocument()
  expect(cards()).toHaveLength(0)
  expect(screen.getByRole('heading', { level: 1, name: 'Flow' })).toBeInTheDocument()
})
