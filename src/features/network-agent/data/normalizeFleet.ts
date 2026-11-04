import { MACHINE_ROLES } from '../logic/roles'
import type { FleetState } from '../types'
import { booleanOr, isRecord, namesOr, tickCountOr } from './normalizeHelpers'

// The fleet part of the saved state: which machine holds which role, how many machines are still to
// join, and whether the Demo's flow volume is raised. The rules every normalizer follows are in
// normalize.ts.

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

// The three fields are repaired on their own, so a field that is damaged does not cost the good
// ones beside it, and what comes back is valid and loads again as it is. `joining` is a whole
// number from 0 up, and -0 comes back as 0 (tickCountOr). A field that is not part of the state is
// not kept.
export function normalizeFleet(saved: unknown, initial: FleetState): FleetState {
  if (!isRecord(saved)) return initial
  return {
    roles: normalizeRoles(saved.roles, initial.roles),
    joining: tickCountOr(saved.joining, initial.joining),
    flowRaised: booleanOr(saved.flowRaised, initial.flowRaised),
  }
}
