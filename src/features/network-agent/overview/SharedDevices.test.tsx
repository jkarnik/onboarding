import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import { alsoMonitoredBy, alsoMonitoredLine, sharedDeviceRows } from '../logic/sharedDevices'
import type { SharedDeviceRow } from '../logic/sharedDevices'
import { accountOf, labLive, liveOver } from '../logic/testStates'
import { SharedDevices } from './SharedDevices'

beforeEach(() => localStorage.clear())

const TABLE = 'Devices more than one agent monitors'

// Production's six shared devices as the sample has them with the Lab beside it: HQ01's four core
// switches, which the Lab monitors too, then the two DC02 routers an agent outside the setups polls.
// The sample's Never scan list is the lab, so Production never finds the lab's 64 devices to share.
function productionRows(): ReadonlyArray<Readonly<SharedDeviceRow>> {
  const production = liveOver(SAMPLE_TARGETS_TEXT, SAMPLE_NEVER_SCAN)
  const account = accountOf(production, labLive())
  return sharedDeviceRows(production, alsoMonitoredBy(account, 'setup-1'))
}

// `n` rows of one device each, for the lists that are longer than the sample's.
const manyRows = (n: number): Array<SharedDeviceRow> =>
  Array.from({ length: n }, (_, i) => ({
    id: `dev-${i}`, hostname: `SW-${i + 1}`, ip: `10.20.${Math.floor(i / 250)}.${(i % 250) + 1}`,
    alsoBy: 'Acme Retail – Lab',
  }))

const rowsOfTable = () => within(screen.getByRole('table', { name: TABLE })).getAllByRole('row').slice(1)
const cellsOf = (row: HTMLElement) =>
  within(row).getAllByRole('cell').map((cell) => cell.textContent)

test('the line says how many and that each sends the data once, with the list closed', () => {
  render(<SharedDevices rows={productionRows()} />)

  const line = '6 devices are also monitored by another agent · their data is sent once by each'
  expect(alsoMonitoredLine(6)).toBe(line)
  const button = screen.getByRole('button', { name: 'See them' })
  // The separator and the button are in one span that does not wrap, so they move to the next line
  // together where the line has no room for them.
  const together = button.parentElement as HTMLElement
  expect(together).toHaveStyle({ whiteSpace: 'nowrap' })
  expect(together.textContent).toBe(' · See them')
  expect(together.parentElement?.tagName).toBe('P')
  expect(together.parentElement?.textContent).toBe(`${line} · See them`)
  expect(button).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('See them lists each device with who else monitors it, and Hide them folds it', async () => {
  const user = userEvent.setup()
  render(<SharedDevices rows={productionRows()} />)

  await user.click(screen.getByRole('button', { name: 'See them' }))

  const hide = screen.getByRole('button', { name: 'Hide them' })
  expect(hide).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('button', { name: 'See them' })).not.toBeInTheDocument()
  const table = screen.getByRole('table', { name: TABLE })
  expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent))
    .toEqual(['Device', 'IP', 'Also monitored by'])
  expect(rowsOfTable().map(cellsOf)).toEqual([
    ['NY-NYC-HQ01-SW1', '10.10.24.9', 'Acme Retail – Lab'],
    ['NY-NYC-HQ01-SW2', '10.10.24.10', 'Acme Retail – Lab'],
    ['NY-NYC-HQ01-SW3', '10.10.24.11', 'Acme Retail – Lab'],
    ['NY-NYC-HQ01-SW4', '10.10.24.12', 'Acme Retail – Lab'],
    ['NJ-SEC-DC02-RTR1', '10.10.16.1', 'An agent outside your setups'],
    ['NJ-SEC-DC02-RTR2', '10.10.16.2', 'An agent outside your setups'],
  ])
  // The button names what it opens.
  const region = document.getElementById(hide.getAttribute('aria-controls') ?? '')
  expect(region).toContainElement(table)

  await user.click(hide)

  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'See them' })).toHaveAttribute('aria-expanded', 'false')
})

test('a name that starts the sentence is capitalized, and one in the middle keeps its case', async () => {
  const user = userEvent.setup()
  const rows = [
    { id: 'a', hostname: 'A-1', ip: '10.0.0.1', alsoBy: 'Acme Retail – Lab and an agent outside your setups' },
    { id: 'b', hostname: 'B-1', ip: '10.0.0.2', alsoBy: 'an agent outside your setups' },
  ]
  render(<SharedDevices rows={rows} />)

  await user.click(screen.getByRole('button', { name: 'See them' }))

  expect(rowsOfTable().map((row) => cellsOf(row)[2])).toEqual([
    'Acme Retail – Lab and an agent outside your setups', 'An agent outside your setups',
  ])
})

test('one device: is, its, and See it', async () => {
  const user = userEvent.setup()
  render(<SharedDevices rows={productionRows().slice(0, 1)} />)

  const button = screen.getByRole('button', { name: 'See it' })
  expect(button.parentElement?.parentElement?.textContent)
    .toBe('1 device is also monitored by another agent · its data is sent once by each · See it')

  await user.click(button)

  expect(screen.getByRole('button', { name: 'Hide it' })).toHaveAttribute('aria-expanded', 'true')
  expect(rowsOfTable().map(cellsOf)).toEqual([['NY-NYC-HQ01-SW1', '10.10.24.9', 'Acme Retail – Lab']])
  expect(screen.queryByText(/^Showing /)).not.toBeInTheDocument()
})

test('more than 50: the first 50 and how many there are', async () => {
  const user = userEvent.setup()
  render(<SharedDevices rows={manyRows(60)} />)

  await user.click(screen.getByRole('button', { name: 'See them' }))

  expect(rowsOfTable()).toHaveLength(50)
  expect(cellsOf(rowsOfTable()[49])[0]).toBe('SW-50')
  expect(screen.getByText('Showing 50 of 60.')).toBeInTheDocument()
})

test('the count of a long list has its thousands separator, and 50 devices have no "Showing" line', async () => {
  const user = userEvent.setup()
  const { unmount } = render(<SharedDevices rows={manyRows(1200)} />)
  await user.click(screen.getByRole('button', { name: 'See them' }))
  expect(screen.getByText('Showing 50 of 1,200.')).toBeInTheDocument()
  unmount()

  render(<SharedDevices rows={manyRows(50)} />)
  await user.click(screen.getByRole('button', { name: 'See them' }))
  expect(rowsOfTable()).toHaveLength(50)
  expect(screen.queryByText(/^Showing /)).not.toBeInTheDocument()
})

test('the list is closed each time the section comes on the page: it is not saved', async () => {
  const user = userEvent.setup()
  const first = render(<SharedDevices rows={productionRows()} />)
  await user.click(screen.getByRole('button', { name: 'See them' }))
  expect(screen.getByRole('table')).toBeInTheDocument()
  first.unmount()

  render(<SharedDevices rows={productionRows()} />)

  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'See them' })).toHaveAttribute('aria-expanded', 'false')
})
