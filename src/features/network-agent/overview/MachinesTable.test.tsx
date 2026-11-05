import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import { failMachine } from '../logic/failover'
import { addMachine } from '../logic/machines'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN, startReplacement } from '../logic/recovery'
import { advance } from '../logic/simulation'
import { running } from '../logic/testStates'
import { UPGRADE_TICKS, offerUpgrade, upgradeAll } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'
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
// network in / out, collectors and the action cell. A button in the action cell reads as its label.
const cellsOf = (row: HTMLElement) =>
  within(row).getAllByRole('cell').map((cell) => cell.textContent)

// The row of the machine with this name.
function rowOf(name: string) {
  const row = bodyRows().find((candidate) => cellsOf(candidate)[0] === name)
  if (row === undefined) throw new Error(`the table has no row for ${name}`)
  return row
}

// One column of the table, top to bottom: 1 is Status, 2 is Version and 8 is the action cell.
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
    'Action',
  ])
  // The first machine runs the listeners too, so it holds 3 of the 12 collectors and the others 5
  // and 4. No new version is on offer, so every machine is up to date.
  expect(bodyRows().map(cellsOf)).toEqual([
    [ONE, 'Online', '2.4.0', '70%', '73%', '24%', '2.3 MB/s / 0.4 MB/s', '3', 'Up to date'],
    [TWO, 'Online', '2.4.0', '75%', '84%', '28%', '3.4 MB/s / 0.5 MB/s', '5', 'Up to date'],
    [THREE, 'Online', '2.4.0', '60%', '68%', '26%', '2.6 MB/s / 0.4 MB/s', '4', 'Up to date'],
  ])
})

// The last column holds "Upgrade" for a machine that is online and "Replace machine" for one that has
// stopped responding, so it is headed by what both are: an action.
test('the last column is headed Action, and holds both Upgrade and Replace machine', () => {
  updateState(() => failMachine(offered(), TWO))
  render(<MachinesTable />)

  const headers = within(machinesTable()).getAllByRole('columnheader')
  expect(headers[headers.length - 1]).toHaveTextContent(/^Action$/)
  expect(within(machinesTable()).queryByRole('columnheader', { name: 'Upgrade' })).not.toBeInTheDocument()
  expect(within(rowOf(ONE)).getByRole('button', { name: `Upgrade ${ONE}` })).toBeInTheDocument()
  expect(within(rowOf(TWO)).getByRole('button', { name: 'Replace machine' })).toBeInTheDocument()
})

