import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateAccount, updateSetup, updateState } from '../data/networkAgentStore'
import { devicesInRange } from '../logic/devices'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { excludeRows } from '../logic/excludeRows'
import {
  addExclusionRule, excludeDevices, previewNewRule, removeExclusionRule, rulePreviews,
} from '../logic/exclusions'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { pickSetup } from '../logic/setups'
import { liveOver, withoutRules } from '../logic/testStates'
import { ExcludeTable } from './ExcludeTable'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'
const ROUTER_1 = 'NY-NYC-HQ01-RTR1'
const ROUTER_2 = 'NY-NYC-HQ01-RTR2'
// The first of the 38 devices that the sample's rule "hostname contains printer" excludes.
const PRINTER = 'printer-hq-01'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found, 344 of them excluded by the sample's three rules.
function discovered() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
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

// The row of a device, found by its hostname.
const rowOf = (hostname: string) => within(table()).getByText(hostname).closest('tr') as HTMLElement

// What the Status column says of a device, without the Include beside it.
const statusOf = (hostname: string) =>
  cellsOf(rowOf(hostname))[4].querySelector('span')?.textContent

// The words on the options of a picker, top to bottom.
const optionsOf = (picker: HTMLElement) =>
  within(picker).getAllByRole('option').map((option) => option.textContent)

test('lists the devices with search and Show', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  // The columns are the spec's four after the column of boxes, which is named "Select" in words
  // that are not shown, 50 rows to a page, in the order discovery found the devices.
  const headers = within(table()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Select', 'Hostname', 'IP', 'Vendor and model', 'Status',
  ])
  expect(bodyRows()).toHaveLength(50)
  expect(cellsOf(bodyRows()[0]).map((cell) => cell.textContent)).toEqual([
    '', ROUTER_1, '10.10.24.1', 'Cisco ISR4451-X', 'Monitored',
  ])
  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()

  // Show has the counts of the devices to monitor and of the devices excluded beside its choices.
  expect(search()).toHaveAttribute('placeholder', 'Hostname, IP, vendor or model')
  expect(optionsOf(showPicker())).toEqual(['All (10,214)', 'Monitored (9,870)', 'Excluded (344)'])

  // A search looks in the hostname, the IP address and the vendor and model, in any case, and the
  // counts of Show don't follow it.
  await enter(user, search(), 'KIOSK')
  expect(screen.getByText('Showing 1–50 of 60')).toBeInTheDocument()
  expect(optionsOf(showPicker())[0]).toBe('All (10,214)')
  await enter(user, search(), '10.64.6')
  expect(screen.getByText('Showing 1–50 of 476')).toBeInTheDocument()
  await enter(user, search(), 'cisco')
  expect(screen.getByText('Showing 1–50 of 686')).toBeInTheDocument()

  // Show keeps the excluded devices, each saying who excludes it, or the monitored ones.
  await enter(user, search(), '')
  await user.selectOptions(showPicker(), 'Excluded (344)')
  expect(screen.getByText('Showing 1–50 of 344')).toBeInTheDocument()
  expect(cellsOf(bodyRows()[0]).slice(0, 4).map((cell) => cell.textContent)).toEqual([
    '', PRINTER, '10.10.27.1', 'HP LaserJet Enterprise M507',
  ])
  expect(statusOf(PRINTER)).toBe('Excluded by rule: hostname contains printer')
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
  expect(screen.getByText('Showing 51–100 of 10,214')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(50)
  expect(previousButton()).toBeEnabled()

  // A new search or Show begins at page 1 of what it keeps.
  await enter(user, search(), 'cisco')
  expect(screen.getByText('Showing 1–50 of 686')).toBeInTheDocument()
  await user.click(nextButton())
  await enter(user, search(), '')
  await user.click(nextButton())
  await user.selectOptions(showPicker(), 'Excluded (344)')
  expect(screen.getByText('Showing 1–50 of 344')).toBeInTheDocument()

  // The last page holds what is left of the 344, 44 rows, with no way on.
  for (let page = 2; page <= 7; page++) await user.click(nextButton())
  expect(screen.getByText('Showing 301–344 of 344')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(44)
  expect(nextButton()).toBeDisabled()

  // The line is a live region read whole, so a page turn is announced with its new range.
  const showing = screen.getByText('Showing 301–344 of 344')
  expect(showing).toHaveAttribute('aria-live', 'polite')
  expect(showing).toHaveAttribute('aria-atomic', 'true')
})

