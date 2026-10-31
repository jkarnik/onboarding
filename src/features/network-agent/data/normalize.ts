import { AUTH_PROTOCOLS, PRIV_PROTOCOLS, type SnmpCredential } from '../logic/credentials'
import { PREFLIGHT_CHECKS } from '../logic/install'
import { seqPast } from '../logic/monitor'
import { isSetupStepKey } from '../logic/setup'
import type {
  AgentStatus, InstallState, Machine, MonitorState, NetworkAgentState, PreflightStatus,
} from '../types'

// Repairs saved Network Agent state when it loads.
//
// A save can come from an older version of the mocks or from a hand edit, so any field can hold
// the wrong kind of value. Each slice is repaired on its own, field by field: a field that is not
// valid takes its value from `initial`, and the fields around it are kept. The store throws a
// whole save away if the normalizer throws, so nothing here may throw on a bad value, and every
// check takes `unknown`.
//
// Every later slice of the state adds its own `normalizeX` in this file, and
// `normalizeNetworkAgent` calls it. A slice whose shape changes updates its normalizer in the same
// commit, so a save from before the change still loads, with defaults where it needs them.
//
// A rule that spans slices, for example "a saved step past step 2 needs a passing step 2", can't be
// checked by one slice's normalizer, because each only sees its own slice. Such a rule belongs in
// `normalizeNetworkAgent`, after the slices are repaired, so that it works on values that are valid
// already. Like every check here, it must leave a state that is already valid unchanged.
//
// What comes back is valid and JSON-safe. update() saves it and the next load runs it through here
// again, so a state that is already valid has to come back from this file unchanged.

// The values a saved status may hold. Each list is built from a record keyed by its type, so a value
// added to the type and left out of the record fails to compile. A list typed out by hand would
// still compile, and a demo saved with the new value would load back at its default. The lists are
// exported so a test can pin what each one holds.
const AGENT_STATUS_MEMBERS: Record<AgentStatus, true> = { empty: true, setup: true, live: true }
const MACHINE_STATUS_MEMBERS: Record<Machine['status'], true> = { connected: true, offline: true }
const PREFLIGHT_STATUS_MEMBERS: Record<PreflightStatus, true> = {
  pending: true, running: true, pass: true, warn: true,
}

export const AGENT_STATUSES: readonly AgentStatus[] =
  Object.keys(AGENT_STATUS_MEMBERS) as AgentStatus[]
export const MACHINE_STATUSES: readonly Machine['status'][] =
  Object.keys(MACHINE_STATUS_MEMBERS) as Array<Machine['status']>
export const PREFLIGHT_STATUSES: readonly PreflightStatus[] =
  Object.keys(PREFLIGHT_STATUS_MEMBERS) as PreflightStatus[]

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

// The credential a saved value stands for, built again from its known fields, or null when it is
// not whole. credentialProblem and credentialLabel trust the shape they are given, so a value with
// a field missing or of the wrong kind, or with a version or protocol that is not on the lists,
// would crash or mislead the screen. Fields that are not part of a credential are not kept.
function normalizeCredential(v: unknown): SnmpCredential | null {
  if (!isRecord(v)) return null
  const { id, version, community, user, authPassphrase, privPassphrase } = v
  if (typeof id !== 'string') return null
  if (version === 'v2c') return typeof community === 'string' ? { id, version, community } : null
  if (version !== 'v3') return null
  const { authProtocol, privProtocol } = v
  if (
    typeof user !== 'string' ||
    typeof authPassphrase !== 'string' ||
    typeof privPassphrase !== 'string' ||
    !isOneOf(AUTH_PROTOCOLS, authProtocol) ||
    !isOneOf(PRIV_PROTOCOLS, privProtocol)
  ) {
    return null
  }
  return { id, version, user, authProtocol, authPassphrase, privProtocol, privPassphrase }
}

// The credentials that are whole, in their saved order. One whose id an earlier one already has is
// left out too: the id is what tells the rows apart when the list is edited or reordered.
function normalizeCredentials(saved: unknown, initial: SnmpCredential[]): SnmpCredential[] {
  if (!Array.isArray(saved)) return initial
  const seen = new Set<string>()
  const credentials: SnmpCredential[] = []
  for (const item of saved) {
    const credential = normalizeCredential(item)
    if (credential !== null && !seen.has(credential.id)) {
      seen.add(credential.id)
      credentials.push(credential)
    }
  }
  return credentials
}

// A whole number from 1 up, and past the number in every "cred-3" style id in the list. Without
// the second part, the next credential added could be given an id that is already in use.
function normalizeSeq(saved: unknown, initial: number, credentials: SnmpCredential[]): number {
  const seq = typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 1 ? saved : initial
  return Math.max(seq, seqPast(credentials))
}

function stringOr(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback
}

function booleanOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function normalizeMonitor(saved: unknown, initial: MonitorState): MonitorState {
  if (!isRecord(saved)) return initial
  const credentials = normalizeCredentials(saved.credentials, initial.credentials)
  const flow = booleanOr(saved.flow, initial.flow)
  return {
    targetsText: stringOr(saved.targetsText, initial.targetsText),
    neverScanText: stringOr(saved.neverScanText, initial.neverScanText),
    credentials,
    nextCredentialSeq: normalizeSeq(saved.nextCredentialSeq, initial.nextCredentialSeq, credentials),
    flow,
    syslog: booleanOr(saved.syslog, initial.syslog),
    // The extra flow listener runs beside the flow one, so it can't be on while flow is off.
    extraFlowListener: flow && booleanOr(saved.extraFlowListener, initial.extraFlowListener),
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
    monitor: normalizeMonitor(saved.monitor, initial.monitor),
  }
}