// The widths are fixed and are a share of the table, which is never narrower than 1,000 px. At that
// width 15% left the Replace machine button (about 130 px, with its padding) about 1 px to spare in the
// 140 px a column has after its own padding, and a slightly wider font wrapped it onto two lines.
test('the columns add up to the whole table, and the last has room to spare for Replace machine', () => {
  updateState(() => running())
  render(<MachinesTable />)

  const headers = within(machinesTable()).getAllByRole('columnheader')
  const widths = headers.map((header) => header.style.width)
  expect(widths.every((width) => /^\d+%$/.test(width))).toBe(true)
  const shares = widths.map((width) => parseInt(width, 10))
  expect(shares.reduce((sum, share) => sum + share, 0)).toBe(100)
  expect(shares[shares.length - 1]).toBeGreaterThanOrEqual(16)
  // Status is the other column that needs room: "Upgrading to 2.4.1" is about 127 px of its 140.
  expect(shares[1]).toBeGreaterThanOrEqual(16)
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

// A machine that stopped responding (step 8): one tick after it fails, which drops the collectors saved
// under its name, as a tick does in the app. In the presenter's three machines the second has no room
// to spare on the others, so its row reads Offline and some of its collectors wait.
const failedTwo = (s = running()) => advance(failMachine(s, TWO))

test('offline: a machine that stopped responding reads Offline, with Replace machine in place of Upgrade', () => {
  updateState(() => failedTwo(offered()))
  render(<MachinesTable />)

  // It reports nothing, so it has no figures, and it runs no collector.
  expect(cellsOf(rowOf(TWO))).toEqual([
    TWO, 'Offline', '2.4.0', '—', '—', '—', '—', '0', 'Replace machine',
  ])
  expect(within(rowOf(TWO)).getByRole('button', { name: 'Replace machine' })).toBeEnabled()
  // Each Upgrade button is named for its machine, so any name that starts with Upgrade is one.
  expect(within(rowOf(TWO)).queryByRole('button', { name: /^Upgrade/ })).not.toBeInTheDocument()
  // The other two are as they were: online, with the Upgrade that is on offer, and nothing to replace.
  expect(columnOf(1)).toEqual(['Online', 'Offline', 'Online'])
  for (const name of [ONE, THREE]) {
    expect(within(rowOf(name)).getByRole('button', { name: `Upgrade ${name}` })).toBeInTheDocument()
    expect(within(rowOf(name)).queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  }
})

// An offline machine reports nothing. A dash stands where its CPU, memory, disk and network would
// be, in the quiet grey, as it does in the Collectors table for a collector with no polls: a 0%
// would read as an idle machine that is up. The collectors it runs are a real 0. This holds whether
// or not its collectors found room (a fourth machine takes them in), and for the first machine too.
test.each<[string, () => NetworkAgentState, string]>([
  ['with no room for its collectors', () => failedTwo(), TWO],
  ['with room for its collectors', () => failedTwo(running(4)), TWO],
  ['the first machine, which runs the listeners', () => advance(failMachine(running(), ONE)), ONE],
])('offline: the figures of the machine are dashes, %s', (_case, build, name) => {
  updateState(build)
  render(<MachinesTable />)

  const cells = cellsOf(rowOf(name))
  expect(cells.slice(0, 2)).toEqual([name, 'Offline'])
  expect(cells.slice(3, 7)).toEqual(['—', '—', '—', '—'])
  expect(cells[7]).toBe('0')
  const figures = within(rowOf(name)).getAllByRole('cell').slice(3, 7)
  for (const cell of figures) {
    expect(within(cell).getByText('—')).toHaveStyle({ color: 'var(--muted)' })
  }
  // The other machines keep their numbers.
  for (const other of bodyRows().filter((row) => cellsOf(row)[0] !== name)) {
    expect(cellsOf(other).slice(3, 7)).not.toContain('—')
  }
})

test('offline: only the machine that stopped responding has Replace machine, and its status is red', () => {
  updateState(() => failedTwo())
  render(<MachinesTable />)

  expect(screen.getAllByRole('button', { name: 'Replace machine' })).toHaveLength(1)
  expect(within(rowOf(TWO)).getByText('Offline')).toHaveStyle({ color: 'var(--red)' })
  expect(within(rowOf(ONE)).getByText('Online')).toHaveStyle({ color: 'var(--green)' })
})

test('Replace machine asks for a new machine: the row says Replacing and offers no button', async () => {
  const user = userEvent.setup()
  updateState(() => failedTwo())
  render(<MachinesTable />)

  await user.click(within(rowOf(TWO)).getByRole('button', { name: 'Replace machine' }))

  expect(getState().recovery.replacing).toEqual({ name: TWO, token: REPLACEMENT_TOKEN, ticks: 0 })
  // The old machine stays down until the new one joins.
  expect(cellsOf(rowOf(TWO))[1]).toBe('Offline')
  expect(cellsOf(rowOf(TWO))[8]).toBe('Replacing…')
  expect(within(rowOf(TWO)).queryByRole('button')).not.toBeInTheDocument()
})

test('with a replacement on its way, the Replace machine of another offline machine is off until it joins', async () => {
  const user = userEvent.setup()
  updateState(() => advance(failMachine(failMachine(running(4), THREE), TWO)))
  render(<MachinesTable />)
  const replaceOf = (name: string) =>
    within(rowOf(name)).getByRole('button', { name: 'Replace machine' })
  expect(replaceOf(TWO)).toBeEnabled()
  expect(replaceOf(THREE)).toBeEnabled()

  await user.click(replaceOf(TWO))

  // The saved setup holds one replacement, so the other waits for its turn, and pressing it does nothing.
  expect(replaceOf(THREE)).toBeDisabled()
  await user.click(replaceOf(THREE))
  expect(getState().recovery.replacing).toMatchObject({ name: TWO })

  tick(REPLACE_WAIT_TICKS)

  expect(replaceOf(THREE)).toBeEnabled()
  expect(columnOf(1)).toEqual(['Online', 'Online', 'Offline', 'Online'])
})

test('restored: the new machine joins under the same name, Online and with its collectors back', () => {
  updateState(() => startReplacement(failedTwo(offered()), TWO))
  render(<MachinesTable />)
  expect(cellsOf(rowOf(TWO))[1]).toBe('Offline')

  tick(REPLACE_WAIT_TICKS)

  // The collectors that waited for it: 4 of the 12, and not the 5 it had before the failure. The
  // fifth, Collector 4, found room on the third machine while this one was down and stays there, which
  // leaves the third machine one above its four and this one one below its five. The new machine joins
  // on the new version, so it is up to date and has no Upgrade button. The other two can still be
  // upgraded.
  expect(columnOf(1)).toEqual(['Online', 'Online', 'Online'])
  expect(cellsOf(rowOf(TWO))[7]).toBe('4')
  expect(cellsOf(rowOf(THREE))[7]).toBe('5')
  expect(columnOf(2)).toEqual(['2.4.0', '2.4.1', '2.4.0'])
  expect(cellsOf(rowOf(TWO))[8]).toBe('Up to date')
  expect(within(rowOf(TWO)).queryByRole('button')).not.toBeInTheDocument()
  expect(within(rowOf(ONE)).getByRole('button', { name: `Upgrade ${ONE}` })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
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
