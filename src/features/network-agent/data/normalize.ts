import { PREFLIGHT_CHECKS } from '../logic/install'
import { isSetupStepKey } from '../logic/setup'
import type {
  AgentStatus, InstallState, Machine, NetworkAgentState, PreflightStatus,
} from '../types'

// Repairs saved Network Agent state when it loads.
//
// A save can come from an older version of the mocks or from a hand edit, so any field can hold
// the wrong kind of value. Each field is checked on its own: one that is not valid takes its value
// from `initial`, and the fields around it are kept. The store throws a whole save away if the
// normalizer throws, so nothing here may throw on a bad value, and every check takes `unknown`.
//
// Every later slice of the state adds its own `normalizeX` in this file, and
// `normalizeNetworkAgent` calls it. A slice whose shape changes updates its normalizer in the same
// commit, so a save from before the change still loads, with defaults where it needs them.
//
// What comes back is valid and JSON-safe. update() saves it and the next load runs it through here
// again, so a state that is already valid has to come back from this file unchanged.

const AGENT_STATUSES: readonly AgentStatus[] = ['empty', 'setup', 'live']
const MACHINE_STATUSES: readonly Machine['status'][] = ['connected', 'offline']
const PREFLIGHT_STATUSES: readonly PreflightStatus[] = ['pending', 'running', 'pass', 'warn']

// An array and null are objects to typeof, so neither counts as a record here.
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

// Infinity and NaN are numbers too, but they are saved as null, so they are not valid state.
function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isOneOf<T extends string>(allowed: readonly T[], v: unknown): v is T {
  return allowed.some((a) => a === v)
}

// A machine needs all five fields. One that is missing any, or has one of the wrong kind, would
// show as "undefined" or crash a screen, so it is left out.
function isMachine(v: unknown): v is Machine {
  return (
    isRecord(v) &&
    typeof v.name === 'string' &&
    typeof v.dockerVersion === 'string' &&
    isFiniteNumber(v.vcpu) &&
    isFiniteNumber(v.memoryGb) &&
    isOneOf(MACHINE_STATUSES, v.status)
  )
}

// Machines that are not whole are dropped; the rest are kept in their order.
function normalizeMachines(saved: unknown, initial: Machine[]): Machine[] {
  return Array.isArray(saved) ? saved.filter(isMachine) : initial
}

// Starts from the defaults and takes each check's saved status if it is one of the four. The ids
// come from PREFLIGHT_CHECKS, so a check added later is repaired without a change here.
function normalizePreflight(
  saved: unknown,
  initial: InstallState['preflight'],
): InstallState['preflight'] {
  const preflight = { ...initial }
  if (isRecord(saved)) {
    for (const { id } of PREFLIGHT_CHECKS) {
      const status = saved[id]
      if (isOneOf(PREFLIGHT_STATUSES, status)) preflight[id] = status
    }
  }
  return preflight
}

function normalizeInstall(saved: unknown, initial: InstallState): InstallState {
  if (!isRecord(saved)) return initial
  const { waitTicks, clockRechecked } = saved
  return {
    waitTicks: isFiniteNumber(waitTicks) && waitTicks >= 0 ? waitTicks : initial.waitTicks,
    preflight: normalizePreflight(saved.preflight, initial.preflight),
    clockRechecked: typeof clockRechecked === 'boolean' ? clockRechecked : initial.clockRechecked,
  }
}

// The normalizer the store runs on a saved object. `initial` is initialState(), so a field that is
// missing or not valid comes out at its default. A top-level key that is not part of the state is
// not kept.
export function normalizeNetworkAgent(
  saved: Record<string, unknown>,
  initial: NetworkAgentState,
): NetworkAgentState {
  return {
    status: isOneOf(AGENT_STATUSES, saved.status) ? saved.status : initial.status,
    currentStep:
      typeof saved.currentStep === 'string' && isSetupStepKey(saved.currentStep)
        ? saved.currentStep
        : initial.currentStep,
    machines: normalizeMachines(saved.machines, initial.machines),
    install: normalizeInstall(saved.install, initial.install),
  }
}