test('hands the focus to Previous when Next reaches the last page', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.selectOptions(showPicker(), 'Excluded (344)')
  for (let page = 2; page <= 6; page++) await user.click(nextButton())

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
  expect(statusOf(ROUTER_1)).toBe('Excluded by you')
  expect(statusOf(ROUTER_2)).toBe('Excluded by you')
  expect(getState().review.excluded).toEqual(['dev-1', 'dev-2'])
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  expect(excludeButton()).toBeDisabled()

  // An excluded row can't be selected: it has no box, and an Include in its place.
  expect(screen.queryByRole('checkbox', { name: `Select ${ROUTER_1}` })).not.toBeInTheDocument()
  expect(includeButton(ROUTER_1)).toBeInTheDocument()
  expect(box('NY-NYC-HQ01-RTR3')).not.toBeChecked()
  expect(optionsOf(showPicker())).toEqual(['All (10,214)', 'Monitored (9,868)', 'Excluded (346)'])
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
  // already: the 64 devices of the lab are out by the sample's rule for their range.
  await enter(user, rangeBox(), '192.168.1.0/24')
  expect(screen.getByText('No devices found in 192.168.1.0/24')).toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  await enter(user, rangeBox(), '10.10.30.0/24')
  expect(screen.getByText('No monitored devices in 10.10.30.0/24')).toBeInTheDocument()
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
  await enter(user, rangeBox(), '10.10.30.0/24')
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
  expect(statusOf(PRINTER)).toBe('Excluded by rule: hostname contains printer')
  expect(screen.queryByRole('checkbox', { name: `Select ${PRINTER}` })).not.toBeInTheDocument()

  // Include makes the device monitored. It is kept as an exception to the rule, by its id, and has
  // a box now. The other 37 are still out.
  await user.click(includeButton(PRINTER))
  expect(statusOf(PRINTER)).toBe('Monitored')
  expect(screen.queryByRole('button', { name: `Include ${PRINTER}` })).not.toBeInTheDocument()
  expect(box(PRINTER)).not.toBeChecked()
  expect(getState().review.included).toEqual(['dev-9885'])
  expect(optionsOf(showPicker())).toEqual(['All (10,214)', 'Monitored (9,871)', 'Excluded (343)'])
  expect(statusOf('printer-hq-02')).toBe('Excluded by rule: hostname contains printer')
})

test('a device excluded by the customer is included without an exception', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)
  await user.click(box(ROUTER_1))
  await user.click(excludeButton())
  expect(statusOf(ROUTER_1)).toBe('Excluded by you')

  await user.click(includeButton(ROUTER_1))

  expect(statusOf(ROUTER_1)).toBe('Monitored')
  expect(getState().review.excluded).toEqual([])
  expect(getState().review.included).toEqual([])
})

