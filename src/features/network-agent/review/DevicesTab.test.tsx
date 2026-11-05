import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { PAGE_SIZE, deviceRows } from '../logic/deviceRows'
import { devicesInRange } from '../logic/devices'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { formatCount } from '../logic/targets'
import { DevicesTab } from './DevicesTab'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'
const ROUTER_1 = 'NY-NYC-HQ01-RTR1'
const ROUTER_2 = 'NY-NYC-HQ01-RTR2'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found, 344 of them excluded by the sample's three rules.
function discovered() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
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
const nextButton = () => screen.getByRole('button', { name: 'Next' })
const rowBox = (hostname: string) => screen.getByRole('checkbox', { name: `Select ${hostname}` })
const pageBox = () =>
  screen.getByRole('checkbox', { name: 'Select all on this page' }) as HTMLInputElement

// The bar over the table, found by its label. It is in the page while nothing is selected as well,
// and holds the hint then, so a test that wants the actions looks for their buttons.
const bulkBar = () => screen.getByLabelText('Bulk actions')

// What the bar says while nothing is selected, written out here so a change to it is noticed.
const HINT =
  'Select devices in the table or by range to ignore them, monitor them with Ping only or SNMP, or set their polling interval.'

// The buttons of the bar, in the order they stand in it.
const BAR_BUTTONS = [
  'Ignore', 'Monitor with Ping only', 'Monitor with SNMP', 'Set', 'Clear selection',
]

// The words on the options of a picker, top to bottom.
const optionsOf = (picker: HTMLElement) =>
  within(picker).getAllByRole('option').map((option) => option.textContent)

// How much of the page the header box shows selected: all, some or none of it.
function pageBoxState() {
  const box = pageBox()
  if (box.checked) return 'all'
  return box.indeterminate ? 'some' : 'none'
}

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(screen.getByRole('table', { name: 'Devices' })).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

// What a row says in its last three columns: how it is monitored, how often it polls, its status.
const lastThree = (row: HTMLElement) =>
  within(row).getAllByRole('cell').slice(5).map((cell) => cell.textContent)

test('searches and filters', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // To start with every device is listed, and the Show list counts them by how they are monitored.
  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()
  expect(search()).toHaveAttribute('placeholder', 'Name, IP, vendor, model or profile')
  expect(optionsOf(showPicker())).toEqual([
    'All devices (10,214)', 'SNMP (9,870)', 'Ping only (0)', 'Ignored (0)', 'Excluded (344)',
    'Building profile (118)',
  ])

  // A search keeps the devices with those letters in a column, and the counts of Show don't move.
  await enter(user, search(), 'kiosk')
  expect(screen.getByText('Showing 1–50 of 60')).toBeInTheDocument()
  expect(optionsOf(showPicker())[0]).toBe('All devices (10,214)')
  await enter(user, search(), '')
  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()

  // Show keeps the devices with that status, and back to All gives them all again.
  await user.selectOptions(showPicker(), 'Building profile (118)')
  expect(screen.getByText('Showing 1–50 of 118')).toBeInTheDocument()
  await user.selectOptions(showPicker(), 'All devices (10,214)')
  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()
})

test('selects by range across pages', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // Nothing is typed: no complaint, nothing to select, and no bar for a selection.
  expect(rangeBox()).toHaveAttribute('placeholder', `e.g. ${RANGE}`)
  expect(screen.queryByText(/^Enter /)).not.toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument()

  // The range adds its 240 devices to the selection, the 232 of the stores and their 8 cameras, and
  // the line under the box says so.
  await enter(user, rangeBox(), RANGE)
  expect(selectButton()).toBeEnabled()
  await user.click(selectButton())
  expect(screen.getByText('Selected 240 devices in 10.64.60.0/24')).toHaveAttribute(
    'aria-live', 'polite',
  )
  expect(screen.getByText('240 selected')).toBeInTheDocument()

  // The 232 store devices come last of the stores', and their 8 cameras come after the stores. Searching
  // for their addresses brings them together with 236 others, 228 devices and 8 cameras of the stores
  // beside them: 476 devices on 10 pages. The header box tells, page by page, how much of the page is
  // selected.
  await enter(user, search(), '10.64.6')
  expect(screen.getByText('Showing 1–50 of 476')).toBeInTheDocument()
  const pages: string[] = []
  for (let page = 1; page <= 10; page++) {
    pages.push(pageBoxState())
    if (page < 10) await user.click(nextButton())
  }
  // The last page has the 8 cameras of the others, which are not selected, and then the range's 8.
  expect(pages).toEqual(['none', 'none', 'none', 'none', 'some', 'all', 'all', 'all', 'all', 'some'])
  expect(screen.getByText('Showing 451–476 of 476')).toBeInTheDocument()

  // Every one of them stays selected through the paging and when the search goes.
  await enter(user, search(), '')
  expect(screen.getByText('240 selected')).toBeInTheDocument()
})

