import { beforeEach, expect, test } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { getState, updateState } from '../data/networkAgentStore'
import {
  CLOCK_FIX, CLOCK_WARNING, PREFLIGHT_CHECKS, recheckClock, setRegistryAddress, setRegistrySource,
} from '../logic/install'
import { advance } from '../logic/simulation'
import { startSetup } from '../logic/setup'
import { connectInRegion } from '../logic/testStates'
import { PreflightList } from './PreflightList'

beforeEach(() => localStorage.clear())

// The checks a setup with New Relic's registry runs: the registry check is only the company's.
const CHECKS = PREFLIGHT_CHECKS.filter(({ id }) => id !== 'registry')

// Ticks for the whole checklist: one tick to show "Checking…", one for the result, per check.
const ALL_CHECKS_TICKS = CHECKS.length * 2

// Setup is running and the agent has connected, so the checklist is showing and no check has started.
function connectedSetup() {
  updateState(startSetup)
  updateState(connectInRegion)
}

// Applies `n` ticks of the real simulation, the way the runtime's ticker does.
function tick(n: number) {
  act(() => {
    for (let i = 0; i < n; i++) updateState(advance)
  })
}

const rows = () => screen.getAllByRole('listitem')

test('shows nothing until the agent has connected', () => {
  updateState(startSetup)
  const { container } = render(<PreflightList />)

  expect(container).toBeEmptyDOMElement()

  act(() => updateState(connectInRegion))

  expect(screen.getByRole('heading', { level: 3, name: 'Preflight checks' })).toBeInTheDocument()
  expect(rows()).toHaveLength(CHECKS.length)
})

test('runs the checks line by line', () => {
  connectedSetup()
  render(<PreflightList />)

  // Every check is listed, in order, and none has started.
  CHECKS.forEach(({ label }, i) => {
    expect(within(rows()[i]).getByText(label)).toBeInTheDocument()
  })
  expect(screen.getAllByText('Waiting')).toHaveLength(CHECKS.length)
  expect(screen.queryByText('Checking…')).not.toBeInTheDocument()

  // Three ticks in: the first check has passed, the second is running, the rest still wait.
  tick(3)

  expect(within(rows()[0]).getByText('Docker 26.1')).toBeInTheDocument()
  expect(within(rows()[1]).getByText('Checking…')).toBeInTheDocument()
  expect(screen.getAllByText('Checking…')).toHaveLength(1)
  expect(screen.getAllByText('Waiting')).toHaveLength(4)
  for (const row of rows().slice(2)) expect(within(row).getByText('Waiting')).toBeInTheDocument()

  // Each result brings its own line: a pass shows its detail, never the next check's.
  expect(screen.getAllByText('✓')).toHaveLength(1)
  expect(within(rows()[1]).queryByText('Docker socket is mounted')).not.toBeInTheDocument()

  // Waiting is muted, and a pass is green.
  expect(screen.getAllByText('Waiting')[0]).toHaveStyle({ color: 'var(--muted)' })
  expect(screen.getByText('✓')).toHaveStyle({ color: 'var(--green)' })
})

test('shows the clock warning with how to fix it', () => {
  connectedSetup()
  tick(ALL_CHECKS_TICKS)
  render(<PreflightList />)

  // The five checks before the clock passed, each with its detail.
  for (const { passDetail } of CHECKS.slice(0, -1)) {
    expect(screen.getByText(passDetail)).toBeInTheDocument()
  }
  expect(screen.getAllByText('✓')).toHaveLength(5)
  screen.getAllByText('✓').forEach((mark) => expect(mark).toHaveStyle({ color: 'var(--green)' }))

  // The clock check warns, on its own row, with the fix underneath.
  const clockRow = within(rows()[5])
  expect(clockRow.getByText('Clock set to UTC (needed for flow)')).toBeInTheDocument()
  expect(clockRow.getByText('!')).toHaveStyle({ color: 'var(--amber)' })
  expect(clockRow.getByText(CLOCK_WARNING)).toBeInTheDocument()
  expect(clockRow.getByText('How to fix')).toBeInTheDocument()
  expect(clockRow.getByText(CLOCK_FIX)).toBeInTheDocument()
  expect(clockRow.getByRole('button', { name: 'Re-check' })).toBeEnabled()
  expect(screen.queryByText('UTC')).not.toBeInTheDocument()
  expect(screen.queryByText('Waiting')).not.toBeInTheDocument()
  expect(screen.queryByText('Checking…')).not.toBeInTheDocument()
})

