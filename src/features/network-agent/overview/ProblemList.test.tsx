import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateState } from '../data/networkAgentStore'
import { startRoles } from '../logic/containers'
import { problems } from '../logic/fleetAlerts'
import type { Problem } from '../logic/fleetAlerts'
import { joinMachine } from '../logic/joining'
import { monitoredLoads } from '../logic/load'
import { setOfflineAfter } from '../logic/polling'
import {
  addCluster, removeCluster, setClusterFlow, setClusterFlowRate, setClusterTargets,
} from '../logic/clusterEdits'
import { applyLiveMonitor } from '../logic/discovery'
import { includeDevice } from '../logic/exclusions'
import { buildInventory } from '../logic/inventory'
import { dcLive, discovered, live, settle, startedFleet, upgrading } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { ProblemList, ProblemRow, commandRows } from './ProblemList'

// The notes add a pin and a card to a row, and these tests are about the rows.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

const DEVICE = 'Device or network issue'
const AGENT = 'Agent or machine issue'
const PAUSED = "nyc-netagent-02 is upgrading; its SNMP polling pauses until it's back."

// The labels on the page, in the order shown: the chip of each problem.
const chips = () => screen.queryAllByText(new RegExp(`^(${DEVICE}|${AGENT})$`))

// The plan's 22 machines and no failover machine, started, built on first use and shared: building
// it ticks through discovery and 21 joins, and no test changes a state in place. -10 polls the
// store with the devices that don't answer, and nobody stands in for a machine while it upgrades.
let built: NetworkAgentState | undefined
function fleet(): NetworkAgentState {
  if (built === undefined) {
    let joined = discovered()
    for (let n = 1; n < 22; n++) joined = joinMachine(joined)
    built = settle(startRoles(joined))
  }
  return built
}

// The demo with the second machine being upgraded: its SNMP polling pauses, so the fleet has an
// agent or machine issue besides the device that doesn't answer.
const upgradingSecond = () => upgrading(fleet(), 'nyc-netagent-02')

// Checks that each problem the logic lists for the state is a row of its own, in the order of the
// logic, with its label as a chip and its sentence beside the chip. The sentences come from the logic
// and are not copied here.
function expectRowsOf(state: NetworkAgentState) {
  const listed = problems(state)
  const shown = chips()
  expect(shown.map((chip) => chip.textContent)).toEqual(listed.map(({ label }) => label))
  listed.forEach(({ text }, i) => {
    expect(within(shown[i].parentElement as HTMLElement).getByText(text)).toBeInTheDocument()
  })
}

// The store's devices that don't answer, and the two firewalls that block ping, are the two the fleet
// has.
test('a device that does not answer is a row with the device or network label', () => {
  updateState(fleet)
  render(<ProblemList />)

  expect(problems(getState())).toHaveLength(2)
  expect(chips().map((chip) => chip.textContent)).toEqual([DEVICE, DEVICE])
  expectRowsOf(getState())
})

// With no failover machine to stand in for it, a machine that upgrades pauses its work.
test('with no failover machine, the machine that upgrades is an agent or machine issue', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)

  expect(screen.getByText(AGENT)).toBeInTheDocument()
  expect(screen.getByText(PAUSED)).toBeInTheDocument()
  expectRowsOf(getState())
})

test('device or network issues come before agent or machine issues', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)

  const kinds = chips().map((chip) => chip.textContent)
  expect(kinds).toContain(AGENT)
  expect(kinds[0]).toBe(DEVICE)
  expectRowsOf(getState())
})

// The red is the theme's red for words (--red-text), because --red is 3.8:1 on the panel the chip
// stands on, too faint for 12px text.
test('the label is amber for a device or network issue and red for an agent or machine issue', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)

  expect(screen.getAllByText(DEVICE)).not.toHaveLength(0)
  for (const chip of screen.getAllByText(DEVICE)) expect(chip).toHaveStyle({ color: 'var(--amber)' })
  expect(screen.getAllByText(AGENT)).not.toHaveLength(0)
  for (const chip of screen.getAllByText(AGENT)) expect(chip).toHaveStyle({ color: 'var(--red-text)' })
})

test('follows the demo: the line goes when the machine is back from its upgrade', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)
  expect(screen.getByText(PAUSED)).toBeInTheDocument()

  act(() => updateState(settle))

  expect(screen.queryByText(PAUSED)).not.toBeInTheDocument()
  expectRowsOf(getState())
})

