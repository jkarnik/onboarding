import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setNotesOn } from '../../../components/notes/notesStore'
import {
  getAccount, getState, updateAccount, updateSetup, updateState,
} from '../data/networkAgentStore'
import { devicesInRange } from '../logic/devices'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { excludeRows } from '../logic/excludeRows'
import {
  addExclusionRule, excludeDevices, moveToPingOnly, previewNewRule, removeExclusionRule,
  rulePreviews,
} from '../logic/exclusions'
import { startSetup } from '../logic/setup'
import { pickSetup } from '../logic/setups'
import type { AlsoBy } from '../logic/sharedDevices'
import {
  connectInRegion, filledSample, labLive, testCluster, withCluster,
} from '../logic/testStates'
import { useAlsoMonitoredBy } from '../useAlsoMonitoredBy'
import {
  ExcludeTable, RANGE_BASIS, SEARCH_BASIS, SHOW_BASIS, SHOW_PX_PER_CHAR, TOOLBAR_GAP, showOptions,
} from './ExcludeTable'

// Notes are on until someone turns them off, and the table's notes are on its Show and its Ping only button
// (and the step's on the heading over it), so the tests that look for the table's own words and buttons start
// with them off. The notes' own tests are in StepExclude.test.tsx.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const RANGE = '10.64.60.0/24'
const ROUTER_1 = 'NY-NYC-HQ01-RTR1'
const ROUTER_2 = 'NY-NYC-HQ01-RTR2'
// The first of the 38 devices that the sample's rule "hostname contains printer" excludes.
const PRINTER = 'printer-hq-01'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,156 devices
// are found (the lab's 64, on the Never scan list, are not), 280 of them excluded by the sample's two
// rules.
function discovered() {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// The step names the table by the heading over it, so the table is rendered under a heading here
// too, and found by that name.
const HEADING_ID = 'devices-found'
function Found() {
  return (
    <>
      <h3 id={HEADING_ID}>Devices found</h3>
      <ExcludeTable labelledBy={HEADING_ID} />
    </>
  )
}

type User = ReturnType<typeof userEvent.setup>

// Text goes in by pasting, so a longer value lands in the field in one go. What was in the field
// goes first, and an empty text leaves the field empty.
async function enter(user: User, field: HTMLElement, text: string) {
  await user.clear(field)
  if (text === '') return
  await user.click(field)
  await user.paste(text)
}

const search = () => screen.getByLabelText('Search devices')
const showPicker = () => screen.getByLabelText('Show')
const rangeBox = () => screen.getByLabelText('Select by range')
const selectButton = () => screen.getByRole('button', { name: 'Select' })
// "Exclude selected" with nothing selected, and "Exclude N selected" with a count of the selection.
const excludeButton = () => screen.getByRole('button', { name: /^Exclude( .+)? selected$/ })
const previousButton = () => screen.getByRole('button', { name: 'Previous' })
const nextButton = () => screen.getByRole('button', { name: 'Next' })
const box = (hostname: string) => screen.getByRole('checkbox', { name: `Select ${hostname}` })
const includeButton = (hostname: string) =>
  screen.getByRole('button', { name: `Include ${hostname}` })

const table = () => screen.getByRole('table', { name: 'Devices found' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(table()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

// The cell of a row that is `back` from the end: the last is Status, and the one before it is Cluster
// when the table has that column.
const cellFromEnd = (row: HTMLElement, back = 1) => {
  const cells = cellsOf(row)
  return cells[cells.length - back]
}

// The row of a device, found by its hostname.
const rowOf = (hostname: string) => within(table()).getByText(hostname).closest('tr') as HTMLElement

// What the Status column says of a device, without the Include beside it: Monitored or Excluded.
const statusOf = (hostname: string) =>
  cellFromEnd(rowOf(hostname)).querySelector('span')?.textContent

// The reason behind the word, which is the Status cell's tooltip.
const reasonOf = (hostname: string) => cellFromEnd(rowOf(hostname)).getAttribute('title')

// A device's status: its word, and the reason in the tooltip.
function expectStatus(hostname: string, word: string, reason: string) {
  expect([statusOf(hostname), reasonOf(hostname)]).toEqual([word, reason])
}

// The words on the options of a picker, top to bottom.
const optionsOf = (picker: HTMLElement) =>
  within(picker).getAllByRole('option').map((option) => option.textContent)

test('lists the devices with search and Show', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // The columns are the spec's five (the vendor and the model each have one) and the credential a device
  // answered to, after the column of boxes, which is named "Select" in words that are not shown, 50 rows to a page, in the order
  // discovery found the devices. The sample has no cluster, so there is no column for one.
  const headers = within(table()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Select', 'Hostname', 'IP', 'Vendor', 'Model', 'Answered to', 'Status',
  ])
  expect(bodyRows()).toHaveLength(50)
  expect(cellsOf(bodyRows()[0]).map((cell) => cell.textContent)).toEqual([
    '', ROUTER_1, '10.10.24.1', 'Cisco', 'ISR4451-X', 'SNMPv3 user nr-poller', 'Monitored',
  ])
  expect(screen.getByText('Showing 1–50 of 10,698')).toBeInTheDocument()

  // Show has the counts of the devices to monitor and of the devices excluded beside its choices.
  expect(search()).toHaveAttribute('placeholder', 'Hostname, IP, vendor or model')
  // Production monitors 2 routers that an agent outside its setups polls too, which are among the
  // monitored and have a choice of their own.
  expect(optionsOf(showPicker())).toEqual([
    'All (10,698)', 'Monitored (9,870)', 'Excluded (828)', 'Monitored by more than one agent (2)',
    'Answer only ping (542)',
  ])

  // A search looks in the hostname, the IP address and the vendor and model, in any case, and the
  // counts of Show don't follow it.
  await enter(user, search(), 'KIOSK')
  expect(screen.getByText('Showing 1–50 of 60')).toBeInTheDocument()
  expect(optionsOf(showPicker())[0]).toBe('All (10,698)')
  // 476 devices that answer SNMP and 20 that answer only ping.
  await enter(user, search(), '10.64.6')
  expect(screen.getByText('Showing 1–50 of 496')).toBeInTheDocument()
  await enter(user, search(), 'cisco')
  expect(screen.getByText('Showing 1–50 of 670')).toBeInTheDocument()

  // Show keeps the excluded devices, each saying who excludes it, or the monitored ones.
  await enter(user, search(), '')
  await user.selectOptions(showPicker(), 'Excluded (828)')
  expect(screen.getByText('Showing 1–50 of 828')).toBeInTheDocument()
  expect(cellsOf(bodyRows()[0]).slice(0, 5).map((cell) => cell.textContent)).toEqual([
    '', PRINTER, '10.10.27.1', 'HP', 'LaserJet Enterprise M507',
  ])
  expectStatus(PRINTER, 'Excluded', 'Excluded by rule: hostname contains printer')
  await user.selectOptions(showPicker(), 'Monitored (9,870)')
  expect(screen.getByText('Showing 1–50 of 9,870')).toBeInTheDocument()

  // Show and a search keep the devices that both keep: 58 of the 60 kiosks are monitored.
  await enter(user, search(), 'kiosk')
  expect(screen.getByText('Showing 1–50 of 58')).toBeInTheDocument()
})

test('the head of the column of boxes is read out and not shown', () => {
  discovered()
  render(<Found />)

  // An empty head would leave a screen reader with a column of boxes it can't name. The words are
  // placed absolutely, so the head that holds them is positioned, as the label of a hidden list is.
  const [boxes] = within(table()).getAllByRole('columnheader')
  expect(boxes).toHaveAccessibleName('Select')
  expect(within(boxes).getByText('Select')).toHaveStyle({
    position: 'absolute', width: '1px', height: '1px', overflow: 'hidden',
    clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap',
  })
  expect(boxes).toHaveStyle({ position: 'relative' })
})

test('is named by the heading over it, and has no label of its own', () => {
  discovered()
  render(<Found />)

  // The step has a heading of that name already, so a label of the table's own would give a screen
  // reader two landmarks alike. The table takes its name from the heading instead.
  const heading = screen.getByRole('heading', { name: 'Devices found' })
  expect(table()).toHaveAttribute('aria-labelledby', heading.id)
  expect(table()).not.toHaveAttribute('aria-label')
})

test('pages 50 at a time, and a new search or Show starts again at page 1', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // The first page has nothing before it. Next opens the second, with Previous to go back.
  expect(previousButton()).toBeDisabled()
  await user.click(nextButton())
  expect(screen.getByText('Showing 51–100 of 10,698')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(50)
  expect(previousButton()).toBeEnabled()

  // A new search or Show begins at page 1 of what it keeps.
  await enter(user, search(), 'cisco')
  expect(screen.getByText('Showing 1–50 of 670')).toBeInTheDocument()
  await user.click(nextButton())
  await enter(user, search(), '')
  await user.click(nextButton())
  await user.selectOptions(showPicker(), 'Excluded (828)')
  expect(screen.getByText('Showing 1–50 of 828')).toBeInTheDocument()

  // The last page holds what is left of the 828, 28 rows, with no way on.
  for (let page = 2; page <= 17; page++) await user.click(nextButton())
  expect(screen.getByText('Showing 801–828 of 828')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(28)
  expect(nextButton()).toBeDisabled()

  // The line is a live region read whole, so a page turn is announced with its new range.
  const showing = screen.getByText('Showing 801–828 of 828')
  expect(showing).toHaveAttribute('aria-live', 'polite')
  expect(showing).toHaveAttribute('aria-atomic', 'true')
})

test('hands the focus to Previous when Next reaches the last page', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.selectOptions(showPicker(), 'Excluded (828)')
  for (let page = 2; page <= 16; page++) await user.click(nextButton())

  // Next has nowhere to go from the last page, and a button that is off can't keep the focus.
  await user.click(nextButton())
  expect(nextButton()).toBeDisabled()
  expect(previousButton()).toHaveFocus()
})

test('says so when nothing matches, with no table and no pager', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await enter(user, search(), 'no such device')

  expect(screen.getByText('No devices match.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
})

test('select one by one, then exclude', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // Two boxes ticked, and the button says how many it will take. Unticking one takes it out.
  await user.click(box(ROUTER_1))
  await user.click(box(ROUTER_2))
  expect(box(ROUTER_1)).toBeChecked()
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')
  await user.click(box(ROUTER_2))
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')
  await user.click(box(ROUTER_2))

  // Both are excluded by the customer and saved by their ids, and the selection is gone.
  await user.click(excludeButton())
  expectStatus(ROUTER_1, 'Excluded', 'Excluded by you')
  expectStatus(ROUTER_2, 'Excluded', 'Excluded by you')
  expect(getState().review.excluded).toEqual(['dev-1', 'dev-2'])
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  expect(excludeButton()).toBeDisabled()

  // An excluded row can't be selected: it has no box, and an Include in its place.
  expect(screen.queryByRole('checkbox', { name: `Select ${ROUTER_1}` })).not.toBeInTheDocument()
  expect(includeButton(ROUTER_1)).toBeInTheDocument()
  expect(box('NY-NYC-HQ01-RTR3')).not.toBeChecked()
  expect(optionsOf(showPicker())).toEqual([
    'All (10,698)', 'Monitored (9,868)', 'Excluded (830)', 'Monitored by more than one agent (2)',
    'Answer only ping (542)',
  ])
})

test('Exclude is off with nothing selected', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // With nothing selected it names no number: "Exclude selected", not "Exclude 0 selected".
  expect(excludeButton()).toHaveTextContent(/^Exclude selected$/)
  expect(excludeButton()).toBeDisabled()
  await user.click(excludeButton())
  expect(getState().review.excluded).toEqual([])

  // It is on and counts while a device is selected, and off again once the box is cleared.
  await user.click(box(ROUTER_1))
  expect(excludeButton()).toBeEnabled()
  expect(excludeButton()).toHaveTextContent(/^Exclude 1 selected$/)
  await user.click(box(ROUTER_1))
  expect(excludeButton()).toBeDisabled()
  expect(excludeButton()).toHaveTextContent(/^Exclude selected$/)
})

test('select by range selects the monitored devices in it', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // Nothing is typed: nothing to select. The range holds 240 devices and 8 of them, the Axis
  // cameras, are excluded already, so 232 are left to select.
  expect(rangeBox()).toHaveAttribute('placeholder', `e.g. ${RANGE}`)
  expect(selectButton()).toBeDisabled()
  const inRange = devicesInRange(getState(), RANGE) ?? []
  const monitored = new Set(excludeRows(getState(), '', 'monitored').map((row) => row.id))
  const left = inRange.filter((id) => monitored.has(id))
  expect([inRange.length, left.length]).toEqual([240, 232])

  // The line under the box says how many it would select, and nothing is selected yet.
  await enter(user, rangeBox(), RANGE)
  expect(screen.getByText('232 monitored devices in 10.64.60.0/24')).toHaveAttribute(
    'aria-live', 'polite',
  )
  expect(excludeButton()).toHaveTextContent('Exclude selected')

  // Select takes the 232, and the button counts them.
  await user.click(selectButton())
  expect(screen.getByText('Selected 232 monitored devices in 10.64.60.0/24')).toBeInTheDocument()
  expect(excludeButton()).toHaveTextContent('Exclude 232 selected')

  // Exclude takes exactly those: the 8 cameras are out by their rule and not by the customer.
  await user.click(excludeButton())
  expect(getState().review.excluded).toEqual([...left].sort())
  expect(screen.getByText('No monitored devices in 10.64.60.0/24')).toBeInTheDocument()
  expect(excludeButton()).toBeDisabled()
})

