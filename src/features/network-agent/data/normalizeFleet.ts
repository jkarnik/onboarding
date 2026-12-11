import { CONTAINER_START_TICKS } from '../logic/containers'
import { MACHINE_ROLES } from '../logic/roles'
import type { FleetState } from '../types'
import type { DataKind } from '../logic/sizing'
import { booleanOr, isName, isRecord, namesOr, tickCountOr } from './normalizeHelpers'

// The fleet part of the saved state: which machine holds which role, how many machines are still to
// join, whether the Demo's flow volume is raised, and how far each machine's container has got. The
// rules every normalizer follows are in normalize.ts.

// The lists of names, one for each role. The roles are taken in the order they are given
// (MACHINE_ROLES), and each list is repaired on its own with namesOr: a role that is not a list, or
// is missing, has nobody, and in a list an entry that is not a name is dropped and a name that is
// listed twice is kept once, where it first is. A machine holds one role, so a name that an earlier
// role has already is dropped from the later one, whatever order the save has its keys in. Only
// the known roles are read, so a key that is not a role is not kept. Whether a name is a saved
// machine is for normalizeNetworkAgent (normalize.ts) to decide, because this slice doesn't see
// the machines.
function normalizeRoles(saved: unknown, initial: FleetState['roles']): FleetState['roles'] {
  const savedRoles: Record<string, unknown> = isRecord(saved) ? saved : {}
  const taken = new Set<string>()
  const roles = { ...initial }
  for (const role of MACHINE_ROLES) {
    roles[role] = namesOr(savedRoles[role], initial[role]).filter((name) => !taken.has(name))
    roles[role].forEach((name) => taken.add(name))
  }
  return roles
}

// The containers a saved value stands for. Each entry is checked on its own, so one that is damaged
// is left out and the others are kept: a key that is not shaped like a container's, or ticks that
// are not a whole number from 0 up. A container is never further along than the last tick
// (CONTAINER_START_TICKS), where it stays, so a count that is too high is taken as the last.
// `initial` is returned when there is nothing to repair them from. That no container exists before
// monitoring has started is for normalizeNetworkAgent (normalize.ts) to decide, because this slice
// doesn't see the go-live part.
//
// A key looks like this: a role, a dash, the slot the machine holds in the role, `@` and the
// machine's name, as in `snmp-0@nyc-netagent-01`. The roles are the ones MACHINE_ROLES lists. Only
// the shape is checked, not whether a machine holds that slot, because the roles change and the
// logic works the keys out from them each time: a container whose key changes starts again. A key
// that is not shaped like this is never kept, `__proto__` among them. The pattern is built here and
// not when the module loads, because wherever an import cycle has this module load before
// MACHINE_ROLES is defined, reading it at load would fail and take the whole app with it.
function normalizeContainers(
  saved: unknown,
  initial: FleetState['containers'],
): FleetState['containers'] {
  if (!isRecord(saved)) return initial
  const shape = new RegExp(`^(?:${MACHINE_ROLES.join('|')})-\\d+@.+$`, 's')
  const containers: FleetState['containers'] = {}
  for (const [key, value] of Object.entries(saved)) {
    // No count that is valid is below 0, so -1 stands for ticks that are not.
    const ticks = tickCountOr(value, -1)
    if (shape.test(key) && ticks >= 0) containers[key] = Math.min(ticks, CONTAINER_START_TICKS)
  }
  return containers
}

// The settings each machine's command was made with: a machine's name and the key of the settings. Each
// entry is checked on its own, so one that is damaged is left out and the others are kept: a name
// that is empty, or a key that is not text. `initial` is returned when there is nothing to repair
// them from. Whether the name is a saved machine, and what a key says, are for the logic, which skips
// a name it does not know and reads a key it does not know as settings that are not today's. A name
// every object has, like `__proto__`, cannot change what the record inherits, because a key is text
// and assigning text to `__proto__` does nothing: it is left out.
function normalizeCommandRerun(
  saved: unknown,
  initial: FleetState['commandRerun'],
): FleetState['commandRerun'] {
  if (!isRecord(saved)) return initial
  const commandRerun: FleetState['commandRerun'] = {}
  for (const [name, key] of Object.entries(saved)) {
    if (isName(name) && typeof key === 'string') commandRerun[name] = key
  }
  return commandRerun
}