test('opens the page with the first device of the range, with that device ticked', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // The 232 store devices of the range are the last rows of the stores, and the first of them is on page
  // 193, worked out from the rows, and that page is open once the range is selected.
  const rows = deviceRows(getState(), '', 'all')
  const inRange = new Set(devicesInRange(getState(), RANGE))
  const first = rows.findIndex((row) => inRange.has(row.id))
  const from = Math.floor(first / PAGE_SIZE) * PAGE_SIZE + 1
  const showing = `Showing ${formatCount(from)}–${formatCount(from + PAGE_SIZE - 1)} of 10,214`
  expect(showing).toBe('Showing 9,601–9,650 of 10,214')
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  expect(screen.getByText(showing)).toBeInTheDocument()
  expect(rowBox(rows[first].hostname)).toBeChecked()
  expect(pageBoxState()).toBe('some')
  expect(screen.getByText('240 selected')).toBeInTheDocument()
})

test('looks for the range in the rows listed now, and opens page 1 if none is there', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // The search brings the 240 together with 236 others, 476 rows. The first of the 240 is the
  // 229th, on page 5.
  await enter(user, search(), '10.64.6')
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  expect(screen.getByText('Showing 201–250 of 476')).toBeInTheDocument()
  expect(pageBoxState()).toBe('some')

  // None of the 118 devices still building their profile is in the range. With the last of their 3
  // pages open, selecting the range opens page 1, and the range is still selected.
  await enter(user, search(), '')
  await user.selectOptions(showPicker(), 'Building profile (118)')
  await user.click(nextButton())
  await user.click(nextButton())
  expect(screen.getByText('Showing 101–118 of 118')).toBeInTheDocument()
  await user.click(selectButton())
  expect(screen.getByText('Showing 1–50 of 118')).toBeInTheDocument()
  expect(screen.getByText('240 selected')).toBeInTheDocument()
})

test('points out a range that is no good', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // Text that is no range gets the problem under the box as it is typed, and cannot be selected.
  const problem = 'Enter one range like 10.64.60.0/24 or one IP'
  await enter(user, rangeBox(), 'banana')
  expect(screen.getByText(problem)).toHaveAttribute('aria-live', 'polite')
  expect(selectButton()).toBeDisabled()

  // The box takes one range, so a list of two is no good either. An empty box is not a problem.
  await enter(user, rangeBox(), '10.64.60.0/24, 10.64.61.0/24')
  expect(screen.getByText(problem)).toBeInTheDocument()
  await enter(user, rangeBox(), '')
  expect(screen.queryByText(problem)).not.toBeInTheDocument()

  // One address is a range of one device.
  await enter(user, rangeBox(), ' 10.64.60.5 ')
  await user.click(selectButton())
  expect(screen.getByText('Selected 1 device in 10.64.60.5')).toBeInTheDocument()
  expect(screen.getByText('1 selected')).toBeInTheDocument()

  // A range with no device in it has nothing to select, and the selection is as it was.
  await enter(user, rangeBox(), '192.168.1.0/24')
  expect(screen.getByText('No devices found in 192.168.1.0/24')).toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  expect(screen.getByText('1 selected')).toBeInTheDocument()
})

