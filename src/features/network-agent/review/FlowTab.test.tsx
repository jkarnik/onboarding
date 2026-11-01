import { beforeEach, expect, test } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  NETWORK_AGENT_KEY, getState, resetNetworkAgent, updateState,
} from '../data/networkAgentStore'
import { skipDiscovery, startDiscovery } from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { FlowTab } from './FlowTab'

beforeEach(() => localStorage.clear())

const ROUTER = 'NY-NYC-HQ01-RTR1'
const NEXT_ROUTER = 'NY-NYC-HQ01-RTR2'
const GUEST_WIFI = 'GigabitEthernet0/0/5'
const SAVES = 'Dropping these at the edge saves about'

// A demo with the presenter's sample in step 2 (flow on) and discovery run to the end, so all 37
// flow senders are found.
function discovered() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState(startDiscovery)
  updateState(skipDiscovery)
}

// A reload: what the store saved is read again, as it is when the page opens. Resetting first drops
// the copy the store keeps in memory, so the next read is a real load of the saved string. This is
// setup/StepDiscover.test.tsx's helper of the same name.
function reload() {
  const raw = localStorage.getItem(NETWORK_AGENT_KEY) ?? ''
  resetNetworkAgent()
  getState()
  localStorage.setItem(NETWORK_AGENT_KEY, raw)
  return getState()
}

// A device's card is a group named for it. Its box keeps or drops the whole device, and each of its
// interfaces has a box named for the interface and the device.
const card = (hostname: string) => screen.getByRole('group', { name: hostname })
const deviceBox = (hostname: string) =>
  within(card(hostname)).getByRole('checkbox', { name: 'Keep flow' })
const interfaceBox = (hostname: string, name: string) =>
  within(card(hostname)).getByRole('checkbox', { name: `Keep flow from ${name} on ${hostname}` })
const showInterfaces = (hostname: string) =>
  within(card(hostname)).getByRole('button', { name: 'Show interfaces' })

test('lists the flow senders', () => {
  discovered()
  render(<FlowTab />)

  expect(screen.getAllByRole('group')).toHaveLength(37)
  expect(
    screen.getByText('Flow from 37 devices arrives at 10.20.0.15 UDP 9995'),
  ).toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.9 TB a month')).toBeInTheDocument()
  // Nothing is dropped yet, and the line that says so is bold. The figures are in a live region, so
  // a screen reader hears them change.
  const saving = screen.getByText('Nothing is dropped yet')
  expect(saving.style.fontWeight).toBe('700')
  expect(saving.parentElement).toHaveAttribute('aria-live', 'polite')
  expect(saving.parentElement).toContainElement(screen.getByText('Kept: about 78.9 TB a month'))

  // The first card is the HQ's first router, with its flow kept and its interfaces not showing.
  const [first] = screen.getAllByRole('group')
  expect(first).toBe(card(ROUTER))
  expect(within(first).getByText(ROUTER)).toBeInTheDocument()
  expect(within(first).getByText('10.10.24.1')).toBeInTheDocument()
  expect(within(first).getByText('Cisco ISR4451-X')).toBeInTheDocument()
  expect(within(first).getByText('6 interfaces · 2.4 TB a month')).toBeInTheDocument()
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(within(first).queryByRole('listitem')).not.toBeInTheDocument()

  // Every device keeps its flow to start with, and has a button to show its interfaces.
  const boxes = screen.getAllByRole('checkbox', { name: 'Keep flow' })
  expect(boxes).toHaveLength(37)
  expect(boxes.every((box) => (box as HTMLInputElement).checked)).toBe(true)
  expect(screen.getAllByRole('button', { name: 'Show interfaces' })).toHaveLength(37)
})

