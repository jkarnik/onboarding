import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { TestRouter } from '../../../test/router'
import { setNotesOn } from '../../../components/notes/notesStore'
import { getState, updateAccount, updateSetup, updateState } from '../data/networkAgentStore'
import { MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { changeDeviceCredentials } from '../logic/credentialAlerts'
import { stopSnmpOnDevices, takeDevicesOffline } from '../logic/deviceStatus'
import { applyLiveMonitor } from '../logic/discovery'
import { failMachine } from '../logic/failover'
import { problems, refuseFailoverSample } from '../logic/fleetAlerts'
import { joinMachine } from '../logic/joining'
import { loadsOutsideClusters, monitoredLoads } from '../logic/load'
import { setFlow, setSyslog, setTraps } from '../logic/monitor'
import { clusterMachines } from '../logic/places'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN } from '../logic/recovery'
import { clusterCapacityAlerts, raiseFlowVolume, roleCapacityAlerts } from '../logic/roleCapacity'
import { addresses, clusterAddresses } from '../logic/routing'
import { DISCOVERY_RUN_TICKS, scheduledAlert, triggerScheduledDiscovery } from '../logic/scheduled'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { pickSetup, startNewSetup } from '../logic/setups'
import { advance } from '../logic/simulation'
import {
  accountOf, changeCluster, dcFlow, dcLive, dcPartlyLive, discovered, joined, labLive, live, liveCompany,
  liveOver, nameOf, running, savedAs, settle, startedFleet, upgrading, withClustersLive, withoutRules,
} from '../logic/testStates'
import { sendTraps } from '../logic/traps'
import { UPGRADE_TICKS, failImagePull, offerUpgrade, upgradeAll } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'
import { FleetOverview } from './FleetOverview'

// The notes are on unless someone turns them off, and they add a pin and a card to the blocks they
// mark. Only the tests about the notes want them, so the others start with them off.
beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// The overview at its address, with the routes of the pages its links lead to beside it: the review of
// the new devices, the Profiles page and the setup summary. Each has tests of its own, so here each
// only shows that its link opened it. The notes are off unless the test is about them.
function renderOverview({ notes = false } = {}) {
  setNotesOn(notes)
  return render(
    <TestRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<FleetOverview />} />
        <Route path="/network-agent/new-devices" element={<div>The review page</div>} />
        <Route path="/network-agent/profiles" element={<div>The Profiles page</div>} />
        <Route path={SETUP_SUMMARY_PATH} element={<div>The summary page</div>} />
      </Routes>
    </TestRouter>,
  )
}

// The demo once monitoring has started on three machines, with the first discovery done: the first
// machine and two the Demo's "Add a machine" has added.
const threeMachines = () => joined(liveOver(), 3)

const SUMMARY = '9,870 devices · 3 machines · flow + syslog'

// The section that lists the devices more than one agent monitors.
const SHARED = 'Devices more than one agent monitors'

test('a live demo shows the heading and what the agent is monitoring', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
})

test('the summary follows the demo as it changes', () => {
  updateState(threeMachines)
  renderOverview()

  act(() => updateState(joinMachine))

  expect(screen.getByText('9,870 devices · 4 machines · flow + syslog')).toBeInTheDocument()
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
})

test('a live demo with nothing to summarize has a heading and no empty line under it', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  const { container } = renderOverview()

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(container.querySelector('p:empty')).toBeNull()
})

// The way into the setup summary, the page the Integrations row's Edit opens too: a link in the title
// row with the heading, at its far end beside the Notes switch.
test('Edit setup, in the title row, opens the setup summary', async () => {
  const user = userEvent.setup()
  updateState(threeMachines)
  renderOverview()
  const link = screen.getByRole('link', { name: 'Edit setup' })
  const row = screen.getByRole('heading', { level: 1, name: 'Network Agent' }).parentElement as HTMLElement

  expect(link).toHaveAttribute('href', SETUP_SUMMARY_PATH)
  expect(row).toContainElement(link)
  expect(row).toContainElement(screen.getByRole('button', { name: 'Notes: Off' }))

  await user.click(link)

  expect(screen.getByText('The summary page')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Network Agent' })).not.toBeInTheDocument()
})

// Discovery runs every 24 hours on its own, so there is no schedule to choose, and the line that says
// when it last ran stands where the hint about the schedule was.
test('there is no discovery schedule to choose', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Discovery' })).toBeInTheDocument()
  expect(screen.queryByText('Scheduled discovery checks your ranges for new devices.')).not.toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: 'Discovery schedule' })).not.toBeInTheDocument()
  expect(screen.queryByRole('option', { name: 'Every hour' })).not.toBeInTheDocument()
})

// The region the machines table scrolls in, and the table inside it.
const machinesRegion = () => screen.getByRole('region', { name: 'Machines' })
const machinesTable = () => within(machinesRegion()).getByRole('table')

// The columns of a machine's first line, left to right.
const [NAME, ROLE, STATUS, VERSION] = [0, 1, 2, 3]

// The Machines table's machines, in the order they joined, each as the text of the cells of its first
// line: a machine is a group of two lines, and the first group holds the header.
function machineRowsShown() {
  return within(machinesTable()).getAllByRole('rowgroup').slice(1)
    .map((group) => within(within(group).getAllByRole('row')[0]).getAllByRole('cell')
      .map((cell) => cell.textContent))
}

// The row of one machine, by its name.
function rowOfMachine(name: string): Array<string | null> {
  const row = machineRowsShown().find((cells) => cells[NAME] === name)
  if (row === undefined) throw new Error(`the table has no row for ${name}`)
  return row
}

// `count` ticks of the demo, with the overview on the page.
function tick(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(advance))
}

const UPGRADE_BANNER = 'Network Agent 2.4.1 is available'

// What the banner says in place of the offer while the upgrade rolls.
const UPGRADE_ROLLING = 'Upgrading to 2.4.1…'

test('the machines are a section of their own, with the table under its heading', () => {
  updateState(() => running())
  renderOverview()

  const heading = screen.getByRole('heading', { level: 2, name: 'Machines' })
  const section = heading.closest('section')
  expect(section).not.toBeNull()
  expect(within(section as HTMLElement).getByRole('region', { name: 'Machines' })).toBe(machinesRegion())
  expect(machineRowsShown().map((cells) => cells[NAME])).toEqual([
    'nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03',
  ])
})

test('a live demo with no machine says so under the Machines heading', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Machines' })).toBeInTheDocument()
  expect(screen.getByText('No machines yet: monitoring has not started.')).toBeInTheDocument()
})