test('previews how many devices a range holds before Select', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // An empty box has nothing to preview. (A count in front, as the preview has one: the hint in
  // the bar says "devices in the table" too.)
  expect(screen.queryByText(/\d devices? in /)).not.toBeInTheDocument()

  // A range says how many devices it holds, and nothing is selected yet.
  await enter(user, rangeBox(), RANGE)
  expect(screen.getByText('240 devices in 10.64.60.0/24')).toHaveAttribute('aria-live', 'polite')
  expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument()

  // One address holds one device. A range that is no good has its problem, and one with no device
  // in it says so.
  await enter(user, rangeBox(), ' 10.64.60.5 ')
  expect(screen.getByText('1 device in 10.64.60.5')).toBeInTheDocument()
  await enter(user, rangeBox(), 'banana')
  expect(screen.queryByText(/\d devices? in /)).not.toBeInTheDocument()
  expect(screen.getByText('Enter one range like 10.64.60.0/24 or one IP')).toBeInTheDocument()
  await enter(user, rangeBox(), '192.168.1.0/24')
  expect(screen.getByText('No devices found in 192.168.1.0/24')).toBeInTheDocument()

  // Select turns the preview into what was done.
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  expect(screen.queryByText('240 devices in 10.64.60.0/24')).not.toBeInTheDocument()
  expect(screen.getByText('Selected 240 devices in 10.64.60.0/24')).toBeInTheDocument()
})

test('selects the range on Enter in the box, as Select does', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // Enter adds the range to the selection and opens the page of its first device.
  await enter(user, rangeBox(), RANGE)
  await user.keyboard('{Enter}')
  expect(screen.getByText('240 selected')).toBeInTheDocument()
  expect(screen.getByText('Selected 240 devices in 10.64.60.0/24')).toBeInTheDocument()
  expect(screen.getByText('Showing 9,601–9,650 of 10,214')).toBeInTheDocument()

  // Where Select waits, Enter does nothing: for text that is no range, and for a range with no
  // device in it. The table stays on its page.
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  await enter(user, rangeBox(), 'banana')
  await user.keyboard('{Enter}')
  await enter(user, rangeBox(), '192.168.1.0/24')
  await user.keyboard('{Enter}')
  expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument()
  expect(screen.getByText('Showing 9,601–9,650 of 10,214')).toBeInTheDocument()
})

test('moves focus to the range box when the selection is cleared', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // Clear selection hides the bar, and the button that had focus with it, so focus goes to the
  // range box, where a new selection can be started from.
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(rangeBox()).toHaveFocus()
})

test('applies bulk actions to the selection', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const pollingPicker = () => screen.getByLabelText('Polling interval')
  const press = (name: string) => user.click(screen.getByRole('button', { name }))

  // Two routers are selected, and the bar over the table counts them.
  await user.click(rowBox(ROUTER_1))
  await user.click(rowBox(ROUTER_2))
  expect(screen.getByText('2 selected')).toBeInTheDocument()
  const [first, second] = bodyRows()
  expect(lastThree(first)).toEqual(['SNMP', '60 s', 'Ready'])

  // Ping only reaches both rows, and the Show list counts them.
  await press('Monitor with Ping only')
  expect(lastThree(first)).toEqual(['Ping only', '60 s', 'Ready'])
  expect(lastThree(second)).toEqual(['Ping only', '60 s', 'Ready'])
  expect(optionsOf(showPicker())).toContain('Ping only (2)')
  expect(optionsOf(showPicker())).toContain('SNMP (9,868)')

  // The interval is the devices' own. It reads so, and the selection stays for the next action.
  expect(optionsOf(pollingPicker())).toEqual(['Profile default', '30 s', '60 s', '120 s', '300 s'])
  await user.selectOptions(pollingPicker(), '120 s')
  await press('Set')
  expect(lastThree(first)).toEqual(['Ping only', '120 s · device', 'Ready'])
  expect(lastThree(second)).toEqual(['Ping only', '120 s · device', 'Ready'])
  expect(screen.getByText('2 selected')).toBeInTheDocument()

  // Ignore takes them out of monitoring. Monitoring with SNMP puts them back, at the interval they
  // were given, and the profile default gives the interval back to the profile.
  await press('Ignore')
  expect(lastThree(first)).toEqual(['—', '—', 'Ignored'])
  expect(optionsOf(showPicker())).toContain('Ignored (2)')
  await press('Monitor with SNMP')
  expect(lastThree(first)).toEqual(['SNMP', '120 s · device', 'Ready'])
  await user.selectOptions(pollingPicker(), 'Profile default')
  await press('Set')
  expect(lastThree(first)).toEqual(['SNMP', '60 s', 'Ready'])
  expect(lastThree(second)).toEqual(['SNMP', '60 s', 'Ready'])
  expect(screen.getByText('2 selected')).toBeInTheDocument()

  // Clear selection takes the bar away and unticks the rows.
  await press('Clear selection')
  expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Ignore' })).not.toBeInTheDocument()
  expect(rowBox(ROUTER_1)).not.toBeChecked()
})