test('shows nothing when nothing is wrong', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  const { container } = render(<ProblemList />)

  expect(problems(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})

// The sample's 10,412 devices, built on first use and shared: building it takes seconds and no test
// changes a state in place. `down` of the devices SNMP polls are offline.
let builtLive: NetworkAgentState | undefined
function withOffline(down: number): NetworkAgentState {
  if (builtLive === undefined) builtLive = live()
  const s = builtLive
  const ids = monitoredLoads(s).filter(({ mode }) => mode === 'snmp').slice(0, down)
    .map(({ device }) => device.id)
  return { ...s, devices: { ...s.devices, offline: ids } }
}

// The row of the problem that begins with `start`: its message and, beside it, its button.
const rowOf = (start: string) =>
  screen.getByText(new RegExp(`^${start}`)).closest('div[style*="border"]') as HTMLElement

test('See them lists the 32 offline devices inline, under the problem, and Hide them folds it', async () => {
  const user = userEvent.setup()
  updateState(() => withOffline(32))
  render(<ProblemList />)
  const hostnames = problems(getState()).find(({ text }) => text.startsWith('32 devices'))!.devices!
  const row = rowOf('32 devices are offline')
  const see = within(row).getByRole('button', { name: 'See them' })

  expect(hostnames).toHaveLength(32)
  expect(see).toHaveAttribute('aria-expanded', 'false')
  expect(within(row).queryAllByRole('listitem')).toHaveLength(0)

  await user.click(see)

  const shown = within(row).getAllByRole('listitem').map((item) => item.textContent)
  expect(shown).toEqual(hostnames)
  expect(within(row).getByRole('button', { name: 'Hide them' })).toHaveAttribute('aria-expanded', 'true')
  expect(within(row).getByText('32 devices are offline: they missed 3 pings in a row.')).toBeInTheDocument()

  await user.click(within(row).getByRole('button', { name: 'Hide them' }))

  expect(within(row).queryAllByRole('listitem')).toHaveLength(0)
  expect(within(row).getByRole('button', { name: 'See them' })).toBeInTheDocument()
})

test('a problem about one device says See it and Hide it', async () => {
  const user = userEvent.setup()
  updateState(() => withOffline(1))
  render(<ProblemList />)
  const row = rowOf('1 device is offline')

  await user.click(within(row).getByRole('button', { name: 'See it' }))

  expect(within(row).getAllByRole('listitem')).toHaveLength(1)
  expect(within(row).getByRole('button', { name: 'Hide it' })).toBeInTheDocument()
})

// A setup can have thousands of devices down, and a list that long helps no one: the first 50 show.
test('a long list shows its first 50 devices and says how many there are', async () => {
  const user = userEvent.setup()
  updateState(() => withOffline(60))
  render(<ProblemList />)
  const row = rowOf('60 devices are offline')

  await user.click(within(row).getByRole('button', { name: 'See them' }))

  expect(within(row).getAllByRole('listitem')).toHaveLength(50)
  expect(within(row).getByText('Showing 50 of 60.')).toBeInTheDocument()
})

test('the offline problem follows the count of missed pings, and the store has no list to see', () => {
  updateState(() => setOfflineAfter(withOffline(32), 1))
  render(<ProblemList />)

  expect(screen.getByText('32 devices are offline: they missed a ping.')).toBeInTheDocument()
  expect(within(rowOf('6 devices in')).queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'See them' })).toHaveLength(2)
})

// A problem about clusters shows the command that sets up a machine for them, with the cluster ids as
// the machine's NR_CLUSTERS, and none of the other problems do.
test('a problem with clusters shows their command', () => {
  updateState(() => withOffline(0))
  const problem: Problem = {
    kind: 'agent', label: 'Agent or machine issue', text: 'West and North are waiting for a machine',
    clusters: ['west', 'north'],
  }
  render(<ProblemRow problem={problem} />)

  const command = screen.getByText(/docker run/)
  expect(command.textContent).toContain('  -e NR_CLUSTERS=west,north \\\n')
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
})

// An empty list of clusters is the command of a machine set up for none, which a problem about machines
// that have no work shows, as it asks for their command to be run again without a cluster.
test("a problem with an empty list of clusters shows the setup's own command", () => {
  updateState(() => withOffline(0))
  const problem: Problem = {
    kind: 'agent', label: 'Agent or machine issue', text: 'nyc-netagent-05 was set up for Data center',
    clusters: [],
  }
  render(<ProblemRow problem={problem} />)

  const command = screen.getByText(/docker run/)
  expect(command.textContent).not.toContain('NR_CLUSTERS')
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(screen.getByText('Run this command again on each machine, without a cluster.')).toBeInTheDocument()
  expect(screen.queryByText('Run this command on a new machine.')).not.toBeInTheDocument()
})

