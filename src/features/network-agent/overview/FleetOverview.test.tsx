import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { getState, updateState } from '../data/networkAgentStore'
import { setReviewDeferred } from '../logic/devices'
import { problems } from '../logic/fleetAlerts'
import { addMachine } from '../logic/machines'
import { setSchedule } from '../logic/scheduled'
import { advance } from '../logic/simulation'
import { joined, liveOver, running } from '../logic/testStates'
import { UPGRADE_TICKS, offerUpgrade } from '../logic/upgrade'
import { FleetOverview } from './FleetOverview'

beforeEach(() => localStorage.clear())

// Stands in for the setup page, which has its own tests: here it only shows which step opened.
function StepStub() {
  const { step } = useParams()
  return <div>{`setup step: ${step}`}</div>
}

// The overview at its address, with the setup page's route beside it for the links that lead there.
function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/network-agent']}>
      <Routes>
        <Route path="/network-agent" element={<FleetOverview />} />
        <Route path="/network-agent/setup/:step" element={<StepStub />} />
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

const picker = () => screen.getByRole('combobox', { name: 'Discovery schedule' })

test('the schedule is every 6 hours until the customer chooses another', () => {
  updateState(threeMachines)
  renderOverview()

  expect(screen.getByRole('heading', { level: 2, name: 'Discovery schedule' })).toBeInTheDocument()
  expect(picker()).toHaveDisplayValue('Every 6 hours')
  const choices = within(picker()).getAllByRole('option').map((option) => option.textContent)
  expect(choices).toEqual(['Every hour', 'Every 6 hours', 'Every day'])
  expect(screen.getByText('Scheduled discovery checks your ranges for new devices.')).toBeInTheDocument()
})

test('choosing another schedule saves it', async () => {
  const user = userEvent.setup()
  updateState(threeMachines)
  renderOverview()

  await user.selectOptions(picker(), 'Every day')

  expect(getState().scheduled.schedule).toBe('daily')
  expect(picker()).toHaveDisplayValue('Every day')
})

test('the schedule shows the one saved, also when it is changed elsewhere', () => {
  updateState(() => setSchedule(threeMachines(), 'hourly'))
  renderOverview()
  expect(picker()).toHaveDisplayValue('Every hour')

  act(() => updateState((s) => setSchedule(s, 'daily')))

  expect(picker()).toHaveDisplayValue('Every day')
})

const REMINDER =
  'You left Review and customize for later. Your devices are monitored with the defaults until you review them.'

test('a customer who left step 4 for later is reminded, with a link to it', async () => {
  const user = userEvent.setup()
  updateState(() => setReviewDeferred(threeMachines(), true))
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
  updateState(threeMachines)
  renderOverview()

  act(() => updateState((s) => setReviewDeferred(s, true)))
  expect(screen.getByText(REMINDER)).toBeInTheDocument()

  act(() => updateState((s) => setReviewDeferred(s, false)))
  expect(screen.queryByText(REMINDER)).not.toBeInTheDocument()
})

test('there is no reminder before monitoring has started, whatever was chosen', () => {
  const notStarted = { ...threeMachines(), golive: { started: false, collectors: {} } }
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

  // The first machine is being upgraded and the others wait. Nothing is left for the banner to offer.
  const [first, second, third] = machineRowsShown()
  expect([first[1], first[8]]).toEqual(['Upgrading to 2.4.1', 'Upgrading…'])
  expect([second[1], second[8]]).toEqual(['Online', 'Queued'])
  expect([third[1], third[8]]).toEqual(['Online', 'Queued'])
  expect(screen.queryByText(UPGRADE_BANNER)).not.toBeInTheDocument()

  // Once its ticks are over the first runs the new version, and the second takes its turn.
  tick(UPGRADE_TICKS)
  const [done, next] = machineRowsShown()
  expect([done[1], done[2], done[8]]).toEqual(['Online', '2.4.1', 'Up to date'])
  expect([next[1], next[2], next[8]]).toEqual(['Upgrading to 2.4.1', '2.4.0', 'Upgrading…'])
})

test('Upgrade on one machine of the table upgrades that machine and leaves the banner', async () => {
  const user = userEvent.setup()
  updateState(() => offerUpgrade(running()))
  renderOverview()

  const thirdRow = within(machinesTable()).getByRole('row', { name: /^nyc-netagent-03/ })
  await user.click(within(thirdRow).getByRole('button', { name: 'Upgrade' }))

  expect(getState().upgrade).toMatchObject({ current: 'nyc-netagent-03', queue: [] })
  expect(machineRowsShown().map((row) => row[8])).toEqual(['Upgrade', 'Upgrade', 'Upgrading…'])
  expect(screen.getByText(UPGRADE_BANNER)).toBeInTheDocument()
})

test('the upgrade banner comes before the reminder', () => {
  updateState(() => setReviewDeferred(offerUpgrade(running()), true))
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

test('the sections come in order: machines, collectors, listeners, then the schedule', () => {
  updateState(() => running())
  renderOverview()

  const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(headings).toEqual(['Machines', 'Collectors', 'Listeners', 'Discovery schedule'])
})

// True when `later` comes after `earlier` on the page.
const follows = (earlier: HTMLElement, later: HTMLElement) =>
  Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING)

test('a problem is an alert: above the upgrade banner, the reminder and the tables', () => {
  updateState(() => setReviewDeferred(offerUpgrade(running()), true))
  renderOverview()

  const [problem] = problems(getState())
  const chip = screen.getByText(problem.label)
  expect(within(chip.parentElement as HTMLElement).getByText(problem.text)).toBeInTheDocument()
  expect(follows(chip, screen.getByText(UPGRADE_BANNER))).toBe(true)
  expect(follows(chip, screen.getByText(REMINDER))).toBe(true)
  expect(follows(chip, screen.getByRole('heading', { level: 2, name: 'Machines' }))).toBe(true)
})

test('with one machine, the alert and the collectors table both say that collectors wait', () => {
  updateState(() => running(1))
  renderOverview()

  expect(screen.getByText('Agent or machine issue')).toBeInTheDocument()
  expect(screen.getByText('9 collectors are waiting for a machine.')).toBeInTheDocument()
  expect(within(collectorsTable()).getAllByText('Waiting for machine')).toHaveLength(9)
})