test('says what a bulk action did in the bar, after the actions', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const press = (name: string) => user.click(screen.getByRole('button', { name }))
  const pollingPicker = () => screen.getByLabelText('Polling interval')

  // The line is the last thing in the bar, a live region that is in the page from the start with
  // nothing in it, though there is no one selected and the bar holds the hint.
  const line = bulkBar().lastElementChild as HTMLElement
  expect(line).toHaveAttribute('aria-live', 'polite')
  expect(line).toBeEmptyDOMElement()

  // Each action says what it did to the 240 devices of the range (the 232 of the stores and their 8
  // cameras), and the next one replaces it.
  // The line stands in the bar, after the buttons of the actions.
  await enter(user, rangeBox(), RANGE)
  await press('Select')
  await press('Ignore')
  expect(bulkBar()).toContainElement(line)
  for (const name of BAR_BUTTONS) {
    const button = screen.getByRole('button', { name })
    expect(button.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
  expect(line).toHaveTextContent(/^240 devices ignored$/)
  await press('Monitor with Ping only')
  expect(line).toHaveTextContent(/^240 devices set to Ping only$/)
  await press('Monitor with SNMP')
  expect(line).toHaveTextContent(/^240 devices set to SNMP$/)
  await user.selectOptions(pollingPicker(), '120 s')
  await press('Set')
  expect(line).toHaveTextContent(/^Polling set to 120 s for 240 devices$/)
  await user.selectOptions(pollingPicker(), 'Profile default')
  await press('Set')
  expect(line).toHaveTextContent(/^Polling back to the profile default for 240 devices$/)

  // Clear selection takes the line away with the selection it was about.
  await press('Clear selection')
  expect(line).toBeEmptyDOMElement()
})

test('clears the line when the selection changes, and not while it stays as it is', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const press = (name: string) => user.click(screen.getByRole('button', { name }))
  const line = bulkBar().lastElementChild as HTMLElement

  // Two routers are selected. An action leaves the selection as it is, and so the line it wrote.
  await user.click(rowBox(ROUTER_1))
  await user.click(rowBox(ROUTER_2))
  await press('Ignore')
  expect(line).toHaveTextContent(/^2 devices ignored$/)
  await press('Monitor with SNMP')
  expect(line).toHaveTextContent(/^2 devices set to SNMP$/)

  // A box in the table changes the selection, taking one off or putting one on. That clears the
  // line while others are still selected, as it was said of a selection that is gone.
  await user.click(rowBox(ROUTER_2))
  expect(screen.getByText('1 selected')).toBeInTheDocument()
  expect(line).toBeEmptyDOMElement()
  await press('Ignore')
  expect(line).toHaveTextContent(/^1 device ignored$/)
  await user.click(rowBox(ROUTER_2))
  expect(screen.getByText('2 selected')).toBeInTheDocument()
  expect(line).toBeEmptyDOMElement()

  // Select by range works the same. A range that is all selected already changes nothing, so the
  // line stays. One more device in it is a change.
  await press('Clear selection')
  await enter(user, rangeBox(), RANGE)
  await press('Select')
  await press('Ignore')
  expect(line).toHaveTextContent(/^240 devices ignored$/)
  expect(selectButton()).toBeEnabled()
  await press('Select')
  expect(line).toHaveTextContent(/^240 devices ignored$/)
  await enter(user, rangeBox(), '10.10.24.1')
  await press('Select')
  expect(screen.getByText('241 selected')).toBeInTheDocument()
  expect(line).toBeEmptyDOMElement()
})