// A problem may say what to do with the command in its own `lead`, which stands above the command in
// place of "Run this command again on each machine, without a cluster.": the devices moved to ping only
// ask for a new Ping only machine. A problem of machines left over from a cluster keeps the usual lead.
test("a problem's own lead stands in place of the setup command's usual one, and the others keep theirs", () => {
  updateState(() => withOffline(0))
  const waiting: Problem = {
    kind: 'agent', label: 'Agent or machine issue', clusters: [], lead: 'Run this command on a new machine.',
    text: '58 devices moved to ping only are pinged by their SNMP machines until a Ping only machine connects.',
  }
  const removed: Problem = {
    kind: 'agent', label: 'Agent or machine issue', clusters: [],
    text: 'nyc-netagent-05 was set up for Data center, which no longer exists.',
  }
  render(<><ProblemRow problem={waiting} /><ProblemRow problem={removed} /></>)

  const [first, second] = [rowOf('58 devices moved'), rowOf('nyc-netagent-05')]
  const [newMachine, again] = [
    'Run this command on a new machine.', 'Run this command again on each machine, without a cluster.',
  ]
  expect(within(first).getByText(newMachine)).toBeInTheDocument()
  expect(within(first).queryByText(again)).not.toBeInTheDocument()
  expect(within(second).getByText(again)).toBeInTheDocument()
  expect(within(second).queryByText(newMachine)).not.toBeInTheDocument()
  // Above its command, in each row.
  for (const [row, lead] of [[first, newMachine], [second, again]] as const) {
    const [command, text] = [within(row).getByText(/docker run/), within(row).getByText(lead)]
    expect(text.compareDocumentPosition(command) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }
})

test('a problem without clusters shows no command', () => {
  updateState(() => withOffline(0))
  render(<ProblemList />)

  expect(screen.queryByText(/docker run/)).not.toBeInTheDocument()
})

// The problems of machines with no work and of a removed cluster end their sentence before the command, and
// have a lead that says it all: run it again on each machine, without a cluster or with another cluster's.
test('the problems of machines with no work and of a removed cluster have a lead of their own', () => {
  updateState(() => settle(removeCluster(dcLive(), 'data-center')))
  render(<ProblemList />)

  const row = rowOf('nyc-netagent-02')
  expect(row.textContent).not.toContain('Run their command again')
  expect(within(row).getByText(
    "Run this command again on each machine, without a cluster, or run another cluster's command.",
  )).toBeInTheDocument()
  expect(within(row).getByText(/docker run/).textContent).not.toContain('NR_CLUSTERS')
})

// A command is shown once for each pair of clusters and lead, on the first problem that has the pair: two
// problems that ask for the same thing don't stack the same block twice, and the setup's own command under
// two different leads stays twice.
const problem = (text: string, more: Partial<Problem> = {}): Problem =>
  ({ kind: 'agent', label: 'Agent or machine issue', text, ...more })

test('the first problem of each pair of clusters and lead shows the command, and the rest do not', () => {
  const [one, same, other, none] = [
    problem('one', { clusters: ['west'] }), problem('same', { clusters: ['west'] }),
    problem('other', { clusters: ['west', 'north'] }), problem('none'),
  ]
  expect([...commandRows([one, same, other, none])]).toEqual([one, other])
  // The same clusters under a lead of their own are another pair.
  const led = problem('led', { clusters: ['west'], lead: 'Run it.' })
  expect([...commandRows([one, same, led, problem('led again', { clusters: ['west'], lead: 'Run it.' })])])
    .toEqual([one, led])
})

test("the setup's own command stays under two different leads, and shows once under the same one", () => {
  const [again, newMachine, again2] = [
    problem('a', { clusters: [] }), problem('b', { clusters: [], lead: 'Run this command on a new machine.' }),
    problem('c', { clusters: [] }),
  ]
  expect([...commandRows([again, newMachine, again2])]).toEqual([again, newMachine])
})

test('a cluster that waits and has its flow carried shows its command once', () => {
  // West is added after go live keeping flow, and a camera of its range that nobody monitored before is
  // included by hand, so the fleet says West waits for its machine and that its flow is waiting too.
  const camera = buildInventory().find((d) => d.ip.startsWith('10.64.1.') && d.category === 'camera')!
  let s = setClusterTargets(addCluster(startedFleet(), 'West'), 'west', '10.64.0.0/22')
  s = applyLiveMonitor(setClusterFlowRate(setClusterFlow(s, 'west', true), 'west', '4000'))
  updateState(() => includeDevice(s, camera.id))
  render(<ProblemList />)

  expect(screen.getByText('West is waiting for its machine')).toBeInTheDocument()
  expect(screen.getByText(/^West's flow is waiting for its machines/)).toBeInTheDocument()
  expect(screen.getAllByText(/docker run/)).toHaveLength(1)
  expect(screen.getAllByText('Run this command on a new machine.')).toHaveLength(1)
  // It stands under the first of the two.
  const first = rowOf('West is waiting')
  expect(within(first).getByText(/docker run/).textContent).toContain('NR_CLUSTERS=west')
})
