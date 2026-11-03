import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { addMachine } from '../logic/machines'
import { advance } from '../logic/simulation'
import { running } from '../logic/testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll } from '../logic/upgrade'
import { MachinesTable } from './MachinesTable'

beforeEach(() => localStorage.clear())

// The names the machines join under: the first is the agent's own, and the Demo adds the others.
const [ONE, TWO, THREE] = [1, 2, 3].map((n) => `nyc-netagent-0${n}`)

const machinesTable = () => screen.getByRole('table', { name: 'Machines' })

// The rows of the table's body: its first row group holds the header.
function bodyRows() {
  const [, body] = within(machinesTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
}

// What a row says, cell by cell, as text: the machine, its status, version, CPU, memory, disk,
// network in / out, collectors and the upgrade cell. A button in the upgrade cell reads as its label.
const cellsOf = (row: HTMLElement) =>
  within(row).getAllByRole('cell').map((cell) => cell.textContent)

// The row of the machine with this name.
function rowOf(name: string) {
  const row = bodyRows().find((candidate) => cellsOf(candidate)[0] === name)
  if (row === undefined) throw new Error(`the table has no row for ${name}`)
  return row
}

// One column of the table, top to bottom: 1 is Status, 2 is Version and 8 is the upgrade cell.
const columnOf = (column: number) => bodyRows().map((row) => cellsOf(row)[column])

// `count` ticks of the demo, with the table on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

// The demo once monitoring has started on the presenter's three machines, with every collector
// running, and the new version on offer.
const offered = () => offerUpgrade(running())

test('lists the machines with their numbers, in the order they joined', () => {
  updateState(() => running())
  render(<MachinesTable />)

  const headers = within(machinesTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Machine', 'Status', 'Version', 'CPU', 'Memory', 'Disk', 'Network in / out', 'Collectors',
    'Upgrade',
  ])
  // The first machine runs the listeners too, so it holds 3 of the 12 collectors and the others 5
  // and 4. No new version is on offer, so every machine is up to date.
  expect(bodyRows().map(cellsOf)).toEqual([
    [ONE, 'Online', '2.4.0', '70%', '73%', '24%', '2.3 MB/s / 0.4 MB/s', '3', 'Up to date'],
    [TWO, 'Online', '2.4.0', '75%', '84%', '28%', '3.4 MB/s / 0.5 MB/s', '5', 'Up to date'],
    [THREE, 'Online', '2.4.0', '60%', '68%', '26%', '2.6 MB/s / 0.4 MB/s', '4', 'Up to date'],
  ])
})