test('shows a hint in the bar until something is selected, and then the actions', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // The hint says what the bar is for, in the muted colour, and the buttons are not there to be
  // reached or pressed. The count is a live region with nothing in it, in the page from the start.
  const hint = screen.getByText(HINT)
  expect(bulkBar()).toContainElement(hint)
  expect(hint).toBeVisible()
  expect(hint).toHaveStyle({ color: 'var(--muted)' })
  for (const name of BAR_BUTTONS) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  }
  expect(screen.queryByLabelText('Polling interval')).not.toBeInTheDocument()
  const count = bulkBar().querySelector('[aria-live="polite"]')
  expect(count).toBeEmptyDOMElement()

  // Selecting puts the actions in place of the hint, and fills the count that was already there,
  // the one a screen reader is listening to.
  await user.click(rowBox(ROUTER_1))
  expect(screen.queryByText(HINT)).not.toBeInTheDocument()
  for (const name of BAR_BUTTONS) {
    expect(screen.getByRole('button', { name })).toBeVisible()
  }
  expect(screen.getByLabelText('Polling interval')).toBeVisible()
  expect(count).toHaveTextContent(/^1 selected$/)
  expect(bulkBar().querySelector('[aria-live="polite"]')).toBe(count)

  // Clearing brings the hint back, takes the buttons away and empties the same count.
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(screen.getByText(HINT)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Ignore' })).not.toBeInTheDocument()
  expect(count).toBeEmptyDOMElement()
  expect(bulkBar().querySelector('[aria-live="polite"]')).toBe(count)
})

test('keeps the bar one row high, the same with the hint as with the actions', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const row = () => bulkBar().firstElementChild as HTMLElement

  // The table must not move when the first device is selected or the last is cleared. A height
  // cannot be measured here, so the row of the hint and the row of the actions are held to the
  // one minimum height, which is the height of the bar's row.
  const height = row().style.minHeight
  expect(height).toMatch(/^\d+px$/)
  await user.click(rowBox(ROUTER_1))
  expect(row().style.minHeight).toBe(height)
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(row().style.minHeight).toBe(height)
})

test('starts the polling interval at Profile default each time the bar comes back', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const pollingPicker = () => screen.getByLabelText('Polling interval')

  // The bar stays in the page while nothing is selected, but what was picked for one selection is
  // not carried over to the next.
  await user.click(rowBox(ROUTER_1))
  await user.selectOptions(pollingPicker(), '120 s')
  expect(pollingPicker()).toHaveValue('120')
  await user.click(screen.getByRole('button', { name: 'Clear selection' }))
  await user.click(rowBox(ROUTER_1))
  expect(pollingPicker()).toHaveValue('')
})

test('goes back to page 1 on a new search or Show value', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const pageSeven = async () => {
    for (let i = 0; i < 6; i++) await user.click(nextButton())
    expect(screen.getByText('Showing 301–350 of 10,214')).toBeInTheDocument()
  }

  // Six pages in, a search shows the first page of what it finds. Staying on page 7 would show
  // the end of 60 devices.
  await pageSeven()
  await enter(user, search(), 'kiosk')
  expect(screen.getByText('Showing 1–50 of 60')).toBeInTheDocument()

  // A new Show value does the same, with 118 devices to show.
  await enter(user, search(), '')
  await pageSeven()
  await user.selectOptions(showPicker(), 'Building profile (118)')
  expect(screen.getByText('Showing 1–50 of 118')).toBeInTheDocument()
})

test('keeps the selection when a rule excludes selected rows', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  await user.click(rowBox(ROUTER_1))
  await user.click(rowBox(ROUTER_2))

  // A rule for the first router's address. Its row is excluded, naming the rule, and both stay
  // selected.
  await enter(user, screen.getByLabelText('Range'), '10.10.24.1')
  await user.click(screen.getByRole('button', { name: 'Add rule' }))
  const [first, second] = bodyRows()
  expect(lastThree(first)).toEqual(['—', '—', 'Excluded'])
  expect(within(first).getByText('Excluded')).toHaveAttribute(
    'title', 'Excluded by Range 10.10.24.1',
  )
  expect(lastThree(second)).toEqual(['SNMP', '60 s', 'Ready'])
  expect(screen.getByText('2 selected')).toBeInTheDocument()
  expect(rowBox(ROUTER_1)).toBeChecked()
  expect(rowBox(ROUTER_2)).toBeChecked()
  expect(optionsOf(showPicker())).toContain('Excluded (345)') // the sample's 344, and this one

  // A bulk action reaches the excluded router too. It is kept for it, and shows once the rule goes.
  await user.click(screen.getByRole('button', { name: 'Monitor with Ping only' }))
  expect(getState().review.settings['dev-1']).toEqual({ mode: 'ping', pollingSeconds: null })
  expect(lastThree(first)).toEqual(['—', '—', 'Excluded'])
  expect(lastThree(second)).toEqual(['Ping only', '60 s', 'Ready'])
  await user.click(screen.getByRole('button', { name: 'Remove Range 10.10.24.1' }))
  expect(lastThree(first)).toEqual(['Ping only', '60 s', 'Ready'])
  expect(screen.getByText('2 selected')).toBeInTheDocument()
})

