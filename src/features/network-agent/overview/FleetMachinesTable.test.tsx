import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { failMachine } from '../logic/failover'
import { joinMachine } from '../logic/joining'
import {
  dcFlow, dcLive, named, nameOf, settle, startedFleet, startedWithoutFailover, withClustersLive,
} from '../logic/testStates'
import { UPGRADE_TICKS, advanceUpgrade, offerUpgrade, upgradeAll } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'
import { FleetMachinesTable } from './FleetMachinesTable'

beforeEach(() => localStorage.clear())
// A test that gives the box a width replaces something of jsdom's. Put it back.
afterEach(() => vi.restoreAllMocks())

// The Overview's table of machines (step 7), on the presenter's whole fleet, started: 23 machines,
// -01 to -12 polling SNMP, -13 to -20 taking flow, -21 and -22 syslog and -23 the failover machine
// (startedFleet). The figures are worked out and tested with the rows (logic/machineRows.test.ts);
// these tests are about how the table writes them.

const [ONE, TWO, FIVE, TEN, THIRTEEN, FAILOVER] = [1, 2, 5, 10, 13, 23].map(nameOf)

// What a cell shows of a figure there is none of.
const DASH = '—'

// The started fleet, built on first use and shared: building it ticks through discovery and 22
// joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function up(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

// `count` ticks of the upgrade alone (advanceUpgrade), so the containers stay as they are.
function tickUpgrade(s: NetworkAgentState, count: number): NetworkAgentState {
  let now = s
  for (let i = 0; i < count; i++) now = advanceUpgrade(now)
  return now
}

// The region the table scrolls in, and the table inside it.
const region = () => screen.getByRole('region', { name: 'Machines' })
const machinesTable = () => within(region()).getByRole('table')

// The groups of the table's body, one for each machine, in the order they joined: its first row group
// holds the header. A machine is two lines, the second under the first.
const machineGroups = () => within(machinesTable()).getAllByRole('rowgroup').slice(1)

// The columns of a machine's first line, left to right, and the fields of its second.
const COLUMNS = ['Machine', 'Role', 'Status', 'Version', 'Load']

// What a cell shows, a line at a time: a machine's name and its clusters, the host and the polls are
// each in a box of their own, and every other cell is one line.
function linesOf(cell: HTMLElement): string[] {
  const lines = Array.from(cell.querySelectorAll('div'), (line) => line.textContent ?? '')
  return lines.length > 0 ? lines : [cell.textContent ?? '']
}

// The name of the machine of a group: the first line of its first cell.
const nameOfGroup = (group: HTMLElement): string =>
  linesOf(within(within(group).getAllByRole('row')[0]).getAllByRole('cell')[0])[0]

// The group of the machine with this name.
function groupOf(name: string): HTMLElement {
  const group = machineGroups().find((each) => nameOfGroup(each) === name)
  if (group === undefined) throw new Error(`the table has no row for ${name}`)
  return group
}

// What the first line says under the name of its column, and the second under the name of each field
// (Share, Host and Polls), a line at a time.
function rowOf(name: string): Record<string, string[]> {
  const [first, second] = within(groupOf(name)).getAllByRole('row')
  const cells = within(first).getAllByRole('cell')
  const fields = [...second.querySelectorAll('dt')].map(
    (term): [string, string[]] => [term.textContent ?? '', linesOf(term.nextElementSibling as HTMLElement)],
  )
  return Object.fromEntries([...cells.map((cell, i): [string, string[]] => [COLUMNS[i], linesOf(cell)]), ...fields])
}