test('an upgrade that is offered is a banner, and Upgrade all rolls it through the machines', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()
  expect(screen.queryByText(UPGRADE_BANNER)).not.toBeInTheDocument()

  act(() => updateState(offerUpgrade))
  expect(screen.getByText(UPGRADE_BANNER)).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Upgrade all' }))

  // The first machine is being upgraded and the others wait. The banner stays through the roll, in
  // place of the offer and with the focus on it, and it goes with the last machine.
  expect(machineRowsShown().map((cells) => cells[STATUS])).toEqual([
    'Upgrading to 2.4.1', 'Online', 'Online',
  ])
  expect(screen.queryByText(UPGRADE_BANNER)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(UPGRADE_ROLLING)
  expect(screen.getByRole('status')).toHaveFocus()

  // Once its ticks are over the first runs the new version, and the second takes its turn.
  tick(UPGRADE_TICKS)
  const [done, next] = machineRowsShown()
  expect([done[STATUS], done[VERSION]]).toEqual(['Online', '2.4.1'])
  expect([next[STATUS], next[VERSION]]).toEqual(['Upgrading to 2.4.1', '2.4.0'])
  expect(screen.getByRole('status')).toHaveTextContent(UPGRADE_ROLLING)

  tick(2 * UPGRADE_TICKS)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

// The table has no action for a machine, so a machine is upgraded by the banner's Upgrade all alone.
test('the machines table has no button or link, not even an Upgrade', () => {
  updateState(() => offerUpgrade(running()))
  renderOverview()

  expect(within(machinesRegion()).queryAllByRole('button')).toEqual([])
  expect(within(machinesRegion()).queryAllByRole('link')).toEqual([])
})

// The banner goes with the last machine of the roll. A focus that is on its text would fall to the page,
// so it moves to the heading of the Machines table, where the roll showed. The heading takes the focus by
// script and is no stop on the Tab key (`tabindex="-1"`).
test('when the roll ends with the focus on the banner, the focus moves to the Machines heading', async () => {
  const user = userEvent.setup()
  updateState(() => offerUpgrade(running()))
  renderOverview()
  await user.click(screen.getByRole('button', { name: 'Upgrade all' }))
  expect(screen.getByRole('status')).toHaveFocus()

  tick(3 * UPGRADE_TICKS)

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  const heading = screen.getByRole('heading', { level: 2, name: 'Machines' })
  expect(heading).toHaveFocus()
  expect(heading).toHaveAttribute('tabindex', '-1')
})

test('when the roll ends with the focus on another control, it stays there', async () => {
  const user = userEvent.setup()
  updateState(() => offerUpgrade(running()))
  renderOverview()
  await user.click(screen.getByRole('button', { name: 'Upgrade all' }))
  const other = screen.getByRole('link', { name: 'Edit setup' })
  act(() => other.focus())

  tick(3 * UPGRADE_TICKS)

  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(other).toHaveFocus()
})

// The presenter's whole fleet, started, built on first use and shared: building it ticks through
// discovery and 22 joins, and no test changes a state in place.
let built: NetworkAgentState | undefined
function wholeFleet(): NetworkAgentState {
  if (built === undefined) built = startedFleet()
  return built
}

test('the sections come in order: machines, flow and syslog, shared devices, discovery, then the saved setup', () => {
  updateState(() => wholeFleet())
  renderOverview()

  const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(headings).toEqual(['Machines', 'Flow and syslog', SHARED, 'Discovery', 'Saved setup'])
})

// A machine runs one container, so round 1's tables of collectors and of listeners are gone: the page
// has the one table, of machines, and the diagrams in place of the listeners.
test('no Collectors or Listeners', () => {
  updateState(() => wholeFleet())
  renderOverview()

  expect(screen.queryByRole('heading', { name: 'Collectors' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Listeners' })).not.toBeInTheDocument()
  expect(screen.queryByRole('table', { name: 'Collectors' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('table')).toHaveLength(1)
})

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

// With no failover machine, a machine that upgrades pauses its work, which is a problem. The banner
// is in its rolling words while the machine upgrades.
test('a problem is an alert: above the upgrade banner and the tables', () => {
  updateState(() => upgrading(running(), 'nyc-netagent-02'))
  renderOverview()

  const [problem] = problems(getState())
  const chip = screen.getByText(problem.label)
  expect(within(chip.parentElement as HTMLElement).getByText(problem.text)).toBeInTheDocument()
  expect(follows(chip, screen.getByText(UPGRADE_ROLLING))).toBe(true)
  expect(follows(chip, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

// A role that is short of machines is for the capacity alert: no problem calls it an agent or machine
// issue.
test('with one machine, no alert is an agent or machine issue', () => {
  updateState(() => running(1))
  renderOverview()

  expect(machineRowsShown()).toHaveLength(1)
  expect(screen.queryByText('Agent or machine issue')).not.toBeInTheDocument()
})

// The presenter's three machines with every kind of alert at once: SNMP polling past what its machines
// take, the new version on offer and the 14 devices of a scheduled discovery waiting.
const everyAlert = () => triggerScheduledDiscovery(offerUpgrade(running()))

const SCHEDULED_14 = 'Scheduled discovery found 14 new devices in 3 ranges'

// The problem comes with the upgrade of the second machine, which pauses its work: the banner is in
// its rolling words, and SNMP polling is still past what its machines take.
test('a role at its limit is an alert: below the problem, above the upgrade banner and the rest', () => {
  updateState(() => upgrading(everyAlert(), 'nyc-netagent-02'))
  renderOverview()

  const [problem] = problems(getState())
  const [capacity] = roleCapacityAlerts(getState())
  const text = screen.getByText(capacity.text)
  const effect = screen.getByText(/^Polling every 2 min /)
  expect(follows(screen.getByText(problem.label), text)).toBe(true)
  expect(follows(text, effect)).toBe(true)
  expect(follows(effect, screen.getByText(UPGRADE_ROLLING))).toBe(true)
  expect(follows(effect, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

// A cluster's own alert is a capacity alert: with the setup's roles all well within what they take, Data
// center's flow and syslog, short of their machines, are the only rows, and they stand where the
// setup's would, above the tables. A cluster with no machine is waiting for it, a problem with its command.
test("a cluster's capacity alert shows with none of the setup's, above the tables", () => {
  updateState(() => dcPartlyLive())
  renderOverview()

  expect(roleCapacityAlerts(getState())).toEqual([])
  const flow = screen.getByText("Data center's flow is at 100% of what its 2 machines take")
  expect(follows(flow, screen.getByText("Data center's syslog has no machines yet"))).toBe(true)
  expect(follows(flow, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

test('a cluster with its machines has no capacity row, and a cluster without one is waiting for it', () => {
  updateState(() => dcLive())
  const { unmount } = renderOverview()
  expect(screen.queryByText(/Data center's (flow|syslog) (is at|has no)/)).not.toBeInTheDocument()
  unmount()

  // West and North are in force, monitoring has started and no machine is named for either yet.
  updateState(() => withClustersLive())
  renderOverview()
  const waiting = screen.getByText('North is waiting for its machine')
  const [command] = within(waiting.closest('div') as HTMLElement).queryAllByText(/NR_CLUSTERS=north/)
  expect(command).toBeInTheDocument()
  expect(clusterCapacityAlerts(getState())).toEqual([])

  // A machine named for North ends its wait, and West's goes on.
  act(() => updateState((now) => settle(joinMachine(now, { clusters: ['north'] }))))
  expect(screen.queryByText('North is waiting for its machine')).not.toBeInTheDocument()
  expect(screen.getByText('West is waiting for its machine')).toBeInTheDocument()
})

test('the scheduled-discovery alert comes after the upgrade banner and before the tables', () => {
  updateState(everyAlert)
  renderOverview()

  expect(scheduledAlert(getState())).toBe(SCHEDULED_14)
  const alert = screen.getByText(SCHEDULED_14)
  expect(follows(screen.getByText(UPGRADE_BANNER), alert)).toBe(true)
  expect(follows(alert, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

// The machine that can't get an image is an alert of its own, under the upgrade banner it belongs to.
test('the image alert comes after the upgrade banner and before the tables', () => {
  updateState(() => failImagePull(upgradeAll(offerUpgrade(liveCompany()))))
  renderOverview()

  const alert = screen.getByRole('button', { name: 'Try again' })
  expect(follows(screen.getByText(UPGRADE_ROLLING), alert)).toBe(true)
  expect(follows(alert, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

test('the trigger brings the scheduled-discovery alert in, and its link opens the review', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()
  expect(screen.queryByRole('link', { name: 'Review new devices' })).not.toBeInTheDocument()

  act(() => updateState(triggerScheduledDiscovery))
  expect(screen.getByText(SCHEDULED_14)).toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: 'Review new devices' }))

  expect(screen.getByText('The review page')).toBeInTheDocument()
})

test('the capacity alert is gone when the machine it asks for joins', () => {
  updateState(() => raiseFlowVolume(wholeFleet()))
  renderOverview()
  expect(screen.getByRole('button', { name: 'Add a machine for flow' })).toBeInTheDocument()

  act(() => updateState((s) => settle(joinMachine(s))))

  expect(screen.queryByRole('button', { name: /^Add a machine/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/^Flow is at /)).not.toBeInTheDocument()
})

test('Poll every 2 min, on the SNMP polling alert, opens Profiles', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()

  await user.click(screen.getByRole('link', { name: 'Poll every 2 min' }))

  expect(screen.getByText('The Profiles page')).toBeInTheDocument()
})

test('a fleet with room to spare and no discovery waiting shows neither alert', () => {
  updateState(() => wholeFleet())
  renderOverview()

  expect(screen.queryByRole('button', { name: /^Add a machine/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Poll every 2 min' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Review new devices' })).not.toBeInTheDocument()
})

// A machine that stopped responding (step 8), one tick after it fails, as a tick follows it in the app.
// The presenter's three machines all poll SNMP and have no failover machine, so the second's work waits
// for a replacement. Its one Replace machine is on its banner.
const failedTwo = (machines: number) => advance(failMachine(running(machines), 'nyc-netagent-02'))

// The banner of a machine that stopped responding, by what it says: each machine in it sits in a span of
// its own, which does not wrap, so the banner has no single text node to find the sentence by.
const bannerSaying = (pattern: RegExp) =>
  screen.getByText((_, element) => element?.getAttribute('role') === 'status' && pattern.test(element.textContent ?? ''))

const WAITING = 'Waiting for the new machine…'
const WAITS =
  'nyc-netagent-02 stopped responding. Its SNMP polling (710 devices) waits for a replacement.'
const RESTORED =
  'Restored from your saved setup (version 7, saved 2 days ago). No re-discovery needed.'

test('offline: the row reads Offline, and Replace machine opens the box with the command', async () => {
  const user = userEvent.setup()
  updateState(() => failedTwo(3))
  const { container } = renderOverview()

  expect(machineRowsShown().map((cells) => `${cells[NAME]}: ${cells[STATUS]}`)).toEqual([
    'nyc-netagent-01: Online', 'nyc-netagent-02: Offline', 'nyc-netagent-03: Online',
  ])
  // There is no failover machine, so the banner says the work waits. The problems have no line for
  // a machine that stopped responding.
  expect(screen.queryByText('Agent or machine issue')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent(WAITS)
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  expect(container.querySelector('pre')?.textContent).toBe(installCommand(MASKED_JOIN_TOKEN))
  expect(container).not.toHaveTextContent(REPLACEMENT_TOKEN)
  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
  expect(screen.getByText(WAITING)).toBeInTheDocument()
  expect(screen.getByText(/Nothing needs re-entering\.$/)).toBeInTheDocument()
})

test('restored: after the wait the box is gone, the row is Online and the page says where it was restored from', async () => {
  const user = userEvent.setup()
  updateState(() => failedTwo(3))
  renderOverview()
  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(screen.queryByText(WAITING)).not.toBeInTheDocument()
  expect(machineRowsShown().map((cells) => cells[STATUS])).toEqual(['Online', 'Online', 'Online'])
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  expect(screen.queryByText(/is offline/)).not.toBeInTheDocument()
  expect(screen.queryByText('Agent or machine issue')).not.toBeInTheDocument()
})

// "Replace machine" is a button that goes when it is pressed, and its box opens above the tables, so the
// focus goes to the box and not to the page, and the line that follows the join takes it after that.
test('Replace machine keeps the focus: the box takes it, and so does the restored line after it', async () => {
  const user = userEvent.setup()
  updateState(() => failedTwo(3))
  renderOverview()

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))

  expect(screen.getByText(/^Replacing nyc-netagent-02\./)).toHaveFocus()
  expect(screen.getByText(WAITING)).toHaveAttribute('role', 'status')
  expect(screen.getByText('The command has a new token; the old one no longer works.')).toBeInTheDocument()

  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(RESTORED)).toHaveFocus()
})

// The fleet of a customer who took the sample's exclusion rules away before monitoring started: all
// 10,214 devices found are monitored, on five machines.
const rulelessFleet = (machines: number) =>
  settle(joined(savedAs(withoutRules(liveOver()), {}), machines))

// The third machine is upgrading when the second fails, and with no failover machine its work
// pauses, which is the problem on the page; the banner is in its rolling words.
test('the recovery panel is the top of the alerts, above the problems, the upgrade banner and the tables', () => {
  updateState(() => advance(failMachine(
    upgrading(rulelessFleet(5), 'nyc-netagent-03'), 'nyc-netagent-02',
  )))
  renderOverview()

  // The upgrade banner is a status too, and a status has no name to find it by, so the recovery panel's
  // is the one that holds the words about the failure.
  const banner = bannerSaying(/^nyc-netagent-02 stopped responding\./)
  expect(banner).toHaveTextContent(WAITS)
  expect(follows(screen.getByRole('heading', { level: 1, name: 'Network Agent' }), banner)).toBe(true)
  expect(follows(banner, screen.getByText(problems(getState())[0].text))).toBe(true)
  expect(follows(banner, screen.getByText(UPGRADE_ROLLING))).toBe(true)
  expect(follows(banner, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

const SAVED_INTRO =
  'Your setup is saved in your New Relic account: its name, ranges, credentials (encrypted), ' +
  'exclusions, polling, profiles, expected volumes and the deployment plan.'

// The saved setup's section, found by its heading, and the versions it lists as their text.
const savedSetup = () =>
  screen.getByRole('heading', { level: 2, name: 'Saved setup' }).closest('section') as HTMLElement
const savedVersions = () =>
  within(within(savedSetup()).getByRole('list', { name: 'Saved setup versions' }))
    .getAllByRole('listitem')
    .map((line) => line.textContent)
const supportSwitch = () =>
  within(savedSetup()).getByRole('checkbox', { name: 'Share with New Relic Support' })

test('the saved setup is the last section: what is saved, the versions newest first, the Support switch', () => {
  updateState(() => running())
  renderOverview()

  const heading = screen.getByRole('heading', { level: 2, name: 'Saved setup' })
  expect(follows(screen.getByRole('heading', { level: 2, name: 'Discovery' }), heading)).toBe(true)
  expect(within(savedSetup()).getByText(SAVED_INTRO)).toBeInTheDocument()
  expect(savedVersions()).toEqual([
    'Version 7 · 2 machines joined · 2 days ago',
    'Version 6 · Started monitoring · 3 days ago',
    'Version 5 · Excluded cameras by MAC vendor Axis Communications · 4 days ago',
    'Version 4 · Excluded printers with hostnames containing printer · 5 days ago',
    'Version 3 · Discovered 10,150 devices · 6 days ago',
    'Version 2 · Chose what to monitor: 3 ranges, 2 credentials, flow and syslog · 7 days ago',
    'Version 1 · Installed the agent on nyc-netagent-01 · 8 days ago',
  ])
  expect(supportSwitch()).not.toBeChecked()
  expect(
    within(savedSetup()).getByText('Gives New Relic Support read-only access to your saved setup.'),
  ).toBeInTheDocument()
})

test('the Support switch on the page is saved when it is pressed', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()

  await user.click(supportSwitch())

  expect(supportSwitch()).toBeChecked()
  expect(getState().recovery.shareWithSupport).toBe(true)
})

test('after a replacement, the version the page restored from is in the saved setup, below the replacement', async () => {
  const user = userEvent.setup()
  updateState(() => failedTwo(3))
  renderOverview()
  expect(savedVersions()[0]).toBe('Version 7 · 2 machines joined · 2 days ago')

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))
  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(savedVersions().slice(0, 2)).toEqual([
    'Version 8 · Replaced nyc-netagent-02 · today',
    'Version 7 · 2 machines joined · 2 days ago',
  ])
})

// Two live setups: Production with three machines and the Lab, over its own range, with two. The
// Production one is picked, as it is for a customer who added the Lab and went back.
const LAB = 'Acme Retail – Lab'
function twoLiveSetups() {
  updateAccount((a) => pickSetup(startNewSetup(startNewSetup(a)), 'setup-1'))
  updateSetup('setup-1', threeMachines)
  updateSetup('setup-2', () => ({
    ...joined(liveOver('10.10.30.0/24'), 2), id: 'setup-2', name: LAB,
  }))
}

const setupList = () => screen.getByRole('combobox', { name: 'Setup' })

// The Overview shows the picked setup (useNetworkAgent), so the list in its title row is all it takes
// to switch, and the page stays where it is.
test('the Overview shows the picked setup and switches with the picker', async () => {
  const user = userEvent.setup()
  setNotesOn(false)
  twoLiveSetups()
  renderOverview()
  const heading = screen.getByRole('heading', { level: 1, name: 'Network Agent' })

  // The list and Add a setup are in the title row, with Edit setup and the Notes switch.
  expect(heading.parentElement).toContainElement(setupList())
  expect(heading.parentElement).toContainElement(screen.getByRole('button', { name: 'Add a setup' }))
  expect(heading.parentElement).toContainElement(screen.getByRole('link', { name: 'Edit setup' }))
  expect(setupList()).toHaveDisplayValue('Acme Retail – Production')
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()

  await user.selectOptions(setupList(), LAB)

  expect(setupList()).toHaveDisplayValue(LAB)
  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  // The Lab's own 64 devices (10.10.30.0/24), which Production never scans, and the Lab's two machines.
  expect(screen.getByText('64 devices · 2 machines · flow + syslog')).toBeInTheDocument()
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
})

test('with one setup the title row has neither the list nor Add a setup', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.queryByRole('combobox', { name: 'Setup' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a setup' })).not.toBeInTheDocument()
})

// The heading stands at the start of the title row and its controls, in one group, at the far end: the
// row spreads them apart, and with no room beside the heading the group drops under it.
test('the title row keeps the heading at the start and the picker, Edit setup and Notes at the far end', () => {
  twoLiveSetups()
  renderOverview()

  const heading = screen.getByRole('heading', { level: 1, name: 'Network Agent' })
  const row = heading.parentElement as HTMLElement
  const controls = row.lastElementChild as HTMLElement
  expect(row).toHaveStyle({ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between' })
  expect(row.firstElementChild).toBe(heading)
  expect(row.children).toHaveLength(2)
  // The group never wraps inside itself, and Edit setup keeps its words on one line.
  expect(controls).toHaveStyle({ display: 'flex', flexWrap: 'nowrap' })
  expect(controls).toContainElement(setupList())
  expect(controls).toContainElement(screen.getByRole('link', { name: 'Edit setup' }))
  expect(screen.getByRole('link', { name: 'Edit setup' })).toHaveStyle({ whiteSpace: 'nowrap', flexShrink: '0' })
  expect(controls).toContainElement(screen.getByRole('button', { name: /^Notes: / }))
})

// The note is on the picker: the Overview's layout numbers it 1, the first pin down the page, and lists
// its card in the rail.
test("the picker's note is Note 1 on the Overview", () => {
  twoLiveSetups()
  renderOverview({ notes: true })

  expect(screen.getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(screen.getByLabelText('Note 1: Setups')).toBeInTheDocument()
  const heading = screen.getByRole('heading', { level: 1, name: 'Network Agent' })
  expect(heading.parentElement).toContainElement(screen.getByRole('img', { name: 'Note 1' }))
})

// The notes, on the whole fleet. They are on unless the test says so, and the cards are in the layout's
// rail: jsdom does no layout, and the layout counts a width it cannot measure as wide. They are numbered
// down the page, so a note on an alert, which is above the machines, comes before the machines'.
const cardNames = () =>
  screen.queryAllByLabelText(/^Note \d+: /).map((card) => card.getAttribute('aria-label'))

// The two notes of the devices line come first on every Overview, round it and inside it (Task 9), so the
// cards are numbered after them. `named` gives the names of the cards for these titles, numbered from 1
// in this order.
const STATUS_TITLE = 'Online or offline comes from ping, not the metrics stream'
const named = (...of: string[]) => of.map((title, i) => `Note ${i + 1}: ${title}`)
const DEVICES_NOTES = [STATUS_TITLE, 'Devices']
const WHOLE = [...DEVICES_NOTES, 'Machines', 'Failover and replacement', SHARED, 'Discovery']

test('notes on with no machine rows: the one line has Note 3 on the heading and no failover note', () => {
  // Monitoring has not started, so no machine has a row and the table is one line saying so. The
  // failover note has no table to pin to, so the shared devices' note (the 2 routers an agent outside
  // the setups polls) comes after the heading's and the Discovery section's last.
  updateState(() => discovered())
  renderOverview({ notes: true })

  expect(screen.getByText('No machines yet: monitoring has not started.')).toBeInTheDocument()
  expect(cardNames()).toEqual(named(...DEVICES_NOTES, 'Machines', SHARED, 'Discovery'))
  const heading = screen.getByRole('heading', { level: 2, name: 'Machines' })
  expect(within(heading.parentElement as HTMLElement).getByRole('img', { name: 'Note 3' })).toBeInTheDocument()
})

test("the title row is inside the notes layout: the devices line's notes come first, then the Machines heading's", () => {
  updateState(() => wholeFleet())
  renderOverview({ notes: true })

  expect(cardNames()).toEqual(named(...WHOLE))
  // The layout's column, beside the rail, holds the title row and the sections.
  const column = screen.getByLabelText('Notes').previousElementSibling as HTMLElement
  expect(column).toContainElement(screen.getByRole('heading', { level: 1, name: 'Network Agent' }))
  expect(column).toContainElement(screen.getByRole('link', { name: 'Edit setup' }))
  expect(column).toContainElement(screen.getByRole('button', { name: 'Notes: On' }))
  expect(column).toContainElement(screen.getByRole('heading', { level: 2, name: 'Saved setup' }))
  // Notes 1 and 2 are the devices line's. Note 3 is pinned to the heading and Note 4 to the table; Note 5
  // is the shared devices' heading's and Note 6 the discovery line's.
  const heading = screen.getByRole('heading', { level: 2, name: 'Machines' })
  expect(within(heading.parentElement as HTMLElement).getByRole('img', { name: 'Note 3' })).toBeInTheDocument()
  // The note's box holds the scroll box (the region and the fades over its edges).
  const table = machinesRegion().parentElement?.parentElement as HTMLElement
  expect(within(table).getByRole('img', { name: 'Note 4' })).toBeInTheDocument()
})

test('the capacity and upgrade notes show only with their alerts', () => {
  updateState(() => wholeFleet())
  renderOverview({ notes: true })
  expect(cardNames()).toEqual(named(...WHOLE))

  act(() => updateState(raiseFlowVolume))
  expect(cardNames()).toEqual(named(
    ...DEVICES_NOTES, 'Capacity alerts', 'Machines', 'Failover and replacement', SHARED, 'Discovery',
  ))

  act(() => updateState(offerUpgrade))
  expect(cardNames()).toEqual(named(
    ...DEVICES_NOTES, 'Capacity alerts', 'Upgrades', 'Machines', 'Failover and replacement', SHARED, 'Discovery',
  ))

  // The machine the alert asks for joins, and the alert and its note go.
  act(() => updateState((s) => settle(joinMachine(s))))
  expect(cardNames()).toEqual(named(
    ...DEVICES_NOTES, 'Upgrades', 'Machines', 'Failover and replacement', SHARED, 'Discovery',
  ))

  act(() => updateState(() => wholeFleet()))
  expect(cardNames()).toEqual(named(...WHOLE))
})

test('notes off: no pins or cards, and the page is whole', async () => {
  const user = userEvent.setup()
  updateState(() => offerUpgrade(raiseFlowVolume(wholeFleet())))
  renderOverview({ notes: true })
  expect(cardNames()).toHaveLength(8)

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(cardNames()).toEqual([])
  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toEqual([])
  expect(screen.queryByLabelText('Notes')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Notes: Off' })).toHaveAttribute('aria-pressed', 'false')
  expect(machinesRegion()).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add a machine for flow' })).toBeInTheDocument()
  expect(screen.getByText(UPGRADE_BANNER)).toBeInTheDocument()
})

// The diagrams of flow and of syslog, as step 6 draws them: a region each, with the list of the
// addresses the kind's machines receive at.
const diagram = (kind: 'flow' | 'syslog') =>
  screen.queryByRole('region', { name: `How ${kind} reaches New Relic` })
const addressList = (kind: 'Flow' | 'Syslog') =>
  within(screen.getByRole('list', { name: `${kind} addresses` })).getAllByRole('listitem')
    .map((item) => item.textContent)

test('flow and syslog are two diagrams under their own heading, in place of the listeners', () => {
  updateState(() => wholeFleet())
  renderOverview()

  const heading = screen.getByRole('heading', { level: 2, name: 'Flow and syslog' })
  const section = heading.closest('section') as HTMLElement
  expect(within(section).getByRole('region', { name: 'How flow reaches New Relic' })).toBe(diagram('flow'))
  expect(within(section).getByRole('region', { name: 'How syslog reaches New Relic' })).toBe(diagram('syslog'))
  expect(follows(machinesRegion(), heading)).toBe(true)
  expect(follows(heading, screen.getByRole('heading', { level: 2, name: 'Discovery' }))).toBe(true)
})

test('only the diagrams of kinds that are on', () => {
  updateState(() => applyLiveMonitor(setSyslog(wholeFleet(), false)))
  renderOverview()

  expect(diagram('flow')).toBeInTheDocument()
  expect(diagram('syslog')).toBeNull()
  expect(screen.queryByRole('list', { name: 'Syslog addresses' })).not.toBeInTheDocument()

  act(() => updateState((s) => applyLiveMonitor(setFlow(s, false))))

  // With neither on the section has nothing to show, so it is left out, as step 6's row of diagrams is.
  expect(diagram('flow')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Flow and syslog' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Machines', SHARED, 'Discovery', 'Saved setup',
  ])
})

// Each flow and syslog machine receives at an address of its own, by the slot it holds, and the
// table says it in the machine's role.
test('each flow machine is at its own address', () => {
  updateState(() => wholeFleet())
  renderOverview()

  expect(addressList('Flow')).toEqual(
    Array.from({ length: 8 }, (_, i) => `10.20.0.${31 + i} UDP 9995on ${nameOf(13 + i)}Copy 10.20.0.${31 + i}`),
  )
  expect(addressList('Syslog')).toEqual([
    '10.20.0.41 UDP 514on nyc-netagent-21Copy 10.20.0.41',
    '10.20.0.42 UDP 514on nyc-netagent-22Copy 10.20.0.42',
  ])
  expect(within(diagram('flow') as HTMLElement).getByText('10.20.0.31 to 10.20.0.38 UDP 9995')).toBeInTheDocument()
  expect(rowOfMachine(nameOf(14))[ROLE]).toBe('Flow · holds 10.20.0.32 UDP 9995')
  expect(rowOfMachine(nameOf(21))[ROLE]).toBe('Syslog · holds 10.20.0.41 UDP 514')
})

test('after -13 fails, its address is on -23', () => {
  updateState(() => failMachine(wholeFleet(), nameOf(13)))
  renderOverview()

  expect(addressList('Flow')[0]).toBe('10.20.0.31 UDP 9995on nyc-netagent-23Copy 10.20.0.31')
  expect(addressList('Flow')[1]).toBe('10.20.0.32 UDP 9995on nyc-netagent-14Copy 10.20.0.32')
  expect(rowOfMachine(nameOf(23))[ROLE]).toBe('Flow · holds 10.20.0.31 UDP 9995')
  expect(rowOfMachine(nameOf(13))).toEqual(expect.arrayContaining(['Failover', 'Offline']))
})

// -13 fails and -23 takes its slot and address, and -21 fails with no failover machine left, so it
// keeps its slot and its address, offline.
const twoFailures = () => failMachine(failMachine(wholeFleet(), nameOf(13)), nameOf(21))

// The table and the diagrams read the holder of each address from the same place (addresses), so for
// every address the row of its holder says it holds it, and the diagram's list has it on that machine.
test('the table and the diagrams name the same holder of every address', () => {
  updateState(twoFailures)
  renderOverview()

  const held = addresses(getState())
  expect(held.flow[0].holder).toBe(nameOf(23))
  expect(held.syslog[0].holder).toBe(nameOf(21))
  for (const [kind, list] of [['flow', 'Flow'], ['syslog', 'Syslog']] as const) {
    held[kind].forEach(({ address, holder, slot, live }) => {
      expect(holder).not.toBeNull()
      expect(rowOfMachine(holder as string)[ROLE]).toBe(`${list} · holds ${address}`)
      const item = addressList(list)[slot] as string
      expect(item.startsWith(`${address}on ${holder}${live ? '' : ' · offline'}`)).toBe(true)
      expect(item.includes('Copy')).toBe(live)
    })
  }
})

// Each machine that stopped responding has one Replace machine, on its own banner. The table has none.
test('each failed machine shows exactly one Replace machine, on its banner', () => {
  updateState(twoFailures)
  renderOverview()

  const buttons = screen.getAllByRole('button', { name: 'Replace machine' })
  expect(buttons).toHaveLength(2)
  for (const name of [nameOf(13), nameOf(21)]) {
    const banner = bannerSaying(new RegExp(`^${name} stopped responding`))
    const row = banner.parentElement?.parentElement as HTMLElement
    expect(within(row).getAllByRole('button', { name: 'Replace machine' })).toHaveLength(1)
  }
  expect(within(machinesRegion()).queryByRole('button')).not.toBeInTheDocument()
})

// Step 5 is one screen, and flow lives on the Flow page, so nothing on the Overview opens a tab of it.
// The three machines have every alert that links: Edit setup, Poll every 2 min and Review new devices.
test('no link on the Overview opens a tab of a step', () => {
  updateState(everyAlert)
  const { container } = renderOverview({ notes: true })

  const hrefs = Array.from(container.querySelectorAll('a'), (link) => link.getAttribute('href'))
  expect(hrefs).toHaveLength(3)
  expect(hrefs.filter((href) => href?.includes('tab='))).toEqual([])
})

test('Raise flow volume, then a machine: the ninth flow machine is at its own address', () => {
  updateState(() => raiseFlowVolume(wholeFleet()))
  renderOverview()
  expect(addressList('Flow')).toHaveLength(8)

  act(() => updateState((s) => settle(joinMachine(s))))

  expect(addressList('Flow')).toHaveLength(9)
  expect(addressList('Flow')[8]).toBe('10.20.0.39 UDP 9995on nyc-netagent-24Copy 10.20.0.39')
  expect(rowOfMachine(nameOf(24))[ROLE]).toBe('Flow · holds 10.20.0.39 UDP 9995')
  expect(rowOfMachine(nameOf(23))[ROLE]).toBe('Failover')
})

// The discovery line and Run discovery now, under the Discovery heading. The line says when discovery
// last ran, what it found and when the next one is; the button follows it.
const BEFORE_ANY_RUN = 'Last discovery: during setup · Next: tomorrow at 02:14'
const SCHEDULED_RUN =
  'Last discovery: today at 02:14 (scheduled) · 14 new devices · Next: tomorrow at 02:14'
const RUN_BY_YOU = 'Last discovery: today at 10:42 (run by you) · 14 new devices · Next: tomorrow at 10:42'
const runNow = () => screen.getByRole('button', { name: 'Run discovery now' })
const discoverySection = () =>
  screen.getByRole('heading', { level: 2, name: 'Discovery' }).closest('section') as HTMLElement

test('the Overview shows the last-discovery line and Run discovery now', () => {
  updateState(() => running())
  renderOverview()

  expect(within(discoverySection()).getByText(BEFORE_ANY_RUN)).toBeInTheDocument()
  expect(within(discoverySection()).getByRole('button', { name: 'Run discovery now' })).toBe(runNow())
  expect(runNow()).not.toHaveAttribute('aria-disabled')
  expect(follows(screen.getByText(BEFORE_ANY_RUN), runNow())).toBe(true)
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()

  // A discovery that ran on its own moves the line on.
  act(() => updateState(triggerScheduledDiscovery))

  expect(screen.getByText(SCHEDULED_RUN)).toBeInTheDocument()
  expect(screen.queryByText(BEFORE_ANY_RUN)).not.toBeInTheDocument()
})

test('pressing it shows the progress, then the new line', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()

  await user.click(runNow())

  // The progress takes the line's place, and the bar follows the same whole percent.
  expect(screen.getByText('Discovering… 0%')).toBeInTheDocument()
  expect(screen.queryByText(BEFORE_ANY_RUN)).not.toBeInTheDocument()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  tick(5)
  expect(screen.getByText('Discovering… 50%')).toBeInTheDocument()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')

  tick(DISCOVERY_RUN_TICKS - 5)

  expect(screen.getByText(RUN_BY_YOU)).toBeInTheDocument()
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Discovering/)).not.toBeInTheDocument()
  expect(runNow()).not.toHaveAttribute('aria-disabled')
  expect(screen.getByText(SCHEDULED_14)).toBeInTheDocument()
})

// The button is off for as long as a run is in progress: one discovery runs at a time. It is marked
// aria-disabled and not disabled, so the focus the press gave it stays on it through the run.
test('the button is off while a run is in progress', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()

  await user.click(runNow())
  tick(3)

  expect(runNow()).toHaveAttribute('aria-disabled', 'true')
  expect(runNow()).toHaveFocus()
  expect(screen.getByText('Discovering… 30%')).toBeInTheDocument()

  // A second press changes nothing: the run carries on from its tick and no second one starts.
  await user.click(runNow())

  expect(screen.getByText('Discovering… 30%')).toBeInTheDocument()
  expect(getState().scheduled.running).toBe(3)

  tick(DISCOVERY_RUN_TICKS - 3)

  expect(runNow()).not.toHaveAttribute('aria-disabled')
})

test('pins the discovery note on the line', () => {
  updateState(() => wholeFleet())
  renderOverview({ notes: true })

  expect(cardNames()).toEqual(named(...WHOLE))
  // The pin is on the block that holds the line, and not on the heading or the button.
  const box = screen.getByText(BEFORE_ANY_RUN).parentElement?.parentElement as HTMLElement
  expect(within(box).getByRole('img', { name: 'Note 6' })).toBeInTheDocument()
  expect(box).not.toContainElement(runNow())
  // The pin stands after the line (an `inline` note, in a row with it): on the corner of a block that has
  // no padding it covered the line's last characters, "02:14" read "02:1".
  expect(box).toHaveStyle({ display: 'inline-flex' })
  // It is the only pin in the section: the heading has none.
  expect(within(discoverySection()).getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(1)
})

// The devices more than one agent monitors: a section that is on the page only while the picked setup
// has such a device. Production shares the 2 DC02 routers an agent outside the setups polls from the
// start, so the Demo's journey has the section from the day monitoring starts.
const sharedHeading = () => screen.queryByRole('heading', { level: 2, name: SHARED })
const sharedSection = () => sharedHeading()?.closest('section') as HTMLElement
const TWO_LINE = '2 devices are also monitored by another agent · their data is sent once by each'

// The names the section lists, in its rows.
const sharedRows = () =>
  within(within(sharedSection()).getByRole('table', { name: SHARED })).getAllByRole('row').slice(1)
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))

test('the section sits between Flow and syslog and Discovery while the setup shares a device', () => {
  updateState(() => wholeFleet())
  renderOverview()

  // The sections are siblings: Flow and syslog stands right before it and Discovery right after.
  const before = sharedSection().previousElementSibling as HTMLElement
  const after = sharedSection().nextElementSibling as HTMLElement
  expect(within(before).getByRole('heading', { level: 2 })).toHaveTextContent('Flow and syslog')
  expect(within(after).getByRole('heading', { level: 2 })).toHaveTextContent('Discovery')
  expect(within(sharedSection()).getByRole('button', { name: 'See them' }).closest('p')?.textContent)
    .toBe(`${TWO_LINE} · See them`)
  // The list is closed until the customer opens it.
  expect(within(sharedSection()).queryByRole('table')).not.toBeInTheDocument()
})

test('with the Flow and syslog section left out the section follows Machines', () => {
  updateState(() => applyLiveMonitor(setSyslog(setFlow(wholeFleet(), false), false)))
  renderOverview()

  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
    .toEqual(['Machines', SHARED, 'Discovery', 'Saved setup'])
})

// Production and the Lab, both live, Production picked: the Lab's 4 core switches are Production's too.
function productionBesideTheLab() {
  updateAccount(() => accountOf(threeMachines(), joined(labLive(), 2)))
}

test('with the Lab beside it, Production lists 6, and the Lab its 4 as also monitored by Production', async () => {
  const user = userEvent.setup()
  productionBesideTheLab()
  renderOverview()

  // The firewalls' problem has a See them of its own above the section, so the section is asked.
  expect(within(sharedSection()).getByRole('button', { name: 'See them' }).closest('p')?.textContent)
    .toContain('6 devices are also monitored by another agent')
  await user.click(within(sharedSection()).getByRole('button', { name: 'See them' }))
  expect(sharedRows()).toEqual([
    ['NY-NYC-HQ01-SW1', '10.10.24.9', 'Acme Retail – Lab'],
    ['NY-NYC-HQ01-SW2', '10.10.24.10', 'Acme Retail – Lab'],
    ['NY-NYC-HQ01-SW3', '10.10.24.11', 'Acme Retail – Lab'],
    ['NY-NYC-HQ01-SW4', '10.10.24.12', 'Acme Retail – Lab'],
    ['NJ-SEC-DC02-RTR1', '10.10.16.1', 'An agent outside your setups'],
    ['NJ-SEC-DC02-RTR2', '10.10.16.2', 'An agent outside your setups'],
  ])

  await user.selectOptions(setupList(), LAB)

  // The Lab's Overview is its own: 4 devices, with no router the agent outside polls. The list stays
  // open, as the customer left it, and lists the Lab's devices.
  expect(within(sharedSection()).getByRole('button', { name: 'Hide them' }).closest('p')?.textContent)
    .toBe('4 devices are also monitored by another agent · their data is sent once by each · Hide them')
  expect(sharedRows()).toEqual([
    ['NY-NYC-HQ01-SW1', '10.10.24.9', 'Acme Retail – Production'],
    ['NY-NYC-HQ01-SW2', '10.10.24.10', 'Acme Retail – Production'],
    ['NY-NYC-HQ01-SW3', '10.10.24.11', 'Acme Retail – Production'],
    ['NY-NYC-HQ01-SW4', '10.10.24.12', 'Acme Retail – Production'],
  ])
})

test('no section when the setup shares nothing', () => {
  // Over 10.64.0.0/16 the setup finds none of the devices another agent monitors.
  updateState(() => joined(liveOver('10.64.0.0/16'), 3))
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Machines' })).toBeInTheDocument()
  expect(sharedHeading()).not.toBeInTheDocument()
  expect(screen.queryByText(/also monitored by another agent/)).not.toBeInTheDocument()
  // The firewalls' problem above the sections has a See them of its own, and no section has one.
  const seeThem = screen.queryAllByRole('button', { name: 'See them' })
  expect(seeThem.filter((button) => button.closest('section') !== null)).toEqual([])
})

test('the section comes and goes as a setup starts and stops sharing', () => {
  updateState(() => joined(liveOver('10.64.0.0/16'), 3))
  renderOverview()
  expect(sharedHeading()).not.toBeInTheDocument()

  act(() => updateState(() => wholeFleet()))
  expect(sharedHeading()).toBeInTheDocument()

  act(() => updateState(() => joined(liveOver('10.64.0.0/16'), 3)))
  expect(sharedHeading()).not.toBeInTheDocument()
})

test("the section's heading carries its note, and with the notes off the section stays", async () => {
  const user = userEvent.setup()
  updateState(() => wholeFleet())
  renderOverview({ notes: true })

  expect(cardNames()).toEqual(named(...WHOLE))
  const heading = sharedHeading() as HTMLElement
  expect(within(heading.parentElement as HTMLElement).getByRole('img', { name: 'Note 5' })).toBeInTheDocument()
  // The note is on the heading and not on the line or the button under it.
  expect(within(sharedSection()).getAllByRole('img', { name: /^Note \d+$/ })).toHaveLength(1)

  await user.click(screen.getByRole('button', { name: 'Notes: On' }))

  expect(cardNames()).toEqual([])
  expect(screen.queryAllByRole('img', { name: /^Note \d+$/ })).toEqual([])
  expect(sharedHeading()).toBeInTheDocument()
  expect(within(sharedSection()).getByRole('button', { name: 'See them' })).toBeInTheDocument()
})

// The devices line is the first thing under the heading and the line that says what the agent
// monitors, above the alerts and the machines, and it follows the devices the Demo takes offline,
// which are a device issue with their hostnames behind "See them". It is built on the sample's
// 10,412 devices, as live() has them.
test('the devices line stands above the alerts and the machines, and the offline devices are a problem', async () => {
  const user = userEvent.setup()
  let s = live()
  const down = monitoredLoads(s).filter(({ mode }) => mode === 'snmp').slice(0, 32)
  s = { ...s, devices: { ...s.devices, offline: down.map(({ device }) => device.id) } }
  updateState(() => s)
  renderOverview()
  const line = screen.getByText(
    '10,412 devices · 10,380 online · 32 offline · online or offline comes from ping, ' +
    'offline after 3 missed pings in a row',
  )
  const before = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  expect(before(line, screen.getByText('32 devices are offline: they missed 3 pings in a row.'))).toBe(true)
  expect(before(line, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
  expect(before(screen.getByRole('heading', { level: 1, name: 'Network Agent' }), line)).toBe(true)

  const row = screen.getByText('32 devices are offline: they missed 3 pings in a row.').parentElement!
  await user.click(within(row.parentElement as HTMLElement).getByRole('button', { name: 'See them' }))

  expect(within(row).getAllByRole('listitem').map((item) => item.textContent))
    .toEqual(down.map(({ device }) => device.hostname))

  act(() => updateState((now) => ({ ...now, devices: { ...now.devices, offline: [] } })))

  expect(screen.getByText(/^10,412 devices · 10,412 online · 0 offline/)).toBeInTheDocument()
  expect(screen.queryByText(/devices are offline/)).not.toBeInTheDocument()
})

// Flow and syslog by cluster and by machine (Task 5b). On Data center's setup, live (dcLive), which keeps
// 4,000 flow records and 800 syslog messages a second on machines of its own: flow at 10.30.1.31 to .33 and
// syslog at 10.30.1.41, its SNMP traps at 10.30.1.23. Built once: no test changes a state in place.
let dcBuilt: NetworkAgentState | undefined
function dcState(): NetworkAgentState {
  if (dcBuilt === undefined) dcBuilt = dcLive()
  return dcBuilt
}

// A machine's group in the table of machines (its two lines), by the machine's name: a machine of a
// cluster has the cluster's name under its own, in the same cell.
function groupOfMachine(name: string): HTMLElement {
  const group = within(machinesTable()).getAllByRole('rowgroup').slice(1).find((each) =>
    within(each).getAllByRole('row')[0].querySelector('td')?.firstElementChild?.textContent === name)
  if (group === undefined) throw new Error(`the table has no row for ${name}`)
  return group
}

// The role cell of a machine's first line, and the text of its second line (the share, the host, the polls).
const roleOfMachine = (name: string): string | null =>
  within(groupOfMachine(name)).getAllByRole('row')[0].querySelectorAll('td')[ROLE].textContent
const secondLineOf = (name: string): string | null =>
  within(groupOfMachine(name)).getAllByRole('row')[1].textContent

test("each cluster that keeps flow or syslog has its diagrams after the setup's, with its machines", () => {
  updateState(() => dcState())
  renderOverview()

  const section = screen.getByRole('heading', { level: 2, name: 'Flow and syslog' }).closest('section') as HTMLElement
  const flow = within(section).getByRole('region', { name: "How Data center's flow reaches New Relic" })
  const syslog = within(section).getByRole('region', { name: "How Data center's syslog reaches New Relic" })
  expect(within(flow).getByText("How Data center's flow reaches New Relic · 4,000 records a second")).toBeInTheDocument()
  expect(within(syslog).getByText("How Data center's syslog reaches New Relic · 800 messages a second")).toBeInTheDocument()
  // The setup's two come first, then each cluster's, flow then syslog.
  expect(follows(diagram('flow') as HTMLElement, diagram('syslog') as HTMLElement)).toBe(true)
  expect(follows(diagram('syslog') as HTMLElement, flow)).toBe(true)
  expect(follows(flow, syslog)).toBe(true)
  // Its three flow machines are at its own addresses, each taking a third of its volume.
  const holders = dcFlow(dcState())
  expect(within(within(flow).getByRole('list', { name: 'Flow addresses' })).getAllByRole('listitem')
    .map((item) => item.textContent)).toEqual(holders.map((holder, i) =>
    `10.30.1.${31 + i} UDP 9995on ${holder}Copy 10.30.1.${31 + i}`))
  expect(within(flow).getAllByText(/ · 1 container · ~1,333 records a second$/)).toHaveLength(3)
  const [syslogHolder] = clusterAddresses(dcState(), 'data-center').syslog.map(({ holder }) => holder)
  expect(within(within(syslog).getByRole('list', { name: 'Syslog addresses' })).getAllByRole('listitem')
    .map((item) => item.textContent)).toEqual([`10.30.1.41 UDP 514on ${syslogHolder}Copy 10.30.1.41`])
  expect(within(syslog).getByText(` · 1 container · ~800 messages a second`, { exact: false })).toBeInTheDocument()
})

test("a cluster's flow machine's row reads its cluster's address and live share", () => {
  updateState(() => dcState())
  renderOverview()

  const [first, , third] = dcFlow(dcState())
  expect(roleOfMachine(first)).toBe('Flow · holds 10.30.1.31 UDP 9995')
  expect(secondLineOf(first)).toContain('1,333 records a second')
  expect(roleOfMachine(third)).toBe('Flow · holds 10.30.1.33 UDP 9995')
  // The setup's own flow machines keep the setup's addresses and a share of the setup's volume.
  expect(roleOfMachine(nameOf(17))).toBe('Flow · holds 10.20.0.31 UDP 9995')
  expect(secondLineOf(nameOf(17))).toContain('1,600 records a second')
  // A machine named for the cluster has its name under its own, and none of the setup's has.
  expect(groupOfMachine(first)).toHaveTextContent(`${first}Data center`)
})

test("a machine that holds a trap address says so in its role, and after a failover the failover machine does", () => {
  const [first] = clusterMachines(dcState(), 'data-center'), [standIn] = dcState().fleet.roles.failover
  updateState(() => dcState())
  const { unmount } = renderOverview()

  expect(roleOfMachine(nameOf(1))).toBe('SNMP polling · holds 10.20.0.23 UDP 162')
  expect(roleOfMachine(first)).toBe('SNMP polling · holds 10.30.1.23 UDP 162')
  expect(roleOfMachine(nameOf(3))).toBe('SNMP polling')
  unmount()

  // The first of Data center's SNMP polling machines fails: the failover machine takes its place, its
  // work and its address, and the row of the machine that failed still says what it was.
  updateState(() => failMachine(dcState(), first))
  renderOverview()
  expect(roleOfMachine(standIn)).toBe('SNMP polling · holds 10.30.1.23 UDP 162')
  expect(roleOfMachine(first)).toBe('SNMP polling')
  expect(within(groupOfMachine(standIn)).getAllByRole('row')[0]).toHaveTextContent(`Standing in for ${first}`)
})

test("a failed Data center flow machine keeps its role, and the one in its place holds its address", () => {
  const [flow] = dcFlow(dcState()), [standIn] = dcState().fleet.roles.failover
  updateState(() => failMachine(dcState(), flow))
  renderOverview()

  expect(roleOfMachine(flow)).toBe('Flow')
  expect(screen.queryByText('No role yet')).not.toBeInTheDocument()
  expect(within(groupOfMachine(flow)).getAllByRole('row')[0]).toHaveTextContent('Offline')
  expect(roleOfMachine(standIn)).toBe('Flow · holds 10.30.1.31 UDP 9995')
  expect(within(groupOfMachine(standIn)).getAllByRole('row')[0]).toHaveTextContent(`Standing in for ${flow}`)
})

// "Flow and syslog" is there while the setup or a cluster has flow or syslog: a cluster that keeps all of
// a kind leaves the setup no machine for it (volumeLeft), and its own diagrams are the section.
test("the flow and syslog section shows while only a cluster keeps flow and syslog", () => {
  // Data center keeps everything the setup expects, and it is saved, so it is the answer in force
  // (applyLiveMonitor).
  const { flowRate, syslogRate } = dcState().monitor
  const all = applyLiveMonitor(changeCluster(dcState(), 'data-center', { flowRate, syslogRate }))
  expect(addresses(all)).toEqual({ flow: [], syslog: [] })
  updateState(() => all)
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Flow and syslog' })).toBeInTheDocument()
  expect(diagram('flow')).toBeNull()
  expect(diagram('syslog')).toBeNull()
  expect(screen.getByRole('region', { name: "How Data center's flow reaches New Relic" })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: "How Data center's syslog reaches New Relic" })).toBeInTheDocument()
})

// The notes of the devices line, the credential alerts, the clusters, the traps and the access lists
// (Task 9). Data center's setup, live, with the Demo's device events applied: 32 devices offline, one that
// stopped answering SNMP, a credential changed on two, traps sent and 12 devices that refuse the failover
// machine. Built once: no test changes a state in place.
let eventsBuilt: NetworkAgentState | undefined
function withEvents(): NetworkAgentState {
  if (eventsBuilt === undefined) {
    eventsBuilt = [
      takeDevicesOffline, stopSnmpOnDevices, changeDeviceCredentials, sendTraps, refuseFailoverSample,
    ].reduce((now, event) => event(now), dcState())
  }
  return eventsBuilt
}

// The titles of the cards in the rail, in the order they are numbered, with their numbers left off.
const titles = () => cardNames().map((name) => (name ?? '').replace(/^Note \d+: /, ''))


test('with the Demo events applied, the Overview has all six notes, the online or offline note first', () => {
  updateState(() => withEvents())
  renderOverview({ notes: true })

  // Reading order: the devices line (the engineering note round it, then its own), the Traps line under
  // it, the credential alert, the access-list problem, and then the sections.
  expect(titles().slice(0, 5)).toEqual([
    STATUS_TITLE, 'Devices', 'Traps', 'Credential alerts', 'Access lists',
  ])
  expect(titles()).toContain('Clusters')
  expect(cardNames()[0]).toBe(`Note 1: ${STATUS_TITLE}`)
})

// A note's pin is in the box round its element: the box is the element's parent, or, for an alert row,
// its parent's (the row's box is round the row).
test('each pin is on its element: the devices line, the Traps line, the first credential alert and the access-list problem', () => {
  updateState(() => withEvents())
  renderOverview({ notes: true })

  // The engineering note's box holds the devices line's box, and both pins, at the corner of the outer
  // box and not in the line's own.
  const line = screen.getByText(/^9,870 devices · 9,838 online · 32 offline · online or offline comes from ping/)
  const outerBox = line.parentElement?.parentElement as HTMLElement
  expect(within(outerBox).getByRole('img', { name: 'Note 1' })).toBeInTheDocument()
  expect(within(outerBox).getByRole('img', { name: 'Note 2' })).toBeInTheDocument()
  expect(within(line.parentElement as HTMLElement).queryByRole('img')).toBeNull()
  // Both notes are on the one line, at one corner, so their pins are in one column, the first's above.
  const column = screen.getByRole('img', { name: 'Note 1' }).parentElement as HTMLElement
  expect(Array.from(column.children)).toEqual([
    screen.getByRole('img', { name: 'Note 1' }), screen.getByRole('img', { name: 'Note 2' }),
  ])
  // The line's box holds the column of the two, with room under for it, so the Traps pin is clear.
  expect(line.parentElement).toHaveStyle({ minHeight: '40px' })
  // The Traps line has its own.
  const traps = screen.getByText(/^Traps · 1,204 today, each tied to its device/)
  expect(within(traps.parentElement as HTMLElement).getByRole('img', { name: 'Note 3' })).toBeInTheDocument()
  // Only the first credential alert has a pin: the second, whose credential no longer works, has none.
  const switched = screen.getByText(/^NY-NYC-HQ01-SW1 stopped answering to/).parentElement?.parentElement
  expect(within(switched?.parentElement as HTMLElement).getByRole('img', { name: 'Note 4' })).toBeInTheDocument()
  const none = screen.getByRole('link', { name: 'Edit credentials' }).parentElement?.parentElement
  expect(follows(switched as HTMLElement, none as HTMLElement)).toBe(true)
  expect(within(none as HTMLElement).queryByRole('img')).toBeNull()
  expect(screen.getAllByRole('img', { name: 'Note 4' })).toHaveLength(1)
  // The access-list problem, which is the last problem of the list, has the Access lists note.
  const access = screen.getByText(/don't accept SNMP from the failover machine/).parentElement?.parentElement
  expect(within(access?.parentElement as HTMLElement).getByRole('img', { name: 'Note 5' })).toBeInTheDocument()
})

// With no capacity alert for a cluster, the Clusters note is on the table of machines, whose lines name
// the clusters their machines work for. It stands inside the failover note's box, on the same table.
test("with no alert for a cluster, the Clusters note is on the Machines table and names the failover machine taking its address", () => {
  updateState(() => withEvents())
  renderOverview({ notes: true })

  expect(clusterCapacityAlerts(withEvents())).toEqual([])
  // The failover note's box holds the Clusters note's box round the table, and both pins, in one column
  // at the failover note's corner and not in the Clusters note's own box.
  const failover = machinesRegion().parentElement?.parentElement?.parentElement as HTMLElement
  const own = machinesRegion().parentElement?.parentElement as HTMLElement
  const failoverPin = screen.getByRole('img', { name: `Note ${titles().indexOf('Failover and replacement') + 1}` })
  const clustersPin = screen.getByRole('img', { name: `Note ${titles().indexOf('Clusters') + 1}` })
  expect(failover).toContainElement(failoverPin)
  expect(failover).toContainElement(clustersPin)
  expect(own).not.toContainElement(clustersPin)
  expect(clustersPin.parentElement).toBe(failoverPin.parentElement)
  // The card says the failover machine takes a cluster's flow, syslog or trap address, with an alert.
  expect(screen.getByLabelText(`Note ${titles().indexOf('Clusters') + 1}: Clusters`)).toHaveTextContent(
    "A failed cluster machine's work goes to the failover machine with an alert, its flow, syslog or trap " +
    'address with it, until the cluster has a machine again.',
  )
})

// A cluster that has an alert of its own carries the note there, with the capacity note round it, and the
// table has none: a note is pinned once.
test("a cluster's capacity alerts carry the Clusters note, once, and the table does not", () => {
  updateState(() => dcPartlyLive())
  renderOverview({ notes: true })

  expect(clusterCapacityAlerts(getState()).length).toBeGreaterThan(0)
  expect(roleCapacityAlerts(getState())).toEqual([])
  expect(titles().filter((title) => title === 'Clusters')).toHaveLength(1)
  const alert = screen.getByText("Data center's flow is at 100% of what its 2 machines take").parentElement
    ?.parentElement?.parentElement as HTMLElement
  const pin = screen.getByRole('img', { name: `Note ${titles().indexOf('Clusters') + 1}` })
  // The capacity note's box holds the rows, and the Clusters note's box is inside it. The pin is in
  // the capacity note's, at its corner.
  expect(alert).not.toContainElement(pin)
  expect(within(alert.parentElement as HTMLElement)
    .getByRole('img', { name: `Note ${titles().indexOf('Capacity alerts') + 1}` })).toBeInTheDocument()
  expect(titles().indexOf('Capacity alerts')).toBeLessThan(titles().indexOf('Clusters'))
  const table = machinesRegion().parentElement?.parentElement as HTMLElement
  expect(within(table).queryByRole('img', { name: `Note ${titles().indexOf('Clusters') + 1}` })).toBeNull()
  // The rows start the capacity note's box, so the two pins are at one corner, in one column.
  const capacity = screen.getByRole('img', { name: `Note ${titles().indexOf('Capacity alerts') + 1}` })
  expect(pin.parentElement).toBe(capacity.parentElement)
})

// With rows of the setup's own above the clusters', the clusters' rows have a corner of their own.
test("the clusters' pin stands on its own corner when the setup has capacity alerts above the clusters'", () => {
  updateState(() => raiseFlowVolume(dcPartlyLive()))
  renderOverview({ notes: true })

  expect(roleCapacityAlerts(getState()).length).toBeGreaterThan(0)
  expect(clusterCapacityAlerts(getState()).length).toBeGreaterThan(0)
  expect(titles().filter((title) => title === 'Clusters')).toHaveLength(1)
  const pin = screen.getByRole('img', { name: `Note ${titles().indexOf('Clusters') + 1}` })
  const capacity = screen.getByRole('img', { name: `Note ${titles().indexOf('Capacity alerts') + 1}` })
  expect(pin.parentElement).not.toBe(capacity.parentElement)
  expect(pin.parentElement).toHaveStyle({ top: '-8px' })
})

// A problem of devices that refuse the failover machine for each place has the note once, on the first.
test('with two access-list problems, the Access lists note is on the first only', () => {
  const s = withEvents()
  const outside = loadsOutsideClusters(s).slice(0, 3).map(({ device }) => device.id)
  updateState(() => ({
    ...s, devices: { ...s.devices, refuseFailover: [...s.devices.refuseFailover, ...outside] },
  }))
  renderOverview({ notes: true })

  expect(problems(getState()).filter(({ accessList }) => accessList)).toHaveLength(2)
  expect(titles().filter((title) => title === 'Access lists')).toHaveLength(1)
  const first = screen.getByText(/in Data center don't accept SNMP from the failover machine/)
  const second = screen.getByText(/in no cluster don't accept SNMP from the failover machine/)
  // The first row's box is the note's, and the second row stands beside it with no pin.
  const note = first.parentElement?.parentElement?.parentElement as HTMLElement
  expect(within(note).getByRole('img', { name: /^Note \d+$/ })).toBeInTheDocument()
  expect(note).not.toContainElement(second)
  expect(within(second.parentElement?.parentElement as HTMLElement).queryByRole('img')).toBeNull()
})

// Each note is there only while its element is. Data center, live, before any Demo event: its devices
// line has the two notes, the Traps line shows with traps in force, and the Clusters note is on the table.
test('the credential, access-list and Traps notes come and go with their elements', () => {
  updateState(() => dcState())
  renderOverview({ notes: true })

  expect(titles().slice(0, 3)).toEqual([STATUS_TITLE, 'Devices', 'Traps'])
  expect(titles()).not.toContain('Credential alerts')
  expect(titles()).not.toContain('Access lists')
  expect(titles()).toContain('Clusters')

  act(() => updateState(changeDeviceCredentials))
  expect(titles().slice(0, 4)).toEqual([STATUS_TITLE, 'Devices', 'Traps', 'Credential alerts'])

  act(() => updateState(refuseFailoverSample))
  expect(titles().slice(0, 5)).toEqual([STATUS_TITLE, 'Devices', 'Traps', 'Credential alerts', 'Access lists'])

  // Traps turned off after go live are off once saved (trapsAnswerInForce), as a customer's Save changes does:
  // the line and its note go; the others stay.
  act(() => updateState((s) => applyLiveMonitor(setTraps(s, false))))
  expect(titles().slice(0, 4)).toEqual([STATUS_TITLE, 'Devices', 'Credential alerts', 'Access lists'])
})

// With no cluster, the Clusters note has no element to be on.
test('a setup with no cluster has no Clusters note', () => {
  updateState(() => wholeFleet())
  renderOverview({ notes: true })

  expect(titles()).not.toContain('Clusters')
  expect(titles().slice(0, 2)).toEqual([STATUS_TITLE, 'Devices'])
})