test('drops one interface', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)

  // Show interfaces opens this card alone, with a row for each of the six interfaces.
  await user.click(showInterfaces(ROUTER))
  const rows = within(card(ROUTER)).getAllByRole('listitem')
  expect(rows).toHaveLength(6)
  expect(within(rows[0]).getByText('GigabitEthernet0/0/0')).toBeInTheDocument()
  expect(within(rows[0]).getByText('WAN uplink 1')).toBeInTheDocument()
  expect(within(rows[0]).getByText('900 GB')).toBeInTheDocument()
  expect(within(rows[5]).getByText(GUEST_WIFI)).toBeInTheDocument()
  expect(within(rows[5]).getByText('Guest Wi-Fi')).toBeInTheDocument()
  expect(within(rows[5]).getByText('180 GB')).toBeInTheDocument()
  expect(within(card(ROUTER)).getByRole('button', { name: 'Hide interfaces' })).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Show interfaces' })).toHaveLength(36)
  expect(within(card(NEXT_ROUTER)).queryByRole('listitem')).not.toBeInTheDocument()

  // Dropping Guest Wi-Fi leaves the router partly kept, and saves its 180 GB a month.
  expect(interfaceBox(ROUTER, GUEST_WIFI)).toBeChecked()
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  expect(interfaceBox(ROUTER, GUEST_WIFI)).not.toBeChecked()
  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(screen.getByText(`${SAVES} 180 GB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 78.7 TB a month')).toBeInTheDocument()
  expect(getState().review.droppedInterfaces).toEqual(['dev-1:6'])

  // The dropped interface goes quiet, and no other row does.
  expect(rows.map((row) => row.style.color)).toEqual(['', '', '', '', '', 'var(--muted)'])

  // The card stays open, its other five interfaces and every other device are as they were.
  expect(within(card(ROUTER)).getAllByRole('listitem')).toHaveLength(6)
  expect(interfaceBox(ROUTER, 'GigabitEthernet0/0/4')).toBeChecked()
  expect(deviceBox(NEXT_ROUTER)).toBeChecked()
  expect(screen.getAllByRole('checkbox', { name: 'Keep flow' }).filter(
    (box) => (box as HTMLInputElement).checked,
  )).toHaveLength(36)

  // Keeping it again takes the saving away.
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
  expect(getState().review.droppedInterfaces).toEqual([])

  // Hide interfaces closes the card again.
  await user.click(within(card(ROUTER)).getByRole('button', { name: 'Hide interfaces' }))
  expect(within(card(ROUTER)).queryByRole('listitem')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Show interfaces' })).toHaveLength(37)
})

test('keeps or drops a whole device', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  await user.click(showInterfaces(ROUTER))

  // Unchecking the device box drops all six interfaces: 2,390 GB a month.
  await user.click(deviceBox(ROUTER))
  expect(deviceBox(ROUTER)).not.toBeChecked()
  expect(deviceBox(ROUTER)).not.toBePartiallyChecked()
  expect(getState().review.droppedInterfaces).toEqual([1, 2, 3, 4, 5, 6].map((n) => `dev-1:${n}`))
  expect(screen.getByText(`${SAVES} 2.4 TB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 76.5 TB a month')).toBeInTheDocument()
  const rows = within(card(ROUTER)).getAllByRole('listitem')
  expect(rows).toHaveLength(6)
  rows.forEach((row) => expect(within(row).getByRole('checkbox')).not.toBeChecked())
  expect(deviceBox(NEXT_ROUTER)).toBeChecked()

  // With all its flow dropped the device goes quiet, and so does each of its interfaces.
  const line = within(card(ROUTER)).getByText(ROUTER).parentElement as HTMLElement
  expect(line.style.color).toBe('var(--muted)')
  expect(rows.map((row) => row.style.color)).toEqual(Array(6).fill('var(--muted)'))

  // Checking it keeps all six again.
  await user.click(deviceBox(ROUTER))
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(getState().review.droppedInterfaces).toEqual([])
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
  rows.forEach((row) => expect(within(row).getByRole('checkbox')).toBeChecked())
  expect(line.style.color).toBe('')
  expect(rows.map((row) => row.style.color)).toEqual(Array(6).fill(''))
})

test('keeps all six when a partly kept device is checked', async () => {
  const user = userEvent.setup()
  discovered()
  render(<FlowTab />)
  await user.click(showInterfaces(ROUTER))
  await user.click(interfaceBox(ROUTER, 'GigabitEthernet0/0/1'))
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(getState().review.droppedInterfaces).toEqual(['dev-1:2', 'dev-1:6'])
  expect(screen.getByText(`${SAVES} 780 GB of ingest a month`)).toBeInTheDocument()

  // The box was not checked, so a click on it checks it: all six are kept, none left partly.
  await user.click(deviceBox(ROUTER))
  expect(deviceBox(ROUTER)).toBeChecked()
  expect(deviceBox(ROUTER)).not.toBePartiallyChecked()
  expect(interfaceBox(ROUTER, 'GigabitEthernet0/0/1')).toBeChecked()
  expect(interfaceBox(ROUTER, GUEST_WIFI)).toBeChecked()
  expect(getState().review.droppedInterfaces).toEqual([])
  expect(screen.getByText('Nothing is dropped yet')).toBeInTheDocument()
})

test('keeps the choices after a reload', async () => {
  const user = userEvent.setup()
  discovered()
  const { unmount } = render(<FlowTab />)
  await user.click(showInterfaces(ROUTER))
  await user.click(interfaceBox(ROUTER, GUEST_WIFI))
  await user.click(deviceBox(NEXT_ROUTER))
  unmount()

  // The page opens again: what was saved is read back into a new state.
  const saved = getState()
  expect(reload()).not.toBe(saved)
  render(<FlowTab />)

  // Both choices are there: 180 GB and 2,390 GB a month dropped. Which cards were open is not
  // saved, so every card is closed again.
  expect(deviceBox(ROUTER)).toBePartiallyChecked()
  expect(deviceBox(NEXT_ROUTER)).not.toBeChecked()
  expect(deviceBox(NEXT_ROUTER)).not.toBePartiallyChecked()
  expect(screen.getByText(`${SAVES} 2.6 TB of ingest a month`)).toBeInTheDocument()
  expect(screen.getByText('Kept: about 76.3 TB a month')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: 'Show interfaces' })).toHaveLength(37)
  await user.click(showInterfaces(ROUTER))
  expect(interfaceBox(ROUTER, GUEST_WIFI)).not.toBeChecked()
  expect(interfaceBox(ROUTER, 'GigabitEthernet0/0/4')).toBeChecked()
})

test('says so when no device sends flow yet', () => {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  render(<FlowTab />)

  expect(screen.getByText('No flow senders found.')).toBeInTheDocument()
  expect(screen.queryByRole('group')).not.toBeInTheDocument()
  expect(screen.queryByText(/^Flow from /)).not.toBeInTheDocument()
})

test('counts one flow sender as one device', () => {
  // Only the HQ's first router is in the range scanned.
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
  updateState((s) => setTargetsText(s, '10.10.24.1'))
  updateState(startDiscovery)
  updateState(skipDiscovery)
  render(<FlowTab />)

  expect(screen.getAllByRole('group')).toHaveLength(1)
  expect(screen.getByText('Flow from 1 device arrives at 10.20.0.15 UDP 9995')).toBeInTheDocument()
  expect(screen.getByText('Kept: about 2.4 TB a month')).toBeInTheDocument()
})
