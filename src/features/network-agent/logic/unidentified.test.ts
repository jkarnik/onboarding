import { expect, test } from 'vitest'
import { DRAFT_MODELS } from '../data/profiles'
import { SCHEDULED_DEVICES } from '../data/scheduled'
import { buildInventory } from './inventory'
import { PING_RESPONDERS } from './pingResponders'
import {
  CANT_IDENTIFY, IDENTITY_NOT_RESOLVED, UNIDENTIFIED_DEVICES, isUnidentified, snmpwalkOf,
  unidentifiedKindName,
} from './unidentified'

// The devices discovery finds that answer SNMP but whose sysObjectID and sysDescr match no profile, so no
// profile can be drafted for them: two kinds, three devices each, at the HQ and at data center 2.

test('there are two kinds of three devices each, numbered after the ping responders', () => {
  expect(UNIDENTIFIED_DEVICES.map(({ id }) => id)).toEqual(
    ['dev-10771', 'dev-10772', 'dev-10773', 'dev-10774', 'dev-10775', 'dev-10776'],
  )
  expect(PING_RESPONDERS[PING_RESPONDERS.length - 1].id).toBe('dev-10770')
  const [linux, zero] = [UNIDENTIFIED_DEVICES.slice(0, 3), UNIDENTIFIED_DEVICES.slice(3)]
  expect(linux.map(({ hostname, ip }) => [hostname, ip])).toEqual([
    ['NY-NYC-HQ01-APPL1', '10.10.27.200'], ['NY-NYC-HQ01-APPL2', '10.10.27.201'],
    ['NY-NYC-HQ01-APPL3', '10.10.27.202'],
  ])
  expect(zero.map(({ hostname, ip }) => [hostname, ip])).toEqual([
    ['NJ-SEC-DC02-ENV1', '10.10.19.200'], ['NJ-SEC-DC02-ENV2', '10.10.19.201'],
    ['NJ-SEC-DC02-ENV3', '10.10.19.202'],
  ])
  expect(linux.map(({ siteId }) => siteId)).toEqual(Array(3).fill('site-hq01'))
  expect(zero.map(({ siteId }) => siteId)).toEqual(Array(3).fill('site-dc02'))
})

test('the Linux appliances answer with the generic Net-SNMP agent, the others with sysObjectID 0.0', () => {
  const [linux, zero] = [UNIDENTIFIED_DEVICES[0], UNIDENTIFIED_DEVICES[3]]
  expect(linux.unidentified).toMatchObject({ sysObjectId: '1.3.6.1.4.1.8072.3.2.10', sysDescr: 'Linux 4.19.0' })
  expect(zero.unidentified).toMatchObject({ sysObjectId: '0.0', sysDescr: '' })
  expect(UNIDENTIFIED_DEVICES.slice(0, 3).every(({ unidentified }) => unidentified?.sysDescr === 'Linux 4.19.0')).toBe(true)
  expect(UNIDENTIFIED_DEVICES.slice(3).every(({ unidentified }) => unidentified?.sysObjectId === '0.0')).toBe(true)
})

test('none of them matches a profile or a draft model, and none is a device of the inventory', () => {
  for (const device of UNIDENTIFIED_DEVICES) {
    expect([device.profileId, device.draftModelId, device.vendor, device.model]).toEqual([null, null, '', ''])
    expect(DRAFT_MODELS.some(({ sysObjectId }) => sysObjectId === device.unidentified?.sysObjectId)).toBe(false)
    expect(isUnidentified(device)).toBe(true)
  }
  const inventory = buildInventory()
  expect(inventory.some(({ id }) => isUnidentified({ id }))).toBe(false)
  expect(isUnidentified({ id: 'dev-1' })).toBe(false)
})

test('their addresses, names and ids are their own: no inventory device, scheduled device or ping responder has one', () => {
  const others = [...buildInventory(), ...SCHEDULED_DEVICES, ...PING_RESPONDERS]
  const taken = {
    ids: new Set(others.map(({ id }) => id)),
    ips: new Set(others.map(({ ip }) => ip)),
    names: new Set([...buildInventory(), ...SCHEDULED_DEVICES].map(({ hostname }) => hostname)),
  }
  for (const { id, ip, hostname } of UNIDENTIFIED_DEVICES) {
    expect([taken.ids.has(id), taken.ips.has(ip), taken.names.has(hostname)]).toEqual([false, false, false])
  }
  expect(new Set(UNIDENTIFIED_DEVICES.map(({ ip }) => ip)).size).toBe(6)
})

test('the error says what to do, word for word', () => {
  expect(CANT_IDENTIFY).toBe(
    "We couldn't identify these devices, so we can't build a profile for them. Send the snmpwalk output " +
      'to your Account Executive along with the device Vendor, Model, and MIBs for help creating a profile.',
  )
  expect(IDENTITY_NOT_RESOLVED).toBe('Identity not resolved')
})

test('each kind has a name for step 3, from its sysObjectID', () => {
  expect(unidentifiedKindName(UNIDENTIFIED_DEVICES[0])).toBe(
    'Identity not resolved · sysObjectID 1.3.6.1.4.1.8072.3.2.10',
  )
  expect(unidentifiedKindName(UNIDENTIFIED_DEVICES[4])).toBe('Identity not resolved · sysObjectID 0.0')
})

test("a device's snmpwalk output is the system group and a few interfaces, in the agent's own words", () => {
  expect(snmpwalkOf(UNIDENTIFIED_DEVICES[0])).toEqual([
    'SNMPv2-MIB::sysDescr.0 = STRING: Linux 4.19.0',
    'SNMPv2-MIB::sysObjectID.0 = OID: iso.3.6.1.4.1.8072.3.2.10',
    'SNMPv2-MIB::sysName.0 = STRING: NY-NYC-HQ01-APPL1',
    'IF-MIB::ifDescr.1 = STRING: lo',
    'IF-MIB::ifDescr.2 = STRING: eth0',
    'IF-MIB::ifDescr.3 = STRING: eth1',
  ])
  expect(snmpwalkOf(UNIDENTIFIED_DEVICES[3])).toEqual([
    'SNMPv2-MIB::sysDescr.0 = STRING: ',
    'SNMPv2-MIB::sysObjectID.0 = OID: 0.0',
    'SNMPv2-MIB::sysName.0 = STRING: NJ-SEC-DC02-ENV1',
    'IF-MIB::ifDescr.1 = STRING: eth0',
    'IF-MIB::ifDescr.2 = STRING: eth1',
  ])
})