// The line under the range box follows the devices' status now. Moving the range's devices to ping only leaves
// them monitored, and so they are still counted; a device a rule or the customer excludes after the range was
// typed is no longer counted, and when none is left the line says so.
test('the line under the range box follows the status of the range now', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  const RANGE_20 = '10.10.24.141-10.10.24.160'
  const ids = devicesInRange(getState(), RANGE_20) ?? []
  expect(ids).toHaveLength(20)

  await enter(user, rangeBox(), RANGE_20)
  await user.click(selectButton())
  expect(screen.getByText(`Selected 20 monitored devices in ${RANGE_20}`)).toBeInTheDocument()
  await user.click(pingOnlyButton('Ping only 20 selected'))

  // Ping only is monitored: the 20 read Monitored, so the line still counts them, no longer selected.
  const statuses = (): string[] => [...new Set(
    excludeRows(getState(), '', 'all').filter(({ id }) => ids.includes(id)).map(({ statusWord }) => statusWord),
  )]
  expect(statuses()).toEqual(['Monitored'])
  expect(screen.getByText(`20 monitored devices in ${RANGE_20}`)).toBeInTheDocument()

  // A rule that takes them out later: they read Excluded, and the line counts none.
  act(() => updateState((s) => addExclusionRule(s, 'hostname', 'PDU')))
  const rows = excludeRows(getState(), '', 'all').filter(({ id }) => ids.includes(id))
  expect(rows.every(({ statusWord }) => statusWord === 'Excluded')).toBe(true)
  expect(screen.getByText(`No monitored devices in ${RANGE_20}`)).toBeInTheDocument()
})

test('a wide range counts in thousands, and picks add up', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // The stores' 7,190 devices, 6,950 of them monitored.
  await enter(user, rangeBox(), '10.64.0.0/16')
  await user.click(selectButton())
  expect(screen.getByText('Selected 6,950 monitored devices in 10.64.0.0/16')).toBeInTheDocument()
  expect(excludeButton()).toHaveTextContent('Exclude 6,950 selected')

  // A second pick adds to the first, and the devices already selected are not counted twice.
  await enter(user, rangeBox(), '10.10.24.0/24')
  await user.click(selectButton())
  expect(excludeButton()).toHaveTextContent('Exclude 7,205 selected')
  await enter(user, rangeBox(), '10.64.60.10-10.64.60.20')
  await user.click(selectButton())
  expect(
    screen.getByText('Selected 11 monitored devices in 10.64.60.10-10.64.60.20'),
  ).toBeInTheDocument()
  expect(excludeButton()).toHaveTextContent('Exclude 7,205 selected')
})