test('re-check turns it green', async () => {
  const user = userEvent.setup()
  connectedSetup()
  tick(ALL_CHECKS_TICKS)
  render(<PreflightList />)

  await user.click(screen.getByRole('button', { name: 'Re-check' }))

  // The clock goes back to "Checking…", and the warning and the fix are gone.
  expect(screen.getByText('Checking…')).toBeInTheDocument()
  expect(screen.queryByText(CLOCK_WARNING)).not.toBeInTheDocument()
  expect(screen.queryByText(CLOCK_FIX)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Re-check' })).not.toBeInTheDocument()

  tick(1)

  expect(screen.getByText('UTC')).toBeInTheDocument()
  expect(screen.getAllByText('✓')).toHaveLength(CHECKS.length)
  expect(screen.queryByText('!')).not.toBeInTheDocument()
  expect(screen.queryByText('Checking…')).not.toBeInTheDocument()
  expect(screen.queryByText('How to fix')).not.toBeInTheDocument()
  expect(screen.queryByText(CLOCK_WARNING)).not.toBeInTheDocument()
})

test('re-check is disabled once setup is over, because there is no tick left to finish it', () => {
  connectedSetup()
  tick(ALL_CHECKS_TICKS)
  updateState((s) => ({ ...s, status: 'live' }))
  render(<PreflightList />)

  expect(screen.getByText(CLOCK_WARNING)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Re-check' })).toBeDisabled()
})

// The button follows its reducer: it is off exactly when a re-check would change nothing. A saved
// demo can hold states the simulation never makes, such as a warning on a check other than the
// clock, where a re-check would do nothing at all.
test.each<[string, () => void]>([
  [
    'the clock is warning during setup',
    () => {
      connectedSetup()
      tick(ALL_CHECKS_TICKS)
    },
  ],
  [
    'setup is over',
    () => {
      connectedSetup()
      tick(ALL_CHECKS_TICKS)
      updateState((s) => ({ ...s, status: 'live' }))
    },
  ],
  [
    'another check is warning, not the clock',
    () => {
      connectedSetup()
      updateState((s) => ({ ...s, install: { ...s.install, preflight: { ...s.install.preflight, docker: 'warn' } } }))
    },
  ],
])('re-check is disabled exactly when re-checking changes nothing: %s', (_name, arrange) => {
  arrange()
  render(<PreflightList />)

  const state = getState()
  expect(screen.getByRole('button', { name: 'Re-check' })).toHaveProperty('disabled', recheckClock(state) === state)
})

test("the company's registry adds a last row for its images, which passes with the versions found", () => {
  connectedSetup()
  updateState((s) => setRegistryAddress(setRegistrySource(s, 'company'), 'artifactory.acme.com/netops-mirror'))
  render(<PreflightList />)

  expect(rows()).toHaveLength(CHECKS.length + 1)
  expect(within(rows()[CHECKS.length]).getByText('Images found in your registry')).toBeInTheDocument()

  tick((CHECKS.length + 1) * 2)

  expect(within(rows()[CHECKS.length]).getByText('Network Agent 2.4.0 and kTranslate 2.4.0 found')).toBeInTheDocument()
})

test('with a proxy, the outbound check says it went through it', () => {
  connectedSetup()
  updateState((s) => ({ ...s, install: { ...s.install, proxy: 'http://proxy.acme.com:3128' } }))
  render(<PreflightList />)

  tick(ALL_CHECKS_TICKS)

  expect(within(rows()[2]).getByText('Reached New Relic over HTTPS through the proxy')).toBeInTheDocument()
})
