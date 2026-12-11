import { LAB_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { effectiveMonitoring } from './deviceRows'
import { applyLiveMonitor, foundDevices, liveMonitorAction, trapsAnswerInForce } from './discovery'
import { exclusionOf } from './exclusions'
import { buildInventory } from './inventory'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { addTargetAddress, isOwnEntry, startDiscoveryProblem } from './monitor'
import { trapSendersToList } from './sharedDevices'
import { formatCount, inTargets, ipToNumber, parseTargets } from './targets'

// Whether step 2's traps answer is in force. It reads the profiles, which monitor.ts (step 2's
// reducers) must not import: profiles.ts reaches discovery.ts, which imports monitor.ts, and that
// would make an import cycle. The answer itself is set by setTraps in monitor.ts.

export const TRAPS_NEED_SNMP = 'Traps need at least one device polled with SNMP.'

// Whether a device found is polled over SNMP, as step 4 and the plan have it (effectiveMonitoring): one
// that nothing excludes, whose profile polls with SNMP on, and that the customer has not moved to ping
// only (`review.pingOnly`). It is worked out once for each state, as the screens ask on every render.
const somePolledOverSnmp = oncePerState((s): boolean =>
  foundDevices(s).some((device) => effectiveMonitoring(s, device).mode === 'snmp'))

// Whether some device is polled over SNMP, which is what a trap needs a machine for. Before the first
// discovery there are no devices to ask, so it is the SNMP default being on. After it, it is some
// device found polled over SNMP, by its profile's default or its own override, and not one moved to ping
// only, so with every device left on ping only there is nothing to send a trap.
export function trapsAvailable(s: NetworkAgentState): boolean {
  if (s.discovery.status !== 'done') return s.polling.defaults.snmp.on
  return somePolledOverSnmp(s)
}

// Whether traps are received: the answer in force is Yes and some device is polled over SNMP. The answer
// in force is step 2's own before the first discovery is done, and the saved one after it, so turning
// traps on or off waits for Save changes then, as flow and syslog do (trapsAnswerInForce). The answer is
// kept while SNMP is off everywhere, and comes back in force when SNMP does, so what step 6, the
// firewall rules and the Overview show about traps read this and not `monitor.traps`.
export function trapsInForce(s: NetworkAgentState): boolean {
  return trapsAnswerInForce(s) && trapsAvailable(s)
}

// Traps on the Overview: the Demo's Send traps, the line, and the senders New devices lists. A sender is
// an address that sent traps and is no device the setup monitors (`devices.traps.unknownSenders`).

// What one press of the Demo's Send traps makes the setup take, and the three senders it adds that no
// setup in the sample monitors: addresses outside every range of the sample.
export const TRAPS_PER_SEND = 1204
const OUTSIDE_SENDERS: readonly string[] = ['10.66.1.10', '10.66.1.11', '10.66.1.12']

// The fourth sender of Send traps: the first device of the Lab's own range (10.10.30.0/24, the first line
// of the Lab's ranges) in the sample's inventory. The Lab monitors it. Production does not, with that
// range among its IP exclusions, so the device is one of its unknown senders, and its New devices leaves
// it out because another setup monitors it (trapSendersToList).
let labDevice: Readonly<Device> | null = null
function labTrapDevice(): Readonly<Device> {
  if (labDevice === null) {
    const range = parseTargets(LAB_TARGETS_TEXT).entries.slice(0, 1)
    const found = buildInventory().find(({ ip }) => inTargets(range, ipToNumber(ip) ?? -1))
    if (found === undefined) throw new Error("the sample has no device in the Lab's own range")
    labDevice = found
  }
  return labDevice
}

export function labTrapSender(): string {
  return labTrapDevice().ip
}

// The Demo's Send traps: the setup takes 1,204 more traps today, and the three senders outside the sample
// and the Lab's device join the unknown senders, each address once however often it is pressed. A setup
// that monitors the Lab's device itself does not take it for unknown, as no device it monitors is.
export function sendTraps(s: NetworkAgentState): NetworkAgentState {
  const lab = labTrapDevice()
  const monitorsLab =
    foundDevices(s).some(({ id }) => id === lab.id) && exclusionOf(s, lab).kind === 'monitored'
  const { today, unknownSenders } = s.devices.traps
  const joining = [...OUTSIDE_SENDERS, ...(monitorsLab ? [] : [lab.ip])]
    .filter((address) => !unknownSenders.includes(address))
  const traps = { today: today + TRAPS_PER_SEND, unknownSenders: [...unknownSenders, ...joining] }
  return { ...s, devices: { ...s.devices, traps } }
}

// One sender New devices lists: its address, and whether it has been added, which is when the main list of
// step 2 as saved (the snapshot in force, or step 2's own answer before the first discovery is done) has a
// line of the address alone, as Add writes it. A range that covers the address does not count: it may be
// a range the setup scans and takes the device out of, and nobody has added it. A sender that has been
// added stays in the list, and the Overview no longer counts it.
export interface TrapSender {
  address: string
  added: boolean
}

// The senders New devices lists for a setup, in the order they sent: its unknown senders less any that
// another setup in the account monitors (trapSendersToList), each with whether it has been added.
export function trapSenders(a: NetworkAgentAccount, s: NetworkAgentState): TrapSender[] {
  const saved = parseTargets(s.discovery.snapshot?.targetsText ?? s.monitor.targetsText).entries
  return trapSendersToList(a, s).map((address) => {
    const number = ipToNumber(address)
    return { address, added: number !== null && isOwnEntry(saved, number) }
  })
}

// The words of the Overview's line for traps, as data: `traps` is the first part and `unmonitored` the
// second, which is there only while some listed sender has not been added. The screen joins them with
// " · " and follows them with its Review link, which is no part of the words.
export interface TrapsLine {
  traps: string
  unmonitored: string | null
}

// The line, or null while traps are not in force or before monitoring has started.
export function trapsLine(a: NetworkAgentAccount, s: NetworkAgentState): TrapsLine | null {
  if (!s.golive.started || !trapsInForce(s)) return null
  const waiting = trapSenders(a, s).filter(({ added }) => !added).length
  const unmonitored =
    waiting === 0 ? null
    : waiting === 1 ? "1 device sent traps but isn't monitored"
    : `${formatCount(waiting)} devices sent traps but aren't monitored`
  return {
    traps: `Traps · ${formatCount(s.devices.traps.today)} today, each tied to its device`,
    unmonitored,
  }
}

// Whether Add is off: step 2 has changes that are not saved, and saving them along with the address would
// save what the customer has not chosen to save. That is liveMonitorAction saying something would be
// saved, or, once the first discovery is done, a step 2 that can't start a discovery (a cleared box of
// ranges, no complete credential): liveMonitorAction says none for it, though the edit is there. The
// screens show SENDER_ADD_BLOCKED beside the button while it is.
export const SENDER_ADD_BLOCKED =
  "What to monitor has changes that aren't saved. Save or discard them to add this address."

export function senderAddBlocked(s: NetworkAgentState): boolean {
  if (liveMonitorAction(s) !== 'none') return true
  return s.discovery.status === 'done' && s.discovery.snapshot !== null && startDiscoveryProblem(s) !== null
}

// Add: the sender's address goes to the end of step 2's main list, and step 2 is saved as its button saves
// it (applyLiveMonitor), so the snapshot in force holds the address, and a scan of it is under way when no
// range of the list covered it before. The sender stays in the unknown senders, now marked added. The same
// state comes back while Add is off (senderAddBlocked), for an address that sent no traps, one that
// already has a line of its own, and before the first discovery is done, when there is nothing to save to,
// so a change that is not saved is never left behind.
export function addSender(s: NetworkAgentState, address: string): NetworkAgentState {
  if (!s.devices.traps.unknownSenders.includes(address) || senderAddBlocked(s)) return s
  const edited = addTargetAddress(s, address)
  const saved = applyLiveMonitor(edited)
  return saved === edited ? s : saved
}

// Ignore: the address leaves the unknown senders. The same state comes back for one that is not there.
export function ignoreSender(s: NetworkAgentState, address: string): NetworkAgentState {
  const { today, unknownSenders } = s.devices.traps
  if (!unknownSenders.includes(address)) return s
  const traps = { today, unknownSenders: unknownSenders.filter((sender) => sender !== address) }
  return { ...s, devices: { ...s.devices, traps } }
}
