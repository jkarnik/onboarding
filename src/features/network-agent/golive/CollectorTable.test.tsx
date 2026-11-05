import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { setPolling } from '../logic/devices'
import { foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { STARTING_TICKS, startMonitoring } from '../logic/golive'
import { connectAgentNow } from '../logic/install'
import { addMachine } from '../logic/machines'
import { fillSampleMonitor } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { advance } from '../logic/simulation'
import { CollectorTable } from './CollectorTable'

beforeEach(() => localStorage.clear())

// A demo with the presenter's sample in step 2 and discovery run to the end, so all 10,214 devices
// are found, 9,870 of them monitored, in 12 collectors. The first machine has joined, and it runs the first three.
function discovered() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// `count` ticks of the ticker, with the table on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

const collectorsTable = () => screen.getByRole('table', { name: 'Collectors' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(collectorsTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell')

// The lines of a Ranges cell, one for each range: a collector with two ranges has two lines. The
// table puts each range on a line of its own, and this reads them that way.
const linesOf = (cell: HTMLElement) =>
  Array.from(cell.children).map((line) => line.textContent)

// What the Status cell says for a running collector: the word, and under it that its first data
// arrived. They are two elements, so the text of the cell runs them together with no space.
const RUNNING = 'RunningFirst data received'

// What a body row shows, cell by cell: the name, the lines of the ranges, the devices, the machine
// and the status. The status is read as the text of its cell, whatever the pill is made of.
function shown(row: HTMLElement) {
  const [name, ranges, devices, machine, status] = cellsOf(row)
  return [
    name.textContent, linesOf(ranges), devices.textContent, machine.textContent, status.textContent,
  ]
}

test("lists the sample's collectors", () => {
  discovered()
  render(<CollectorTable />)

  const headers = within(collectorsTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Collector', 'Ranges', 'Devices', 'Machine', 'Status',
  ])

  // One row for each of the plan's 12 collectors, in the order of the plan.
  const rows = bodyRows()
  expect(rows).toHaveLength(12)
  expect(rows.map((row) => cellsOf(row)[0].textContent)).toEqual(
    Array.from({ length: 12 }, (_, i) => `Collector ${i + 1}`),
  )

  // The first machine runs the first three collectors, which are ready to start. The first two are
  // the halves of the data center's range that was too big for one collector.
  expect(shown(rows[0])).toEqual([
    'Collector 1',
    ['10.10.0.0/21 · part 1 of 2: too big for one collector'],
    '710', 'nyc-netagent-01', 'Ready',
  ])
  expect(shown(rows[1])).toEqual([
    'Collector 2',
    ['10.10.8.0/21 · part 2 of 2: too big for one collector'],
    '710', 'nyc-netagent-01', 'Ready',
  ])
  expect(shown(rows[2])).toEqual([
    'Collector 3', ['10.10.16.0/21'], '860', 'nyc-netagent-01', 'Ready',
  ])

  // Collector 4 takes two ranges, a line for each. No machine has joined for it, or for the rest.
  expect(shown(rows[3])).toEqual([
    'Collector 4', ['10.10.24.0/22', '10.64.60.0/24'], '872', '—', 'Waiting for machine',
  ])
  expect(shown(rows[4])).toEqual([
    'Collector 5', ['10.64.0.0/22'], '868', '—', 'Waiting for machine',
  ])
  for (const row of rows.slice(3)) {
    expect(shown(row).slice(3)).toEqual(['—', 'Waiting for machine'])
  }
  expect(shown(rows[11])).toEqual([
    'Collector 12', ['10.64.28.0/22'], '824', '—', 'Waiting for machine',
  ])
})

test('running collectors say first data arrived', () => {
  discovered()
  render(<CollectorTable />)

  // Monitoring starts: the three collectors that have a machine come up, and have sent nothing yet.
  act(() => updateState(startMonitoring))
  const starting = bodyRows().slice(0, 3)
  for (const row of starting) expect(shown(row)[4]).toBe('Starting')
  expect(screen.queryByText('First data received')).not.toBeInTheDocument()
  expect(within(starting[0]).getByText('Starting')).toHaveStyle({ color: 'var(--muted)' })

  // Once they have had the ticks it takes, they are running, and each one says its first data
  // arrived under the status. Running is the green one.
  tick(STARTING_TICKS)
  const rows = bodyRows()
  for (const row of rows.slice(0, 3)) {
    expect(shown(row)[4]).toBe(RUNNING)
    expect(within(row).getByText('Running')).toHaveStyle({ color: 'var(--green)' })
    expect(within(row).getByText('First data received')).toHaveStyle({ color: 'var(--muted)' })
  }

  // The collectors still waiting for a machine have not started, and have no data to report.
  for (const row of rows.slice(3)) {
    expect(shown(row).slice(3)).toEqual(['—', 'Waiting for machine'])
  }
  expect(screen.getAllByText('First data received')).toHaveLength(3)
})

test('follows the state', () => {
  discovered()
  render(<CollectorTable />)
  expect(shown(bodyRows()[4]).slice(3)).toEqual(['—', 'Waiting for machine'])

  // A second machine joins while the table is on the page. It takes collectors 4 to 8, which are
  // ready to start, and collector 9 is still waiting.
  act(() => updateState(addMachine))
  const rows = bodyRows()
  expect(rows).toHaveLength(12)
  expect(shown(rows[4]).slice(3)).toEqual(['nyc-netagent-02', 'Ready'])
  for (const row of rows.slice(3, 8)) {
    expect(shown(row).slice(3)).toEqual(['nyc-netagent-02', 'Ready'])
  }
  expect(shown(rows[8]).slice(3)).toEqual(['—', 'Waiting for machine'])
  expect(shown(rows[0]).slice(3)).toEqual(['nyc-netagent-01', 'Ready'])
})

test('collectors on a machine that joins later start on their own', () => {
  discovered()
  render(<CollectorTable />)
  act(() => updateState(startMonitoring))
  tick(STARTING_TICKS)

  // The second machine joins after the start: its collectors come up without being started again,
  // and the ones that were running go on running.
  act(() => updateState(addMachine))
  let rows = bodyRows()
  for (const row of rows.slice(3, 8)) {
    expect(shown(row).slice(3)).toEqual(['nyc-netagent-02', 'Starting'])
  }
  expect(shown(rows[0])[4]).toBe(RUNNING)

  tick(STARTING_TICKS)
  rows = bodyRows()
  for (const row of rows.slice(3, 8)) {
    expect(shown(row)[4]).toBe(RUNNING)
  }
  expect(shown(rows[8])[4]).toBe('Waiting for machine')
})

test('follows the polling interval of step 4', () => {
  discovered()
  render(<CollectorTable />)
  expect(bodyRows()).toHaveLength(12)

  // Every device polled every 120 s loads half as much, so a collector takes twice the devices and
  // the plan is re-sized to 6 collectors, with no range left to split.
  act(() => updateState((s) => setPolling(s, foundDevices(s).map(({ id }) => id), 120)))
  const rows = bodyRows()
  expect(rows).toHaveLength(6)
  expect(collectorsTable()).not.toHaveTextContent('too big for one collector')

  // The devices still add up to the 9,870 found, and a count of a thousand or more is written with
  // its separator.
  const counts = rows.map((row) => cellsOf(row)[2].textContent ?? '')
  expect(counts.every((count) => /^\d{1,3}(,\d{3})*$/.test(count))).toBe(true)
  expect(counts.some((count) => count.includes(','))).toBe(true)
  expect(counts.reduce((sum, count) => sum + Number(count.replace(/,/g, '')), 0)).toBe(9870)
})

test('says so when there is no collector to list', () => {
  render(<CollectorTable />)
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText('No collectors yet: there are no devices to monitor.')).toBeInTheDocument()
})