test('an included device leaves the Excluded list, and the page follows the rows', async () => {
  const user = userEvent.setup()
  discovered()
  render(<Found />)

  await user.selectOptions(showPicker(), 'Excluded (344)')
  await user.click(includeButton(PRINTER))
  expect(screen.getByText('Showing 1–50 of 343')).toBeInTheDocument()
  expect(screen.queryByText(PRINTER)).not.toBeInTheDocument()

  // The lab's 64 devices are 2 pages. Including the 14 of the second leaves one page of 50, and the
  // table shows that one and not an empty page 2.
  await enter(user, search(), '10.10.30.')
  expect(screen.getByText('Showing 1–50 of 64')).toBeInTheDocument()
  const second = excludeRows(getState(), '10.10.30.', 'excluded').slice(50).map((row) => row.id)
  await user.click(nextButton())
  expect(screen.getByText('Showing 51–64 of 64')).toBeInTheDocument()
  for (let left = 14; left > 0; left--) {
    await user.click(within(table()).getAllByText('Include')[0])
  }
  expect(screen.getByText('Showing 1–50 of 50')).toBeInTheDocument()
  expect(bodyRows()).toHaveLength(50)

  // When the 14 are excluded again the table stays on page 1, and does not go back to page 2 by
  // itself.
  act(() => updateState((s) => excludeDevices(s, second)))
  expect(screen.getByText('Showing 1–50 of 64')).toBeInTheDocument()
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
  await user.selectOptions(showPicker(), 'All (10,214)')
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
  expect(statusOf(ROUTER_1)).toBe('Excluded by rule: hostname contains RTR1')
  expect(statusOf(ROUTER_2)).toBe('Excluded by you')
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
  await user.selectOptions(showPicker(), 'Excluded (344)')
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

  // Fixed columns that add up to 100%, so a long cell moves no other column, in a table that asks
  // for no more room than the column has.
  expect(table().style.tableLayout).toBe('fixed')
  const widths = within(table()).getAllByRole('columnheader').map((h) => parseFloat(h.style.width))
  expect(widths).toHaveLength(5)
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
  await user.selectOptions(showPicker(), 'Excluded (344)')
  expect(rowOf(PRINTER)).toHaveStyle({ color: 'var(--muted)' })
  const [, hostname, ip, vendorModel, status] = cellsOf(rowOf(PRINTER))
  for (const cell of [hostname, vendorModel, status]) {
    expect(cell).toHaveStyle({ overflowWrap: 'anywhere' })
    expect(cell).not.toHaveStyle({ whiteSpace: 'nowrap' })
  }
  expect(status.querySelector('span')).not.toHaveStyle({ whiteSpace: 'nowrap' })

  // An address has no place to break, so it keeps to one line. No cell is clipped, so that an
  // address a hair wider than its column runs into the padding of the cell beside it, not out of sight.
  expect(ip).toHaveStyle({ whiteSpace: 'nowrap' })
  for (const cell of [hostname, ip, vendorModel, status]) {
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
  await user.selectOptions(showPicker(), 'Excluded (344)')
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

// Several setups. Production is the first setup, picked and discovered as above. The Lab is the
// second, live over 10.10.30.0/24 with no rule, so it monitors the 64 devices Production excludes,
// and Production's step 4 shows them as the Lab's.
const LAB_SETUP = 'Acme Retail – Lab'
const PRODUCTION_SETUP = 'Acme Retail – Production'
const LAB_1 = 'NY-NYC-LAB-SW1'
const LAB_2 = 'NY-NYC-LAB-SW2'

function addLab() {
  const lab = { ...withoutRules(liveOver('10.10.30.0/24')), id: 'setup-2', name: LAB_SETUP }
  updateAccount((a) => ({ ...a, setups: [...a.setups, lab], nextSetupSeq: 3 }))
}

// Production no longer excludes the lab, so it monitors the lab's devices, and the Lab, added after
// it, has them as Production's.
function productionTakesTheLab() {
  updateSetup('setup-1', (s) => removeExclusionRule(s, 'rule-3'))
}

test("Production's step 4 shows the lab devices as Monitored by Acme Retail – Lab", async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  render(<Found />)

  // All 64 say so, though Production's own rule excludes them as well, and the numbers beside Show
  // are as they were: the 64 are among the 344 excluded.
  expect(optionsOf(showPicker())).toEqual(['All (10,214)', 'Monitored (9,870)', 'Excluded (344)'])
  await enter(user, search(), 'NY-NYC-LAB')
  expect(screen.getByText('Showing 1–50 of 64')).toBeInTheDocument()
  const [, hostname, ip, vendorModel, status] = cellsOf(bodyRows()[0])
  expect([hostname, ip, vendorModel, status].map((cell) => cell.textContent)).toEqual([
    LAB_1, '10.10.30.1', 'Cisco Catalyst 9300-48P', `Monitored by ${LAB_SETUP}`,
  ])
  const said = bodyRows().map((row) => cellsOf(row)[4].textContent)
  expect(said).toEqual(Array(50).fill(`Monitored by ${LAB_SETUP}`))
  // A device the rules exclude says so, as before, and the rest are monitored.
  await enter(user, search(), 'printer-hq-01')
  expect(statusOf(PRINTER)).toBe('Excluded by rule: hostname contains printer')
  await enter(user, search(), ROUTER_1)
  expect(statusOf(ROUTER_1)).toBe('Monitored')
})

test('they have no checkbox and no Include', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  render(<Found />)

  await user.selectOptions(showPicker(), 'Excluded (344)')
  await enter(user, search(), 'NY-NYC-LAB')
  expect(bodyRows()).toHaveLength(50)
  expect(within(table()).queryAllByRole('checkbox')).toHaveLength(0)
  expect(within(table()).queryAllByRole('button', { name: /^Include / })).toHaveLength(0)
  expect(rowOf(LAB_1)).toHaveStyle({ color: 'var(--muted)' })
  // Other excluded devices keep their Include.
  await enter(user, search(), 'printer')
  expect(includeButton(PRINTER)).toBeInTheDocument()
  // A row with neither is as tall as a row with a box, so the rows keep their height.
  await enter(user, search(), 'NY-NYC-LAB')
  expect(cellsOf(rowOf(LAB_1))[4].firstElementChild).toHaveStyle({ minHeight: '19px' })
})

test("the Lab's step 4 shows its 64 devices as monitored, with a box each", async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)

  // Production excludes the lab's devices, so none of them is Production's.
  expect(optionsOf(showPicker())).toEqual(['All (64)', 'Monitored (64)', 'Excluded (0)'])
  expect(screen.getByText('Showing 1–50 of 64')).toBeInTheDocument()
  expect(statusOf(LAB_1)).toBe('Monitored')
  expect(box(LAB_1)).not.toBeChecked()
  await user.click(box(LAB_1))
  expect(excludeButton()).toHaveTextContent('Exclude 1 selected')
})

