import { FIRST_MACHINE } from '../data/sampleData'
import type { Machine, NetworkAgentState, PreflightCheckId, PreflightStatus } from '../types'
import { joinReplacement } from './recovery'

// How many ticks the demo waits for the agent before its first machine shows up.
export const CONNECT_AFTER_TICKS = 12

// A machine's size as "4 vCPU / 8 GB", the way the machine summary and the resources check show it.
function machineSize(m: Machine): string {
  return `${m.vcpu} vCPU / ${m.memoryGb} GB`
}

// The preflight checklist, in the order it runs. `passDetail` is the line shown once a check
// passes. The Docker and resources lines describe the first machine, so they follow it.
export const PREFLIGHT_CHECKS: Array<{ id: PreflightCheckId; label: string; passDetail: string }> = [
  { id: 'docker', label: 'Docker version', passDetail: `Docker ${FIRST_MACHINE.dockerVersion}` },
  { id: 'permissions', label: 'Permission to start containers', passDetail: 'Docker socket is mounted' },
  { id: 'outbound', label: 'Outbound access to New Relic', passDetail: 'Reached New Relic over HTTPS' },
  { id: 'ports', label: 'Required ports free (UDP 162, 514, 9995)', passDetail: 'All three are free' },
  { id: 'resources', label: 'Enough CPU and memory', passDetail: machineSize(FIRST_MACHINE) },
  { id: 'clock', label: 'Clock set to UTC (needed for flow)', passDetail: 'UTC' },
]

// The one warning in the demo, shown beside the clock check, with the fix underneath.
export const CLOCK_WARNING = 'The clock is on America/New_York.'
export const CLOCK_FIX =
  "Flow records carry this machine's time, so a clock on another timezone shifts flow data. Change the machine's timezone to UTC, then re-check."

// The agent has connected once its first machine has appeared.
export function isAgentConnected(s: NetworkAgentState): boolean {
  return s.machines.length > 0
}

// Adds the first machine. Waiting out the ticks and skipping the wait both end here, so both
// leave the same state behind.
function addFirstMachine(s: NetworkAgentState): NetworkAgentState {
  return {
    ...s,
    // A copy, so the saved state never shares an object with the sample data.
    machines: [{ ...FIRST_MACHINE }],
    install: { ...s.install, waitTicks: CONNECT_AFTER_TICKS },
  }
}

// Skips the wait for the agent: the Demo's "Connect the agent now". A demo in setup that has not
// connected yet gets its first machine. A replacement machine that is waiting to take the place of a
// failed one (step 8) joins at once, and leaves the state that waiting out its ticks leaves. For any
// other demo the same state comes back.
export function connectAgentNow(s: NetworkAgentState): NetworkAgentState {
  if (s.status === 'setup' && !isAgentConnected(s)) return addFirstMachine(s)
  return joinReplacement(s)
}

// A check that has not reached its result yet. A tick works on the first one, and the list
// is done when none is left.
function isOpen(status: PreflightStatus): boolean {
  return status === 'pending' || status === 'running'
}

// What a check shows once its "Checking…" tick is over. The clock warns until the customer
// has asked for a re-check; every other check passes.
function resultOf(id: PreflightCheckId, clockRechecked: boolean): PreflightStatus {
  return id === 'clock' && !clockRechecked ? 'warn' : 'pass'
}

// One tick of the install step, and only while setup is running. Until the agent connects, a
// tick counts the wait. After that, a tick moves the checklist along one line: the first check
// that is not finished goes from waiting to "Checking…", then to its result.
export function advanceInstall(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup') return s

  if (!isAgentConnected(s)) {
    const waitTicks = s.install.waitTicks + 1
    if (waitTicks >= CONNECT_AFTER_TICKS) return addFirstMachine(s)
    return { ...s, install: { ...s.install, waitTicks } }
  }

  const { preflight, clockRechecked } = s.install
  const open = PREFLIGHT_CHECKS.find(({ id }) => isOpen(preflight[id]))
  if (open === undefined) return s // every check has its result
  const next = preflight[open.id] === 'pending' ? 'running' : resultOf(open.id, clockRechecked)
  return { ...s, install: { ...s.install, preflight: { ...preflight, [open.id]: next } } }
}

// The "Re-check" button: a clock that is warning goes back to "Checking…", and the next tick
// turns it green. Anything else comes back unchanged, including a warning left over after setup,
// which has no tick left to finish it.
export function recheckClock(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup' || s.install.preflight.clock !== 'warn') return s
  const preflight = { ...s.install.preflight, clock: 'running' as const }
  return { ...s, install: { ...s.install, clockRechecked: true, preflight } }
}

// Every check has its result, a pass or a warning. A warning does not hold this back.
export function preflightDone(s: NetworkAgentState): boolean {
  return PREFLIGHT_CHECKS.every(({ id }) => !isOpen(s.install.preflight[id]))
}

const MACHINE_STATUS_LABEL: Record<Machine['status'], string> = {
  connected: 'Connected',
  offline: 'Offline',
}

// A machine on one line: "nyc-netagent-01 · 4 vCPU / 8 GB · Docker 26.1 · Connected".
export function machineSummary(m: Machine): string {
  return [m.name, machineSize(m), `Docker ${m.dockerVersion}`, MACHINE_STATUS_LABEL[m.status]].join(' · ')
}
