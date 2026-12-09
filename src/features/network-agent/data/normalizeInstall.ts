import { PREFLIGHT_CHECKS } from '../logic/install'
import type { InstallState, Machine, PreflightStatus } from '../types'
import { isFiniteNumber, isOneOf, isRecord, namesOr } from './normalizeHelpers'
import { ACCOUNTS, REGIONS } from './sampleData'

// The install part of the saved state: the machines that have connected, and the install step's own
// progress. The rules every normalizer follows are in normalize.ts.

// The values a saved status may hold. Each list is built from a record keyed by its type, so a value
// added to the type and left out of the record fails to compile. A list typed out by hand would
// still compile, and a demo saved with the new value would load back at its default. The lists are
// exported so a test can pin what each one holds.
const MACHINE_STATUS_MEMBERS: Record<Machine['status'], true> = { connected: true, offline: true }
const PREFLIGHT_STATUS_MEMBERS: Record<PreflightStatus, true> = {
  pending: true, running: true, pass: true, warn: true,
}

export const MACHINE_STATUSES: readonly Machine['status'][] =
  Object.keys(MACHINE_STATUS_MEMBERS) as Array<Machine['status']>
export const PREFLIGHT_STATUSES: readonly PreflightStatus[] =
  Object.keys(PREFLIGHT_STATUS_MEMBERS) as PreflightStatus[]

// A machine needs all five fields. One that is missing any, or has one of the wrong kind, would
// show as "undefined" or crash a screen, so it is left out. Its clusters are not one of them: a save
// from before machines had any has none, and `clusters` is read apart (normalizeMachines).
function isMachine(v: unknown): v is Omit<Machine, 'clusters'> & { clusters?: unknown } {
  return (
    isRecord(v) &&
    typeof v.name === 'string' &&
    typeof v.dockerVersion === 'string' &&
    isFiniteNumber(v.vcpu) &&
    isFiniteNumber(v.memoryGb) &&
    isOneOf(MACHINE_STATUSES, v.status)
  )
}

// Machines that are not whole are dropped; the rest are kept in their order. A machine's clusters are
// the ids in its list that are text, as `NR_CLUSTERS` has them, and none when the save has no list.
export function normalizeMachines(saved: unknown, initial: Machine[]): Machine[] {
  if (!Array.isArray(saved)) return initial
  return saved.filter(isMachine).map((m) => ({ ...m, clusters: namesOr(m.clusters, []) }))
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

// The account and the region are kept when they are one the step offers, matched exactly. A save from
// before the step kept them has neither, and loads with the first of each.
export function normalizeInstall(saved: unknown, initial: InstallState): InstallState {
  if (!isRecord(saved)) return initial
  const { waitTicks, clockRechecked, copied, account, region } = saved
  return {
    waitTicks: isFiniteNumber(waitTicks) && waitTicks >= 0 ? waitTicks : initial.waitTicks,
    preflight: normalizePreflight(saved.preflight, initial.preflight),
    clockRechecked: typeof clockRechecked === 'boolean' ? clockRechecked : initial.clockRechecked,
    copied: typeof copied === 'boolean' ? copied : initial.copied,
    account: isOneOf(ACCOUNTS, account) ? account : initial.account,
    region: isOneOf(REGIONS, region) ? region : initial.region,
  }
}
