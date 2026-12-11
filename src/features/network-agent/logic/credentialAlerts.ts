import type { NetworkAgentState } from '../types'
import { possessive } from './clusters'
import type { SnmpCredential } from './credentials'
import { answeredTo, answeredToLabel, listFor } from './deviceCredentials'
import type { AnsweredTo } from './deviceCredentials'
import type { Device } from './inventory'
import { snmpLoads } from './load'
import { oncePerState } from './memo'

// Step 7, "Fleet view": the alerts for a device whose credential has stopped working (spec §5), and the
// Demo's button that makes it happen. A device is polled with the one credential it answered to when
// it was found (answeredTo). When a team changes it, polling carries on with another of the credentials
// the device is allowed, if one works, and the Overview says so; when none works, SNMP polling of the
// device stops, ping still says whether it is online, and the Overview says that, with a link to the
// credentials, and lists the device among its problems too (fleetAlerts.ts). Nothing here is saved but
// the Demo's change, which is `devices.credentialChanged`. Every function is pure.

// One device's alert. `switched` is true when polling carries on with another credential, which is an
// alert to read, and false when none of the device's credentials works, which the customer has to put
// right.
export interface CredentialAlert {
  deviceId: string
  text: string
  switched: boolean
}

// The credential `a` names, in the list the device is tried with (listFor), so a cluster's own list is
// read as its own.
function credentialOf(device: Device, s: NetworkAgentState, a: AnsweredTo): SnmpCredential | undefined {
  return listFor(device, s).all.find((c) => c.id === a.credentialId)
}

// What the credential the device switched to is called after the one it left: both are in the same list,
// so the cluster that names the first is not said again, and a credential of the same kind as the first
// leaves its version out too. "SNMPv3 user nr-poller" is followed by "SNMPv2c community 1", but "SNMPv2c
// community 1" by "community 2". The label's first word is the version.
function switchedLabel(left: SnmpCredential, a: AnsweredTo, c: SnmpCredential): string {
  const label = answeredToLabel({ ...a, cluster: null }, c)
  return c.version === left.version ? label.slice(label.indexOf(' ') + 1) : label
}

// The alert of a device whose credential changed, or none when it answered to no credential before, so
// there is nothing it stopped answering to. `before` is the state with no change made: the credential
// the device answered to until it changed. A device told to switch that has no other credential to
// switch to is one that answers none.
function alertOf(
  device: Device, change: 'switched' | 'none', s: NetworkAgentState, before: NetworkAgentState,
): CredentialAlert[] {
  const left = answeredTo(device, before)
  const was = left === null ? undefined : credentialOf(device, s, left)
  if (left === null || was === undefined) return []
  const now = change === 'switched' ? answeredTo(device, s) : null
  const switchedTo = now === null ? undefined : credentialOf(device, s, now)
  if (now !== null && switchedTo !== undefined) {
    const text = `${device.hostname} stopped answering to ${answeredToLabel(left, was)}. ` +
      `It answers to ${switchedLabel(was, now, switchedTo)}, which polling now uses.`
    return [{ deviceId: device.id, text, switched: true }]
  }
  const owner = left.cluster === null ? "the setup's" : possessive(left.cluster.name)
  const text = `${device.hostname} no longer answers to any of ${owner} credentials.`
  return [{ deviceId: device.id, text, switched: false }]
}

// The alerts of the devices the setup polls with SNMP whose credential changed, in the order the setup
// lists its devices. Nothing is wrong before monitoring has started.
function buildAlerts(s: NetworkAgentState): ReadonlyArray<Readonly<CredentialAlert>> {
  const changed = s.devices.credentialChanged
  if (!s.golive.started || Object.keys(changed).length === 0) return []
  const before = { ...s, devices: { ...s.devices, credentialChanged: {} } }
  return snmpLoads(s).flatMap(({ device }) => {
    const change = changed[device.id]
    return change === undefined ? [] : alertOf(device, change, s, before)
  })
}

// The alerts of a state, worked out once and kept for as long as the state lives, and shared by whoever
// asks, so read-only.
export const credentialAlerts = oncePerState(buildAlerts)

// The two devices of the head office the Demo changes the credential of, by hostname.
const DEMO_CHANGES: ReadonlyArray<readonly [hostname: string, change: 'switched' | 'none']> = [
  ['NY-NYC-HQ01-SW1', 'switched'],
  ['NY-NYC-HQ01-UPS1', 'none'],
]

// The Demo's "Change a credential on the devices" (step 7): the credential those two devices answer to
// is changed on the device. One has another of its credentials that works, and the other has none that
// does. A press that changes nothing, before monitoring has started or once both have been changed,
// hands back the state it was given, which is what turns the button off.
export function changeDeviceCredentials(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started) return s
  const loads = snmpLoads(s)
  const changes = DEMO_CHANGES.flatMap(([hostname, change]) => {
    const found = loads.find(({ device }) => device.hostname === hostname)
    return found === undefined || s.devices.credentialChanged[found.device.id] === change
      ? [] : [[found.device.id, change] as const]
  })
  if (changes.length === 0) return s
  const credentialChanged = { ...s.devices.credentialChanged, ...Object.fromEntries(changes) }
  return { ...s, devices: { ...s.devices, credentialChanged } }
}