test('the columns are machine, role, status, version and load, and share, host and polls are a second line', () => {
  updateState(() => up())
  render(<FleetMachinesTable />)

  // The header names the five columns of a machine's first line. Under each, a second line, spanning
  // them, says its share, its host and its polls, each under its name.
  const headers = within(machinesTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual(COLUMNS)
  for (const group of machineGroups()) {
    const [first, second] = within(group).getAllByRole('row')
    expect(within(first).getAllByRole('cell')).toHaveLength(COLUMNS.length)
    expect(within(second).getAllByRole('cell')).toHaveLength(1)
    expect(within(second).getByRole('cell')).toHaveAttribute('colspan', String(COLUMNS.length))
    expect([...second.querySelectorAll('dt')].map((term) => term.textContent)).toEqual(
      ['Share', 'Host', 'Polls'],
    )
  }
})

test('one row per machine with its role and share', () => {
  updateState(() => up())
  render(<FleetMachinesTable />)

  // A row for each of the 23 machines, in the order they joined, with the role each holds and, for
  // each flow and syslog machine, the address its slot holds, and the SNMP polling machine that holds the
  // setup's trap address.
  const names = machineGroups().map(nameOfGroup)
  const rows = names.map((name) => rowOf(name))
  expect(names).toEqual(named(1, 23))
  expect(rows.map(({ Role }) => Role[0])).toEqual([
    'SNMP polling · holds 10.20.0.23 UDP 162',
    ...Array(11).fill('SNMP polling'),
    ...Array.from({ length: 8 }, (_, i) => `Flow · holds 10.20.0.${31 + i} UDP 9995`),
    'Syslog · holds 10.20.0.41 UDP 514', 'Syslog · holds 10.20.0.42 UDP 514',
    'Failover',
  ])
  // The share is what its container takes: an SNMP machine's devices and the ranges they sit in, a
  // flow or syslog machine's records or messages a second, and none for the failover machine.
  const shares = rows.map(({ Share }) => Share[0])
  expect(shares.slice(0, 12).every((share) => /^\d+ devices · 10\./.test(share))).toBe(true)
  expect(shares.slice(12)).toEqual([
    ...Array(8).fill('1,500 records a second'), ...Array(2).fill('1,500 messages a second'),
    'none; stands in for any machine',
  ])

  // A machine that polls: how full its core is, its host, and how its polls go.
  expect(rowOf(ONE)).toEqual({
    Machine: [ONE], Role: ['SNMP polling · holds 10.20.0.23 UDP 162'], Status: ['Online'], Version: ['2.4.0'],
    Share: ['710 devices · 10.10.0.0/21'], Load: ['69%'],
    Host: ['CPU 55% · Memory 62%', 'Disk 20% · 0.6 MB/s / 85 kB/s'],
    Polls: ['100.0% answered', '0 timeouts · 18 ms'],
  })
  // A subnet too big for one range takes two, and a machine that takes flow has no polls: a dash.
  expect(rowOf(nameOf(4))).toMatchObject({
    Share: ['872 devices · 10.10.24.0/22, 10.64.60.0/24'], Load: ['85%'],
  })
  expect(rowOf(THIRTEEN)).toEqual({
    Machine: [THIRTEEN], Role: ['Flow · holds 10.20.0.31 UDP 9995'], Status: ['Online'],
    Version: ['2.4.0'], Share: ['1,500 records a second'], Load: ['75%'],
    Host: ['CPU 60% · Memory 68%', 'Disk 20% · 0.2 MB/s / 23 kB/s'], Polls: [DASH],
  })
})

test('the failover row', () => {
  updateState(() => up())
  render(<FleetMachinesTable />)

  // Nothing is asked of the failover machine until another fails, so it has no load to show: a
  // dash. It responds, though, so its host is an idle machine and not a dash.
  expect(rowOf(FAILOVER)).toEqual({
    Machine: [FAILOVER], Role: ['Failover'], Status: ['Online'], Version: ['2.4.0'],
    Share: ['none; stands in for any machine'], Load: [DASH],
    Host: ['CPU 0% · Memory 0%', 'Disk 18% · 0 / 0 kB/s'], Polls: [DASH],
  })
})

test('an offline machine shows dashes', () => {
  // -02 stops responding and -23 takes over its SNMP polling at once. -02 waits offline in the
  // failover list and reports nothing: its load, host and polls are dashes, and not zeros, which
  // would read as an idle machine that is up.
  updateState(() => failMachine(up(), TWO))
  render(<FleetMachinesTable />)

  expect(rowOf(TWO)).toEqual({
    Machine: [TWO], Role: ['Failover'], Status: ['Offline'], Version: ['2.4.0'],
    Share: ['none'], Load: [DASH], Host: [DASH], Polls: [DASH],
  })
  // -23 holds the slot now, with its share and load. Its container is starting, and a container
  // that has not run has no polls yet: a dash there too.
  expect(rowOf(FAILOVER)).toMatchObject({
    Role: ['SNMP polling'], Status: ['Online'], Share: ['710 devices · 10.10.8.0/21'],
    Load: ['69%'], Host: ['CPU 55% · Memory 62%', 'Disk 20% · 0.6 MB/s / 85 kB/s'], Polls: [DASH],
  })
})

test('a machine whose work waits keeps its role and shows dashes', () => {
  // With no failover machine to take it over, -05's work waits in its slot: the row still says what
  // the work is, and the figures are dashes.
  updateState(() => failMachine(startedWithoutFailover(), FIVE))
  render(<FleetMachinesTable />)

  expect(rowOf(FIVE)).toEqual({
    Machine: [FIVE], Role: ['SNMP polling'], Status: ['Offline'], Version: ['2.4.0'],
    Share: ['868 devices · 10.64.0.0/22'], Load: [DASH], Host: [DASH], Polls: [DASH],
  })
})

test('a standing-in row', () => {
  // The roll starts with the failover machine, and then -23 stands in for -01 while it upgrades.
  const all = upgradeAll(offerUpgrade(up()))
  updateState(() => tickUpgrade(all, UPGRADE_TICKS))
  render(<FleetMachinesTable />)

  // -23's row carries -01's work, the figures follow it, and the row says for whom it stands in.
  expect(rowOf(FAILOVER)).toEqual({
    Machine: [FAILOVER], Role: ['Failover'], Status: [`Standing in for ${ONE}`], Version: ['2.4.1'],
    Share: [`710 devices · 10.10.0.0/21; stands in for ${ONE}`], Load: ['69%'],
    Host: ['CPU 55% · Memory 62%', 'Disk 20% · 0.6 MB/s / 85 kB/s'],
    Polls: ['100.0% answered', '0 timeouts · 18 ms'],
  })
  // -01 is upgrading with nothing on its core, and its share says where its work runs, so the
  // devices are not listed twice as if both machines took them.
  expect(rowOf(ONE)).toEqual({
    Machine: [ONE], Role: ['SNMP polling · holds 10.20.0.23 UDP 162'], Status: ['Upgrading to 2.4.1'], Version: ['2.4.0'],
    Share: [`710 devices · 10.10.0.0/21; running on ${FAILOVER}`], Load: ['0%'],
    Host: ['CPU 0% · Memory 0%', 'Disk 18% · 0 / 0 kB/s'], Polls: [DASH],
  })
  expect(rowOf(TWO).Status).toEqual(['Online'])
})

test('a machine named in a share stays whole, so it is never broken at its hyphen', () => {
  // The share of -01 says it runs on -23, and the share of -23 says it stands in for -01. The share
  // column is narrower than a name, so each name keeps its own line, in a span that does not wrap.
  const all = upgradeAll(offerUpgrade(up()))
  updateState(() => tickUpgrade(all, UPGRADE_TICKS))
  render(<FleetMachinesTable />)

  const shareOf = (name: string) => within(groupOf(name)).getByText('Share').nextElementSibling as HTMLElement
  const names = (cell: HTMLElement) => [...cell.querySelectorAll('span')].map((span) => span.textContent)
  expect(names(shareOf(ONE))).toEqual([FAILOVER])
  expect(names(shareOf(FAILOVER))).toEqual([ONE])
  shareOf(ONE).querySelectorAll('span').forEach((span) => expect(span).toHaveStyle({ whiteSpace: 'nowrap' }))

  // The pill of the machine that stands in names the machine too, and keeps it whole as well.
  const pill = within(groupOf(FAILOVER)).getByText(/^Standing in for/)
  const inPill = [...pill.querySelectorAll('span')].filter((span) => span.textContent === ONE)
  expect(inPill).toHaveLength(1)
  expect(inPill[0]).toHaveStyle({ whiteSpace: 'nowrap' })
})

test("a flow machine's address stays on its row while the failover machine stands in", () => {
  // -13 holds 10.20.0.31. While it upgrades, -23 runs its records, but the address is -13's slot's
  // and only a takeover moves it: -13's role keeps it, and -23 is still the Failover.
  const all = upgradeAll(offerUpgrade(up()))
  updateState(() => tickUpgrade(all, 13 * UPGRADE_TICKS))
  render(<FleetMachinesTable />)

  expect(rowOf(THIRTEEN)).toMatchObject({
    Role: ['Flow · holds 10.20.0.31 UDP 9995'], Status: ['Upgrading to 2.4.1'],
    Share: [`1,500 records a second; running on ${FAILOVER}`],
  })
  expect(rowOf(FAILOVER)).toMatchObject({
    Role: ['Failover'], Status: [`Standing in for ${THIRTEEN}`],
    Share: [`1,500 records a second; stands in for ${THIRTEEN}`], Polls: [DASH],
  })
})

test('the polls are on the rows of the machines that poll, and a dash on the others', () => {
  updateState(() => up())
  render(<FleetMachinesTable />)

  // -10 polls the store 10.64.21.0/26: 6 of its 830 devices don't answer, and its polls take 41 ms.
  expect(rowOf(TEN).Polls).toEqual(['99.3% answered', '6 timeouts · 41 ms'])
  expect(rowOf(nameOf(9)).Polls).toEqual(['100.0% answered', '0 timeouts · 18 ms'])
  // Flow, syslog and the failover machine have no polls.
  for (const name of named(13, 23)) expect(rowOf(name).Polls).toEqual([DASH])
})

test('a machine that upgrades with no failover machine to stand in says its work is paused', () => {
  updateState(() => upgradeAll(offerUpgrade(startedWithoutFailover())))
  render(<FleetMachinesTable />)

  // -01 is up, so its host is an idle machine and not a dash, but its container is paused.
  expect(rowOf(ONE)).toEqual({
    Machine: [ONE], Role: ['SNMP polling · holds 10.20.0.23 UDP 162'], Status: ['Upgrading to 2.4.1'], Version: ['2.4.0'],
    Share: ['paused for its upgrade'], Load: ['0%'],
    Host: ['CPU 0% · Memory 0%', 'Disk 18% · 0 / 0 kB/s'], Polls: [DASH],
  })
})

test('the status is green online, red offline and quiet while upgrading or standing in', () => {
  // -01 upgrades with -23 standing in for it, and -02 stops responding. -23 is busy, so nobody takes
  // over -02's work, and it waits.
  const standing = tickUpgrade(upgradeAll(offerUpgrade(up())), UPGRADE_TICKS)
  updateState(() => failMachine(standing, TWO))
  render(<FleetMachinesTable />)

  const pills = within(region())
  expect(pills.getByText('Offline')).toHaveStyle({ color: 'var(--red)' })
  expect(pills.getByText('Upgrading to 2.4.1')).toHaveStyle({ color: 'var(--muted)' })
  // The name in this pill is in a span of its own (it does not wrap), so the pill is found by its whole
  // text: the one box that is a row, with the dot.
  const standingIn = pills.getByText(
    (_, element) => element?.textContent === `Standing in for ${ONE}`
      && (element as HTMLElement).style.display === 'inline-flex',
  )
  expect(standingIn).toHaveStyle({ color: 'var(--muted)' })
  for (const online of pills.getAllByText('Online')) {
    expect(online).toHaveStyle({ color: 'var(--green)' })
  }
})

test('the table sits in a region that scrolls sideways and that the keyboard can reach', () => {
  updateState(() => up())
  render(<FleetMachinesTable />)

  // A table wider than the page scrolls inside its region. Nothing in a row takes the focus, since
  // the table has no button or link, so the region takes it, and a keyboard user can scroll it.
  expect(region().style.overflowX).toBe('auto')
  expect(region()).toHaveAttribute('tabindex', '0')
  expect(within(region()).queryAllByRole('button')).toEqual([])
  expect(within(region()).queryAllByRole('link')).toEqual([])
})

// The table is 525 px wide at the least. jsdom does no layout, so a test gives the box the width it has
// when the page leaves the table `box` px: 581 with the notes on at 1,280 px and 633 at 1,366.
const TABLE_WIDTH = 525
function boxOf(box: number) {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(box)
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(Math.max(box, TABLE_WIDTH))
}

// Which edges of the box have a fade over them.
const fades = () =>
  [...(region().parentElement as HTMLElement).querySelectorAll('[data-cut]')]
    .map((fade) => fade.getAttribute('data-cut'))

// Moves the box's scroll, as a mouse or the keyboard does.
function scrollTo(left: number) {
  Object.defineProperty(region(), 'scrollLeft', { value: left, configurable: true })
  fireEvent.scroll(region())
}

test('the table is 525 px wide at the least, and its columns add up to the whole of it', () => {
  updateState(() => up())
  render(<FleetMachinesTable />)

  expect(machinesTable().style.minWidth).toBe('525px')
  const widths = [...machinesTable().querySelectorAll('th')].map((th) => Number.parseFloat(th.style.width))
  expect(widths).toHaveLength(5)
  expect(widths.reduce((total, width) => total + width, 0)).toBeCloseTo(100, 5)
})

test('a table that is wider than its box shows a fade at the edge where it is cut', () => {
  // A window too narrow for the notes' column leaves the table 400 px of its 525: the right edge is cut.
  // Scrolling to the middle cuts both edges, and the end of the table cuts the left one only.
  boxOf(400)
  updateState(() => up())
  render(<FleetMachinesTable />)

  expect(fades()).toEqual(['right'])
  scrollTo(60)
  expect(fades()).toEqual(['left', 'right'])
  scrollTo(125)
  expect(fades()).toEqual(['left'])
  scrollTo(0)
  expect(fades()).toEqual(['right'])
})

test.each([[581, 'on at 1,280 px'], [633, 'on at 1,366 px'], [990, 'off at 1,280 px']])(
  'a table that fits its box, %i px, has no fade, as with the notes %s',
  (box) => {
    boxOf(box)
    updateState(() => up())
    render(<FleetMachinesTable />)

    expect(fades()).toEqual([])
  },
)

test('the fades are not read out and take no clicks', () => {
  boxOf(400)
  updateState(() => up())
  render(<FleetMachinesTable />)

  const [fade] = (region().parentElement as HTMLElement).querySelectorAll('[data-cut]')
  expect(fade).toHaveAttribute('aria-hidden', 'true')
  expect(fade).toHaveStyle({ pointerEvents: 'none' })
})

// A machine named for clusters says which in its first cell, under its name (Q17): there is no column
// for them, as the table has no room for one.
test("a cluster's machine names its cluster under its name, and the setup's machines name none", () => {
  // A machine named for West and North together, the first machine being the setup's: it polls both.
  updateState(() => settle(joinMachine(withClustersLive(), { clusters: ['west', 'north'] })))
  render(<FleetMachinesTable />)

  expect(rowOf(nameOf(1)).Machine).toEqual([nameOf(1)])
  expect(rowOf(nameOf(2)).Machine).toEqual([nameOf(2), 'West and North'])
})

// A machine two clusters share names only the ones it polls (Q25): West has a machine of its own, which
// takes West's devices before the machine shared with North does.
test("a machine named for two clusters names only the one it polls once the other has a machine of its own", () => {
  const west = settle(joinMachine(withClustersLive(), { clusters: ['west'] }))
  updateState(() => settle(joinMachine(west, { clusters: ['west', 'north'] })))
  render(<FleetMachinesTable />)

  expect(rowOf(nameOf(2)).Machine).toEqual([nameOf(2), 'West'])
  expect(rowOf(nameOf(3)).Machine).toEqual([nameOf(3), 'North'])
})

test("the machines of a cluster's flow and syslog name it, and a failover machine standing in names it too", () => {
  const live = dcLive()
  const [first] = dcFlow(live)
  const failover = live.fleet.roles.failover[0]
  updateState(() => live)
  const { unmount } = render(<FleetMachinesTable />)
  expect(rowOf(first)).toMatchObject({ Machine: [first, 'Data center'] })
  expect(rowOf(first).Role[0]).toMatch(/^Flow/)
  expect(rowOf(failover).Machine).toEqual([failover])
  unmount()

  // The flow machine fails and the failover machine takes its place: it holds the cluster's flow slot
  // and works for the cluster, and so says so, and that it stands in for the machine that failed, which
  // keeps its own cluster and its role.
  updateState(() => failMachine(live, first))
  render(<FleetMachinesTable />)
  expect(rowOf(failover)).toMatchObject({
    Machine: [failover, 'Data center'], Status: [`Standing in for ${first}`],
  })
  expect(rowOf(failover).Role[0]).toMatch(/^Flow/)
  expect(rowOf(first)).toMatchObject({
    Machine: [first, 'Data center'], Role: ['Flow'], Status: ['Offline'],
  })
})

test("a failover machine standing in while a cluster's machine upgrades names that cluster", () => {
  // The roll upgrades the failover machine, -01 (the setup's) and then -02, one of Data center's SNMP
  // polling machines, while -24 stands in for it: -24 runs Data center's devices and says so, though
  // it holds no place of the cluster's.
  const live = dcLive()
  const failover = live.fleet.roles.failover[0]
  updateState(() => tickUpgrade(upgradeAll(offerUpgrade(live)), 2 * UPGRADE_TICKS))
  render(<FleetMachinesTable />)

  expect(rowOf(failover)).toMatchObject({
    Machine: [failover, 'Data center'], Status: [`Standing in for ${nameOf(2)}`],
  })
  expect(rowOf(nameOf(2)).Machine).toEqual([nameOf(2), 'Data center'])
  expect(rowOf(nameOf(1)).Machine).toEqual([nameOf(1)])
})

test('before monitoring has started a line says there are no machines to show', () => {
  // All 23 machines are in and Start monitoring has not been pressed: the rows are empty.
  updateState(() => ({
    ...up(), status: 'setup', golive: { started: false, baseline: null },
  }))
  render(<FleetMachinesTable />)

  expect(screen.queryByRole('region', { name: 'Machines' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.getByText('No machines yet: monitoring has not started.')).toBeInTheDocument()
})
