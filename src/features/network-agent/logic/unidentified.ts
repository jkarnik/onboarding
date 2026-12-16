import type { Device, UnidentifiedAnswer } from './inventory'

// The devices discovery finds that answer SNMP but that it cannot identify: their sysObjectID and their
// sysDescr match no profile, so there is no model to draft a profile for. They are two kinds, three
// devices each: Linux appliances at the HQ that answer with the generic Net-SNMP agent, and devices at
// data center 2 that answer with the sysObjectID 0.0 and an empty sysDescr. They are not in the
// inventory of the 10,214 devices (logic/inventory.ts) but are found like its devices (the scope in
// logic/discovery.ts adds them after it), they are numbered after the devices that answer only ping
// (dev-10771 on), and none is monitored: step 4 lists each as Excluded, for the reason below. The data is
// fixed: no randomness and no dates. This file imports only types, so that the logic that reads it can
// import it without an import loop.

// What step 3 calls a device of this kind in place of a vendor and a model, and what its profile cell
// says.
export const IDENTITY_NOT_RESOLVED = 'Identity not resolved'
export const NO_PROFILE_CAN_BE_BUILT = 'No profile can be built'

// The error, word for word. Step 3 says it under the devices of a kind, and step 4 gives it as the reason
// in the Status tooltip of each of them.
export const CANT_IDENTIFY =
  "We couldn't identify these devices, so we can't build a profile for them. Send the snmpwalk output " +
  'to your Account Executive along with the device Vendor, Model, and MIBs for help creating a profile.'

// The same words in the snmpwalk panel of one device, which is about "this device" and not "these devices".
export const CANT_IDENTIFY_ONE = CANT_IDENTIFY.replace('these devices', 'this device')

// The two answers the devices give: the generic Net-SNMP agent of a Linux appliance, and nothing at all.
const NET_SNMP: UnidentifiedAnswer = {
  sysObjectId: '1.3.6.1.4.1.8072.3.2.10', sysDescr: 'Linux 4.19.0', interfaces: ['lo', 'eth0', 'eth1'],
}
const ZERO_OID: UnidentifiedAnswer = { sysObjectId: '0.0', sysDescr: '', interfaces: ['eth0', 'eth1'] }

// One device as it is written down: its hostname (what its sysName says), its address, the site it sits
// in and what it answers.
type Seed = readonly [hostname: string, ip: string, siteId: string, answer: UnidentifiedAnswer]

// Three appliances in the HQ's extra network (10.10.27.0/24, past its printers and cameras), and three
// devices in data center 2 past its last device (NJ-SEC-DC02-PDU370 at 10.10.19.92) and the scheduled
// discovery's switches. Every address is one that no inventory device, scheduled device or ping
// responder has; a test checks it, as the stores have no free address left (see `quotas` in
// logic/pingResponders.ts).
const SEEDS: readonly Seed[] = [
  ['NY-NYC-HQ01-APPL1', '10.10.27.200', 'site-hq01', NET_SNMP],
  ['NY-NYC-HQ01-APPL2', '10.10.27.201', 'site-hq01', NET_SNMP],
  ['NY-NYC-HQ01-APPL3', '10.10.27.202', 'site-hq01', NET_SNMP],
  ['NJ-SEC-DC02-ENV1', '10.10.19.200', 'site-dc02', ZERO_OID],
  ['NJ-SEC-DC02-ENV2', '10.10.19.201', 'site-dc02', ZERO_OID],
  ['NJ-SEC-DC02-ENV3', '10.10.19.202', 'site-dc02', ZERO_OID],
]

// The number of the first one: the ping responders are dev-10229 to dev-10770.
const FIRST_NUMBER = 10771

// The six devices, in the order discovery finds them. They have no vendor, model, profile or draft model,
// and the category `unknown`. Shared by every consumer, so typed read-only.
export const UNIDENTIFIED_DEVICES: ReadonlyArray<Readonly<Device>> = SEEDS.map(
  ([hostname, ip, siteId, unidentified], i) => ({
    id: `dev-${FIRST_NUMBER + i}`,
    hostname,
    ip,
    siteId,
    category: 'unknown',
    vendor: '',
    model: '',
    profileId: null,
    draftModelId: null,
    unidentified,
  }),
)

const IDS: ReadonlySet<string> = new Set(UNIDENTIFIED_DEVICES.map(({ id }) => id))

// Whether the device is one discovery cannot identify, which no rule, choice or exception makes
// monitored: it has no profile to be monitored with.
export function isUnidentified(device: Readonly<Pick<Device, 'id'>>): boolean {
  return IDS.has(device.id)
}

// What step 3 calls a kind of these devices, in place of a model: "Identity not resolved · sysObjectID
// 1.3.6.1.4.1.8072.3.2.10". The devices of one kind are one row of the list by model.
export function unidentifiedKindName(device: Readonly<Pick<Device, 'unidentified'>>): string {
  return `${IDENTITY_NOT_RESOLVED} · sysObjectID ${device.unidentified?.sysObjectId ?? ''}`
}

// The sample snmpwalk output of a device, as the lines the panel shows: its sysDescr, sysObjectID and
// sysName, and the ifDescr of its first interfaces. The sysObjectID is written as snmpwalk writes an OID
// it has no MIB for ("iso.3.6.1.4.1.8072.3.2.10"), and 0.0 as it is.
export function snmpwalkOf(device: Readonly<Pick<Device, 'hostname' | 'unidentified'>>): string[] {
  const { sysObjectId = '', sysDescr = '', interfaces = [] } = device.unidentified ?? {}
  const oid = sysObjectId.startsWith('1.') ? `iso.${sysObjectId.slice(2)}` : sysObjectId
  return [
    `SNMPv2-MIB::sysDescr.0 = STRING: ${sysDescr}`,
    `SNMPv2-MIB::sysObjectID.0 = OID: ${oid}`,
    `SNMPv2-MIB::sysName.0 = STRING: ${device.hostname}`,
    ...interfaces.map((name, i) => `IF-MIB::ifDescr.${i + 1} = STRING: ${name}`),
  ]
}
