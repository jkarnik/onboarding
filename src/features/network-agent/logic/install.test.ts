import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { FIRST_MACHINE } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { failMachine } from './failover'
import {
  CLOCK_FIX,
  CLOCK_WARNING,
  CONNECT_AFTER_TICKS,
  PREFLIGHT_CHECKS,
  advanceInstall,
  connectAgentNow,
  isAgentConnected,
  machineSummary,
  preflightDone,
  recheckClock,
} from './install'
import { advanceReplacement, startReplacement } from './recovery'
import { startSetup } from './setup'
import { advance } from './simulation'
import { running } from './testStates'

const started = startSetup(initialState())

// Applies `n` ticks in a row.
function ticks(s: NetworkAgentState, n: number): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = advanceInstall(next)
  return next
}

// The six preflight statuses in checklist order, so one assertion can compare the whole list.
const preflightOf = (s: NetworkAgentState) => PREFLIGHT_CHECKS.map(({ id }) => s.install.preflight[id])

// Ticks for the whole preflight list: one tick to show "Checking…", one for the result, per check.
const PREFLIGHT_TICKS = PREFLIGHT_CHECKS.length * 2

test('connects the first machine after CONNECT_AFTER_TICKS ticks', () => {
  expect(CONNECT_AFTER_TICKS).toBe(12)

  const waiting = ticks(started, CONNECT_AFTER_TICKS - 1)
  expect(waiting.machines).toEqual([])
  expect(waiting.install.waitTicks).toBe(11)
  expect(isAgentConnected(waiting)).toBe(false)

  const connected = advanceInstall(waiting)
  expect(connected.machines).toEqual([FIRST_MACHINE])
  expect(connected.machines[0].name).toBe('nyc-netagent-01')
  // The state holds its own copy, so changing it can never change the sample data.
  expect(connected.machines[0]).not.toBe(FIRST_MACHINE)
  expect(isAgentConnected(connected)).toBe(true)
  // The connect tick only connects; the first check starts on the next tick.
  expect(preflightOf(connected)).toEqual(Array(6).fill('pending'))

  // The inputs are not changed.
  expect(started.machines).toEqual([])
  expect(started.install.waitTicks).toBe(0)
  expect(waiting.machines).toEqual([])
})

test('does nothing before setup starts', () => {
  const empty = initialState()
  expect(advanceInstall(empty)).toBe(empty)

  // Nor once the demo is live: the install is over, so a saved install state stays as it was.
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(advanceInstall(live)).toBe(live)
})

test('runs preflight line by line and warns about the clock', () => {
  const connected = ticks(started, CONNECT_AFTER_TICKS)

  // Each check shows "Checking…" for one tick, then its result, and the next check waits its turn.
  expect(preflightOf(ticks(connected, 1))).toEqual(['running', ...Array(5).fill('pending')])
  const afterTwo = ticks(connected, 2)
  expect(afterTwo.install.preflight.docker).toBe('pass')
  expect(afterTwo.install.preflight.permissions).toBe('pending')
  expect(preflightDone(afterTwo)).toBe(false)

  // One tick short of the end the clock is still being checked, so the list is not done.
  const almost = ticks(connected, PREFLIGHT_TICKS - 1)
  expect(preflightOf(almost)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'running'])
  expect(preflightDone(almost)).toBe(false)

  // Ten more ticks after the second finish the list. The clock is the one warning.
  const done = ticks(afterTwo, 10)
  expect(preflightOf(done)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'warn'])
  expect(preflightDone(done)).toBe(true)
  expect(done.install.clockRechecked).toBe(false)
  expect(done.machines).toEqual([FIRST_MACHINE])
  // Nothing is left to run, so a further tick returns the same object and the store skips the write.
  expect(advanceInstall(done)).toBe(done)

  // The inputs are not changed.
  expect(preflightOf(connected)).toEqual(Array(6).fill('pending'))
  expect(preflightOf(afterTwo)).toEqual(['pass', ...Array(5).fill('pending')])
})

test('re-check turns the clock green', () => {
  const warned = ticks(started, CONNECT_AFTER_TICKS + PREFLIGHT_TICKS)
  expect(warned.install.preflight.clock).toBe('warn')

  const checking = recheckClock(warned)
  expect(checking.install.preflight.clock).toBe('running')
  expect(checking.install.clockRechecked).toBe(true)
  expect(preflightDone(checking)).toBe(false)
  expect(warned.install.preflight.clock).toBe('warn') // the input is not changed

  const green = advanceInstall(checking)
  expect(preflightOf(green)).toEqual(Array(6).fill('pass'))
  expect(preflightDone(green)).toBe(true)
  expect(advanceInstall(green)).toBe(green)
})

