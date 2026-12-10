import type { MachineRole, NetworkAgentState, RecoveryState } from '../types'
import { machineShare } from './containers'
import { setupHistory } from './history'
import { isMachineFailed } from './machines'
import { roleOf } from './roles'
import { addresses } from './routing'
import { standsInFor } from './upgrade'

// A machine that stops responding (step 8), on the roles. While a failover machine is free it takes
// over at once: in the roles it takes the failed machine's role and slot, and with the slot go the
// container, the share of the work and any address the slot holds, so no device is pointed anywhere
// new. The failed machine waits, offline, in the failover list. Without a free failover machine the
// failed machine keeps its slot and its work waits, for its replacement (recovery.ts), which takes the
// slot back when it joins, or for a free failover machine: one that comes back, joins, or is let go
// by the plan, or whose part in a rolling upgrade is over. A failover machine that stands in for a
// machine that is upgrading, or is upgrading itself (upgrade.ts), is busy, so it is not free. Settling
// the roles (settleRoles) never gives an offline machine a slot it did not hold, nor fills a gap with
// one, and takes one out of its slot only when the plan drops that slot, and then nothing of it waits.
// What is saved is the machine's status, the roles and the takeovers (RecoveryState in types.ts), and
// the banners are worked out from them. It must not import the store or the normalizers: recovery.ts
// imports it, and the normalizer of the recovery state imports recovery.ts. It reads who stands in
// from upgrade.ts, which must not import it back. Every function here is pure.

// The roles whose machines do work, which a failover machine can take over.
type WorkRole = Exclude<MachineRole, 'failover'>
const isWorkRole = (role: MachineRole): role is WorkRole => role !== 'failover'

// Whether a machine has joined and is connected, which is when it can do work.
function isConnected(s: NetworkAgentState, name: string): boolean {
  return s.machines.some((machine) => machine.name === name && machine.status === 'connected')
}

// Whether the Demo's "Fail a machine" can fail a machine now: monitoring has started, and the
// machine has joined, is connected and has not failed already.
export function canFailMachine(s: NetworkAgentState, name: string): boolean {
  return s.golive.started && isConnected(s, name) && !isMachineFailed(s, name)
}

// The failover machine that takes over next: the first in the failover list that is connected, has
// not failed and is not busy with a rolling upgrade, or null when none is free. A failed machine
// waits in the list offline, so it is passed over. One that stands in for the machine now upgrading
// (standsInFor, upgrade.ts), or is the machine upgrading, can't take on more work until its part is
// over, so the work waits, and the tick hands it over once the machine is free.
function freeFailover(s: NetworkAgentState): string | null {
  const busy = [standsInFor(s)?.by, s.upgrade.current]
  const free = s.fleet.roles.failover.find(
    (name) => isConnected(s, name) && !isMachineFailed(s, name) && !busy.includes(name),
  )
  return free ?? null
}

// The failed machines whose work waits, oldest first: the ones that still hold a slot of SNMP
// polling, flow or syslog. One that holds no slot, the failover machine itself or one whose slot the
// plan dropped, has no work waiting.
function waitingWork(s: NetworkAgentState): string[] {
  return s.recovery.failed.filter((name) => {
    const held = roleOf(s, name)
    return held !== null && isWorkRole(held.role)
  })
}

// Whether a failed machine's work waits, with no failover machine free to take it: what the row of
// the Integrations page calls needing attention (needsAttention, summary.ts).
export const workWaits = (s: NetworkAgentState): boolean => waitingWork(s).length > 0

// A saved version of the setup as a banner cites it: its number and when it was saved.
interface CitedVersion {
  version: number
  when: string
}

// The newest saved version of the setup and when it was saved, as the history gives them, which are
// the figures of the line a replacement shows (restoredText, recovery.ts), or null for a history
// with no version.
function latestSaved(s: NetworkAgentState): CitedVersion | null {
  const versions = setupHistory(s)
  if (versions.length === 0) return null
  const { version, when } = versions[versions.length - 1]
  return { version, when }
}