test('points out a range that is no good, and one with nothing to select', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // Text that is no range gets the problem under the box as it is typed, and can't be selected.
  const problem = 'Enter one range like 10.64.60.0/24 or one IP'
  await enter(user, rangeBox(), 'banana')
  expect(screen.getByText(problem)).toHaveAttribute('aria-live', 'polite')
  expect(selectButton()).toBeDisabled()

  // The box takes one range, so a list of two is no good either. An empty box is not a problem.
  await enter(user, rangeBox(), '10.64.60.0/24, 10.64.61.0/24')
  expect(screen.getByText(problem)).toBeInTheDocument()
  await enter(user, rangeBox(), '')
  expect(screen.queryByText(problem)).not.toBeInTheDocument()

  // A range with no device found in it says so, and so does one whose devices are all excluded
  // already: the 38 printers of the HQ are out by the sample's rule for their hostname. The lab's
  // 10.10.30.0/24 is on the Never scan list, so no device is found in it.
  await enter(user, rangeBox(), '192.168.1.0/24')
  expect(screen.getByText('No devices found in 192.168.1.0/24')).toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  await enter(user, rangeBox(), '10.10.30.0/24')
  expect(screen.getByText('No devices found in 10.10.30.0/24')).toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  await enter(user, rangeBox(), '10.10.27.1-10.10.27.38')
  expect(screen.getByText('No monitored devices in 10.10.27.1-10.10.27.38')).toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  expect(excludeButton()).toHaveTextContent('Exclude selected')
})

test('selects one address, and a range on Enter in the box', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // One address is a range of one device, and the spaces around it don't count.
  await enter(user, rangeBox(), ' 10.64.60.5 ')
  expect(screen.getByText('1 monitored device in 10.64.60.5')).toBeInTheDocument()
  await user.click(selectButton())
  expect(screen.getByText('Selected 1 monitored device in 10.64.60.5')).toBeInTheDocument()
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')

  // Enter does what Select does, and waits for the same: a range with something to select.
  await enter(user, rangeBox(), '10.10.27.1-10.10.27.38')
  await user.type(rangeBox(), '{Enter}')
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')
  await enter(user, rangeBox(), '10.64.60.10-10.64.60.20')
  await user.type(rangeBox(), '{Enter}')
  expect(excludeButton()).toHaveTextContent('Exclude 12 selected')
})

test('Include brings a device back', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // The 38 devices the rule for printers excludes each have an Include, and no box.
  await enter(user, search(), 'printer')
  expect(screen.getByText('Showing 1–38 of 38')).toBeInTheDocument()
  expectStatus(PRINTER, 'Excluded', 'Excluded by rule: hostname contains printer')
  expect(screen.queryByRole('checkbox', { name: `Select ${PRINTER}` })).not.toBeInTheDocument()

  // Include makes the device monitored. It is kept as an exception to the rule, by its id, and has
  // a box now. The other 37 are still out.
  await user.click(includeButton(PRINTER))
  expectStatus(PRINTER, 'Monitored', 'SNMP and ping')
  expect(screen.queryByRole('button', { name: `Include ${PRINTER}` })).not.toBeInTheDocument()
  expect(box(PRINTER)).not.toBeChecked()
  expect(getState().review.included).toEqual(['dev-9885'])
  expect(optionsOf(showPicker())).toEqual([
    'All (10,698)', 'Monitored (9,871)', 'Excluded (827)', 'Monitored by more than one agent (2)',
    'Answer only ping (542)',
  ])
  expectStatus('printer-hq-02', 'Excluded', 'Excluded by rule: hostname contains printer')
})

test('a device excluded by the customer is included without an exception', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.click(box(ROUTER_1))
  await user.click(excludeButton())
  expectStatus(ROUTER_1, 'Excluded', 'Excluded by you')

  await user.click(includeButton(ROUTER_1))

  expectStatus(ROUTER_1, 'Monitored', 'SNMP and ping')
  expect(getState().review.excluded).toEqual([])
  expect(getState().review.included).toEqual([])
})

test('an included device leaves the Excluded list, and the page follows the rows', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await user.selectOptions(showPicker(), 'Excluded (828)')
  await user.click(includeButton(PRINTER))
  expect(screen.getByText('Showing 1–50 of 827')).toBeInTheDocument()
  expect(screen.queryByText(PRINTER)).not.toBeInTheDocument()

  // A search for "la" keeps the 37 printers left (LaserJet) and the 20 cameras of the Los Angeles stores:
  // 57 devices, 2 pages. Including the 7 of the second leaves one page of 50, and the table shows that
  // one and not an empty page 2.
  await enter(user, search(), 'la')
  expect(screen.getByText('Showing 1–50 of 57')).toBeInTheDocument()
  const second = excludeRows(getState(), 'la', 'excluded').slice(50).map((row) => row.id)
  await user.click(nextButton())
  expect(screen.getByText('Showing 51–57 of 57')).toBeInTheDocument()
  for (let left = 7; left > 0; left--) {
    await user.click(within(table()).getAllByText('Include')[0])
  }
  expect(screen.getByText('Showing 1–50 of 50')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(50)

  // When the 7 are excluded again the table stays on page 1, and does not go back to page 2 by
  // itself.
  act(() => updateState((s) => excludeDevices(s, second)))
  expect(screen.getByText('Showing 1–50 of 57')).toBeInTheDocument()
})

test('changing the search or Show clears the selection', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // A new search clears it: the devices selected may be hidden by it, and would be excluded by
  // surprise. They are not selected when the search goes either.
  await user.click(box(ROUTER_1))
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')
  await enter(user, search(), 'RTR')
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  await enter(user, search(), '')
  expect(box(ROUTER_1)).not.toBeChecked()

  // So does a new choice of Show.
  await user.click(box(ROUTER_1))
  await user.selectOptions(showPicker(), 'Monitored (9,870)')
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  await user.selectOptions(showPicker(), 'All (10,698)')
  expect(box(ROUTER_1)).not.toBeChecked()

  // A selection made by range goes with them. The box keeps what was typed, and its line no longer
  // says the devices are selected.
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  expect(excludeButton()).toHaveTextContent('Exclude 232 selected')
  await enter(user, search(), 'kiosk')
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  expect(rangeBox()).toHaveValue(RANGE)
  expect(screen.getByText('232 monitored devices in 10.64.60.0/24')).toBeInTheDocument()
  expect(getState().review.excluded).toEqual([])
})

test('a device that a rule added since excludes is dropped from the selection', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.click(box(ROUTER_1))
  await user.click(box(ROUTER_2))
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')

  // A rule for "RTR1" takes the first of the two and 140 others: it will remove 141 devices.
  const removes = previewNewRule(getState(), 'hostname', 'RTR1')
  expect(removes).toBe(141)
  act(() => updateState((s) => addExclusionRule(s, 'hostname', 'RTR1')))

  // The button counts the one left. Only that one is excluded by the customer, and the rule still
  // removes all the devices it said it would.
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')
  await user.click(excludeButton())
  expect(getState().review.excluded).toEqual(['dev-2'])
  expectStatus(ROUTER_1, 'Excluded', 'Excluded by rule: hostname contains RTR1')
  expectStatus(ROUTER_2, 'Excluded', 'Excluded by you')
  const previews = rulePreviews(getState())
  expect(previews[previews.length - 1].removes).toBe(removes)
})

test('a device a rule took from the selection is not selected again if the rule goes', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.click(box(ROUTER_1))

  act(() => updateState((s) => addExclusionRule(s, 'hostname', 'RTR1')))
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  // The rule that goes is the one just added, the last of the list, found by the id it was given.
  const { rules } = getState().review
  const added = rules[rules.length - 1]
  act(() => updateState((s) => removeExclusionRule(s, added.id)))

  expect(box(ROUTER_1)).not.toBeChecked()
  expect(excludeButton()).toHaveTextContent('Exclude selected')
})

test('moves the focus to the range box when Exclude turns itself off', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.click(box(ROUTER_1))

  await user.click(excludeButton())

  // The selection is empty and the button is off, and a button that is off can't keep the focus.
  expect(excludeButton()).toBeDisabled()
  expect(rangeBox()).toHaveFocus()
})

// The Include that is pressed is gone from its row. With Show = All the row stays and has a box
// now, which is where the focus goes. With Show = Excluded the row leaves, and the focus goes on
// to another Include.
test('with Show = All the focus goes to the box of the row that was included', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await enter(user, search(), 'printer')

  // The row is still in the list, and its box has the focus, not the next Include.
  await user.click(includeButton(PRINTER))
  expect(screen.queryByRole('button', { name: `Include ${PRINTER}` })).not.toBeInTheDocument()
  expect(box(PRINTER)).toHaveFocus()

  // The same from the keyboard alone, on a row of the list that is not the first.
  includeButton('printer-hq-02').focus()
  await user.keyboard('{Enter}')
  expect(box('printer-hq-02')).toHaveFocus()
})