test('re-check changes nothing unless the clock is warning during setup', () => {
  // Before it has warned: waiting for the agent, before the first check, mid-check, or already green.
  const connected = ticks(started, CONNECT_AFTER_TICKS)
  for (const s of [started, connected, ticks(connected, PREFLIGHT_TICKS - 1)]) {
    expect(recheckClock(s)).toBe(s)
  }
  const green = advanceInstall(recheckClock(ticks(connected, PREFLIGHT_TICKS)))
  expect(recheckClock(green)).toBe(green)

  // A warning that is left over after setup has no tick to finish it, so it must not start.
  const warned = ticks(connected, PREFLIGHT_TICKS)
  const live: NetworkAgentState = { ...warned, status: 'live' }
  expect(recheckClock(live)).toBe(live)
})

test('connectAgentNow connects once, and only during setup', () => {
  const connected = connectAgentNow(started)
  expect(connected.machines).toEqual([FIRST_MACHINE])
  expect(isAgentConnected(connected)).toBe(true)
  expect(started.machines).toEqual([]) // the input is not changed

  // Skipping the wait leaves the same state as waiting it out, even partway through.
  expect(connected).toEqual(ticks(started, CONNECT_AFTER_TICKS))
  expect(connectAgentNow(ticks(started, 5))).toEqual(ticks(started, CONNECT_AFTER_TICKS))
  // The preflight list then starts on the next tick.
  expect(preflightOf(advanceInstall(connected))).toEqual(['running', ...Array(5).fill('pending')])

  // A second call, an empty demo and a live demo all come back as the same object.
  expect(connectAgentNow(connected)).toBe(connected)
  const empty = initialState()
  expect(connectAgentNow(empty)).toBe(empty)
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(connectAgentNow(live)).toBe(live)
})

// The Demo's "Connect the agent now" also skips the wait for a replacement machine (step 8): the
// machine that replaces a failed one joins at once, as it would when the ticks ran out.
const SECOND = 'nyc-netagent-02'

test('connectAgentNow also joins a replacement that is waiting, at once', () => {
  // Three machines are running, the second has stopped responding, and its replacement has waited
  // for two ticks.
  const failed = advance(failMachine(running(), SECOND))
  const waiting = advance(advance(startReplacement(failed, SECOND)))
  expect(waiting.recovery.replacing).toMatchObject({ name: SECOND, ticks: 2 })
  expect(waiting.recovery.failed).toEqual([SECOND])

  const joined = connectAgentNow(waiting)
  expect(joined).not.toBe(waiting)
  expect(joined.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 6, machine: SECOND },
    replaced: [SECOND], takeovers: [],
  })
  expect(joined.machines.map(({ name }) => name)).toEqual(waiting.machines.map(({ name }) => name))
  expect(joined.machines.map(({ status }) => status)).toEqual(['connected', 'connected', 'connected'])

  // It leaves the state that waiting out the rest of the ticks leaves.
  let waited = waiting
  while (waited.recovery.replacing !== null) waited = advanceReplacement(waited)
  expect(joined).toEqual(waited)
  // The Demo's button is disabled when the state would not change, so with nothing left to join it is.
  expect(connectAgentNow(joined)).toBe(joined)
})

test('connectAgentNow changes nothing for a running fleet with no replacement waiting', () => {
  const fleet = running()
  const failed = advance(failMachine(fleet, SECOND))

  expect(connectAgentNow(fleet)).toBe(fleet)
  // A failed machine is not joined until its replacement has been asked for.
  expect(connectAgentNow(failed)).toBe(failed)
  expect(connectAgentNow(startReplacement(failed, SECOND)).recovery.failed).toEqual([])
})

test('machineSummary describes a machine on one line', () => {
  expect(machineSummary(FIRST_MACHINE)).toBe('nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected')
  expect(machineSummary({ ...FIRST_MACHINE, status: 'offline' })).toBe(
    'nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Offline',
  )
})

test('lists the six preflight checks in order, with the copy for each', () => {
  expect(PREFLIGHT_CHECKS).toEqual([
    { id: 'docker', label: 'Docker version', passDetail: 'Docker 26.1' },
    { id: 'permissions', label: 'Permission to start containers', passDetail: 'Docker socket is mounted' },
    // No region in the line: the Region select on the same screen also offers EU.
    { id: 'outbound', label: 'Outbound access to New Relic', passDetail: 'Reached New Relic over HTTPS' },
    { id: 'ports', label: 'Required ports free (UDP 162, 514, 9995)', passDetail: 'All three are free' },
    { id: 'resources', label: 'Enough CPU and memory', passDetail: '4 vCPU / 8 GB' },
    { id: 'clock', label: 'Clock set to UTC (needed for flow)', passDetail: 'UTC' },
  ])
  // Every check the state tracks has a row, so no check can be skipped by the tick or the done test.
  expect(PREFLIGHT_CHECKS.map(({ id }) => id).sort()).toEqual(Object.keys(initialState().install.preflight).sort())

  expect(CLOCK_WARNING).toBe('The clock is on America/New_York.')
  expect(CLOCK_FIX).toBe(
    "Flow records carry this machine's time, so a clock on another timezone shifts flow data. Change the machine's timezone to UTC, then re-check.",
  )
})
