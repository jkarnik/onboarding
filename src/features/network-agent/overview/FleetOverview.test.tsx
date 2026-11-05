import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { MASKED_JOIN_TOKEN, installCommand } from '../data/sampleData'
import { setReviewDeferred } from '../logic/devices'
import { failMachine } from '../logic/failover'
import { capacityAlerts, problems } from '../logic/fleetAlerts'
import { addMachine } from '../logic/machines'
import { REPLACE_WAIT_TICKS, REPLACEMENT_TOKEN } from '../logic/recovery'
import { scheduledAlert, triggerScheduledDiscovery } from '../logic/scheduled'
import { SETUP_SUMMARY_PATH } from '../logic/setup'
import { advance } from '../logic/simulation'
import { joined, liveOver, running, savedAs, settle, withoutRules } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { UPGRADE_TICKS, offerUpgrade, upgradeMachine } from '../logic/upgrade'
import { FleetOverview } from './FleetOverview'

beforeEach(() => localStorage.clear())

// Stands in for the setup page, which has its own tests: here it only shows which step opened.
function StepStub() {
  const { step } = useParams()
  return <div>{`setup step: ${step}`}</div>
}

// The overview at its address, with the routes of the pages its links lead to beside it: the setup
// page, the review of the new devices, the Profiles page and the setup summary. Each has tests of its
// own, so here each only shows that its link opened it.
function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<FleetOverview />} />
        <Route path="/network-agent/setup/:step" element={<StepStub />} />
        <Route path="/network-agent/new-devices" element={<div>The review page</div>} />
        <Route path="/network-agent/profiles" element={<div>The Profiles page</div>} />
        <Route path={SETUP_SUMMARY_PATH} element={<div>The summary page</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

// The demo once monitoring has started on three machines, with the first discovery done: the first
// machine and two the Demo's "Add a machine" has added.
const threeMachines = () => joined(liveOver(), 3)

const SUMMARY = '9,870 devices · 3 machines · flow + syslog'

test('a live demo shows the heading and what the agent is monitoring', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(screen.getByText(SUMMARY)).toBeInTheDocument()
})

test('the summary follows the demo as it changes', () => {
  updateState(threeMachines)
  renderOverview()

  act(() => updateState(addMachine))

  expect(screen.getByText('9,870 devices · 4 machines · flow + syslog')).toBeInTheDocument()
  expect(screen.queryByText(SUMMARY)).not.toBeInTheDocument()
})

test('a live demo with nothing to summarize has a heading and no empty line under it', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  const { container } = renderOverview()

  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' })).toBeInTheDocument()
  expect(container.querySelector('p:empty')).toBeNull()
})

// The way into the setup summary, the page the Integrations row's Edit opens too: a link beside the
// page's heading, the next thing in its row.
test('Edit setup, beside the heading, opens the setup summary', async () => {
  const user = userEvent.setup()
  updateState(threeMachines)
  renderOverview()
  const link = screen.getByRole('link', { name: 'Edit setup' })

  expect(link).toHaveAttribute('href', SETUP_SUMMARY_PATH)
  expect(screen.getByRole('heading', { level: 1, name: 'Network Agent' }).nextElementSibling).toBe(link)

  await user.click(link)

  expect(screen.getByText('The summary page')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Network Agent' })).not.toBeInTheDocument()
})

// Discovery runs every 24 hours on its own, so there is no schedule to choose. The section keeps its
// heading and its hint.
test('there is no discovery schedule to choose', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Discovery schedule' })).toBeInTheDocument()
  expect(screen.getByText('Scheduled discovery checks your ranges for new devices.')).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: 'Discovery schedule' })).not.toBeInTheDocument()
  expect(screen.queryByRole('option', { name: 'Every hour' })).not.toBeInTheDocument()
})

const REMINDER =
  'You left Review and customize for later. Your devices are monitored with the defaults until you review them.'

// Step 4 left for later by a customer who has changed nothing that steps 4 and 5 save, which is what
// the reminder is for: the sample's three exclusion rules are taken away first, as a rule is one of those.
const leftForLater = (s: NetworkAgentState): NetworkAgentState => setReviewDeferred(withoutRules(s), true)

test('a customer who left step 4 for later is reminded, with a link to it', async () => {
  const user = userEvent.setup()
  updateState(() => leftForLater(threeMachines()))
  renderOverview()

  expect(screen.getByText(REMINDER)).toBeInTheDocument()
  const link = screen.getByRole('link', { name: 'Review and customize' })
  expect(link).toHaveAttribute('href', '/network-agent/setup/review')

  await user.click(link)

  expect(screen.getByText('setup step: review')).toBeInTheDocument()
})

