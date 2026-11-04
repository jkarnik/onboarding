import type { MachineRole } from '../types'

// The roles a machine can hold: SNMP polling, flow, syslog and failover. They are given out in a
// fixed order, SNMP polling until it has enough machines, then flow, then syslog, then failover,
// and the order of the list is that order. Every function here is pure.

// The list is built from a record keyed by the type, so a role added to the type and left out of
// the record fails to compile. A list typed out by hand would still compile, and a fleet saved
// with the new role would load back without it. The list keeps the order of the record, so a role
// goes in the record where it is to be given out.
const MACHINE_ROLE_MEMBERS: Record<MachineRole, true> = {
  snmp: true, flow: true, syslog: true, failover: true,
}

export const MACHINE_ROLES: readonly MachineRole[] =
  Object.keys(MACHINE_ROLE_MEMBERS) as MachineRole[]

// Whether a value is one of the roles. It takes `unknown`, because a saved value can be anything.
export function isMachineRole(v: unknown): v is MachineRole {
  return MACHINE_ROLES.some((role) => role === v)
}
