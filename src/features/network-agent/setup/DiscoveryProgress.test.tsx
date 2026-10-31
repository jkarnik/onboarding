import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { DiscoveryProgress } from './DiscoveryProgress'

beforeEach(() => localStorage.clear())

// A demo in setup with the presenter's sample in step 2, discovery started and `ticks` ticks in.
function discovering(ticks: number) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advanceDiscovery)
}

const bar = () => screen.getByRole('progressbar', { name: 'Discovery progress' })

// The value shown beside a count's label.
const countOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent

const devicesTable = () => screen.getByRole('table', { name: 'Devices found' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(devicesTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

// What a row shows, cell by cell.
const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

test('shows the bar, time left and workers mid-way', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(bar()).toHaveAttribute('aria-valuenow', '50')
  expect(screen.getByText('About 45 min left · 96 workers in use')).toBeInTheDocument()
})

test('shows the five running counts', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(countOf('IPs scanned')).toBe('98,304 of 196,608')
  expect(countOf('Responding')).toBe('5,206')
  expect(countOf('Reachable over SNMP')).toBe('4,935')
  expect(countOf('Identified')).toBe('4,865')
  expect(countOf('Unrecognized')).toBe('70')
})

test('puts the five counts in the order a device passes them', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  // Each tile is a term over its value, so the terms read in the order the tiles sit.
  const labels = screen.getAllByRole('term').map((term) => term.textContent)
  expect(labels).toEqual(['IPs scanned', 'Responding', 'Reachable over SNMP', 'Identified', 'Unrecognized'])
})

test('lists the newest devices first', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(screen.getByRole('heading', { level: 3, name: 'Found so far' })).toBeInTheDocument()
  expect(screen.getByText('4,935 devices')).toHaveStyle({ color: 'var(--muted)' })
  const columns = within(devicesTable()).getAllByRole('columnheader')
  expect(columns.map((column) => column.textContent)).toEqual(['Name', 'IP', 'Vendor / model', 'Profile'])

  const rows = bodyRows()
  expect(rows).toHaveLength(8)
  const cells = cellsOf(rows[0])
  expect(cells.map((cell) => cell.textContent)).toEqual([
    'OR-PDX-STR129-AP4', '10.64.9.88', 'RUCKUS R650', 'Ruckus R-series access points',
  ])
  // A profile that is known is not flagged.
  expect(cells[3]).not.toHaveStyle({ color: 'var(--amber)' })
})

test('heads the list Found so far while it runs and Found once it is done', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  const heading = (name: string) => screen.queryByRole('heading', { level: 3, name })
  expect(heading('Found so far')).toBeInTheDocument()
  expect(heading('Found')).not.toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(heading('Found')).toBeInTheDocument()
  expect(heading('Found so far')).not.toBeInTheDocument()
})

test('marks a profile still being built', () => {
  // Only discovery ticks, so no draft has moved: the router's profile is still being built.
  discovering(22)
  render(<DiscoveryProgress />)

  const cells = cellsOf(bodyRows()[0])
  expect(cells.map((cell) => cell.textContent)).toEqual([
    'CA-SFO-STR105-LTE1', '10.64.3.5', 'Northlink LTE-200', 'Building a profile automatically',
  ])
  expect(cells[3]).toHaveStyle({ color: 'var(--amber)' })
})

test('keeps every body cell on one line, with its full text in the title', () => {
  // At tick 10 the newest row is a data-center PDU, whose name and vendor / model are among the
  // longest in the sample: the kind of row that used to wrap onto two lines.
  discovering(10)
  render(<DiscoveryProgress />)

  expect(cellsOf(bodyRows()[0]).map((cell) => cell.textContent)).toEqual([
    'TX-DAL-DC01-PDU185', '10.10.9.39', 'Server Technology Switched PRO2 PDU', 'Server Technology PRO2 PDUs',
  ])
  for (const row of bodyRows()) {
    for (const cell of cellsOf(row)) {
      expect(cell).toHaveAttribute('title', cell.textContent ?? '')
      expect(cell).toHaveStyle({ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' })
    }
  }
})

test('keeps the columns at the same widths however long the rows are', () => {
  discovering(10)
  render(<DiscoveryProgress />)

  expect(devicesTable()).toHaveStyle({ tableLayout: 'fixed', fontSize: '13px' })
  const widths = within(devicesTable()).getAllByRole('columnheader').map((column) => column.style.width)
  expect(widths).toEqual(['30%', '16%', '27%', '27%'])
})

test('sets the numbers that tick in tabular figures so they do not shift', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  const tabular = { fontVariantNumeric: 'tabular-nums' }
  for (const label of ['IPs scanned', 'Responding', 'Reachable over SNMP', 'Identified', 'Unrecognized']) {
    expect(screen.getByText(label).nextElementSibling).toHaveStyle(tabular)
  }
  expect(screen.getByText('About 45 min left · 96 workers in use')).toHaveStyle(tabular)
  expect(screen.getByText('4,935 devices')).toHaveStyle(tabular)
})

test('says Finished at the end', () => {
  discovering(0)
  updateState(skipDiscovery)
  render(<DiscoveryProgress />)

  // The caption is the word alone: nothing left to wait for, and no workers running.
  expect(screen.getByText('Finished')).toBeInTheDocument()
  expect(screen.queryByText(/workers in use/)).not.toBeInTheDocument()
  expect(bar()).toHaveAttribute('aria-valuenow', '100')
  expect(countOf('IPs scanned')).toBe('196,608 of 196,608')
  expect(countOf('Responding')).toBe('10,412')
  expect(countOf('Reachable over SNMP')).toBe('9,870')
  expect(countOf('Identified')).toBe('9,752')
  expect(countOf('Unrecognized')).toBe('118')
  expect(cellsOf(bodyRows()[0]).map((cell) => cell.textContent)).toEqual([
    'lab_phone_42', '10.64.60.250', 'Poly VVX 450', 'Poly VVX phones',
  ])
})

test('says when nothing is found yet, or nothing answered', () => {
  discovering(0)
  render(<DiscoveryProgress />)

  expect(screen.getByText('No devices found yet.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()

  // A scan of a range that holds no device ends with nothing found.
  act(() => {
    updateState((s) => setTargetsText(s, '10.200.0.0/16'))
    updateState(startDiscovery)
    updateState(skipDiscovery)
  })

  expect(screen.getByText('No devices answered in these ranges.')).toBeInTheDocument()
  expect(screen.queryByText('No devices found yet.')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('fills the bar in blue and lets its width ease', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(bar().firstElementChild).toHaveStyle({
    width: '50%', background: 'var(--blue)', transition: 'width 0.4s',
  })
})

test('moves along as the simulation ticks', () => {
  discovering(0)
  render(<DiscoveryProgress />)

  expect(bar()).toHaveAttribute('aria-valuenow', '0')
  expect(countOf('Responding')).toBe('0')

  act(() => {
    for (let i = 0; i < 30; i++) updateState(advanceDiscovery)
  })

  expect(bar()).toHaveAttribute('aria-valuenow', '50')
  expect(countOf('Responding')).toBe('5,206')
  expect(bodyRows()).toHaveLength(8)
})

test('says one worker and one device in the singular', () => {
  // A single address is one worker's share, and the one device behind it is the whole result.
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState((s) => setTargetsText(s, '10.64.9.88'))
  updateState(startDiscovery)
  render(<DiscoveryProgress />)

  expect(screen.getByText('About 1 min left · 1 worker in use')).toBeInTheDocument()
  expect(screen.getByText('0 devices')).toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(screen.getByText('1 device')).toBeInTheDocument()
})