test('with Show = Excluded the focus goes to another Include, or else to the search', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  const includes = () => within(table()).getAllByText('Include')
  await user.selectOptions(showPicker(), 'Excluded (828)')
  await enter(user, search(), 'printer')

  // The Include that is pressed leaves the row, and the row leaves the list, so the focus goes to
  // the next Include in the table.
  await user.click(includeButton(PRINTER))
  expect(includeButton('printer-hq-02')).toHaveFocus()

  // The last has none after it, and the focus goes to the one before.
  const before = includes()[includes().length - 2]
  await user.click(includes()[includes().length - 1])
  expect(before).toHaveFocus()

  // With no Include left in the table, the focus goes to the search, which is always there.
  await enter(user, search(), 'printer-hq-02')
  expect(includes()).toHaveLength(1)
  await user.click(includes()[0])
  expect(search()).toHaveFocus()
})

// The step's column is 583px wide at a 1280px window with the notes on (635px at 1366px). A table
// wider than the column scrolls sideways and leaves Status, with its Include, off the screen.
const NARROWEST_COLUMN = 583

test("fits the step's column with the notes on", () => {
  discovered()
  render(<Found />)
  act(() => setNotesOn(true))

  // Fixed columns that add up to 100%, so a long cell moves no other column, in a table that asks
  // for no more room than the column has.
  expect(table().style.tableLayout).toBe('fixed')
  const widths = within(table()).getAllByRole('columnheader').map((h) => parseFloat(h.style.width))
  expect(widths).toHaveLength(7)
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100)
  expect(parseFloat(table().style.minWidth)).toBeLessThanOrEqual(NARROWEST_COLUMN)
})

test('wraps what is long in a cell instead of ending it in dots, and mutes excluded rows', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  expect(rowOf(ROUTER_1)).not.toHaveStyle({ color: 'var(--muted)' })

  // A hostname, model or status that does not fit its column goes on to another line, and a word
  // is broken only if it is too long for a line on its own, so every value can be read whole.
  // An excluded row goes quiet.
  await user.selectOptions(showPicker(), 'Excluded (828)')
  expect(rowOf(PRINTER)).toHaveStyle({ color: 'var(--muted)' })
  const [, hostname, ip, vendor, model, answeredTo, status] = cellsOf(rowOf(PRINTER))
  for (const cell of [hostname, vendor, model, answeredTo, status]) {
    expect(cell).toHaveStyle({ overflowWrap: 'anywhere' })
    expect(cell).not.toHaveStyle({ whiteSpace: 'nowrap' })
  }
  expect(status.querySelector('span')).not.toHaveStyle({ whiteSpace: 'nowrap' })

  // An address has no place to break, so it keeps to one line. No cell is clipped, so that an
  // address a hair wider than its column runs into the padding of the cell beside it, not out of sight.
  expect(ip).toHaveStyle({ whiteSpace: 'nowrap' })
  for (const cell of [hostname, ip, vendor, model, answeredTo, status]) {
    expect(cell).not.toHaveStyle({ textOverflow: 'ellipsis' })
    expect(cell).not.toHaveStyle({ overflow: 'hidden' })
  }
})

test('Include stands in a slot as tall as a box, so excluded rows are no taller than monitored ones', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // The usual button pads 8px above and below its words, which would make the row of an excluded
  // device taller than the rows that have a box in place of it. The small one is still a little
  // taller than the box (21px against 19px), so it stands in a slot as tall as the box and runs
  // over into the cell's padding.
  await user.selectOptions(showPicker(), 'Excluded (828)')
  expect(includeButton(PRINTER)).toHaveStyle({ padding: '2px 8px', fontSize: '12px' })
  expect(includeButton(PRINTER).parentElement).toHaveStyle({ height: '19px' })
})

test('keeps the selection through the pages', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // A device on page 1 and one on page 2 are both selected, and each is still ticked when its page
  // comes back.
  await user.click(box(ROUTER_1))
  await user.click(nextButton())
  const [, hostname] = cellsOf(bodyRows()[0])
  await user.click(box(hostname.textContent ?? ''))
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')
  await user.click(previousButton())
  expect(box(ROUTER_1)).toBeChecked()
  await user.click(nextButton())
  expect(box(hostname.textContent ?? '')).toBeChecked()
})

test('a range selects the monitored devices that the search hides too', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // Only the 58 monitored kiosks are listed. The range says which devices are meant, so all 232 of
  // its monitored devices are selected, the same number that the line under the box gave.
  await enter(user, search(), 'kiosk')
  await user.selectOptions(showPicker(), 'Monitored (9,870)')
  expect(screen.getByText('Showing 1–50 of 58')).toBeInTheDocument()
  await enter(user, rangeBox(), RANGE)
  expect(screen.getByText('232 monitored devices in 10.64.60.0/24')).toBeInTheDocument()
  await user.click(selectButton())

  expect(excludeButton()).toHaveTextContent('Exclude 232 selected')
})

// Several setups. Production is the first setup, picked and discovered as above. It monitors the 2
// routers that an agent outside the setups polls too. The Lab is the second, live over its two
// ranges with no rule: it monitors the 64 lab devices that Production never scans and HQ01's 4
// core switches, which Production monitors as well.
const LAB_SETUP = 'Acme Retail – Lab'
const PRODUCTION_SETUP = 'Acme Retail – Production'
const OUTSIDE = 'an agent outside your setups'
const SWITCHES = ['SW1', 'SW2', 'SW3', 'SW4'].map((name) => `NY-NYC-HQ01-${name}`)
const [SW1, SW2] = SWITCHES
const OUTSIDE_ROUTERS = ['NJ-SEC-DC02-RTR1', 'NJ-SEC-DC02-RTR2']
const LAB_1 = 'NY-NYC-LAB-SW1'

function addLab() {
  updateAccount((a) => ({ ...a, setups: [...a.setups, labLive()], nextSetupSeq: 3 }))
}

// The words of a row's Status, which is the element that is amber when the device is shared.
const statusWords = (hostname: string) =>
  cellFromEnd(rowOf(hostname)).querySelector('span') as HTMLElement

test("Production's step 4 shows the core switches as Also monitored by Acme Retail – Lab", async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  render(<Found />)

  // The 4 switches are monitored here and by the Lab, so they say so in amber, with their box, and
  // the row is not muted. Show has a choice for them, and the 2 routers an agent outside polls.
  expectStatus(SW1, 'Monitored', `Also monitored by ${LAB_SETUP}`)
  expect(statusWords(SW1)).toHaveStyle({ color: 'var(--amber)' })
  expect(rowOf(SW1)).not.toHaveStyle({ color: 'var(--muted)' })
  expect(statusWords(ROUTER_1)).not.toHaveStyle({ color: 'var(--amber)' })
  expect(optionsOf(showPicker())).toEqual([
    'All (10,698)', 'Monitored (9,870)', 'Excluded (828)', 'Monitored by more than one agent (6)',
    'Answer only ping (542)',
  ])

  // The lab's own devices are on Production's Never scan list, so Production does not find them: it has
  // no row for one, and only the Lab monitors them.
  await enter(user, search(), 'NY-NYC-LAB')
  expect(screen.getByText('No devices match.')).toBeInTheDocument()
})

test('a shared device has its box and no Include, and excluding it here leaves the other setup alone', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  const production = getAccount().setups[0]
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)

  expectStatus(SW1, 'Monitored', `Also monitored by ${PRODUCTION_SETUP}`)
  expect(box(SW1)).not.toBeChecked()
  expect(within(rowOf(SW1)).queryByRole('button', { name: /^Include / })).not.toBeInTheDocument()

  // Exclude it here: it is the Lab's to exclude, and Production's row and review are as they were.
  await user.click(box(SW1))
  await user.click(excludeButton())
  expectStatus(SW1, 'Excluded', 'Excluded by you')
  expect(statusWords(SW1)).not.toHaveStyle({ color: 'var(--amber)' })
  expect(getState().review.excluded).toEqual(['dev-9'])
  expect(getAccount().setups[0]).toBe(production)
  expect(getAccount().setups[0].review.excluded).toEqual([])

  // Include brings it back, and both setups warn again.
  await user.click(includeButton(SW1))
  expectStatus(SW1, 'Monitored', `Also monitored by ${PRODUCTION_SETUP}`)
  expect(box(SW1)).toBeInTheDocument()
})

