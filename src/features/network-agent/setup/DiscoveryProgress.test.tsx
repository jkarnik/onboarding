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

test('says how discovery is split above the bar, and only the time left under it', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(bar()).toHaveAttribute('aria-valuenow', '50')
  const line = screen.getByText('Discovering 3 ranges · split across 4 containers to finish faster')
  expect(line).toHaveStyle({ color: 'var(--text)', fontSize: '14px', fontWeight: '600' })
  // The line is the panel's first, above the bar.
  expect(line.compareDocumentPosition(bar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByText(/^About .* left$/)).toBeInTheDocument()
  expect(screen.queryByText(/in use/)).not.toBeInTheDocument()
})

test('shows the five running counts', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(countOf('IPs scanned')).toBe('98,304 of 196,608')
  expect(countOf('Responding')).toBe('5,378')
  expect(countOf('Reachable over SNMP')).toBe('5,107')
  expect(countOf('Identified')).toBe('5,037')
})

test('counts the models with no profile yet in the last tile', () => {
  discovering(60)
  render(<DiscoveryProgress />)

  expect(countOf('No profile yet')).toBe('3 models')
  expect(screen.queryByText('Unrecognized')).not.toBeInTheDocument()
})

test('puts the five counts in the order a device passes them', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  // Each tile is a term over its value, so the terms read in the order the tiles sit.
  const labels = screen.getAllByRole('term').map((term) => term.textContent)
  expect(labels).toEqual(['IPs scanned', 'Responding', 'Reachable over SNMP', 'Identified', 'No profile yet'])
})

test('lists the newest devices first', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(screen.getByRole('heading', { level: 3, name: 'Found so far' })).toBeInTheDocument()
  expect(screen.getByText('5,107 devices')).toHaveStyle({ color: 'var(--muted)' })
  const columns = within(devicesTable()).getAllByRole('columnheader')
  expect(columns.map((column) => column.textContent)).toEqual(['Name', 'IP', 'Vendor / model', 'Profile'])

  const rows = bodyRows()
  expect(rows).toHaveLength(8)
  const cells = cellsOf(rows[0])
  expect(cells.map((cell) => cell.textContent)).toEqual([
    'TX-DAL-STR132-PRN1', '10.64.10.27', 'Zebra ZT411', 'Zebra ZT label printers',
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
  // Only discovery ticks, so no draft has moved: the PDU's profile is still being built. The 15th
  // tick is the one that ends on a device with no profile.
  discovering(15)
  render(<DiscoveryProgress />)

  const cells = cellsOf(bodyRows()[0])
  expect(cells.map((cell) => cell.textContent)).toEqual([
    'NJ-SEC-DC02-PDU3', '10.10.17.237', 'Voltrix PDU-24', 'Building a profile automatically',
  ])
  expect(cells[3]).toHaveStyle({ color: 'var(--amber)' })
})

test('keeps every body cell on one line, with its full text in the title', () => {
  // At tick 10 the newest row is a data-center PDU, whose name and vendor / model are among the
  // longest in the sample: the kind of row that used to wrap onto two lines.
  discovering(10)
  render(<DiscoveryProgress />)

  expect(cellsOf(bodyRows()[0]).map((cell) => cell.textContent)).toEqual([
    'TX-DAL-DC01-PDU242', '10.10.9.96', 'Server Technology Switched PRO2 PDU', 'Server Technology PRO2 PDUs',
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
  for (const label of ['IPs scanned', 'Responding', 'Reachable over SNMP', 'Identified', 'No profile yet']) {
    expect(screen.getByText(label).nextElementSibling).toHaveStyle(tabular)
  }
  expect(screen.getByText(/^About .* left$/)).toHaveStyle(tabular)
  expect(screen.getByText('5,107 devices')).toHaveStyle(tabular)
})

test('says Finished at the end', () => {
  discovering(0)
  updateState(skipDiscovery)
  render(<DiscoveryProgress />)

  // The caption is the word alone: nothing left to wait for, and the split line says it is done.
  expect(screen.getByText('Finished')).toBeInTheDocument()
  expect(screen.queryByText(/in use/)).not.toBeInTheDocument()
  expect(screen.getByText('Discovered 3 ranges')).toBeInTheDocument()
  expect(bar()).toHaveAttribute('aria-valuenow', '100')
  expect(countOf('IPs scanned')).toBe('196,608 of 196,608')
  expect(countOf('Responding')).toBe('10,756')
  expect(countOf('Reachable over SNMP')).toBe('10,214')
  expect(countOf('Identified')).toBe('10,096')
  expect(countOf('No profile yet')).toBe('3 models')
  expect(cellsOf(bodyRows()[0]).map((cell) => cell.textContent)).toEqual([
    'NY-NYC-LAB-AP16', '10.10.30.64', 'Aruba AP-515', 'Aruba 500 series access points',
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
  expect(countOf('Responding')).toBe('5,378')
  expect(bodyRows()).toHaveLength(8)
})

// A demo in setup with the sample in step 2 replaced by `targets`, discovery started.
function discoveringOnly(targets: string) {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState((s) => setTargetsText(s, targets))
  updateState(startDiscovery)
}

test('one container makes no split', () => {
  // A /24 is one container's share, so the line only says what is scanned.
  discoveringOnly('10.10.24.0/24')
  render(<DiscoveryProgress />)

  expect(screen.getByText('Discovering 1 range')).toBeInTheDocument()
  expect(screen.queryByText(/split across/)).not.toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(screen.getByText('Discovered 1 range')).toBeInTheDocument()
})

test('says one IP and one device in the singular', () => {
  // A single address is one IP, and the one device behind it is the whole result.
  discoveringOnly('10.64.9.88')
  render(<DiscoveryProgress />)

  expect(screen.getByText('Discovering 1 IP')).toBeInTheDocument()
  expect(screen.getByText('0 devices')).toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(screen.getByText('Discovered 1 IP')).toBeInTheDocument()
  expect(screen.getByText('1 device')).toBeInTheDocument()
})
