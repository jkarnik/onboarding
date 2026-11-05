import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { deviceRows } from '../logic/deviceRows'
import type { DeviceRow } from '../logic/deviceRows'
import { setMonitorMode } from '../logic/devices'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { addExclusionRule } from '../logic/exclusions'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { DevicesTable } from './DevicesTable'

beforeEach(() => localStorage.clear())

const RANGE = '10.64.60.0/24'

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found.
function discovered() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// Every row of the demo's table, in the order the devices were found.
const allRows = () => deviceRows(getState(), '', 'all')

// Puts the table on a page with the devices in `selected` ticked. Hands back the two callbacks to
// watch, and a way to take the table off the page, for a test that looks at more than one.
function renderTable(
  rows: readonly DeviceRow[],
  { page = 1, selected = [] }: { page?: number; selected?: string[] } = {},
) {
  const onPage = vi.fn()
  const onSelect = vi.fn()
  const { unmount } = render(
    <DevicesTable
      rows={rows}
      page={page}
      onPage={onPage}
      selected={new Set(selected)}
      onSelect={onSelect}
    />,
  )
  return { onPage, onSelect, unmount }
}

// 10,214 devices at 50 a page.
const LAST_PAGE = 205

// A table on the page that Previous and Next turn, as the screen that holds it keeps one, starting
// on `first`. The button outside the table jumps to the last page, so a test can change the page
// while the focus is somewhere else.
function PagedTable({ rows, first }: { rows: readonly DeviceRow[]; first: number }) {
  const [page, setPage] = useState(first)
  return (
    <>
      <button type="button" onClick={() => setPage(LAST_PAGE)}>Jump to the end</button>
      <DevicesTable
        rows={rows}
        page={page}
        onPage={setPage}
        selected={new Set()}
        onSelect={() => {}}
      />
    </>
  )
}