// A failover machine takes over the work of a failed machine: it takes the failed machine's role and
// slot, and the failed machine goes to the end of the failover list, after the failover machines that
// are connected, to wait offline for its replacement. The takeover is recorded, in place of any the
// failed machine had, with the saved version the work is restored from (`saved`), which it keeps. The
// container is keyed by the slot, so the failover machine's starts as the slot's (containers.ts), and
// a slot of flow or syslog has an address of its own (addresses, routing.ts), which goes with it
// while every other slot keeps its own.
function takeOver(
  s: NetworkAgentState, failed: string, by: string, saved: CitedVersion | null,
): NetworkAgentState {
  const held = roleOf(s, failed)
  if (held === null || !isWorkRole(held.role)) return s
  const { role, slot } = held
  const roles = { ...s.fleet.roles }
  roles[role] = roles[role].map((name, i) => (i === slot ? by : name))
  roles.failover = [...roles.failover.filter((name) => name !== by), failed]
  const takeovers = [
    ...s.recovery.takeovers.filter((takeover) => takeover.failed !== failed),
    { failed, by, role, slot, version: saved?.version ?? null, when: saved?.when ?? null },
  ]
  return { ...s, fleet: { ...s.fleet, roles }, recovery: { ...s.recovery, takeovers } }
}

// Whenever a failover machine is free while a failed machine's work waits, it takes the oldest waiting
// work at once, and the next free one the next oldest, until one or the other runs out: after a
// failure, after a replacement or a machine joins, and on every tick once the roles are settled, so a
// failover machine the plan lets go takes it too. The work is restored from the newest version saved
// before the change, which is the state `before` it: a join's own version is saved after it. With
// nothing to take over the same state comes back.
export function takeWaitingWork(
  s: NetworkAgentState, before: NetworkAgentState = s,
): NetworkAgentState {
  const waiting = waitingWork(s)
  if (waiting.length === 0) return s
  const saved = latestSaved(before)
  let now = s
  for (const failed of waiting) {
    const by = freeFailover(now)
    if (by === null) break
    now = takeOver(now, failed, by, saved)
  }
  return now
}

// The Demo's "Fail a machine": a machine stops responding. It works once monitoring has started, on a
// machine that is connected and has not failed already (canFailMachine). The machine goes offline,
// its name goes to the end of `failed`, which is the order the machines failed in, and a free
// failover machine takes over the oldest work that waits (takeWaitingWork): the machine's own, unless
// older work was waiting. Without one the machine keeps its slot and its work waits. The last
// replacement that joined is forgotten (`restored`), because the line about it lasts until the next
// failure. Credentials, the saved setup and its history, the Support switch and a replacement on its
// way are not touched. For any other name, or before the start, the same state comes back, so the
// store skips the save.
export function failMachine(s: NetworkAgentState, name: string): NetworkAgentState {
  if (!canFailMachine(s, name)) return s
  const machines = s.machines.map((machine) =>
    machine.name === name ? { ...machine, status: 'offline' as const } : machine,
  )
  const recovery = { ...s.recovery, failed: [...s.recovery.failed, name], restored: null }
  return takeWaitingWork({ ...s, machines, recovery })
}

// What the work of each role is called in a banner.
const WORK_WORDS: Record<WorkRole, string> = {
  snmp: 'SNMP polling', flow: 'flow processing', syslog: 'syslog processing',
}

// The work of a slot, with its share in the words of the machine cards: "SNMP polling (710
// devices)". The share is the slot's, so it is read from the machine that holds the slot now
// (machineShare), and a slot that no machine holds is named without one.
function workText(s: NetworkAgentState, role: WorkRole, slot: number): string {
  const holder = s.fleet.roles[role][slot]
  const share = holder === undefined ? null : machineShare(s, holder)
  return share === null ? WORK_WORDS[role] : `${WORK_WORDS[role]} (${share.text})`
}