test("the Lab's step 4 shows its 68 devices as monitored, the 4 switches first", () => {
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)

  // Production never scans the lab's 64 devices and monitors the 4 switches too, so the Lab has all
  // 68 to monitor and warns for the 4, which come first in the order found.
  expect(optionsOf(showPicker())).toEqual([
    'All (68)', 'Monitored (68)', 'Excluded (0)', 'Monitored by more than one agent (4)',
    'Answer only ping (0)',
  ])
  expect(screen.getByText('Showing 1–50 of 68')).toBeInTheDocument()
  const rows = bodyRows()
  expect(rows.slice(0, 4).map((row) => cellsOf(row)[1].textContent)).toEqual(SWITCHES)
  expect(rows.slice(0, 4).map((row) => cellFromEnd(row).textContent)).toEqual(Array(4).fill('Monitored'))
  expect(rows.slice(0, 4).map((row) => cellFromEnd(row).getAttribute('title'))).toEqual(
    Array(4).fill(`Also monitored by ${PRODUCTION_SETUP}`),
  )
  expect(cellsOf(rows[4]).slice(1).map((cell) => cell.textContent)).toEqual([
    LAB_1, '10.10.30.1', 'Cisco', 'Catalyst 9300-48P', 'SNMPv2c community 1', 'Monitored',
  ])
  expect(box(LAB_1)).not.toBeChecked()
})

test("Show's Monitored by more than one agent lists them", async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  render(<Found />)

  // The 4 switches the Lab monitors too, then the 2 routers that an agent outside polls. Each is
  // monitored here, with its box.
  await user.selectOptions(showPicker(), 'Monitored by more than one agent (6)')
  expect(screen.getByText('Showing 1–6 of 6')).toBeInTheDocument()
  expect(bodyRows().map((row) => cellsOf(row)[1].textContent)).toEqual([
    ...SWITCHES, ...OUTSIDE_ROUTERS,
  ])
  expect(bodyRows().map((row) => cellFromEnd(row).textContent)).toEqual(Array(6).fill('Monitored'))
  expect(bodyRows().map((row) => cellFromEnd(row).getAttribute('title'))).toEqual([
    ...Array(4).fill(`Also monitored by ${LAB_SETUP}`), ...Array(2).fill(`Also monitored by ${OUTSIDE}`),
  ])
  expect(within(table()).getAllByRole('checkbox')).toHaveLength(6)
  expect(within(table()).queryAllByRole('button', { name: /^Include / })).toHaveLength(0)

  // A search narrows the choice like any other.
  await enter(user, search(), 'DC02')
  expect(bodyRows().map((row) => cellsOf(row)[1].textContent)).toEqual(OUTSIDE_ROUTERS)
})

// Show's field is a flex item whose basis is its width where the toolbar has room, and a list that is
// narrower than its longest choice cuts the choice once it is chosen ("Monitored by more than c"). The
// basis holds the longest choice whole with the largest count a list can show; the browser has it at
// 351px for the 41 letters of "Monitored by more than one agent (10,214)".
test("Show's field has room for its longest choice with the largest count", () => {
  discovered()
  render(<Found />)

  const biggest = 10214
  const longest = showOptions({
    all: biggest, monitored: biggest, excluded: biggest, shared: biggest, 'ping-only': biggest,
  })
    .map((option) => option.label)
    .reduce((a, b) => (b.length > a.length ? b : a))
  expect(longest).toBe('Monitored by more than one agent (10,214)')
  // The list's label stands in the box its note makes, which takes no room, and that in the field.
  const field = showPicker().closest('label')?.parentElement?.parentElement as HTMLElement
  expect(field).toHaveStyle({ flexGrow: '0', flexShrink: '1' })
  expect(parseFloat(field.style.flexBasis)).toBe(SHOW_BASIS)
  expect(SHOW_BASIS).toBeGreaterThanOrEqual(Math.ceil(longest.length * SHOW_PX_PER_CHAR))
})

// The toolbar's three fields start from their bases, and a line holds them while the bases and the gaps
// add up to its width. The step has 992px at a 1280px window with the notes off, and the toolbar is one
// line there: Show's wider basis (360px) took the search's from 280px to 260px to keep it so.
const STEP_WIDTH_1280_NOTES_OFF = 992

test('the toolbar fits on one line at 1280px with the notes off', () => {
  discovered()
  render(<Found />)

  const searchField = search().closest('label')?.parentElement as HTMLElement
  expect(searchField).toHaveStyle({ flexGrow: '1', flexShrink: '1' })
  expect(parseFloat(searchField.style.flexBasis)).toBe(SEARCH_BASIS)
  expect(SEARCH_BASIS + SHOW_BASIS + RANGE_BASIS + 2 * TOOLBAR_GAP)
    .toBeLessThanOrEqual(STEP_WIDTH_1280_NOTES_OFF)
  expect(searchField.parentElement).toHaveStyle({ display: 'flex', flexWrap: 'wrap' })
})

test('select by range picks a shared device like any other', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)

  await enter(user, rangeBox(), '10.10.24.9-10.10.24.12')
  expect(screen.getByText('4 monitored devices in 10.10.24.9-10.10.24.12')).toBeInTheDocument()
  await user.click(selectButton())
  expect(screen.getByText('Selected 4 monitored devices in 10.10.24.9-10.10.24.12'))
    .toBeInTheDocument()
  expect(excludeButton()).toHaveTextContent('Exclude 4 selected')
  for (const name of SWITCHES) expect(box(name)).toBeChecked()
})

test('a change in the other setup shows at once, and the selection stays', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)
  await user.click(box(SW1))
  await user.click(box(SW2))
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')

  // Production's customer excludes SW1. The Lab is the only one to monitor it now, so its row
  // reads Monitored, SW2 warns as before, and what was selected is still selected: both stay
  // monitored here.
  act(() => updateSetup('setup-1', (s) => excludeDevices(s, ['dev-9'])))

  expectStatus(SW1, 'Monitored', 'SNMP and ping')
  expectStatus(SW2, 'Monitored', `Also monitored by ${PRODUCTION_SETUP}`)
  expect(optionsOf(showPicker())).toEqual([
    'All (68)', 'Monitored (68)', 'Excluded (0)', 'Monitored by more than one agent (3)',
    'Answer only ping (0)',
  ])
  expect(box(SW1)).toBeChecked()
  expect(box(SW2)).toBeChecked()
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')
})

test("a tick in another setup doesn't build the table again", () => {
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  // What the hook gives on each render, as the screens ask it.
  const given: AlsoBy[] = []
  function Probe() {
    given.push(useAlsoMonitoredBy())
    return null
  }
  render(<><Found /><Probe /></>)
  const first = given[given.length - 1]
  const rows = excludeRows(getState(), '', 'all', first)

  // Production moves on without any change in what it shares: a new account, the same map, and so
  // the very rows the table showed.
  const drawn = given.length
  act(() => updateSetup('setup-1', (s) => ({ ...s })))
  expect(given.length).toBeGreaterThan(drawn)
  expect(given[given.length - 1]).toBe(first)
  expect(excludeRows(getState(), '', 'all', given[given.length - 1])).toBe(rows)

  // A change in what they share is a new map: Production no longer monitors SW1, so the Lab's
  // map loses it.
  act(() => updateSetup('setup-1', (s) => excludeDevices(s, ['dev-9'])))
  expect(given[given.length - 1]).not.toBe(first)
  expect(given[given.length - 1].has('dev-9')).toBe(false)
})

