import { beforeEach, expect, test } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { advanceDiscovery, skipDiscovery, startDiscovery } from '../logic/discovery'
import { setTargetsText } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { connectInRegion, filledSample } from '../logic/testStates'
import { DiscoveryProgress } from './DiscoveryProgress'

beforeEach(() => localStorage.clear())

// A demo in setup with the presenter's sample in step 2, discovery started and `ticks` ticks in.
function discovering(ticks: number) {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState(startDiscovery)
  for (let i = 0; i < ticks; i++) updateState(advanceDiscovery)
}

const bar = () => screen.getByRole('progressbar', { name: 'Discovery progress' })

// The value shown beside a count's label.
const countOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent

test('says how discovery is split above the bar, and only the time left under it', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(bar()).toHaveAttribute('aria-valuenow', '50')
  const line = screen.getByText('Discovering 3 ranges · split across 4 containers to finish faster')
  expect(line).toHaveStyle({ color: 'var(--text)', fontSize: '14px', fontWeight: '600' })
  // The line is the panel's first, above the bar.
  expect(line.compareDocumentPosition(bar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getByText(/^About .* left$/)).toBeInTheDocument()
  expect(screen.queryByText(/in use/)).not.toBeInTheDocument()
})

test('shows the five running counts', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  // Half of the 196,352 addresses the sample scans (its 196,608 less the lab's 256, on its Never scan
  // list) and half of the 10,156 devices found; 271 more answer a ping, and 70 of the found have no profile.
  expect(countOf('IPs scanned')).toBe('98,176 of 196,352')
  expect(countOf('Responding')).toBe('5,349')
  expect(countOf('Reachable over SNMP')).toBe('5,078')
  expect(countOf('Identified')).toBe('5,008')
})

test('counts the models with no profile yet in the last tile', () => {
  discovering(60)
  render(<DiscoveryProgress />)

  expect(countOf('No profile yet')).toBe('3 models')
  expect(screen.queryByText('Unrecognized')).not.toBeInTheDocument()
})

test('puts the five counts in the order a device passes them', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  // Each tile is a term over its value, so the terms read in the order the tiles sit.
  const labels = screen.getAllByRole('term').map((term) => term.textContent)
  expect(labels).toEqual(['IPs scanned', 'Responding', 'Reachable over SNMP', 'Identified', 'No profile yet'])
})

// The list of the devices found is step 3's own, by model (ModelsFound), under this panel.
test('holds no list of the devices found', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  expect(screen.queryByText(/devices?$/)).not.toBeInTheDocument()
  expect(screen.queryByText(/No devices/)).not.toBeInTheDocument()
})

test('sets the numbers that tick in tabular figures so they do not shift', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  const tabular = { fontVariantNumeric: 'tabular-nums' }
  for (const label of ['IPs scanned', 'Responding', 'Reachable over SNMP', 'Identified', 'No profile yet']) {
    expect(screen.getByText(label).nextElementSibling).toHaveStyle(tabular)
  }
  expect(screen.getByText(/^About .* left$/)).toHaveStyle(tabular)
})

test('says Finished at the end', () => {
  discovering(0)
  updateState(skipDiscovery)
  render(<DiscoveryProgress />)

  // The caption is the word alone: nothing left to wait for, and the split line says it is done.
  expect(screen.getByText('Finished')).toBeInTheDocument()
  expect(screen.queryByText(/in use/)).not.toBeInTheDocument()
  expect(screen.getByText('Discovered 3 ranges')).toBeInTheDocument()
  expect(bar()).toHaveAttribute('aria-valuenow', '100')
  expect(countOf('IPs scanned')).toBe('196,352 of 196,352')
  expect(countOf('Responding')).toBe('10,698')
  expect(countOf('Reachable over SNMP')).toBe('10,156')
  expect(countOf('Identified')).toBe('10,032')
  expect(countOf('No profile yet')).toBe('3 models')
})

test('fills the bar in blue and lets its width ease', () => {
  discovering(30)
  render(<DiscoveryProgress />)

  expect(bar().firstElementChild).toHaveStyle({
    width: '50%', background: 'var(--blue)', transition: 'width 0.4s',
  })
})

test('moves along as the simulation ticks', () => {
  discovering(0)
  render(<DiscoveryProgress />)

  expect(bar()).toHaveAttribute('aria-valuenow', '0')
  expect(countOf('Responding')).toBe('0')

  act(() => {
    for (let i = 0; i < 30; i++) updateState(advanceDiscovery)
  })

  expect(bar()).toHaveAttribute('aria-valuenow', '50')
  expect(countOf('Responding')).toBe('5,349')
})

// A demo in setup with the sample in step 2 replaced by `targets`, discovery started.
function discoveringOnly(targets: string) {
  updateState(startSetup)
  updateState(connectInRegion)
  updateState(filledSample)
  updateState((s) => setTargetsText(s, targets))
  updateState(startDiscovery)
}

test('one container makes no split', () => {
  // A /24 is one container's share, so the line only says what is scanned.
  discoveringOnly('10.10.24.0/24')
  render(<DiscoveryProgress />)

  expect(screen.getByText('Discovering 1 range')).toBeInTheDocument()
  expect(screen.queryByText(/split across/)).not.toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(screen.getByText('Discovered 1 range')).toBeInTheDocument()
})

test('says one IP in the singular', () => {
  discoveringOnly('10.64.9.88')
  render(<DiscoveryProgress />)

  expect(screen.getByText('Discovering 1 IP')).toBeInTheDocument()

  act(() => updateState(skipDiscovery))

  expect(screen.getByText('Discovered 1 IP')).toBeInTheDocument()
})
