import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { getState, updateState } from '../data/networkAgentStore'
import { CONTAINER_START_TICKS } from '../logic/containers'
import { collectorRows } from '../logic/fleet'
import { addMachine } from '../logic/machines'
import { advance } from '../logic/simulation'
import { joined, liveOver, running } from '../logic/testStates'
import { CollectorsTable } from './CollectorsTable'

beforeEach(() => localStorage.clear())

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, , THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

const collectorsTable = () => screen.getByRole('table', { name: 'Collectors' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(collectorsTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

// What a row says, cell by cell, as text: the collector, its ranges, its devices, its machine, and
// the four cells of its polls (success, timeouts, average response and last poll).
const cellsOf = (row: HTMLElement) =>
  within(row).getAllByRole('cell').map((cell) => cell.textContent)

// Every row of the body, as the text of its cells.
const shown = () => bodyRows().map(cellsOf)

// `count` ticks of the demo, with the table on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The four cells of the polls of a collector that is running well, as Collector 1 shows them.
const HEALTHY = ['100.0%', '0', '18 ms']

test('has a row for each collector of the plan, in the order of the plan', () => {
  updateState(() => running())
  render(<CollectorsTable />)

  const headers = within(collectorsTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Collector', 'Ranges', 'Devices', 'Machine', 'Poll success', 'Timeouts', 'Avg response',
    'Last poll',
  ])
  expect(shown().map(([name]) => name)).toEqual(
    Array.from({ length: 12 }, (_, i) => `Collector ${i + 1}`),
  )
})

// Collector 1 answers every poll in 18 ms. Collector 10 polls the store where 6 devices don't
// answer: 6 of its 830 polls time out, the rest take 41 ms and 99.3% succeed.
test('a running collector shows how its polls go', () => {
  updateState(() => running())
  render(<CollectorsTable />)

  const rows = shown()
  expect(rows[0]).toEqual([
    'Collector 1', '10.10.0.0/21', '710', ONE, ...HEALTHY, '12 s ago',
  ])
  expect(rows[9]).toEqual([
    'Collector 10', '10.64.20.0/22', '830', THREE, '99.3%', '6', '41 ms', '25 s ago',
  ])
})

test('every row shows the figures the logic works out for its collector', () => {
  updateState(() => running())
  render(<CollectorsTable />)

  const figures = shown().map(([name, , , machine, success, timeouts, response, last]) => [
    name, machine, success, timeouts, response, last,
  ])
  expect(figures).toEqual(collectorRows(getState()).map((row) => [
    row.name, row.machine, row.successRate, `${row.timeouts}`, `${row.responseMs} ms`, row.lastPoll,
  ]))
})

// A collector can take more than one range: Collector 4 takes two, in address order, a line each.
test('lists each range of a collector on a line of its own', () => {
  updateState(() => running())
  render(<CollectorsTable />)

  const [, ranges, devices] = within(bodyRows()[3]).getAllByRole('cell')
  expect(Array.from(ranges.children).map((line) => line.textContent)).toEqual([
    '10.10.24.0/22', '10.64.60.0/24',
  ])
  expect(devices).toHaveTextContent('872')
})

// One machine holds 3 of the 12 collectors, so the other 9 wait for one. A collector that waits has
// not polled, so it has no figures: the pill says why where its success rate would be, and the
// other cells of its polls, like its machine, are dashes.
test('collectors that wait for a machine show a pill and dashes in place of figures', () => {
  updateState(() => running(1))
  render(<CollectorsTable />)

  const rows = shown()
  expect(rows).toHaveLength(12)
  for (const cells of rows.slice(0, 3)) {
    expect(cells.slice(3, 7)).toEqual([ONE, ...HEALTHY])
  }
  for (const cells of rows.slice(3)) {
    expect(cells.slice(3)).toEqual(['—', 'Waiting for machine', '—', '—', '—'])
  }
})

test('the pill of a collector that is not running is the quiet one', () => {
  updateState(() => running(1))
  render(<CollectorsTable />)

  const pill = within(bodyRows()[3]).getByText('Waiting for machine')
  expect(pill).toHaveStyle({ color: 'var(--muted)' })
})

// Right after Start monitoring every collector has its machine and is starting. It has not polled
// yet either, until CONTAINER_START_TICKS ticks have passed.
test('collectors that are starting show that, and dashes, until they run', () => {
  updateState(() => joined(liveOver(), 3))
  render(<CollectorsTable />)

  for (const cells of shown()) {
    expect(cells[3]).toMatch(/^nyc-netagent-0[123]$/)
    expect(cells.slice(4)).toEqual(['Starting', '—', '—', '—'])
  }

  tick(CONTAINER_START_TICKS)

  expect(shown()[0].slice(4)).toEqual([...HEALTHY, '12 s ago'])
})

test('follows the demo: a machine that joins takes collectors that were waiting', () => {
  updateState(() => running(1))
  render(<CollectorsTable />)
  const waiting = () => shown().filter((cells) => cells[4] === 'Waiting for machine')
  const polling = () => shown().filter((cells) => cells[4].endsWith('%'))
  expect(waiting()).toHaveLength(9)

  act(() => updateState(addMachine))

  // The logic says how many collectors the second machine takes. They start at once.
  const stillWaiting = collectorRows(getState()).filter(({ status }) => status === 'waiting').length
  expect(stillWaiting).toBeLessThan(9)
  expect(waiting()).toHaveLength(stillWaiting)
  expect(shown().filter((cells) => cells[4] === 'Starting')).toHaveLength(9 - stillWaiting)

  tick(CONTAINER_START_TICKS)

  expect(waiting()).toHaveLength(stillWaiting)
  expect(polling()).toHaveLength(12 - stillWaiting)
})

test('says so, in place of the table, when there is no collector', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  render(<CollectorsTable />)

  expect(screen.getByText('No collectors yet: there are no devices to monitor.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
