import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { updateState } from '../data/networkAgentStore'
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

test('follows step 2: a listener that is turned off goes from the page', () => {
  updateState(() => running())
  render(<Listeners />)
  expect(figures()).toEqual([FLOW, SYSLOG])

  act(() => updateState((s) => ({ ...s, monitor: { ...s.monitor, flow: false } })))

  expect(figures()).toEqual([SYSLOG])
})
