import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { setPolling } from '../logic/devices'
import { applyLiveMonitor, foundDevices, skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { addMachine } from '../logic/machines'
import { fillSampleMonitor, setSyslog } from '../logic/monitor'
import { FAILOVER_TEXT } from '../logic/planText'
import { startSetup } from '../logic/setup'
import { running } from '../logic/testStates'
import { MachineCards } from './MachineCards'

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

// `count` more machines join, one after the other, while the cards are on the page.
function join(count: number) {
  for (let i = 0; i < count; i++) act(() => updateState(addMachine))
}

const FAILOVER = 'Extra machine for failover (recommended)'
const MACHINE_2 = 'Machine 2 · needs 4 vCPU / 8 GB'
const MACHINE_3 = 'Machine 3 · needs 4 vCPU / 8 GB'

// Each card is a region named by its title, and the title is an h4, one level under step 6's
// "Machines" heading (an h3). So the h4 headings are the cards on the page, in order.
const titles = () =>
  screen.getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent)
const card = (title: string) => screen.getByRole('region', { name: title })

// The load bars on the page, in order, by the percent each one is at.
const loads = () => screen.getAllByRole('meter').map((bar) => bar.getAttribute('aria-valuenow'))

test('one machine joined', () => {
  discovered()
  render(<MachineCards />)

  // The sample needs three machines and only the first has joined, so two more are still needed.
  // The extra machine for failover is recommended after them.
  expect(titles()).toEqual(['nyc-netagent-01', MACHINE_2, MACHINE_3, FAILOVER])

  // The machine that has joined: its size, what it runs (the first three collectors and the
  // listeners that step 2 turned on), and how full that makes it, as a bar and as a percent.
  const first = card('nyc-netagent-01')
  expect(first).toHaveStyle({ borderStyle: 'solid' })
  expect(within(first).getByText('4 vCPU / 8 GB')).toBeInTheDocument()
  expect(within(first).getByText('3 collectors + flow and syslog listeners')).toBeInTheDocument()
  const bar = within(first).getByRole('meter', { name: 'Planned load' })
  expect(bar).toHaveAttribute('aria-valuenow', '88')
  expect(bar).toHaveAttribute('aria-valuemin', '0')
  expect(bar).toHaveAttribute('aria-valuemax', '100')
  expect(within(first).getByText('88%')).toBeInTheDocument()

  // The machines still needed are dashed and say what they will run, but have no load to show. Their
  // titles already say the size they need, so it is not said a second time.
  for (const [title, collectors] of [[MACHINE_2, '5 collectors'], [MACHINE_3, '4 collectors']]) {
    const needed = card(title)
    expect(needed).toHaveStyle({ borderStyle: 'dashed' })
    expect(within(needed).getByRole('heading', { level: 4, name: title })).toBeInTheDocument()
    expect(within(needed).queryByText('4 vCPU / 8 GB')).not.toBeInTheDocument()
    expect(within(needed).getByText(collectors)).toBeInTheDocument()
    expect(within(needed).queryByRole('meter')).not.toBeInTheDocument()
  }

  // The failover card is dashed too. It says why the machine is recommended, and has no bar.
  const failover = card(FAILOVER)
  expect(failover).toHaveStyle({ borderStyle: 'dashed' })
  expect(within(failover).getByRole('heading', { level: 4, name: FAILOVER })).toBeInTheDocument()
  expect(within(failover).getByText(FAILOVER_TEXT)).toBeInTheDocument()
  expect(within(failover).queryByRole('meter')).not.toBeInTheDocument()

  // The only bar on the page is the first machine's.
  expect(screen.getAllByRole('meter')).toEqual([bar])
})

// The title names its card by pointing at it, so the card carries no second copy of the words for
// a screen reader to say again, and moving by heading lands on every machine, the failover one too.
test('each card is named by its title', () => {
  discovered()
  render(<MachineCards />)

  const cards = screen.getAllByRole('region')
  expect(cards).toHaveLength(4)
  const ids = cards.map((region) => {
    const heading = within(region).getByRole('heading', { level: 4 })
    expect(heading.id).not.toBe('')
    expect(region).toHaveAttribute('aria-labelledby', heading.id)
    expect(region).not.toHaveAttribute('aria-label')
    return heading.id
  })
  // Each card has an id of its own to be named by.
  expect(new Set(ids).size).toBe(4)
})