const devicesTable = () => screen.getByRole('table', { name: 'Devices' })
const previousButton = () => screen.getByRole('button', { name: 'Previous' })
const nextButton = () => screen.getByRole('button', { name: 'Next' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(devicesTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

// The cells of a body row: the box first, then one for each column.
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

// What a body row shows, cell by cell.
const textsOf = (row: HTMLElement) => cellsOf(row).map((cell) => cell.textContent)

test('shows a page of devices', () => {
  discovered()
  renderTable(allRows())

  // The box over the column of boxes has no text of its own.
  const headers = within(devicesTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    '', 'Name', 'IP', 'Vendor / model', 'Profile', 'Monitoring', 'Polling', 'Status',
  ])

  const rows = bodyRows()
  expect(rows).toHaveLength(50)
  expect(textsOf(rows[0])).toEqual([
    '', 'NY-NYC-HQ01-RTR1', '10.10.24.1', 'Cisco ISR4451-X', 'Cisco ISR 4000 routers',
    'SNMP', '60 s', 'Ready',
  ])
  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()

  // Fixed columns and one line to a cell, with the whole text in the cell's title.
  expect(devicesTable().style.tableLayout).toBe('fixed')
  for (const cell of cellsOf(rows[0]).slice(1)) {
    expect(cell).toHaveAttribute('title', cell.textContent)
  }
})

test('pages', async () => {
  const user = userEvent.setup()
  discovered()
  const rows = allRows()
  const previous = () => screen.getByRole('button', { name: 'Previous' })
  const next = () => screen.getByRole('button', { name: 'Next' })

  // The first page has nothing before it, and Next asks for page 2.
  const first = renderTable(rows)
  expect(previous()).toBeDisabled()
  expect(next()).toBeEnabled()
  await user.click(next())
  expect(first.onPage.mock.calls).toEqual([[2]])
  first.unmount()

  // A page in the middle goes both ways.
  const middle = renderTable(rows, { page: 3 })
  expect(screen.getByText('Showing 101–150 of 10,214')).toBeInTheDocument()
  await user.click(previous())
  await user.click(next())
  expect(middle.onPage.mock.calls).toEqual([[2], [4]])
  middle.unmount()

  // The last page is the 205th, with 14 devices on it and nothing after it.
  const last = renderTable(rows, { page: 205 })
  expect(bodyRows()).toHaveLength(14)
  expect(screen.getByText('Showing 10,201–10,214 of 10,214')).toBeInTheDocument()
  expect(next()).toBeDisabled()
  await user.click(previous())
  expect(last.onPage.mock.calls).toEqual([[204]])
  last.unmount()

  // A page past the end shows the last one, and Previous goes back from there.
  const past = renderTable(rows, { page: 999 })
  expect(screen.getByText('Showing 10,201–10,214 of 10,214')).toBeInTheDocument()
  expect(next()).toBeDisabled()
  await user.click(previous())
  expect(past.onPage.mock.calls).toEqual([[204]])
  past.unmount()

  // A list of one page has no way on in either direction.
  renderTable(rows.slice(0, 20))
  expect(screen.getByText('Showing 1–20 of 20')).toBeInTheDocument()
  expect(previous()).toBeDisabled()
  expect(next()).toBeDisabled()
})

test('selects a row and a page', async () => {
  const user = userEvent.setup()
  discovered()
  const rows = allRows()
  const idsOf = (from: number, to: number) => rows.slice(from, to).map((row) => row.id)
  const pageIds = idsOf(0, 50)
  const rowBox = () => screen.getByRole('checkbox', { name: 'Select NY-NYC-HQ01-RTR1' })
  const pageBox = () => screen.getByRole('checkbox', { name: 'Select all on this page' })

  // Nothing selected: a row's box selects that device, the header box the 50 on the page.
  const none = renderTable(rows)
  expect(rowBox()).not.toBeChecked()
  expect(pageBox()).not.toBeChecked()
  expect(pageBox()).not.toBePartiallyChecked()
  await user.click(rowBox())
  await user.click(pageBox())
  expect(none.onSelect.mock.calls).toEqual([[['dev-1'], true], [pageIds, true]])
  none.unmount()

  // One selected: its box is ticked and the header box partly. Its box clears it, and the header
  // box selects the rest of the page.
  const one = renderTable(rows, { selected: ['dev-1'] })
  expect(rowBox()).toBeChecked()
  expect(pageBox()).toBePartiallyChecked()
  expect(pageBox()).not.toBeChecked()
  await user.click(rowBox())
  await user.click(pageBox())
  expect(one.onSelect.mock.calls).toEqual([[['dev-1'], false], [pageIds, true]])
  one.unmount()

  // The whole page selected: the header box is ticked, and clicking it clears the page.
  const all = renderTable(rows, { selected: pageIds })
  expect(pageBox()).toBeChecked()
  expect(pageBox()).not.toBePartiallyChecked()
  await user.click(pageBox())
  expect(all.onSelect.mock.calls).toEqual([[pageIds, false]])
  all.unmount()

  // A selection that runs over two pages: each page's header box counts only its own devices.
  const spanning = idsOf(45, 55)
  const firstPage = renderTable(rows, { selected: spanning })
  expect(pageBox()).toBePartiallyChecked()
  firstPage.unmount()
  const secondPage = renderTable(rows, { page: 2, selected: spanning })
  expect(pageBox()).toBePartiallyChecked()
  secondPage.unmount()

  // Page 2 held entirely by the selection ticks its header box, and page 1 shows none of it.
  const held = idsOf(50, 100)
  const full = renderTable(rows, { page: 2, selected: held })
  expect(pageBox()).toBeChecked()
  full.unmount()
  renderTable(rows, { selected: held })
  expect(pageBox()).not.toBeChecked()
  expect(pageBox()).not.toBePartiallyChecked()
})

test('mutes excluded rows and names the rule', () => {
  discovered()
  // The first device is ignored, and a rule removes the 232 devices in a range.
  updateState((s) => setMonitorMode(addExclusionRule(s, 'range', RANGE), ['dev-1'], 'ignored'))

  // An ignored row is muted, with no rule to name. A row that is ready is not muted.
  const everyone = renderTable(allRows())
  const [ignored, ready] = bodyRows()
  expect(textsOf(ignored)).toEqual([
    '', 'NY-NYC-HQ01-RTR1', '10.10.24.1', 'Cisco ISR4451-X', 'Cisco ISR 4000 routers',
    '—', '—', 'Ignored',
  ])
  expect(ignored.style.color).toBe('var(--muted)')
  expect(cellsOf(ignored)[7]).toHaveAttribute('title', 'Ignored')
  expect(ready.style.color).toBe('')
  expect(cellsOf(ready)[7]).toHaveAttribute('title', 'Ready')
  everyone.unmount()

  // An excluded row is muted, and its status names the rule that removes it.
  renderTable(deviceRows(getState(), '', 'excluded'))
  const excluded = bodyRows()
  expect(excluded).toHaveLength(50)
  for (const row of excluded) {
    expect(row.style.color).toBe('var(--muted)')
    expect(textsOf(row).slice(5)).toEqual(['—', '—', 'Excluded'])
    expect(cellsOf(row)[7]).toHaveAttribute('title', 'Excluded by Range 10.64.60.0/24')
  }
})

test('says when nothing matches', () => {
  renderTable([])

  expect(screen.getByText('No devices match.')).toBeInTheDocument()
  // With no rows there is nothing to page through, so there is no table and no pager.
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Previous' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
  expect(screen.queryByText(/^Showing/)).not.toBeInTheDocument()
})

test('does not mute a row that is building its profile', () => {
  discovered()
  renderTable(deviceRows(getState(), '', 'building'))

  // The profile is on its way, so the device is monitored: its row is as loud as a ready one.
  const rows = bodyRows()
  expect(rows).toHaveLength(50)
  for (const row of rows) {
    expect(cellsOf(row)[7].textContent).toBe('Building profile')
    expect(cellsOf(row)[7]).toHaveAttribute('title', 'Building profile')
    expect(row.style.color).toBe('')
  }
})

test('gives the Status column room for Building profile', () => {
  discovered()
  renderTable(allRows())

  // jsdom can't measure text, so this pins the widths. At 12% of a 1,000 px table the column has
  // 100 px for text once its padding is out, and the longest status needs about 90. The widths must
  // add up to 100%, or a browser squeezes every column to make them.
  const widths = within(devicesTable())
    .getAllByRole('columnheader')
    .map((header) => parseFloat(header.style.width))
  expect(widths).toHaveLength(8)
  expect(widths.reduce((sum, width) => sum + width, 0)).toBe(100)
  expect(widths[7]).toBeGreaterThanOrEqual(12)
})

test('announces the range it shows', () => {
  discovered()
  renderTable(allRows())

  // A polite live region, read whole: a page turn changes only some digits of the line.
  const showing = screen.getByText('Showing 1–50 of 10,214')
  expect(showing).toHaveAttribute('aria-live', 'polite')
  expect(showing).toHaveAttribute('aria-atomic', 'true')
})

test('hands the focus to Previous when Next reaches the last page', async () => {
  const user = userEvent.setup()
  discovered()
  render(<PagedTable rows={allRows()} first={LAST_PAGE - 1} />)

  // Next has nowhere to go from the last page, and a button that is disabled can't keep the focus.
  await user.click(nextButton())

  expect(screen.getByText('Showing 10,201–10,214 of 10,214')).toBeInTheDocument()
  expect(nextButton()).toBeDisabled()
  expect(previousButton()).toHaveFocus()
})

test('hands the focus to Next when Previous reaches the first page', async () => {
  const user = userEvent.setup()
  discovered()
  render(<PagedTable rows={allRows()} first={2} />)

  await user.click(previousButton())

  expect(screen.getByText('Showing 1–50 of 10,214')).toBeInTheDocument()
  expect(previousButton()).toBeDisabled()
  expect(nextButton()).toHaveFocus()
})

test('leaves the focus alone when it is not on the button that ran out', async () => {
  const user = userEvent.setup()
  discovered()
  render(<PagedTable rows={allRows()} first={3} />)

  // In the middle both buttons stay enabled, so Next keeps the focus it was given by the click.
  await user.click(nextButton())
  expect(nextButton()).toBeEnabled()
  expect(nextButton()).toHaveFocus()

  // Next runs out of pages while the focus is on another button: it stays there.
  const jump = screen.getByRole('button', { name: 'Jump to the end' })
  await user.click(jump)
  expect(nextButton()).toBeDisabled()
  expect(jump).toHaveFocus()
})
