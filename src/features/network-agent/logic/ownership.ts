import type { NetworkAgentAccount } from '../types'
import { savedMonitor } from './discovery'
import { parseTargets } from './targets'

// Which ranges two setups both cover. A customer can have several setups, and nothing stops two
// of them from monitoring the same device, so step 2 points out a range that overlaps another
// setup's. No setup knows what the others hold, so this is worked out from the account as a
// whole. The devices more than one setup monitors are in sharedDevices.ts. Every function here is
// pure.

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
