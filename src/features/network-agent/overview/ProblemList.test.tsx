import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import { getState, updateState } from '../data/networkAgentStore'
import { startRoles } from '../logic/containers'
import { problems } from '../logic/fleetAlerts'
import { joinMachine } from '../logic/joining'
import { discovered, settle } from '../logic/testStates'
import { offerUpgrade, upgradeMachine } from '../logic/upgrade'
import type { NetworkAgentState } from '../types'
import { ProblemList } from './ProblemList'

beforeEach(() => localStorage.clear())

const DEVICE = 'Device or network issue'
const AGENT = 'Agent or machine issue'
const PAUSED = "nyc-netagent-02 is upgrading; its SNMP polling pauses until it's back."

// The labels on the page, in the order shown: the chip of each problem.
const chips = () => screen.queryAllByText(new RegExp(`^(${DEVICE}|${AGENT})$`))

// The plan's 22 machines and no failover machine, started, built on first use and shared: building
// it ticks through discovery and 21 joins, and no test changes a state in place. -10 polls the
// store with the devices that don't answer, and nobody stands in for a machine while it upgrades.
let built: NetworkAgentState | undefined
function fleet(): NetworkAgentState {
  if (built === undefined) {
    let joined = discovered()
    for (let n = 1; n < 22; n++) joined = joinMachine(joined)
    built = settle(startRoles(joined))
  }
  return built
}

// The demo with the second machine being upgraded: its SNMP polling pauses, so the fleet has an
// agent or machine issue besides the device that doesn't answer.
const upgradingSecond = () => upgradeMachine(offerUpgrade(fleet()), 'nyc-netagent-02')

// Checks that each problem the logic lists for the state is a row of its own, in the order of the
// logic, with its label as a chip and its sentence beside the chip. The sentences come from the logic
// and are not copied here.
function expectRowsOf(state: NetworkAgentState) {
  const listed = problems(state)
  const shown = chips()
  expect(shown.map((chip) => chip.textContent)).toEqual(listed.map(({ label }) => label))
  listed.forEach(({ text }, i) => {
    expect(within(shown[i].parentElement as HTMLElement).getByText(text)).toBeInTheDocument()
  })
}

test('a device that does not answer is a row with the device or network label', () => {
  updateState(fleet)
  render(<ProblemList />)

  expect(problems(getState())).toHaveLength(1)
  expect(chips().map((chip) => chip.textContent)).toEqual([DEVICE])
  expectRowsOf(getState())
})

// With no failover machine to stand in for it, a machine that upgrades pauses its work.
test('with no failover machine, the machine that upgrades is an agent or machine issue', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)

  expect(screen.getByText(AGENT)).toBeInTheDocument()
  expect(screen.getByText(PAUSED)).toBeInTheDocument()
  expectRowsOf(getState())
})

test('device or network issues come before agent or machine issues', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)

  const kinds = chips().map((chip) => chip.textContent)
  expect(kinds).toContain(AGENT)
  expect(kinds[0]).toBe(DEVICE)
  expectRowsOf(getState())
})

// The red is the theme's red for words (--red-text), because --red is 3.8:1 on the panel the chip
// stands on, too faint for 12px text.
test('the label is amber for a device or network issue and red for an agent or machine issue', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)

  expect(screen.getAllByText(DEVICE)).not.toHaveLength(0)
  for (const chip of screen.getAllByText(DEVICE)) expect(chip).toHaveStyle({ color: 'var(--amber)' })
  expect(screen.getAllByText(AGENT)).not.toHaveLength(0)
  for (const chip of screen.getAllByText(AGENT)) expect(chip).toHaveStyle({ color: 'var(--red-text)' })
})

test('follows the demo: the line goes when the machine is back from its upgrade', () => {
  updateState(upgradingSecond)
  render(<ProblemList />)
  expect(screen.getByText(PAUSED)).toBeInTheDocument()

  act(() => updateState(settle))

  expect(screen.queryByText(PAUSED)).not.toBeInTheDocument()
  expectRowsOf(getState())
})

test('shows nothing when nothing is wrong', () => {
  updateState((s) => ({ ...s, status: 'live' }))
  const { container } = render(<ProblemList />)

  expect(problems(getState())).toEqual([])
  expect(container).toBeEmptyDOMElement()
})
