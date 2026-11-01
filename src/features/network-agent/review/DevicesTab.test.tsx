import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { deviceRows } from '../logic/deviceRows'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { DevicesTab } from './DevicesTab'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'
const ROUTER_1 = 'NY-NYC-HQ01-RTR1'
const ROUTER_2 = 'NY-NYC-HQ01-RTR2'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 9,870 devices
// are found.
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
  expect(screen.getByText('Showing 1–50 of 9,870')).toBeInTheDocument()
  expect(search()).toHaveAttribute('placeholder', 'Name, IP, vendor, model or profile')
  expect(optionsOf(showPicker())).toEqual([
    'All devices (9,870)', 'SNMP (9,870)', 'Ping only (0)', 'Ignored (0)', 'Excluded (0)',
    'Building profile (118)',
  ])

  // A search keeps the devices with those letters in a column, and the counts of Show don't move.
  await enter(user, search(), 'kiosk')
  expect(screen.getByText('Showing 1–50 of 58')).toBeInTheDocument()
  expect(optionsOf(showPicker())[0]).toBe('All devices (9,870)')
  await enter(user, search(), '')
  expect(screen.getByText('Showing 1–50 of 9,870')).toBeInTheDocument()

  // Show keeps the devices with that status, and back to All gives them all again.
  await user.selectOptions(showPicker(), 'Building profile (118)')
  expect(screen.getByText('Showing 1–50 of 118')).toBeInTheDocument()
  await user.selectOptions(showPicker(), 'All devices (9,870)')
  expect(screen.getByText('Showing 1–50 of 9,870')).toBeInTheDocument()
})

test('selects by range across pages', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)

  // Nothing is typed: no complaint, nothing to select, and no bar for a selection.
  expect(rangeBox()).toHaveAttribute('placeholder', RANGE)
  expect(screen.queryByText(/^Enter /)).not.toBeInTheDocument()
  expect(selectButton()).toBeDisabled()
  expect(screen.queryByText(/ selected$/)).not.toBeInTheDocument()

  // The range adds its 232 devices to the selection, and the line under the box says so.
  await enter(user, rangeBox(), RANGE)
  expect(selectButton()).toBeEnabled()
  await user.click(selectButton())
  expect(screen.getByText('Selected 232 devices in 10.64.60.0/24')).toHaveAttribute(
    'aria-live', 'polite',
  )
  expect(screen.getByText('232 selected')).toBeInTheDocument()

  // The 232 are the last devices of the table. Searching for their addresses brings them together
  // with 228 others: 460 devices on 10 pages. The header box tells, page by page, how much of the
  // page is selected.
  await enter(user, search(), '10.64.6')
  expect(screen.getByText('Showing 1–50 of 460')).toBeInTheDocument()
  const pages: string[] = []
  for (let page = 1; page <= 10; page++) {
    pages.push(pageBoxState())
    if (page < 10) await user.click(nextButton())
  }
  expect(pages).toEqual(['none', 'none', 'none', 'none', 'some', 'all', 'all', 'all', 'all', 'all'])
  expect(screen.getByText('Showing 451–460 of 460')).toBeInTheDocument()

  // Every one of them stays selected through the paging and when the search goes.
  await enter(user, search(), '')
  expect(screen.getByText('232 selected')).toBeInTheDocument()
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

test('goes back to page 1 on a new search', async () => {
  const user = userEvent.setup()
  discovered()
  render(<DevicesTab />)
  const pageSeven = async () => {
    for (let i = 0; i < 6; i++) await user.click(nextButton())
    expect(screen.getByText('Showing 301–350 of 9,870')).toBeInTheDocument()
  }

  // Six pages in, a search shows the first page of what it finds. Staying on page 7 would show
  // the end of 58 devices.
  await pageSeven()
  await enter(user, search(), 'kiosk')
  expect(screen.getByText('Showing 1–50 of 58')).toBeInTheDocument()

  // A new Show value does the same, with 118 devices to show.
  await enter(user, search(), '')
  await pageSeven()
  await user.selectOptions(showPicker(), 'Building profile (118)')
  expect(screen.getByText('Showing 1–50 of 118')).toBeInTheDocument()

  // So does selecting a range.
  await user.selectOptions(showPicker(), 'All devices (9,870)')
  await pageSeven()
  await enter(user, rangeBox(), RANGE)
  await user.click(selectButton())
  expect(screen.getByText('Showing 1–50 of 9,870')).toBeInTheDocument()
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
  expect(optionsOf(showPicker())).toContain('Excluded (1)')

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
  await user.selectOptions(showPicker(), 'All devices (9,870)')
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
  expect(screen.getByText('233 selected')).toBeInTheDocument()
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