// The devices that answer only ping are listed under their own choice of Show: they have no hostname, so
// the cell is the muted "–" as the credential's and the cluster's are (the row keeps the address as its
// hostname, for the search and the rules), and no vendor or model, which is "–" too. They say they answer
// ping and not SNMP in their Answered to cell, and say "Excluded", with the reason in the tooltip, as none
// is monitored until the customer chooses it. Each has a box, to be chosen in a selection, and a button to
// choose it.
test('Answer only ping lists the 542 devices that answer only ping, not monitored', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  expect(screen.getByText('Showing 1–50 of 542')).toBeInTheDocument()
  const [first] = excludeRows(getState(), '', 'ping-only')
  const row = bodyRows()[0]
  const cells = cellsOf(row)
  expect(cells.slice(1, 5).map((cell) => cell.textContent)).toEqual(['–', first.ip, '–', '–'])
  expect(cells[1].firstElementChild).toHaveStyle({ color: 'var(--muted)' })
  expect(cells[3].firstElementChild).toHaveStyle({ color: 'var(--muted)' })
  expect(cells[4].firstElementChild).toHaveStyle({ color: 'var(--muted)' })
  // The row is still found by its address, which is its hostname, and the box is named by it.
  expect(first.hostname).toBe(first.ip)
  // What it answers to, then its status and the button that chooses the device.
  expect(cells[5]).toHaveTextContent('Answers ping, not SNMP')
  expect(cells[6].querySelector('span')).toHaveTextContent('Excluded')
  expect(cells[6]).toHaveAttribute(
    'title', 'Answers ping but not SNMP · not monitored until you choose Monitor with ping only',
  )
  expect(within(row).getByRole('checkbox', { name: `Select ${first.ip}` })).not.toBeChecked()
  expect(within(row).getByRole('button', { name: 'Monitor with ping only' })).toBeInTheDocument()
  expect(within(row).queryByRole('button', { name: /^Include / })).not.toBeInTheDocument()
  expect(within(row).queryByRole('button', { name: 'SNMP again' })).not.toBeInTheDocument()
  expect(row).not.toHaveStyle({ color: 'var(--muted)' })
  // They are in neither Monitored nor Excluded.
  await user.selectOptions(showPicker(), 'Excluded (828)')
  expect(screen.getByText('Showing 1–50 of 828')).toBeInTheDocument()
})

// A device the customer moved to ping only is still monitored: it is in Monitored, keeps its box, is
// not muted and has no Include, but has SNMP again.
test('a device moved to ping only is monitored, with its box and SNMP again, and no Include', async () => {
  const user = userEvent.setup()
  discovered()
  const id = excludeRows(getState(), ROUTER_1, 'all')[0].id
  updateState((s) => ({ ...s, review: { ...s.review, pingOnly: [id] } }))
  render(<Found />)

  expectStatus(ROUTER_1, 'Monitored', 'Ping only · moved by you')
  expect(box(ROUTER_1)).not.toBeChecked()
  expect(screen.queryByRole('button', { name: `Include ${ROUTER_1}` })).not.toBeInTheDocument()
  expect(within(rowOf(ROUTER_1)).getByRole('button', { name: 'SNMP again' })).toBeInTheDocument()
  expect(within(rowOf(ROUTER_1)).queryByRole('button', { name: "Don't monitor" })).not.toBeInTheDocument()
  expect(rowOf(ROUTER_1)).not.toHaveStyle({ color: 'var(--muted)' })
  await user.selectOptions(showPicker(), 'Monitored (9,870)')
  expect(screen.getByText('Showing 1–50 of 9,870')).toBeInTheDocument()
  expect(box(ROUTER_1)).toBeInTheDocument()
})

// Moving devices to ping only, and back.
const pingOnlyButton = (name: string) => screen.getByRole('button', { name })

// The row of a device that answers only ping, found by its address, which is in its IP cell.
const responderRow = (ip: string) => within(table()).getAllByText(ip)[0].closest('tr') as HTMLElement

test('selected devices move to ping only, and SNMP again moves one back', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // Nothing is selected, so neither button has anything to do.
  expect(pingOnlyButton('Ping only selected')).toBeDisabled()
  expect(excludeButton()).toBeDisabled()

  const rtr = rowOf(ROUTER_1)
  await user.click(within(rtr).getByRole('checkbox'))
  await user.click(pingOnlyButton('Ping only 1 selected'))
  // Its status is still Monitored, and its Answered to cell says it is ping only, under the credential.
  expectStatus(ROUTER_1, 'Monitored', 'Ping only · moved by you')
  expect(cellsOf(rtr)[5]).toHaveTextContent('SNMPv3 user nr-pollerPing only')
  expect(getState().review.pingOnly).toEqual(['dev-1'])
  // The selection is gone with the move, and a moved device is still one of the monitored.
  expect(box(ROUTER_1)).not.toBeChecked()
  expect(pingOnlyButton('Ping only selected')).toBeDisabled()
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,870)')

  await user.click(within(rtr).getByRole('button', { name: 'SNMP again' }))
  expectStatus(ROUTER_1, 'Monitored', 'SNMP and ping')
  expect(cellsOf(rtr)[5]).toHaveTextContent(/^SNMPv3 user nr-poller$/)
  expect(within(rtr).queryByRole('button', { name: 'SNMP again' })).not.toBeInTheDocument()
  expect(getState().review.pingOnly).toEqual([])
})

test('SNMP again leaves the focus on the box of its row, as Monitor with ping only does', async () => {
  const user = userEvent.setup()
  discovered()
  updateState((s) => ({ ...s, review: { ...s.review, pingOnly: ['dev-1'] } }))
  render(<Found />)

  await user.click(within(rowOf(ROUTER_1)).getByRole('button', { name: 'SNMP again' }))
  expect(box(ROUTER_1)).toHaveFocus()

  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  const [first] = excludeRows(getState(), '', 'ping-only')
  await user.click(within(bodyRows()[0]).getByRole('button', { name: 'Monitor with ping only' }))
  expect(box(first.ip)).toHaveFocus()
})

test('Exclude counts the devices selected that answer SNMP, Ping only those not ping only yet', async () => {
  const user = userEvent.setup()
  discovered()
  // The router is ping only already, and the router next to it is not.
  updateState((s) => ({ ...s, review: { ...s.review, pingOnly: ['dev-1'] } }))
  render(<Found />)

  await user.click(box(ROUTER_1))
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')
  expect(pingOnlyButton('Ping only selected')).toBeDisabled()
  await user.click(box(ROUTER_2))
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')
  expect(pingOnlyButton('Ping only 1 selected')).toBeEnabled()

  // The router that was moved stays where it is, and the other joins it, in the order chosen.
  await user.click(pingOnlyButton('Ping only 1 selected'))
  expect(getState().review.pingOnly).toEqual(['dev-1', 'dev-2'])
})

test('a device that answers only ping is chosen from its row, or in a selection with others', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  const [first, second, third] = excludeRows(getState(), '', 'ping-only')
  // From its own row: it is monitored with ping only now, and it stays in the list and in Monitored.
  await user.click(within(responderRow(first.ip)).getByRole('button', { name: 'Monitor with ping only' }))
  expect(getState().review.pingOnly).toEqual([first.id])
  expect(cellFromEnd(responderRow(first.ip)).querySelector('span')).toHaveTextContent('Monitored')
  expect(cellFromEnd(responderRow(first.ip))).toHaveAttribute('title', 'Ping only · added by you')
  expect(cellFromEnd(responderRow(first.ip), 2)).toHaveTextContent('Answers ping, not SNMP')
  // Its one button now takes it back.
  expect(within(responderRow(first.ip)).getAllByRole('button').map((b) => b.textContent))
    .toEqual(["Don't monitor"])
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,871)')

  // In a selection: the two boxes, and Ping only counts both, where Exclude has no device that answers
  // SNMP to take. The one chosen already has a box, and counts for neither.
  await user.click(box(second.ip))
  await user.click(box(third.ip))
  await user.click(box(first.ip))
  expect(pingOnlyButton('Ping only 2 selected')).toBeEnabled()
  expect(excludeButton()).toBeDisabled()
  await user.click(pingOnlyButton('Ping only 2 selected'))
  expect(getState().review.pingOnly).toEqual([first.id, second.id, third.id])
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,873)')
})

