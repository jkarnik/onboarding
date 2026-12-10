import { beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { updateState } from '../data/networkAgentStore'
import { applyLiveMonitor, startDiscovery } from '../logic/discovery'
import { setSyslog } from '../logic/monitor'
import { discovered, pollEvery, sampleReady, withDataCenter } from '../logic/testStates'
import type { NetworkAgentState } from '../types'
import { ProvisionTable } from './ProvisionTable'

beforeEach(() => localStorage.clear())

// Switching on the router's two coming behaviors keeps its warnings about them out of the test
// output.
const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true }

// The table on its own, under a router for the link below the sentences. The demo is saved as
// `state` first: the tests use the presenter's sample with discovery done, which finds 9,870
// devices and expects 12,000 flow records and 3,000 syslog messages a second.
function renderWith(state: NetworkAgentState) {
  updateState(() => state)
  return render(
    <MemoryRouter future={ROUTER_FUTURE}>
      <ProvisionTable />
    </MemoryRouter>,
  )
}

const provisionTable = () => screen.getByRole('table', { name: 'What to provision' })

// The rows of the table's body, cell by cell: its first row group holds the header.
function shown() {
  const [, body] = within(provisionTable()).getAllByRole('rowgroup')
  return within(body).getAllByRole('row').map(
    (row) => within(row).getAllByRole('cell').map((cell) => cell.textContent),
  )
}

// The sentences of "How this was sized", one to a list item.
const sentences = () =>
  within(screen.getByRole('list', { name: 'How this was sized' }))
    .getAllByRole('listitem').map((item) => item.textContent)

test('asks for 23 machines of 1 vCPU / 1 GB', () => {
  renderWith(discovered())

  // One bold line over the table: the machines to provision in all, and what each one is.
  const header = screen.getByText('Provision 23 machines · 1 vCPU / 1 GB each')
  expect(header).toHaveStyle({ fontWeight: '700' })
})

test('lists the four roles with their load, what one machine takes and how many', () => {
  renderWith(discovered())

  const headers = within(provisionTable()).getAllByRole('columnheader')
  expect(headers.map((header) => header.textContent)).toEqual([
    'Role', 'Load', 'One machine takes', 'Machines',
  ])
  expect(shown()).toEqual([
    ['SNMP polling', '9,870 devices', '~875', '12'],
    ['Flow', '12,000 records a second', '~1,700', '8'],
    ['Syslog', '3,000 messages a second', '~1,700', '2'],
    ['Failover', 'stands in for any machine', 'nothing until needed', '1'],
  ])
})

// With the notes on, step 6's column is 583 px wide at 1280 px and 635 px at 1366 px, and in an
// 800 px window it is 512 px, notes on or off. The table fits in 500 px, its longer cells going onto
// a second line, so it scrolls in none of them and no cell is cut off.
// Only a column narrower than that scrolls it.
test('fits a column of 500 px', () => {
  renderWith(discovered())

  expect(provisionTable()).toHaveStyle({ minWidth: '500px', tableLayout: 'fixed' })
})

test('explains the sizing in plain words', () => {
  renderWith(discovered())

  // The sentences are a list under their heading, an h3: one level under step 6's h2. The sample's
  // data center range holds more devices than a machine takes, so it is split, and the last
  // sentence says what polling half as often would save.
  expect(screen.getByRole('heading', { level: 3, name: 'How this was sized' })).toBeInTheDocument()
  expect(sentences()).toEqual([
    "New Relic's figures per CPU core: about 1,000 SNMP devices, 2,000 flow records a second or 2,000 syslog messages a second.",
    'Machines are filled to about 85%, so one 1 vCPU / 1 GB machine takes about 875 SNMP devices, 1,700 flow records a second or 1,700 syslog messages a second.',
    "Each machine runs one container, which does about one core's work.",
    'Devices on the same subnet stay on one machine.',
    "10.10.0.0/20 is split in 2 because it's too big for one machine.",
    'Polling half as often would need 6 SNMP machines instead of 12.',
  ])
})

test('follows a change of polling', () => {
  renderWith(discovered())
  expect(screen.getByText('Provision 23 machines · 1 vCPU / 1 GB each')).toBeInTheDocument()

  // Every device is polled every 2 minutes, with the table on the page. A machine now takes twice
  // the devices, so 6 machines do the work of 12 and the header counts 6 + 8 + 2 + 1.
  act(() => updateState((s) => pollEvery(s, 120)))

  expect(screen.getByText('Provision 17 machines · 1 vCPU / 1 GB each')).toBeInTheDocument()
  expect(shown()[0]).toEqual(['SNMP polling', '9,870 devices', '~1,750', '6'])
  // The sentences follow too: no range is too big for one machine now, and polling half as often
  // again would still save machines.
  const now = sentences()
  expect(now[1]).toContain('takes about 1,750 SNMP devices')
  expect(now.some((line) => line.includes(' is split in '))).toBe(false)
  expect(now.slice(-1)).toEqual(['Polling half as often would need 3 SNMP machines instead of 6.'])
})

test('leaves out a role that is off', () => {
  // Syslog answered No in step 2 and saved, as an answer counts once step 2 is saved: no Syslog row
  // and no syslog machines, so the header counts 21.
  renderWith(applyLiveMonitor(setSyslog(discovered(), false)))

  expect(screen.getByText('Provision 21 machines · 1 vCPU / 1 GB each')).toBeInTheDocument()
  expect(shown().map(([role]) => role)).toEqual(['SNMP polling', 'Flow', 'Failover'])
})

test('links to the step where polling and profiles are set', () => {
  renderWith(discovered())

  const link = screen.getByRole('link', { name: 'Change polling or profiles' })
  expect(link).toHaveAttribute('href', '/network-agent/setup/review')
})

test('waits for discovery, and asks for nothing until it is done', () => {
  // While discovery runs the devices are not all found, so the machines the plan needs are not
  // known: no header, no table and no sizing, only a line that says when they will appear.
  renderWith(startDiscovery(sampleReady()))

  const waiting = 'The machines to provision appear here after discovery.'
  expect(screen.getByText(waiting)).toBeInTheDocument()
  expect(screen.queryByText(/^Provision /)).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'How this was sized' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

test('a cluster has its rows beside the setup\'s, each row once', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  renderWith(withDataCenter())

  expect(shown().map(([label, load, , machines]) => [label, load, machines])).toEqual([
    ['SNMP polling · Data center', '2,280 devices', '3'],
    ['SNMP polling · Devices in no cluster', '7,590 devices', '9'],
    ['Flow · Data center', '4,000 records a second', '3'],
    ['Flow · Other devices', '8,000 records a second', '5'],
    ['Syslog · Data center', '800 messages a second', '1'],
    ['Syslog · Other devices', '2,200 messages a second', '2'],
    ['Failover', 'stands in for any machine', '1'],
  ])
  // Several rows share a role, so a row's key is its label: React says so when two keys are alike.
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
})

test("the sizing text says the cluster's split range, and the saving counts its machines", () => {
  renderWith(withDataCenter())

  const said = sentences()
  expect(said).toContain("10.10.0.0/20 is split in 2 because it's too big for one machine.")
  expect(said[said.length - 1]).toBe('Polling half as often would need 7 SNMP machines instead of 12.')
})
