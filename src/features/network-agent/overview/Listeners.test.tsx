import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
import { applyLiveMonitor } from '../logic/discovery'
import { failMachine } from '../logic/failover'
import { setFlow } from '../logic/monitor'
import { joinReplacement, startReplacement } from '../logic/recovery'
import { running } from '../logic/testStates'
import { Listeners } from './Listeners'

beforeEach(() => localStorage.clear())

const FLOW = 'Flow · 4,440 flows/s'
const SYSLOG = 'Syslog · 240 messages/s'

// The figures on the page, one for each listener that is on, as their text, in the order shown.
const figures = () =>
  within(screen.getByRole('list', { name: 'Listeners' })).getAllByRole('listitem')
    .map((figure) => figure.textContent)

test('shows a figure for each listener that is on: flow, then syslog', () => {
  updateState(() => running())
  render(<Listeners />)

  expect(figures()).toEqual([FLOW, SYSLOG])
})

test('with flow off, only syslog is shown', () => {
  updateState(() => running(3, { flow: false }))
  render(<Listeners />)

  expect(figures()).toEqual([SYSLOG])
  expect(screen.queryByText(/Flow/)).not.toBeInTheDocument()
})

test('with syslog off, only flow is shown', () => {
  updateState(() => running(3, { syslog: false }))
  render(<Listeners />)

  expect(figures()).toEqual([FLOW])
  expect(screen.queryByText(/Syslog/)).not.toBeInTheDocument()
})

test('with both off, says that no listener is on', () => {
  updateState(() => running(3, { flow: false, syslog: false }))
  render(<Listeners />)

  expect(screen.getByText('No listeners are on.')).toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

// The flow the extra listener hears is counted in the flow figure, so it has no figure of its own.
test('the extra flow listener adds no figure', () => {
  updateState(() => running(3, { extraFlowListener: true }))
  render(<Listeners />)

  expect(figures()).toEqual([FLOW, SYSLOG])
})

// The listeners run as step 2 was last saved. Flow turned off in step 2 is still running, and is on the
// page, until the change is saved.
test('follows what is saved: a listener that is turned off goes from the page with the save', () => {
  updateState(() => running())
  render(<Listeners />)
  expect(figures()).toEqual([FLOW, SYSLOG])

  act(() => updateState((s) => setFlow(s, false)))
  expect(figures()).toEqual([FLOW, SYSLOG])

  act(() => updateState(applyLiveMonitor))
  expect(figures()).toEqual([SYSLOG])
})

// The devices send flow and syslog to the first machine's address, so while it is offline nothing
// arrives, though the other machines have room for its collectors: each figure says "paused". They
// are back when a new machine takes its place.
test('the figures say paused while the first machine is offline, and are back once it is replaced', () => {
  updateState(() => failMachine(running(4), 'nyc-netagent-01'))
  render(<Listeners />)
  expect(figures()).toEqual(['Flow · paused', 'Syslog · paused'])

  act(() => updateState((s) => joinReplacement(startReplacement(s, 'nyc-netagent-01'))))

  expect(figures()).toEqual([FLOW, SYSLOG])
})

test('another machine being offline leaves the figures as they were', () => {
  updateState(() => failMachine(running(4), 'nyc-netagent-02'))
  render(<Listeners />)

  expect(figures()).toEqual([FLOW, SYSLOG])
})