test('says so, in place of the table, when no machine has joined', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  render(<MachinesTable />)

  expect(screen.getByText('No machines yet: none has joined.')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('follows the demo: a machine that joins gets a row of its own', () => {
  updateState(() => running())
  render(<MachinesTable />)
  expect(bodyRows()).toHaveLength(3)

  act(() => updateState(addMachine))

  expect(bodyRows()).toHaveLength(4)
  const fourth = cellsOf(bodyRows()[3])
  expect([fourth[0], fourth[1], fourth[2], fourth[8]]).toEqual([
    'nyc-netagent-04', 'Online', '2.4.0', 'Up to date',
  ])
})

test('a machine that is up to date has no Upgrade button', () => {
  updateState(() => running())
  render(<MachinesTable />)

  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('once a new version is offered, each machine has an Upgrade button and runs the old one', () => {
  updateState(offered)
  render(<MachinesTable />)

  for (const name of [ONE, TWO, THREE]) {
    expect(within(rowOf(name)).getByRole('button', { name: `Upgrade ${name}` })).toBeInTheDocument()
  }
  expect(columnOf(2)).toEqual(['2.4.0', '2.4.0', '2.4.0'])
  expect(columnOf(1)).toEqual(['Online', 'Online', 'Online'])
})

// The words in the button stay "Upgrade", as the column's header says. Its name, which is what a
// screen reader reads, says which machine it is for, because a row of buttons all called "Upgrade"
// does not tell one from the next.
test('each Upgrade button says Upgrade and is named for its machine', () => {
  updateState(offered)
  render(<MachinesTable />)

  const buttons = screen.getAllByRole('button')
  expect(buttons.map((button) => button.textContent)).toEqual(['Upgrade', 'Upgrade', 'Upgrade'])
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    `Upgrade ${ONE}`, `Upgrade ${TWO}`, `Upgrade ${THREE}`,
  ])
  expect(screen.queryByRole('button', { name: 'Upgrade' })).not.toBeInTheDocument()
})

test("a machine's own Upgrade upgrades that machine and no other", async () => {
  const user = userEvent.setup()
  updateState(offered)
  render(<MachinesTable />)

  await user.click(within(rowOf(THREE)).getByRole('button', { name: `Upgrade ${THREE}` }))

  // The third machine is being upgraded: its status and its upgrade cell say so. The other two
  // still run the old version and still offer the button.
  expect(cellsOf(rowOf(THREE)).filter((_, column) => column === 1 || column === 8)).toEqual([
    'Upgrading to 2.4.1', 'Upgrading…',
  ])
  expect(columnOf(1)).toEqual(['Online', 'Online', 'Upgrading to 2.4.1'])
  for (const name of [ONE, TWO]) {
    expect(within(rowOf(name)).getByRole('button', { name: `Upgrade ${name}` })).toBeInTheDocument()
  }
  expect(getState().upgrade).toMatchObject({ current: THREE, queue: [] })

  // When its ticks are over it runs the new version and is up to date. Nothing else starts.
  tick(UPGRADE_TICKS)

  expect(columnOf(1)).toEqual(['Online', 'Online', 'Online'])
  expect(columnOf(2)).toEqual(['2.4.0', '2.4.0', '2.4.1'])
  expect(cellsOf(rowOf(THREE))[8]).toBe('Up to date')
  expect(within(rowOf(ONE)).getByRole('button', { name: `Upgrade ${ONE}` })).toBeInTheDocument()
  expect(within(rowOf(TWO)).getByRole('button', { name: `Upgrade ${TWO}` })).toBeInTheDocument()
})

test('a rolling upgrade shows one machine upgrading while the rest wait their turn', () => {
  updateState(() => upgradeAll(offered()))
  render(<MachinesTable />)

  expect(columnOf(1)).toEqual(['Upgrading to 2.4.1', 'Online', 'Online'])
  expect(columnOf(8)).toEqual(['Upgrading…', 'Queued', 'Queued'])
  expect(columnOf(2)).toEqual(['2.4.0', '2.4.0', '2.4.0'])
  expect(screen.queryByRole('button')).not.toBeInTheDocument()

  // The first is done after its ticks, and the second takes its turn.
  tick(UPGRADE_TICKS)
  expect(columnOf(1)).toEqual(['Online', 'Upgrading to 2.4.1', 'Online'])
  expect(columnOf(2)).toEqual(['2.4.1', '2.4.0', '2.4.0'])
  expect(columnOf(8)).toEqual(['Up to date', 'Upgrading…', 'Queued'])

  tick(UPGRADE_TICKS)
  expect(columnOf(1)).toEqual(['Online', 'Online', 'Upgrading to 2.4.1'])
  expect(columnOf(2)).toEqual(['2.4.1', '2.4.1', '2.4.0'])
  expect(columnOf(8)).toEqual(['Up to date', 'Up to date', 'Upgrading…'])

  tick(UPGRADE_TICKS)
  expect(columnOf(1)).toEqual(['Online', 'Online', 'Online'])
  expect(columnOf(2)).toEqual(['2.4.1', '2.4.1', '2.4.1'])
  expect(columnOf(8)).toEqual(['Up to date', 'Up to date', 'Up to date'])
})

test('a machine that is being upgraded shows 0 collectors, not an empty cell', () => {
  updateState(() => upgradeAll(offered()))
  render(<MachinesTable />)

  expect(cellsOf(rowOf(ONE))[7]).toBe('0')
})

// The install command pulls the latest image, so a machine that joins once the new version is on
// offer runs it already, even after the roll has run to its end: it reads 2.4.1, it is up to date and
// it has no Upgrade button.
test('a machine that joins after the roll has run to its end reads 2.4.1', () => {
  updateState(() => upgradeAll(offered()))
  render(<MachinesTable />)
  tick(3 * UPGRADE_TICKS)
  expect(columnOf(2)).toEqual(['2.4.1', '2.4.1', '2.4.1'])

  act(() => updateState(addMachine))

  expect(columnOf(2)).toEqual(['2.4.1', '2.4.1', '2.4.1', '2.4.1'])
  expect(columnOf(8)).toEqual(['Up to date', 'Up to date', 'Up to date', 'Up to date'])
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
