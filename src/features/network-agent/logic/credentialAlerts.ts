import type { NetworkAgentState } from '../types'
import { possessive } from './clusters'
import { answerAtBaseline, answerNow, listFor } from './deviceCredentials'
import type { Answer } from './deviceCredentials'
import { foundAtBaseline } from './discovery'
import type { Device } from './inventory'
import { snmpLoads } from './load'
import { oncePerState } from './memo'
import { countOf, formatCount } from './targets'

// Step 7, "Fleet view": the alerts for a device whose credential has stopped working (spec §5), and the
// Demo's button that makes it happen. A device is polled with the one credential it answers to
// (answeredTo): the first of the credentials it is allowed that it accepts. Its credential has stopped
// working when that is not the one it answered to when monitoring started (`golive.baseline`), because
// the list changed, a credential was removed or edited in place and saved, a cluster took the device
// into another list, or the Demo changed it on the device. When another of the credentials works,
// polling carries on with it and the Overview says so; when none works, SNMP polling of the device
// stops, ping still says whether it is online, and the Overview says that, with a link to the
// credentials, and lists the device among its problems too (fleetAlerts.ts). A device found stays
// found whatever its credentials answer. Nothing here is saved but the Demo's change, which is
// `devices.credentialChanged`. Every function is pure.

// One alert. `switched` is true when polling carries on with another credential, which is an alert to
// read, and false when none of the device's credentials works, which the customer has to put right.
// Devices that changed the same way share one alert with their count: `deviceId` is the first of them,
// and `devices` lists them all by hostname, in the order the setup lists its devices. An alert for one
// device names it and has no `devices`.
export interface CredentialAlert {
  deviceId: string
  text: string
  switched: boolean
  devices?: readonly string[]
}

// How a device's answer changed, as the words need it. `before` is what it answered to and `after` is
// what it answers to now. A device that answers none now has no `before`, whatever it answered to: the
// alert is the same for all of them, and `after` is the owner of the list it is tried with, "the setup's"
// or "West stores'".
interface Change {
  switched: boolean
  before: string
  after: string
}

// What the credential the device switched to is called after the one it left: when both are in the same
// list, the cluster that names the first is not said again, and a credential of the same version as the
// first leaves its version out too. "SNMPv3 user nr-poller" is followed by "SNMPv2c community 1", but
// "SNMPv2c community 1" by "community 2". The label's first word is the version.
function afterLabel(before: Answer, after: Answer): string {
  if (before.owner !== after.owner) return after.label
  return before.version === after.version ? after.kind.slice(after.kind.indexOf(' ') + 1) : after.kind
}

// The change of a device that answered to `before` and now answers to another credential `after`, or none
// when it is the same one: the same match in the same list (identity), so a credential moved in the list,
// or removed and added back, is the same.
function switchOf(before: Answer, after: Answer): Change | null {
  return after.identity === before.identity
    ? null : { switched: true, before: before.label, after: afterLabel(before, after) }
}

// The change of a device that answers none now, told with the owner of the list it is tried with, which
// is the one it no longer answers to any of.
function noneOf(device: Device, s: NetworkAgentState): Change {
  const { cluster } = listFor(device, s)
  return { switched: false, before: '', after: cluster === null ? "the setup's" : possessive(cluster.name) }
}

// The sentence of one device, and of several that changed the same way, which says how many.
function sentenceOf({ switched, before, after }: Change, devices: readonly Device[]): string {
  const [first] = devices, n = devices.length
  if (n === 1 && switched) {
    return `${first.hostname} stopped answering to ${before}. It answers to ${after}, which polling now uses.`
  }
  if (n === 1) return `${first.hostname} no longer answers to any of ${after} credentials.`
  if (switched) {
    return `${formatCount(n)} devices stopped answering to ${before}. They answer to ${after}, which polling now uses.`
  }
  return `${countOf(n, 'device')} no longer answer to any of ${after} credentials.`
}

// What the device answered to before: when monitoring started, for a device the baseline found, its own
// answer (answerAtBaseline), or null when it accepted none. Any other device, one found since by a scan of
// added ranges or a scheduled discovery, was tried with the lists of its own time, and a baseline that kept
// no matches (a save made before they were kept) has no answers: those answered what they answer with no
// change of the Demo's made, so the Demo's change alone is what changed them.
function answeredBefore(device: Device, s: NetworkAgentState, unchanged: NetworkAgentState): Answer | null {
  const { baseline } = s.golive
  return baseline?.credentialMatches !== undefined && foundAtBaseline(baseline).has(device.id)
    ? answerAtBaseline(device, s) : answerNow(device, unchanged)
}

// The alerts of the devices the setup polls with SNMP whose credential changed, in the order the setup
// lists its devices, with the devices that changed the same way (the same words) in the alert of the first
// of them. A device that answers none is in one, whenever it was found: one found since go live answered
// when it was found. A device that switched is told only when the baseline found it, or the Demo changed
// it. Nothing is wrong before monitoring has started.
function buildAlerts(s: NetworkAgentState): ReadonlyArray<Readonly<CredentialAlert>> {
  if (!s.golive.started) return []
  const unchanged = { ...s, devices: { ...s.devices, credentialChanged: {} } }
  const groups = new Map<string, { change: Change; devices: Device[] }>()
  for (const { device } of snmpLoads(s)) {
    const after = answerNow(device, s)
    const before = after === null ? null : answeredBefore(device, s, unchanged)
    const change = after === null ? noneOf(device, s) : before === null ? null : switchOf(before, after)
    if (change === null) continue
    const key = JSON.stringify(change)
    const group = groups.get(key)
    if (group === undefined) groups.set(key, { change, devices: [device] })
    else group.devices.push(device)
  }
  return [...groups.values()].map(({ change, devices }): CredentialAlert => ({
    deviceId: devices[0].id,
    text: sentenceOf(change, devices),
    switched: change.switched,
    ...(devices.length > 1 && { devices: devices.map(({ hostname }) => hostname) }),
  }))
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
