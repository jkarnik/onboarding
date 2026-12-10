import { PREFLIGHT_CHECKS } from '../logic/install'
import { MACHINE_SIZE } from '../logic/sizing'
import type { DataRegion, ImageRegistry, InstallState, Machine, PreflightStatus } from '../types'
import { isFiniteNumber, isOneOf, isRecord, namesOr, stringOr } from './normalizeHelpers'
import { ACCOUNTS, DATA_REGIONS } from './sampleData'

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

const REGISTRY_SOURCE_MEMBERS: Record<ImageRegistry['source'], true> = {
  'new-relic': true, company: true,
}

export const MACHINE_STATUSES: readonly Machine['status'][] =
  Object.keys(MACHINE_STATUS_MEMBERS) as Array<Machine['status']>
export const PREFLIGHT_STATUSES: readonly PreflightStatus[] =
  Object.keys(PREFLIGHT_STATUS_MEMBERS) as PreflightStatus[]
export const REGISTRY_SOURCES: readonly ImageRegistry['source'][] =
  Object.keys(REGISTRY_SOURCE_MEMBERS) as Array<ImageRegistry['source']>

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

// What round 1 made every machine: 4 vCPU / 8 GB. Every machine is MACHINE_SIZE now, so a machine saved
// at that size loads at MACHINE_SIZE, and the roles are settled from the machines as they are. A
// machine of any other size was not made by round 1 and is kept as saved. The setup history no longer
// words a machine by its size (logic/history.ts, joined).
const ROUND_1_SIZE: Readonly<{ vcpu: number; memoryGb: number }> = { vcpu: 4, memoryGb: 8 }

function atCurrentSize<M extends { vcpu: number; memoryGb: number }>(machine: M): M {
  const { vcpu, memoryGb } = ROUND_1_SIZE
  return machine.vcpu === vcpu && machine.memoryGb === memoryGb
    ? { ...machine, ...MACHINE_SIZE }
    : machine
}

// Machines that are not whole are dropped; the rest are kept in their order, each at the size every
// machine has if round 1 made it bigger. A machine's clusters are the ids in its list that are text,
// as `NR_CLUSTERS` has them, and none when the save has no list.
export function normalizeMachines(saved: unknown, initial: Machine[]): Machine[] {
  if (!Array.isArray(saved)) return initial
  return saved
    .filter(isMachine)
    .map((m) => atCurrentSize({ ...m, clusters: namesOr(m.clusters, []) }))
}

// Starts from the defaults and takes each check's saved status if it is one of the four. The ids
// come from PREFLIGHT_CHECKS, so a check added later is repaired without a change here. That includes
// the registry check, whether or not the setup runs it (preflightChecks): a save from before it existed
// loads it pending.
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

// The region is kept when it is one of the four, and otherwise loads as none picked. A save that has
// machines is the exception: US was the default before there were four regions (the list was US and
// EU), and the region is locked once a machine has connected, so such a save with no valid region is
// in US and not left with none picked, which the customer could never change.
function normalizeRegion(saved: unknown, machines: readonly Machine[]): DataRegion | null {
  if (isOneOf(DATA_REGIONS, saved)) return saved
  return machines.length > 0 ? 'US' : null
}

// The proxy is kept as typed. A registry whose source is not one of the two is New Relic's, and keeps
// its address, which is only read for a company's; one that is not a record is the default.
function normalizeRegistry(saved: unknown, initial: ImageRegistry): ImageRegistry {
  if (!isRecord(saved)) return initial
  return {
    source: isOneOf(REGISTRY_SOURCES, saved.source) ? saved.source : 'new-relic',
    address: stringOr(saved.address, initial.address),
  }
}

// The account and the region are kept when they are one the step offers, matched exactly. A save from
// before the step kept them has neither, and loads with the first account and no region picked (or
// US, if machines have joined: normalizeRegion). `machines` are the ones already repaired.
export function normalizeInstall(
  saved: unknown,
  initial: InstallState,
  machines: readonly Machine[],
): InstallState {
  const fields = isRecord(saved) ? saved : {}
  const { waitTicks, clockRechecked, copied, account, region, proxy } = fields
  return {
    waitTicks: isFiniteNumber(waitTicks) && waitTicks >= 0 ? waitTicks : initial.waitTicks,
    preflight: normalizePreflight(fields.preflight, initial.preflight),
    clockRechecked: typeof clockRechecked === 'boolean' ? clockRechecked : initial.clockRechecked,
    copied: typeof copied === 'boolean' ? copied : initial.copied,
    account: isOneOf(ACCOUNTS, account) ? account : initial.account,
    region: normalizeRegion(region, machines),
    proxy: stringOr(proxy, initial.proxy),
    registry: normalizeRegistry(fields.registry, initial.registry),
  }
}
