import type { NetworkAgentAccount } from '../types'
import { effectiveMonitoring } from './deviceRows'
import { foundDevices, savedMonitor } from './discovery'
import { setupView } from './setups'
import { parseTargets } from './targets'

// Which setup monitors a device, and which ranges two setups both cover. A customer can have
// several setups, but a device is monitored by one of them at most: step 4 shows a device another
// setup monitors as that setup's and does not let it be included, and step 2 points out a range
// that overlaps another setup's. No setup knows what the others hold, so both are worked out from
// the account as a whole. Every function here is pure.

// The setup that monitors a device.
interface Owner {
  readonly id: string
  readonly name: string
}

// The setup that monitors each device found, by the device's id. A setup monitors a device when it
// has found it and none of its own rules or decisions takes it out (effectiveMonitoring), whatever
// another setup does about it. When more than one setup would monitor the same device, the one
// added first keeps it and the others see it as that setup's. Otherwise each would take the device
// for the other's, and none would monitor it. A setup's devices are those it has found so far, so
// one that has found none yet monitors none, however its ranges overlap. What it has found follows
// the answers of its step 2 in force (foundDevices reads the discovery's snapshot), so an edit that
// is pending until the customer applies it changes nothing here yet.
function computeOwners(a: NetworkAgentAccount): ReadonlyMap<string, Owner> {
  const owners = new Map<string, Owner>()
  for (const setup of a.setups) {
    const view = setupView(a, setup)
    const owner: Owner = { id: setup.id, name: setup.name }
    for (const device of foundDevices(view)) {
      if (!owners.has(device.id) && effectiveMonitoring(view, device).mode !== 'none') {
        owners.set(device.id, owner)
      }
    }
  }
  return owners
}

// What is kept for an account: who monitors each of its devices, and the answers given from that,
// each under the id of the setup that asked. An account is never changed once it is made, and the
// memory of it goes when the account does, so a screen that asks on every render costs a lookup
// and not another pass over the devices of every setup. Only `monitoredElsewhere` changes `asked`.
interface Kept {
  readonly owners: ReadonlyMap<string, Owner>
  readonly asked: Map<string, ReadonlyMap<string, string>>
}

const keptOf = new WeakMap<NetworkAgentAccount, Kept>()

// The answer for a setup that the account does not have, shared because nothing can change it.
const NOTHING: ReadonlyMap<string, string> = new Map()

// The devices that a setup other than this one monitors, by id, each with the name of the setup
// that does: step 4's "Monitored by Acme Retail – Production". Whatever another setup monitors is
// in it, whatever this setup's own rules say, so this setup cannot include it. A device the other
// setup excludes is not in it, and this setup is free to monitor that. A device that more than one
// setup would monitor stays with the one added first (see computeOwners): the others have it in
// their map, and that setup does not. It is the very map for the same account and setup while the
// account lasts, so it is read-only. An id that no setup has gets an empty one.
export function monitoredElsewhere(
  a: NetworkAgentAccount,
  setupId: string,
): ReadonlyMap<string, string> {
  if (!a.setups.some(({ id }) => id === setupId)) return NOTHING
  let kept = keptOf.get(a)
  if (kept === undefined) {
    kept = { owners: computeOwners(a), asked: new Map() }
    keptOf.set(a, kept)
  }
  const asked = kept.asked.get(setupId)
  if (asked !== undefined) return asked
  const elsewhere = new Map<string, string>()
  for (const [device, owner] of kept.owners) {
    if (owner.id !== setupId) elsewhere.set(device, owner.name)
  }
  kept.asked.set(setupId, elsewhere)
  return elsewhere
}

// This setup's ranges that share an address with another setup's, a line for each range of this
// setup and each other setup it overlaps: "10.10.0.0/16 overlaps Acme Retail – Lab". Step 2 shows
// them under the ranges box, in the spec's words, so a line names the setup and not which of its
// ranges: it is the setup the customer has to reckon with, and when two of its ranges lie inside
// one of mine they are still one line. This setup's ranges are the lines in its box that can be
// read (parseTargets), because the flag is about what is typed there. The other setups' are the
// ranges in force (savedMonitor): an edit of theirs that is pending until they apply it does not
// count yet. This setup's range is written as it was typed. Next to each other is not overlapping.
// The never-scan lists and the exclusion rules are not taken off, since the ranges are what the
// customer asked to scan. The lines follow this setup's ranges in the order typed and, for each,
// the other setups in the order they were added, and a line that comes up twice (a range typed
// twice) is given once. A new list comes back each time. It is empty for an id that no setup has,
// and for an account of one setup.
export function rangeOverlaps(a: NetworkAgentAccount, setupId: string): string[] {
  const setup = a.setups.find(({ id }) => id === setupId)
  if (setup === undefined) return []
  const others = a.setups
    .filter(({ id }) => id !== setupId)
    .map((other) => ({
      name: other.name,
      ranges: parseTargets((savedMonitor(other) ?? other.monitor).targetsText).entries,
    }))
  const lines = new Set<string>()
  for (const mine of parseTargets(setup.monitor.targetsText).entries) {
    for (const { name, ranges } of others) {
      if (ranges.some((theirs) => mine.start <= theirs.end && theirs.start <= mine.end)) {
        lines.add(`${mine.text} overlaps ${name}`)
      }
    }
  }
  return [...lines]
}