test('there is no reminder when step 4 was not left for later', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Review and customize' })).not.toBeInTheDocument()
})

test('the reminder comes and goes with the choice', () => {
  updateState(() => withoutRules(threeMachines()))
  renderOverview()

  act(() => updateState((s) => setReviewDeferred(s, true)))
  expect(screen.getByText(REMINDER)).toBeInTheDocument()

  act(() => updateState((s) => setReviewDeferred(s, false)))
  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument()
})

test('there is no reminder before monitoring has started, whatever was chosen', () => {
  const notStarted = { ...threeMachines(), golive: { started: false, collectors: {}, baseline: null } }
  updateState(() => setReviewDeferred(notStarted, true))
  renderOverview()

  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument()
})

const machinesTable = () => screen.getByRole('table', { name: 'Machines' })

// The rows of the Machines table's body, as the text of their cells.
function machineRowsShown() {
  const [, body] = within(machinesTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row')
    .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))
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
  expect(within(section as HTMLElement).getByRole('table', { name: 'Machines' })).toBe(machinesTable())
  expect(machineRowsShown().map(([name]) => name)).toEqual([
    'nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03',
  ])
})

test('a live demo with no machine says so under the Machines heading', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Machines' })).toBeInTheDocument()
  expect(screen.getByText('No machines yet: none has joined.')).toBeInTheDocument()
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
  const [first, second, third] = machineRowsShown()
  expect([first[1], first[8]]).toEqual(['Upgrading to 2.4.1', 'Upgrading…'])
  expect([second[1], second[8]]).toEqual(['Online', 'Queued'])
  expect([third[1], third[8]]).toEqual(['Online', 'Queued'])
  expect(screen.queryByText(UPGRADE_BANNER)).not.toBeInTheDocument()
  expect(screen.getByRole('status').textContent).toBe(UPGRADE_ROLLING)
  expect(screen.getByRole('status')).toHaveFocus()

  // Once its ticks are over the first runs the new version, and the second takes its turn.
  tick(UPGRADE_TICKS)
  const [done, next] = machineRowsShown()
  expect([done[1], done[2], done[8]]).toEqual(['Online', '2.4.1', 'Up to date'])
  expect([next[1], next[2], next[8]]).toEqual(['Upgrading to 2.4.1', '2.4.0', 'Upgrading…'])
  expect(screen.getByRole('status').textContent).toBe(UPGRADE_ROLLING)

  tick(2 * UPGRADE_TICKS)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('Upgrade on one machine of the table upgrades that machine, and the banner says so', async () => {
  const user = userEvent.setup()
  updateState(() => offerUpgrade(running()))
  renderOverview()

  const thirdRow = within(machinesTable()).getByRole('row', { name: /^nyc-netagent-03/ })
  await user.click(within(thirdRow).getByRole('button', { name: 'Upgrade nyc-netagent-03' }))

  expect(getState().upgrade).toMatchObject({ current: 'nyc-netagent-03', queue: [] })
  expect(machineRowsShown().map((row) => row[8])).toEqual(['Upgrade', 'Upgrade', 'Upgrading…'])
  expect(screen.queryByText(UPGRADE_BANNER)).not.toBeInTheDocument()
  expect(screen.getByRole('status').textContent).toBe(UPGRADE_ROLLING)
  expect(screen.getByRole('status')).toHaveFocus()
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

test('the upgrade banner comes before the reminder', () => {
  updateState(() => leftForLater(offerUpgrade(running())))
  renderOverview()

  const banner = screen.getByText(UPGRADE_BANNER)
  const reminder = screen.getByText(REMINDER)
  expect(banner.compareDocumentPosition(reminder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

const collectorsTable = () => screen.getByRole('table', { name: 'Collectors' })

test('the collectors are a section of their own, with the table under its heading', () => {
  updateState(() => running())
  renderOverview()

  const heading = screen.getByRole('heading', { level: 2, name: 'Collectors' })
  const section = heading.closest('section')
  expect(section).not.toBeNull()
  expect(within(section as HTMLElement).getByRole('table', { name: 'Collectors' }))
    .toBe(collectorsTable())
  // The header row and a row for each of the 12 collectors.
  expect(within(collectorsTable()).getAllByRole('row')).toHaveLength(13)
})

test('the listeners are a section of their own, with a figure for each one that is on', () => {
  updateState(() => running())
  renderOverview()

  const heading = screen.getByRole('heading', { level: 2, name: 'Listeners' })
  const section = heading.closest('section') as HTMLElement
  expect(within(section).getByText('Flow · 4,440 flows/s')).toBeInTheDocument()
  expect(within(section).getByText('Syslog · 240 messages/s')).toBeInTheDocument()
})

test('the sections come in order: machines, collectors, listeners, the schedule, then the saved setup', () => {
  updateState(() => running())
  renderOverview()

  const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(headings).toEqual([
    'Machines', 'Collectors', 'Listeners', 'Discovery schedule', 'Saved setup',
  ])
})

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

// With no failover machine, a machine that upgrades pauses its work, which is a problem. The banner
// is in its rolling words while the machine upgrades.
test('a problem is an alert: above the upgrade banner, the reminder and the tables', () => {
  updateState(() => upgradeMachine(leftForLater(offerUpgrade(running())), 'nyc-netagent-02'))
  renderOverview()

  const [problem] = problems(getState())
  const chip = screen.getByText(problem.label)
  expect(within(chip.parentElement as HTMLElement).getByText(problem.text)).toBeInTheDocument()
  expect(follows(chip, screen.getByText(UPGRADE_ROLLING))).toBe(true)
  expect(follows(chip, screen.getByText(REMINDER))).toBe(true)
  expect(follows(chip, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

// The collectors table still says that collectors wait. The problems no longer do: a machine runs
// one container, not collectors, and a role that is short of machines is for the capacity alert.
test('with one machine, the collectors table says that collectors wait and no alert does', () => {
  updateState(() => running(1))
  renderOverview()

  expect(within(collectorsTable()).getAllByText('Waiting for machine')).toHaveLength(9)
  expect(screen.queryByText('Agent or machine issue')).not.toBeInTheDocument()
})

// The presenter's three machines with every kind of alert at once: the second machine at 94% planned
// load, the new version on offer, the 14 devices of a scheduled discovery waiting and step 4 left for
// later.
const everyAlert = () => leftForLater(triggerScheduledDiscovery(offerUpgrade(running())))

const SCHEDULED_14 = 'Scheduled discovery found 14 new devices in 3 ranges'

// The problem comes with the upgrade of the second machine, which pauses its work: the banner is in
// its rolling words, and the machine is still at 94% planned load.
test('a machine at its limit is an alert: below the problem, above the upgrade banner and the rest', () => {
  updateState(() => upgradeMachine(everyAlert(), 'nyc-netagent-02'))
  renderOverview()

  const [problem] = problems(getState())
  const [capacity] = capacityAlerts(getState())
  const text = screen.getByText(capacity.text)
  const effect = screen.getByText(capacity.effect)
  expect(follows(screen.getByText(problem.label), text)).toBe(true)
  expect(follows(text, effect)).toBe(true)
  expect(follows(effect, screen.getByText(UPGRADE_ROLLING))).toBe(true)
  expect(follows(effect, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

test('the scheduled-discovery alert comes after the upgrade banner and before the reminder', () => {
  updateState(everyAlert)
  renderOverview()

  expect(scheduledAlert(getState())).toBe(SCHEDULED_14)
  const alert = screen.getByText(SCHEDULED_14)
  expect(follows(screen.getByText(UPGRADE_BANNER), alert)).toBe(true)
  expect(follows(alert, screen.getByText(REMINDER))).toBe(true)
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

test('the capacity alert is gone when a fourth machine joins', () => {
  updateState(() => running())
  renderOverview()
  expect(screen.getByRole('button', { name: 'Copy install command' })).toBeInTheDocument()

  act(() => updateState(addMachine))

  expect(screen.queryByRole('button', { name: 'Copy install command' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Poll less often' })).not.toBeInTheDocument()
})

test('Poll less often, on the capacity alert, opens Profiles', async () => {
  const user = userEvent.setup()
  updateState(() => running())
  renderOverview()

  await user.click(screen.getByRole('link', { name: 'Poll less often' }))

  expect(screen.getByText('The Profiles page')).toBeInTheDocument()
})

test('a fleet with room to spare and no discovery waiting shows neither alert', () => {
  updateState(() => running(4))
  renderOverview()

  expect(screen.queryByText(/planned load/)).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Poll less often' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Review new devices' })).not.toBeInTheDocument()
})

// A machine that stopped responding (step 8), one tick after it fails, which drops the collectors saved
// under its name, as a tick does in the app. In the presenter's three machines the second has no room
// to spare on the others, and in four the others have room for its collectors.
const failedTwo = (machines: number) => advance(failMachine(running(machines), 'nyc-netagent-02'))

const WAITING = 'Waiting for the new machine…'
const WAITS =
  'nyc-netagent-02 stopped responding. Its SNMP polling (710 devices) waits for a replacement.'
const RESTORED =
  'Restored from your saved setup (version 9, saved 2 days ago). No re-discovery needed.'

test('offline: the row reads Offline, and Replace machine opens the box with the command', async () => {
  const user = userEvent.setup()
  updateState(() => failedTwo(3))
  const { container } = renderOverview()

  expect(machineRowsShown().map(([name, status]) => `${name}: ${status}`)).toEqual([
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
  expect(machineRowsShown().map(([, status]) => status)).toEqual(['Online', 'Online', 'Online'])
  expect(screen.queryByRole('button', { name: 'Replace machine' })).not.toBeInTheDocument()
  // The collectors are back, so none waits any more.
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

// The fleet of a customer who took the sample's exclusion rules away before monitoring started, which
// the reminder needs: all 10,214 devices found are monitored, in 14 collectors. It takes five machines
// for the second one's collectors to find room on the others when it fails, and the banner reads as it
// does for the sample's four.
const rulelessFleet = (machines: number) =>
  settle(joined(savedAs(withoutRules(liveOver()), {}), machines))

// The third machine is upgrading when the second fails, and with no failover machine its work
// pauses, which is the problem on the page; the banner is in its rolling words.
test('the recovery panel is the top of the alerts, above the problems, the upgrade banner and the tables', () => {
  updateState(() => advance(failMachine(
    upgradeMachine(setReviewDeferred(offerUpgrade(rulelessFleet(5)), true), 'nyc-netagent-03'),
    'nyc-netagent-02',
  )))
  renderOverview()

  // The upgrade banner is a status too, and a status has no name to find it by, so the recovery panel's
  // is the one that holds the words about the failure.
  const banner = screen
    .getByText(/^nyc-netagent-02 stopped responding\./)
    .closest('[role="status"]') as HTMLElement
  expect(banner).toHaveTextContent(WAITS)
  expect(follows(screen.getByRole('heading', { level: 1, name: 'Network Agent' }), banner)).toBe(true)
  expect(follows(banner, screen.getByText(problems(getState())[0].text))).toBe(true)
  expect(follows(banner, screen.getByText(UPGRADE_ROLLING))).toBe(true)
  expect(follows(banner, screen.getByText(REMINDER))).toBe(true)
  expect(follows(banner, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

const SAVED_INTRO =
  'Your setup is saved in your New Relic account: ranges, credentials (encrypted), device choices, ' +
  'exclusion rules, profiles and the deployment plan.'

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
  expect(follows(screen.getByRole('heading', { level: 2, name: 'Discovery schedule' }), heading)).toBe(true)
  expect(within(savedSetup()).getByText(SAVED_INTRO)).toBeInTheDocument()
  expect(savedVersions()).toEqual([
    'Version 9 · nyc-netagent-03 joined · 2 days ago',
    'Version 8 · nyc-netagent-02 joined · 3 days ago',
    'Version 7 · Started monitoring · 4 days ago',
    'Version 6 · Excluded devices by range 10.10.30.0/24 · 5 days ago',
    'Version 5 · Excluded cameras by MAC vendor Axis Communications · 6 days ago',
    'Version 4 · Excluded printers with hostnames containing printer · 7 days ago',
    'Version 3 · Discovered 10,214 devices · 8 days ago',
    'Version 2 · Chose what to monitor: 3 ranges, 2 credentials, flow and syslog · 9 days ago',
    'Version 1 · Installed the agent on nyc-netagent-01 · 10 days ago',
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
  expect(savedVersions()[0]).toBe('Version 9 · nyc-netagent-03 joined · 2 days ago')

  await user.click(screen.getByRole('button', { name: 'Replace machine' }))
  tick(REPLACE_WAIT_TICKS)

  expect(screen.getByText(RESTORED)).toBeInTheDocument()
  expect(savedVersions().slice(0, 2)).toEqual([
    'Version 10 · Replaced nyc-netagent-02 · today',
    'Version 9 · nyc-netagent-03 joined · 2 days ago',
  ])
})