test('machines joining', () => {
  discovered()
  render(<MachineCards />)

  // Two machines join while the cards are on the page. They take the places of the two dashed
  // cards, so none is still needed, and each one is now solid with a load bar of its own. The
  // collectors are shared out among the three.
  join(2)
  expect(titles()).toEqual(['nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03', FAILOVER])
  expect(screen.queryByRole('region', { name: /needs/ })).not.toBeInTheDocument()
  for (const [name, collectors] of [
    ['nyc-netagent-01', '3 collectors + flow and syslog listeners'],
    ['nyc-netagent-02', '5 collectors'],
    ['nyc-netagent-03', '4 collectors'],
  ]) {
    const joined = card(name)
    expect(joined).toHaveStyle({ borderStyle: 'solid' })
    expect(within(joined).getByText('4 vCPU / 8 GB')).toBeInTheDocument()
    expect(within(joined).getByText(collectors)).toBeInTheDocument()
  }
  expect(loads()).toEqual(['88', '94', '75'])

  // A machine more than the plan needs is still recommended, because only the three it needs have
  // joined.
  expect(within(card(FAILOVER)).getByText(FAILOVER_TEXT)).toBeInTheDocument()
})

test('the failover machine', () => {
  discovered()
  render(<MachineCards />)

  // The fourth machine joins, one more than the plan needs. Nothing is left to recommend, so the
  // failover card goes. The four share the 12 collectors three each, and the first also runs the
  // listeners.
  join(3)
  expect(titles()).toEqual([
    'nyc-netagent-01', 'nyc-netagent-02', 'nyc-netagent-03', 'nyc-netagent-04',
  ])
  expect(screen.queryByText(FAILOVER)).not.toBeInTheDocument()
  expect(screen.queryByText(FAILOVER_TEXT)).not.toBeInTheDocument()
  expect(
    within(card('nyc-netagent-01')).getByText('3 collectors + flow and syslog listeners'),
  ).toBeInTheDocument()
  for (const name of ['nyc-netagent-02', 'nyc-netagent-03', 'nyc-netagent-04']) {
    expect(within(card(name)).getByText('3 collectors')).toBeInTheDocument()
  }
  expect(loads()).toEqual(['88', '56', '56', '56'])
})

test('follows the polling interval of step 4', () => {
  discovered()
  render(<MachineCards />)
  expect(titles()).toHaveLength(4)

  // Every device polled every 120 s loads half as much, so the plan is re-sized to 6 collectors.
  // The first machine runs three of them, and one more machine, not two, runs the other three.
  act(() => updateState((s) => setPolling(s, foundDevices(s).map(({ id }) => id), 120)))
  expect(titles()).toEqual(['nyc-netagent-01', MACHINE_2, FAILOVER])
  expect(within(card(MACHINE_2)).getByText('3 collectors')).toBeInTheDocument()
  expect(loads()).toEqual(['88'])
})

test('shows the machine that runs the listeners while there is nothing to poll', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  render(<MachineCards />)

  // No device is found yet, so no collector is planned. The first machine is still needed, for
  // the listeners, and the plan still recommends a machine beside it.
  expect(titles()).toEqual(['nyc-netagent-01', FAILOVER])
  const first = card('nyc-netagent-01')
  expect(within(first).getByText('Flow and syslog listeners')).toBeInTheDocument()
  expect(within(first).getByRole('meter', { name: 'Planned load' })).toBeInTheDocument()
})

// Once monitoring has started the cards say what runs: the listeners that are saved. An answer of
// step 2 that is not saved yet starts and stops nothing, so it changes nothing here.
test('once live, a card names the listeners that are saved, not an unsaved edit of step 2', () => {
  updateState(() => running())
  updateState((s) => setSyslog(s, false))
  render(<MachineCards />)

  const first = card('nyc-netagent-01')
  expect(within(first).getByText('3 collectors + flow and syslog listeners')).toBeInTheDocument()
  expect(within(first).getByRole('meter', { name: 'Planned load' })).toHaveAttribute('aria-valuenow', '88')

  act(() => updateState(applyLiveMonitor))

  expect(within(first).getByText('3 collectors + flow listener')).toBeInTheDocument()
  expect(within(first).getByRole('meter', { name: 'Planned load' })).toHaveAttribute('aria-valuenow', '75')
})