// The kinds of data a cluster can keep on machines of its own, in the order a list of them is given.
const KEPT_KINDS: readonly DataKind[] = ['flow', 'syslog']

// The clusters removed after go live that a machine is still named for, by id. Each entry is checked on
// its own, so one that is damaged is left out and the others are kept: an entry that is not an object
// with a name that is a string, and the key `__proto__`, which every object has. The kinds an entry
// kept are cut to flow and syslog, each once and in that order, and are none when they are not a list.
// `initial` is returned when there is nothing to repair them from.
function normalizeRemovedClusters(
  saved: unknown,
  initial: FleetState['removedClusters'],
): FleetState['removedClusters'] {
  if (!isRecord(saved)) return initial
  const removed: FleetState['removedClusters'] = {}
  for (const [id, entry] of Object.entries(saved)) {
    if (id === '__proto__' || !isRecord(entry) || typeof entry.name !== 'string') continue
    const listed: unknown = entry.kept
    const kept = Array.isArray(listed) ? KEPT_KINDS.filter((kind) => listed.includes(kind)) : []
    removed[id] = { name: entry.name, kept }
  }
  return removed
}

// The kinds of data each cluster's machines have held since go live, by cluster id. Each entry is checked
// on its own: the kinds are cut to flow and syslog, each once and in that order, and an entry that is not
// a list, holds none of them, or has the key `__proto__`, which every object has, is dropped. `initial` is
// returned when there is nothing to repair them from.
function normalizeHeldKinds(
  saved: unknown,
  initial: FleetState['heldKinds'],
): FleetState['heldKinds'] {
  if (!isRecord(saved)) return initial
  const held: FleetState['heldKinds'] = {}
  for (const [id, listed] of Object.entries(saved)) {
    if (id === '__proto__' || !Array.isArray(listed)) continue
    const kinds = KEPT_KINDS.filter((kind) => listed.includes(kind))
    if (kinds.length > 0) held[id] = kinds
  }
  return held
}

// The fields are repaired on their own, so a field that is damaged does not cost the good
// ones beside it, and what comes back is valid and loads again as it is. `joining` is a whole
// number from 0 up, and -0 comes back as 0 (tickCountOr). `grownClusters` is a list of cluster ids,
// repaired as a list of names (namesOr), so a save from before the Demo could grow clusters loads
// with none. `otherNetwork` is repaired the same way, so a save from before the Demo could put a
// cluster in another network loads with none, and `secretUnreadable` is repaired the same way, as
// the machines' names. A save from before a secret manager could be used has no `commandRerun` or
// `secretUnreadable`, and loads with none. `removedClusters` is repaired entry by entry
// (normalizeRemovedClusters), and so is `heldKinds` (normalizeHeldKinds), and a save from before either
// loads with none. A field that is not part of the state is not kept.
export function normalizeFleet(saved: unknown, initial: FleetState): FleetState {
  if (!isRecord(saved)) return initial
  return {
    roles: normalizeRoles(saved.roles, initial.roles),
    joining: tickCountOr(saved.joining, initial.joining),
    flowRaised: booleanOr(saved.flowRaised, initial.flowRaised),
    containers: normalizeContainers(saved.containers, initial.containers),
    grownClusters: namesOr(saved.grownClusters, initial.grownClusters),
    otherNetwork: namesOr(saved.otherNetwork, initial.otherNetwork),
    commandRerun: normalizeCommandRerun(saved.commandRerun, initial.commandRerun),
    secretUnreadable: namesOr(saved.secretUnreadable, initial.secretUnreadable),
    removedClusters: normalizeRemovedClusters(saved.removedClusters, initial.removedClusters),
    heldKinds: normalizeHeldKinds(saved.heldKinds, initial.heldKinds),
  }
}