test('they count as excluded', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  productionTakesTheLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)

  // In the Lab's step 4 all 64 are Production's: none is to monitor, and all 64 are excluded here.
  expect(optionsOf(showPicker())).toEqual(['All (64)', 'Monitored (0)', 'Excluded (64)'])
  expect(statusOf(LAB_1)).toBe(`Monitored by ${PRODUCTION_SETUP}`)
  await user.selectOptions(showPicker(), 'Monitored (0)')
  expect(screen.getByText('No devices match.')).toBeInTheDocument()
  await user.selectOptions(showPicker(), 'Excluded (64)')
  expect(screen.getByText('Showing 1–50 of 64')).toBeInTheDocument()
  expect(within(table()).queryAllByRole('checkbox')).toHaveLength(0)
  expect(within(table()).queryAllByRole('button', { name: /^Include / })).toHaveLength(0)
})

test('select by range does not pick a device another setup monitors', async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  productionTakesTheLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)

  // The range holds all 64 devices, and none is the Lab's to exclude.
  await enter(user, rangeBox(), '10.10.30.0/24')
  expect(screen.getByText('No monitored devices in 10.10.30.0/24')).toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
})

test("a change in the other setup shows at once, and a device it takes leaves the selection", async () => {
  const user = userEvent.setup()
  discovered()
  addLab()
  updateAccount((a) => pickSetup(a, 'setup-2'))
  render(<Found />)
  await user.click(box(LAB_1))
  await user.click(box(LAB_2))
  expect(excludeButton()).toHaveTextContent('Exclude 2 selected')

  // Production stops excluding the lab. It was added first, so it keeps the devices the Lab found.
  act(() => productionTakesTheLab())

  expect(optionsOf(showPicker())).toEqual(['All (64)', 'Monitored (0)', 'Excluded (64)'])
  expect(statusOf(LAB_1)).toBe(`Monitored by ${PRODUCTION_SETUP}`)
  expect(within(table()).queryAllByRole('checkbox')).toHaveLength(0)
  expect(excludeButton()).toHaveTextContent('Exclude selected')
  expect(excludeButton()).toBeDisabled()
})