test('says so when nothing matches, and keeps the selection', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  await user.click(rowBox(ROUTER_1))

  // No kiosk is still building its profile. The line is in place of the table, and the toolbar and
  // the bar stay, so the search can be changed.
  await enter(user, search(), 'kiosk')
  await user.selectOptions(showPicker(), 'Building profile (118)')
  expect(screen.getByText('No devices match.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText('1 selected')).toBeInTheDocument()

  // The router out of sight is still selected when the table comes back.
  await enter(user, search(), '')
  await user.selectOptions(showPicker(), 'All devices (10,214)')
  expect(rowBox(ROUTER_1)).toBeChecked()
})

test('adds each pick to the selection and never replaces it', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  // The first device of page 2.
  const { hostname } = deviceRows(getState(), '', 'all')[50]

  // The header box selects the 50 on the page, and a box on the next page adds one more.
  await user.click(pageBox())
  expect(screen.getByText('50 selected')).toBeInTheDocument()
  await user.click(nextButton())
  expect(pageBoxState()).toBe('none')
  await user.click(rowBox(hostname))
  expect(screen.getByText('51 selected')).toBeInTheDocument()
  expect(pageBoxState()).toBe('some')

  // Page 1 is as it was. Its header box clears that page alone.
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(pageBoxState()).toBe('all')
  await user.click(pageBox())
  expect(screen.getByText('1 selected')).toBeInTheDocument()

  // A range adds its devices to what is selected.
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  expect(screen.getByText('241 selected')).toBeInTheDocument() // 1, and the 240 of the range
})

test('never shows an empty page when the rows run short', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const press = (name: string) => user.click(screen.getByRole('button', { name }))

  // The 232 devices of the range are monitored with ping only, and listed on 5 pages by Show.
  await enter(user, rangeBox(), RANGE)
  await press('Select')
  await press('Monitor with Ping only')
  await user.selectOptions(showPicker(), 'Ping only (232)')
  for (let i = 0; i < 4; i++) await user.click(nextButton())
  expect(screen.getByText('Showing 201–232 of 232')).toBeInTheDocument()

  // The last 32 go back to SNMP, and leave the list with 200 on 4 pages. The page that was open is
  // gone, so the last one shows in its place, and Previous goes on from there.
  await press('Clear selection')
  await user.click(pageBox())
  expect(screen.getByText('32 selected')).toBeInTheDocument()
  await press('Monitor with SNMP')
  expect(screen.getByText('Showing 151–200 of 200')).toBeInTheDocument()
  await press('Previous')
  expect(screen.getByText('Showing 101–150 of 200')).toBeInTheDocument()
})

test('follows the rows to the last page, and stays there when they grow back', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const press = (name: string) => user.click(screen.getByRole('button', { name }))

  // The 232 devices of the range are listed by Show on 5 pages, with the fifth open.
  await enter(user, rangeBox(), RANGE)
  await press('Select')
  await press('Monitor with Ping only')
  await user.selectOptions(showPicker(), 'Ping only (232)')
  for (let i = 0; i < 4; i++) await user.click(nextButton())
  expect(screen.getByText('Showing 201–232 of 232')).toBeInTheDocument()

  // The last 32 leave the list, so page 4 is the last, and it shows. When the 32 are back the table
  // is still on page 4. It does not go to page 5 by itself, as it would if page 5 were kept.
  await press('Clear selection')
  await user.click(pageBox())
  await press('Monitor with SNMP')
  expect(screen.getByText('Showing 151–200 of 200')).toBeInTheDocument()
  await press('Monitor with Ping only')
  expect(screen.getByText('Showing 151–200 of 232')).toBeInTheDocument()

  // With no row left the one page there is, page 1, is the page kept, so the list opens on page 1
  // when the devices return, and not on the page it was on before.
  await press('Select')
  await user.click(nextButton())
  await user.click(nextButton())
  expect(screen.getByText('Showing 101–150 of 232')).toBeInTheDocument()
  await press('Monitor with SNMP')
  expect(screen.getByText('No devices match.')).toBeInTheDocument()
  await press('Monitor with Ping only')
  expect(screen.getByText('Showing 1–50 of 232')).toBeInTheDocument()
})
