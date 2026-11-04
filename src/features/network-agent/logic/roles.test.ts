import { expect, test } from 'vitest'
import { MACHINE_ROLES, isMachineRole } from './roles'

// A machine does one kind of work, its role, and the roles are given in a fixed order: SNMP polling
// until it has enough machines, then flow, then syslog, then failover. The list is built from a
// record keyed by the type, so a role added to the type and left out of the record fails to
// compile. This pins what it holds and the order.
test('MACHINE_ROLES lists the roles in the order they are given', () => {
  expect(MACHINE_ROLES).toEqual(['snmp', 'flow', 'syslog', 'failover'])
})

test.each(MACHINE_ROLES)('isMachineRole is true for %s', (role) => {
  expect(isMachineRole(role)).toBe(true)
})

// A saved value can be anything, so it takes `unknown`. The names that objects inherit are here
// because a check made with `in`, or by indexing a record, would let them through.
test.each<[what: string, v: unknown]>([
  ['another case', 'SNMP'],
  ['a space before', ' snmp'],
  ['a space after', 'flow '],
  ['no text', ''],
  ['another role', 'poller'],
  ['a name an object inherits', 'constructor'],
  ['__proto__', '__proto__'],
  ['a number', 1],
  ['null', null],
  ['nothing', undefined],
  ['a list', ['snmp']],
  ['an object', { role: 'snmp' }],
])('isMachineRole is false for %s', (_what, v) => {
  expect(isMachineRole(v)).toBe(false)
})