test("a device chosen from those that answer only ping has Don't monitor, which takes it back", async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  const [first, second] = excludeRows(getState(), '', 'ping-only')
  const row = () => responderRow(first.ip)
  await user.click(within(row()).getByRole('button', { name: 'Monitor with ping only' }))
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,871)')

  // Chosen: it has Don't monitor in place of Monitor with ping only, and no SNMP again, which it never
  // answered. The device beside it, which nobody chose, has neither.
  expect(within(row()).getByRole('button', { name: "Don't monitor" })).toBeInTheDocument()
  expect(within(row()).queryByRole('button', { name: 'Monitor with ping only' })).not.toBeInTheDocument()
  expect(within(row()).queryByRole('button', { name: 'SNMP again' })).not.toBeInTheDocument()
  expect(within(responderRow(second.ip)).queryByRole('button', { name: "Don't monitor" }))
    .not.toBeInTheDocument()

  // It is taken back: out of ping only, with its first words and the button to choose it again, and the
  // devices to monitor are as they were. The focus is on its box, as the button that had it is gone.
  await user.click(within(row()).getByRole('button', { name: "Don't monitor" }))
  expect(getState().review.pingOnly).toEqual([])
  expect(cellFromEnd(row(), 2)).toHaveTextContent('Answers ping, not SNMP')
  expect(cellFromEnd(row()).querySelector('span')).toHaveTextContent('Excluded')
  expect(within(row()).getByRole('button', { name: 'Monitor with ping only' })).toBeInTheDocument()
  expect(within(row()).queryByRole('button', { name: "Don't monitor" })).not.toBeInTheDocument()
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,870)')
  expect(box(first.ip)).toHaveFocus()
})

test('a device another setup monitors too can be moved to ping only and keeps its SNMP again', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  render(<Found />)

  await user.click(box(SW1))
  await user.click(pingOnlyButton('Ping only 1 selected'))
  // "Also monitored by …" is what the row says, as it did, and the move can still be taken back.
  expectStatus(SW1, 'Monitored', `Also monitored by ${LAB_SETUP}`)
  expect(getState().review.pingOnly).toEqual(['dev-9'])
  await user.click(within(rowOf(SW1)).getByRole('button', { name: 'SNMP again' }))
  expect(getState().review.pingOnly).toEqual([])
  expectStatus(SW1, 'Monitored', `Also monitored by ${LAB_SETUP}`)
  expect(within(rowOf(SW1)).queryByRole('button', { name: 'SNMP again' })).not.toBeInTheDocument()
})

test("a device that doesn't answer ping says so under its address", async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await enter(user, search(), 'TX-DAL-DC01-FW1')
  const ip = cellsOf(rowOf('TX-DAL-DC01-FW1'))[2]
  expect(ip).toHaveTextContent(/^\d+\.\d+\.\d+\.\d+Doesn't answer ping$/)
  expect(within(ip).getByText("Doesn't answer ping")).toHaveStyle({ color: 'var(--amber)' })
  await enter(user, search(), 'TX-DAL-DC01-SW1')
  expect(cellsOf(rowOf('TX-DAL-DC01-SW1'))[2]).not.toHaveTextContent("Doesn't")
  // The address is on a line of its own either way, and keeps to it.
  expect(cellsOf(rowOf('TX-DAL-DC01-SW1'))[2]).toHaveStyle({ whiteSpace: 'nowrap' })
})

test('a setup with clusters has a Cluster column before Status, and a table that still fits', async () => {
  const user = userEvent.setup()
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  // The cluster holds the head office's range, so the first router sits in it and most devices do not.
  updateState((s) => withCluster(s, testCluster('hq', 'Headquarters', '10.10.24.0/24')))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  render(<Found />)
  act(() => setNotesOn(true))

  const headers = within(table()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Select', 'Hostname', 'IP', 'Vendor', 'Model', 'Answered to', 'Cluster', 'Status',
  ])
  expect(cellsOf(rowOf(ROUTER_1)).map((cell) => cell.textContent)).toEqual([
    '', ROUTER_1, '10.10.24.1', 'Cisco', 'ISR4451-X', 'SNMPv3 user nr-poller', 'Headquarters',
    'Monitored',
  ])
  // A device outside every cluster has a dash, as a device with no credential does.
  await enter(user, search(), 'TX-DAL-DC01-SW1')
  expect(cellFromEnd(rowOf('TX-DAL-DC01-SW1'), 2).textContent).toBe('–')
  const widths = headers.map((header) => parseFloat(header.style.width))
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100)
  expect(parseFloat(table().style.minWidth)).toBeLessThanOrEqual(NARROWEST_COLUMN)
})

// A device that answers only ping and a rule excludes (a hostname rule typed as its address) has an Include
// like any other excluded row, and it works: the device is an exception to the rules, and is not monitored
// until it is chosen.
test('Include brings back a device that answers only ping and a rule excludes, to be chosen', async () => {
  const user = userEvent.setup()
  discovered()
  const [first] = excludeRows(getState(), '', 'ping-only')
  updateState((s) => addExclusionRule(s, 'hostname', first.ip))
  render(<Found />)
  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  const row = () => responderRow(first.ip)

  // Excluded: muted, no box, and the words of the rule, with the count of Excluded one more.
  expect(cellFromEnd(row()).querySelector('span')).toHaveTextContent('Excluded')
  expect(cellFromEnd(row())).toHaveAttribute('title', `Excluded by rule: hostname contains ${first.ip}`)
  expect(optionsOf(showPicker())[2]).toBe('Excluded (828)')
  expect(within(row()).queryByRole('checkbox')).not.toBeInTheDocument()

  // Include: it is not excluded now, with its box, the focus on it, and Excluded as it was.
  await user.click(includeButton(first.ip))
  expect(getState().review.included).toEqual([first.id])
  expect(cellFromEnd(row(), 2)).toHaveTextContent('Answers ping, not SNMP')
  expect(cellFromEnd(row()).querySelector('span')).toHaveTextContent('Excluded')
  expect(optionsOf(showPicker())[2]).toBe('Excluded (828)')
  expect(box(first.ip)).toHaveFocus()
  expect(within(row()).queryByRole('button', { name: /^Include / })).not.toBeInTheDocument()

  // And it is chosen like any other, a rule typed later leaving it alone.
  await user.click(within(row()).getByRole('button', { name: 'Monitor with ping only' }))
  expect(cellFromEnd(row()).querySelector('span')).toHaveTextContent('Monitored')
  expect(cellFromEnd(row())).toHaveAttribute('title', 'Ping only · added by you')
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,871)')
})

test('a device that answers only ping, chosen then excluded, is monitored again once included', async () => {
  const user = userEvent.setup()
  discovered()
  const [first] = excludeRows(getState(), '', 'ping-only')
  updateState((s) => addExclusionRule(moveToPingOnly(s, [first.id]), 'hostname', first.ip))
  render(<Found />)
  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  const row = () => responderRow(first.ip)
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,870)')

  await user.click(includeButton(first.ip))
  expect(cellFromEnd(row()).querySelector('span')).toHaveTextContent('Monitored')
  expect(cellFromEnd(row())).toHaveAttribute('title', 'Ping only · added by you')
  expect(within(row()).getByRole('button', { name: "Don't monitor" })).toBeInTheDocument()
  expect(optionsOf(showPicker())[1]).toBe('Monitored (9,871)')
})

// What the phase-end review asked of the table's cells (Phase 04 fix wave): every status with a button wraps
// it under the words when the cell is narrow, an address in a status stays on one line, a button that moves a
// device is described by the device, and Don't monitor sends the focus on when its row leaves the list.
test('every status with a button lets it wrap under the words, an excluded row\'s Include too', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await enter(user, search(), PRINTER)
  const excluded = cellFromEnd(rowOf(PRINTER)).querySelector('div') as HTMLElement
  expect(excluded).toHaveStyle({ flexWrap: 'wrap' })
  // A status with no button has nothing to wrap round.
  await enter(user, search(), ROUTER_1)
  expect(cellFromEnd(rowOf(ROUTER_1)).querySelector('div')).not.toHaveStyle({ flexWrap: 'wrap' })
})

test("Status says one word, and the reason, with the rule's value as typed, is the cell's tooltip", async () => {
  const user = userEvent.setup()
  discovered()
  // A rule typed in lower case for a hostname in capitals.
  updateState((s) => addExclusionRule(s, 'hostname', 'ny-nyc-hq01-rtr3'))
  render(<Found />)

  await enter(user, search(), 'NY-NYC-HQ01-RTR3')
  expectStatus('NY-NYC-HQ01-RTR3', 'Excluded', 'Excluded by rule: hostname contains ny-nyc-hq01-rtr3')
  expect(cellFromEnd(rowOf('NY-NYC-HQ01-RTR3'))).not.toHaveTextContent('ny-nyc-hq01-rtr3')
  expect(cellFromEnd(rowOf('NY-NYC-HQ01-RTR3'))).toHaveTextContent(/^Excluded\s*Include$/)
})