// The IP of a slot's address, for a slot of flow or syslog, each of which has an address of its own
// while the kind is on (addresses, routing.ts), and null for SNMP polling or a slot with no address.
// It looks the IP up in those addresses; the rule that makes it is routing.ts's addressIp. The
// banners give the address without its port.
function slotAddressIp(s: NetworkAgentState, role: WorkRole, slot: number): string | null {
  if (role === 'snmp') return null
  return addresses(s)[role].find((info) => info.slot === slot)?.ip ?? null
}

// " and its flow address 10.20.0.31" for a slot that has an address, and nothing for one that has none.
function addressText(s: NetworkAgentState, role: WorkRole, slot: number): string {
  const ip = slotAddressIp(s, role, slot)
  return ip === null ? '' : ` and its ${role} address ${ip}`
}

// ", restored from your saved setup (version 26, saved 2 days ago)": the version the takeover kept,
// so a version saved later changes nothing here. A takeover without one, as a damaged save loads,
// cites the latest saved version, and with no version at all there is none to cite.
function restoredFrom(s: NetworkAgentState, takeover: RecoveryState['takeovers'][number]): string {
  const { version, when } = takeover
  const saved = version !== null && when !== null ? { version, when } : latestSaved(s)
  if (saved === null) return ''
  return `, restored from your saved setup (version ${saved.version}, saved ${saved.when})`
}

// The banner about a machine that has stopped responding. Taken over: "nyc-netagent-02 stopped
// responding. nyc-netagent-23 took over its SNMP polling (710 devices), restored from your saved
// setup (version 26, saved 2 days ago). No re-discovery needed.", with " and its flow address
// 10.20.0.31" after the share for a slot that has an address. Waiting in its slot: "nyc-netagent-01
// stopped responding. Its SNMP polling (710 devices) waits for a replacement." A flow or syslog
// machine with no failover machine free has an address that waits too, and the banner names it with
// "wait": "nyc-netagent-21 stopped responding. Its syslog processing (1,500 messages a second) and
// its syslog address 10.20.0.41 wait for a replacement." A failed machine that holds no slot, which
// is the failover machine itself or one whose slot the plan dropped, has nothing waiting:
// "nyc-netagent-23 stopped responding. It had no work to move."
function failureBanner(s: NetworkAgentState, name: string): string {
  const takeover = s.recovery.takeovers.find(({ failed }) => failed === name)
  if (takeover !== undefined && isWorkRole(takeover.role)) {
    const { by, role, slot } = takeover
    const work = `${workText(s, role, slot)}${addressText(s, role, slot)}${restoredFrom(s, takeover)}`
    return `${name} stopped responding. ${by} took over its ${work}. No re-discovery needed.`
  }
  const held = roleOf(s, name)
  if (held === null || !isWorkRole(held.role)) {
    return `${name} stopped responding. It had no work to move.`
  }
  const work = workText(s, held.role, held.slot)
  const address = addressText(s, held.role, held.slot)
  // The work and its address are two things that wait: "wait" with an address, "waits" without.
  const verb = address === '' ? 'waits' : 'wait'
  return `${name} stopped responding. Its ${work}${address} ${verb} for a replacement.`
}

// What the replacement for a failed machine takes, as the lead-in of the command it runs (step 8):
// "it takes over the flow processing (1,500 records a second) waiting for it, with the flow address
// 10.20.0.31." for a machine whose work waits, which is a slot it still holds, and "it joins as the
// new failover machine." for any other, one whose work a failover machine took over or that held none.
export function replacementTakes(s: NetworkAgentState, name: string): string {
  const held = roleOf(s, name)
  if (held === null || !isWorkRole(held.role)) return 'it joins as the new failover machine.'
  const ip = slotAddressIp(s, held.role, held.slot)
  const withAddress = ip === null ? '' : `, with the ${held.role} address ${ip}`
  return `it takes over the ${workText(s, held.role, held.slot)} waiting for it${withAddress}.`
}

// The banners about the machines that have stopped responding, one for each failed machine, oldest
// first. Each is for a machine that Replace machine can replace (startReplacement, recovery.ts).
// Before monitoring has started there is none.
export function failureBanners(s: NetworkAgentState): string[] {
  return s.golive.started ? s.recovery.failed.map((name) => failureBanner(s, name)) : []
}
