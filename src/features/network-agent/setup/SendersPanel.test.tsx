import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { getState, updateState } from '../data/networkAgentStore'
import * as discovery from '../logic/discovery'
import { connectAgentNow } from '../logic/install'
import { fillSampleMonitor, setFlow, setSyslog } from '../logic/monitor'
import { startSetup } from '../logic/setup'
import { SendersPanel } from './SendersPanel'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

// A demo in setup with the presenter's sample in step 2, discovery not started yet.
function readyToDiscover() {
  updateState(startSetup)
  updateState(connectAgentNow)
  updateState(fillSampleMonitor)
}

// The same, with discovery started and `ticks` ticks in.
function discovering(ticks: number) {
  readyToDiscover()
  updateState(discovery.startDiscovery)
  for (let i = 0; i < ticks; i++) updateState(discovery.advanceDiscovery)
}

// The line shown beside a listener's name.
const lineOf = (name: string) => screen.getByText(name).nextElementSibling?.textContent

test('counts senders arriving and matched', () => {
  discovering(1)
  render(<SendersPanel />)

  expect(lineOf('Flow')).toBe('37 senders arriving · 8 matched to discovered devices')
  expect(lineOf('Syslog')).toBe('120 senders arriving · 0 matched to discovered devices')
})

test('matches all but the senders with no device by the end', () => {
  // Two syslog senders sit in 10.200.0.0/16, where no device answers, so 118 of the 120 match.
  discovering(0)
  updateState(discovery.skipDiscovery)
  render(<SendersPanel />)

  expect(lineOf('Flow')).toBe('37 senders arriving · 37 matched to discovered devices')
  expect(lineOf('Syslog')).toBe('120 senders arriving · 118 matched to discovered devices')
})

test('says a listener is off', () => {
  readyToDiscover()
  updateState((s) => setFlow(s, false))
  updateState(discovery.startDiscovery)
  updateState(discovery.skipDiscovery)
  render(<SendersPanel />)

  expect(lineOf('Flow')).toBe('Off — turned off in step 2')
  expect(lineOf('Syslog')).toBe('120 senders arriving · 118 matched to discovered devices')
})

test('keeps the counts from when discovery started', () => {
  discovering(0)
  updateState(discovery.skipDiscovery)
  render(<SendersPanel />)

  // Step 2 is open to edits, but the listeners are as they were when discovery started.
  act(() => updateState((s) => setSyslog(s, false)))

  expect(getState().monitor.syslog).toBe(false)
  expect(lineOf('Flow')).toBe('37 senders arriving · 37 matched to discovered devices')
  expect(lineOf('Syslog')).toBe('120 senders arriving · 118 matched to discovered devices')
})

test('titles the panel and says what a match means', () => {
  discovering(1)
  render(<SendersPanel />)

  expect(screen.getByRole('heading', { level: 3, name: 'Flow and syslog senders' })).toBeInTheDocument()
  expect(
    screen.getByText("A matched sender's flow and syslog land on the same device as its SNMP data."),
  ).toHaveStyle({ color: 'var(--muted)' })
})

test('moves along as the simulation ticks', () => {
  discovering(1)
  render(<SendersPanel />)

  expect(lineOf('Flow')).toBe('37 senders arriving · 8 matched to discovered devices')

  act(() => updateState(discovery.skipDiscovery))

  expect(lineOf('Flow')).toBe('37 senders arriving · 37 matched to discovered devices')
  expect(lineOf('Syslog')).toBe('120 senders arriving · 118 matched to discovered devices')
})

test('writes one sender in the singular and counts with separators', () => {
  // The sample has 37 flow and 120 syslog senders, so a count of one, or of thousands, needs a view
  // made for it.
  discovering(1)
  const view = discovery.discoveryView(getState())
  vi.spyOn(discovery, 'discoveryView').mockReturnValue({
    ...view,
    senders: { flow: { total: 1, matched: 1 }, syslog: { total: 1200, matched: 1000 } },
  })
  render(<SendersPanel />)

  expect(lineOf('Flow')).toBe('1 sender arriving · 1 matched to discovered devices')
  expect(lineOf('Syslog')).toBe('1,200 senders arriving · 1,000 matched to discovered devices')
})

test('says syslog is off when step 2 turned it off before discovery started', () => {
  readyToDiscover()
  updateState((s) => setSyslog(s, false))
  updateState(discovery.startDiscovery)
  updateState(discovery.skipDiscovery)
  render(<SendersPanel />)

  expect(lineOf('Syslog')).toBe('Off — turned off in step 2')
  expect(lineOf('Flow')).toBe('37 senders arriving · 37 matched to discovered devices')
})

test('sets the count lines in tabular figures so they do not shift as they tick', () => {
  discovering(1)
  render(<SendersPanel />)

  const tabular = { fontVariantNumeric: 'tabular-nums' }
  expect(screen.getByText('Flow').nextElementSibling).toHaveStyle(tabular)
  expect(screen.getByText('Syslog').nextElementSibling).toHaveStyle(tabular)
})