test('the buttons that move a device are described by it: its hostname, else its address', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await enter(user, search(), ROUTER_1)
  await user.click(box(ROUTER_1))
  await user.click(pingOnlyButton('Ping only 1 selected'))
  const again = within(rowOf(ROUTER_1)).getByRole('button', { name: 'SNMP again' })
  expect(again).toHaveAccessibleDescription(ROUTER_1)

  await enter(user, search(), '')
  await user.selectOptions(showPicker(), 'Answer only ping (542)')
  const [first] = excludeRows(getState(), '', 'ping-only')
  const choose = within(responderRow(first.ip)).getByRole('button', { name: 'Monitor with ping only' })
  expect(choose).toHaveAccessibleDescription(first.ip)
  await user.click(choose)
  expect(within(responderRow(first.ip)).getByRole('button', { name: "Don't monitor" }))
    .toHaveAccessibleDescription(first.ip)
})

// Show = Monitored lists a device chosen from those that answer only ping, and Don't monitor takes it out
// of the list. The focus goes to the next Don't monitor, or the one before it when it was the last, and
// after the last of them to the search.
test("Don't monitor with Show = Monitored moves the focus to a button beside it, else the search", async () => {
  const user = userEvent.setup()
  discovered()
  const chosen = excludeRows(getState(), '10.10.3.', 'ping-only').slice(0, 3)
  expect(chosen).toHaveLength(3)
  updateState((s) => moveToPingOnly(s, chosen.map(({ id }) => id)))
  render(<Found />)
  await user.selectOptions(showPicker(), 'Monitored (9,873)')
  await enter(user, search(), '10.10.3.')
  const dontMonitor = (ip: string) =>
    within(responderRow(ip)).getByRole('button', { name: "Don't monitor" })

  await user.click(dontMonitor(chosen[0].ip))
  expect(dontMonitor(chosen[1].ip)).toHaveFocus()
  await user.click(dontMonitor(chosen[2].ip))
  expect(dontMonitor(chosen[1].ip)).toHaveFocus()
  await user.click(dontMonitor(chosen[1].ip))
  expect(search()).toHaveFocus()
})

// The cut of the columns follows the room the step has, and each cut adds up to 100%, with the Cluster
// column or without it.
test.each([[true, false], [true, true], [false, false], [false, true]])(
  'with the notes %s and clusters %s the columns add up to 100%',
  (notesOn, clusters) => {
    updateState(startSetup)
    updateState(connectInRegion)
    updateState(filledSample)
    if (clusters) updateState((s) => withCluster(s, testCluster('hq', 'Headquarters', '10.10.24.0/24')))
    updateState(startDiscovery)
    updateState(skipDiscovery)
    render(<Found />)
    act(() => setNotesOn(notesOn))

    const widths = within(table()).getAllByRole('columnheader').map((h) => parseFloat(h.style.width))
    expect(widths).toHaveLength(clusters ? 8 : 7)
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100)
    // Status has its words and a button beside them or under them, so it is never one of the narrowest.
    expect(widths[widths.length - 1]).toBeGreaterThanOrEqual(14)
  },
)

// With the notes on, the step's column is 581px wide at a 1280px window (633px at 1366px), and with them off
// 990px (1038px); a table with a Cluster column has eight columns with the box's to fit. Each column needs
// the width of the longest word a value can have, since a word is broken only when it does not fit, plus the
// cell's own padding. The words are as the browser measured them at 13px: IP its longest address
// (10.64.28.204), Hostname the Lab's "lab_camera_02", Vendor "Cradlepoint", Model "SMT1500RM2U" in
// "Smart-UPS SMT1500RM2U", Answered to the first part of "snmp/acme-retail-v3", Cluster "Stores" and Status
// "Monitored". Status needs 68px at least for the longest word of its buttons ("Monitor", with the button's
// own room), whatever the table's font.
const LONGEST_WORD_AT_13PX: Record<string, number> = {
  Hostname: 92.6, IP: 79.7, Vendor: 70.4, Model: 94.8, 'Answered to': 76.2, Cluster: 39.1, Status: 61.6,
}
const BUTTON_WORD = 68

// A table's columns each have room for their longest word whole in `column` px, and the table asks for no
// more than that, so it does not scroll sideways.
function expectRoomForLongestWords(column: number) {
  const scale = parseFloat(table().style.fontSize) / 13
  const sidePadding = parseFloat(cellsOf(bodyRows()[0])[1].style.paddingLeft) * 2
  for (const header of within(table()).getAllByRole('columnheader').slice(1)) {
    const name = header.textContent ?? ''
    const word = name === 'Status'
      ? Math.max(LONGEST_WORD_AT_13PX[name] * scale, BUTTON_WORD)
      : LONGEST_WORD_AT_13PX[name] * scale
    const room = (parseFloat(header.style.width) / 100) * column
    expect(room, `${name}'s room`).toBeGreaterThanOrEqual(word + sidePadding)
  }
  expect(parseFloat(table().style.minWidth)).toBeLessThanOrEqual(column)
}

function discoveredWith(clusters: boolean) {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  if (clusters) updateState((s) => withCluster(s, testCluster('hq', 'Headquarters', '10.10.24.0/24')))
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// "snmp/acme-" in the credential "SNMPv3 secret snmp/acme-retail-v3" broke in the middle at 1280px once when
// Answered to had 88px, and the seven columns with a Cluster column asked for more than the step had.
test.each([
  [true, false, 581], [true, false, 633], [true, true, 581], [true, true, 633],
  [false, false, 990], [false, false, 1038], [false, true, 990], [false, true, 1038],
])('with the notes %s and clusters %s, every column holds its longest word whole in %spx', (notesOn, clusters, column) => {
  discoveredWith(clusters)
  render(<Found />)
  act(() => setNotesOn(notesOn))
  expect(within(table()).getAllByRole('columnheader')).toHaveLength(clusters ? 8 : 7)
  expectRoomForLongestWords(column)
})

// The text and its padding follow the room: 13px with the notes off, 12px with them on, and 11px with them
// on and a Cluster column, the table the step has least room for.
test.each([
  [false, false, '13px', '6px 10px'], [false, true, '13px', '6px 10px'],
  [true, false, '12px', '6px 6px'], [true, true, '11px', '6px 5px'],
])('with the notes %s and clusters %s the table has a font of %s and cells padded %s', (notesOn, clusters, font, padding) => {
  discoveredWith(clusters)
  render(<Found />)
  act(() => setNotesOn(notesOn))

  expect(table()).toHaveStyle({ fontSize: font })
  expect(cellsOf(bodyRows()[0])[1]).toHaveStyle({ padding })
  expect(within(table()).getAllByRole('columnheader')[1]).toHaveStyle({ padding })
})

// The devices discovery cannot identify are found, so each has a row; they read Excluded, with the error as
// the reason, they are not monitored until a profile exists, and nothing the customer can press changes it.
test('a device discovery cannot identify reads Excluded with the error as its reason, and has neither a box nor Include', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await enter(user, search(), 'APPL')

  expect(bodyRows()).toHaveLength(3)
  const row = rowOf('NY-NYC-HQ01-APPL2')
  expect(statusOf('NY-NYC-HQ01-APPL2')).toBe('Excluded')
  expect(reasonOf('NY-NYC-HQ01-APPL2')).toBe(
    "We couldn't identify these devices, so we can't build a profile for them. Send the snmpwalk output " +
      'to your Account Executive along with the device Vendor, Model, and MIBs for help creating a profile.',
  )
  expect(row).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.queryByRole('checkbox', { name: 'Select NY-NYC-HQ01-APPL2' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Include NY-NYC-HQ01-APPL2' })).not.toBeInTheDocument()
  expect(within(row).getByText('10.10.27.201')).toBeInTheDocument()
  // No vendor or model to show: the muted dashes.
  expect(within(row).getAllByText('–')).toHaveLength(2)

  // Show: Excluded lists them with the others the customer cannot monitor, and Monitored does not.
  await enter(user, search(), '')
  await user.selectOptions(showPicker(), 'Excluded (828)')
  expect(screen.getByText('Showing 1–50 of 828')).toBeInTheDocument()
  await enter(user, search(), 'ENV')
  expect(bodyRows()).toHaveLength(3)
  await user.selectOptions(showPicker(), 'Monitored (9,870)')
  expect(screen.getByText('No devices match.')).toBeInTheDocument()
})

