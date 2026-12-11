import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { setNotesOn } from '../../../components/notes/notesStore'
import { updateState } from '../data/networkAgentStore'
import { failMachine } from '../logic/failover'
import { joinMachine } from '../logic/joining'
import {
  dcJoined, discovered, withClustersLive, withFailoverMachine, withStatus,
} from '../logic/testStates'
import { StepGoLive } from '../setup/StepGoLive'
import type { NetworkAgentState } from '../types'
import { AllowList } from './AllowList'

beforeEach(() => {
  localStorage.clear()
  setNotesOn(false)
})

// Step 6's "Addresses your devices must allow": for each cluster, and for devices in no cluster, the
// addresses of the machines that may poll them, each list with its own Copy. The tests run on West and
// North, live, with -02 named for West and -03 of no cluster as the failover machine, and on Data
// center with its machines joined.

const HEADING = 'Addresses your devices must allow'

// West and North with a machine named for West and a failover machine of no cluster.
function withFailover(): NetworkAgentState {
  return withFailoverMachine(joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] })))
}

function renderWith(state: NetworkAgentState) {
  updateState(() => state)
  return render(<AllowList />)
}

// The entry with this name: the list item that holds its heading.
const entryOf = (label: string): HTMLElement =>
  screen.getByRole('heading', { level: 4, name: label }).closest('li') as HTMLElement

// The addresses an entry shows, in order.
const addressesIn = (entry: HTMLElement): string[] =>
  within(entry).queryAllByRole('listitem').map((item) => item.textContent ?? '')

test('lists each cluster and devices in no cluster, last, with the addresses of their machines', () => {
  renderWith(withFailover())

  expect(screen.getByRole('region', { name: HEADING })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: HEADING })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
    'Devices in West', 'Devices in North', 'Devices in no cluster',
  ])
  expect(addressesIn(entryOf('Devices in West'))).toEqual(['10.21.0.2', '10.21.0.3'])
  expect(addressesIn(entryOf('Devices in North'))).toEqual(['10.21.0.3'])
  expect(addressesIn(entryOf('Devices in no cluster'))).toEqual(['10.21.0.1', '10.21.0.3'])
})

test("a cluster's list holds all its machines, whatever their role", () => {
  renderWith(dcJoined())

  // The setup's own machine and Data center's: its SNMP polling, flow and syslog machines.
  const machines = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
  expect(machines).toEqual(['Devices in Data center', 'Devices in no cluster'])
  const dc = addressesIn(entryOf('Devices in Data center'))
  expect(dc.length).toBeGreaterThanOrEqual(5)
  expect(dc[0]).toBe('10.21.0.2')
  expect(addressesIn(entryOf('Devices in no cluster'))).toEqual(['10.21.0.1'])
})

test('each list has its own Copy, which puts its addresses on the clipboard one to a line', async () => {
  const user = userEvent.setup()
  renderWith(withFailover())

  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Copy addresses for devices in West', 'Copy addresses for devices in North',
    'Copy addresses for devices in no cluster',
  ])
  await user.click(screen.getByRole('button', { name: 'Copy addresses for devices in West' }))
  expect(await navigator.clipboard.readText()).toBe('10.21.0.2\n10.21.0.3')
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Copy addresses for devices in no cluster' }))
  expect(await navigator.clipboard.readText()).toBe('10.21.0.1\n10.21.0.3')
})

test('a cluster with no machine connected says so and has nothing to copy', () => {
  renderWith(withClustersLive())

  const west = entryOf('Devices in West')
  expect(within(west).getByText('No machine has connected yet.')).toBeInTheDocument()
  expect(within(west).queryByRole('button')).not.toBeInTheDocument()
  expect(addressesIn(west)).toEqual([])
  expect(addressesIn(entryOf('Devices in no cluster'))).toEqual(['10.21.0.1'])
})

test('a machine that is down stays on the lists, and the failover machine standing in too', () => {
  renderWith(withStatus(withFailover(), 2, 'offline'))
  expect(addressesIn(entryOf('Devices in West'))).toEqual(['10.21.0.2', '10.21.0.3'])

  // The page follows the state: the machine is back.
  act(() => updateState((s) => withStatus(s, 2, 'connected')))
  expect(addressesIn(entryOf('Devices in West'))).toEqual(['10.21.0.2', '10.21.0.3'])

  // The Demo's "Fail a machine" on West's machine: the failover machine takes over its work, and
  // West's list names both while North's names the failover machine, so no device goes silent.
  act(() => updateState((s) => failMachine(s, 'nyc-netagent-02')))
  expect(within(entryOf('Devices in West')).queryByText('No machine has connected yet.')).not.toBeInTheDocument()
  expect(addressesIn(entryOf('Devices in West'))).toEqual(['10.21.0.2', '10.21.0.3'])
  expect(addressesIn(entryOf('Devices in North'))).toContain('10.21.0.3')

  // And the next machine to join, named for North, is in North's list as it joins.
  act(() => updateState((s) => joinMachine(s, { clusters: ['north'] })))
  expect(addressesIn(entryOf('Devices in North'))).toEqual(['10.21.0.3', '10.21.0.4'])
})

test('a setup with no cluster has the one list, of all devices', () => {
  renderWith(joinMachine(discovered()))

  expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
    'All devices',
  ])
  expect(addressesIn(entryOf('All devices'))).toEqual(['10.21.0.1', '10.21.0.2'])
})

// The router's two coming behaviors are switched on to keep its warnings out of the test output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// The block sits between the command and the machines on step 6, whether or not the setup has clusters.
function renderStep6(state: NetworkAgentState) {
  updateState(() => state)
  return render(
    <MemoryRouter future={ROUTER_FUTURE}>
      <StepGoLive onBack={() => {}} onContinue={() => {}} />
    </MemoryRouter>,
  )
}

test('step 6 shows the block after the command and before the machines', () => {
  renderStep6(joinMachine(discovered()))

  const command = screen.getByRole('region', { name: 'Run this on each machine' })
  const block = screen.getByRole('region', { name: HEADING })
  const machines = screen.getByRole('heading', { level: 3, name: /^Machines · / })
  expect(command.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(block.compareDocumentPosition(machines) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(block).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
    'All devices',
  ])
  expect(within(block).getByRole('button', { name: 'Copy addresses for all devices' }))
    .toBeInTheDocument()
})

test("step 6 with clusters lists each cluster's devices, and prints no warning about keys", () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  renderStep6(withFailover())

  const block = screen.getByRole('region', { name: HEADING })
  expect(within(block).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
    'Devices in West', 'Devices in North', 'Devices in no cluster',
  ])
  const command = screen.getByRole('region', { name: 'Run this on each machine for devices in no cluster' })
  const machines = screen.getByRole('heading', { level: 3, name: /^Machines · / })
  expect(command.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(block.compareDocumentPosition(machines) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // The table's rows and the machines' groups are keyed by what they are, so React has nothing to say.
  expect(error).not.toHaveBeenCalled()
  error.mockRestore()
})
