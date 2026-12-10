import type { MonitorState, NetworkAgentAccount } from '../types'
import { possessive } from './clusters'
import { savedMonitor } from './discovery'
import { parseTargets, type TargetEntry } from './targets'

// Which ranges two setups both cover. A customer can have several setups, and nothing stops two
// of them from monitoring the same device, so step 2 points out a range that overlaps another
// setup's. No setup knows what the others hold, so this is worked out from the account as a
// whole. The devices more than one setup monitors are in sharedDevices.ts. Every function here is
// pure.

// A range as the check reads it: the words that begin its line when it is this setup's, and the
// addresses it covers.
type ScannedRange = Pick<TargetEntry, 'text' | 'start' | 'end'>

// The ranges of a setup's monitor, its main box's and then each cluster's, read from the lines that
// can be read. A cluster's are written with its name ("West stores' 10.110.0.0/16"), as the cluster
// owns them; the others' are only compared, so their words are never shown.
const rangesOf = (m: MonitorState): ScannedRange[] => [
  ...parseTargets(m.targetsText).entries,
  ...m.clusters.flatMap((c) => parseTargets(c.targetsText).entries
    .map((entry) => ({ ...entry, text: `${possessive(c.name)} ${entry.text}` }))),
]

// This setup's ranges that share an address with another setup's, a line for each range of this
// setup and each other setup it overlaps: "10.10.0.0/16 overlaps Acme Retail – Lab". Step 2 shows
// them under the ranges box, in the spec's words, so a line names the setup and not which of its
// ranges: it is the setup the customer has to reckon with, and when two of its ranges lie inside
// one of mine they are still one line. Clusters' ranges count on both sides: a cluster's range is
// as much a part of what a setup scans as its main box's, and a line for one begins with the cluster
// that owns it ("West stores' 10.110.0.0/16 overlaps Acme Retail – Lab"). This setup's ranges are the
// lines in its boxes that can be read (parseTargets), main box first and then each cluster's in step
// 2's order, because the flag is about what is typed there, clusters included. The other setups' are
// the ranges in force (savedMonitor), their main ranges and their clusters' (clustersInForce): an
// edit of theirs that is pending until they apply it does not count yet, a cluster's no more than
// the main box's. This setup's range is written as it was typed. Next to each other is not
// overlapping. The never-scan lists and the exclusion rules are not taken off, since the ranges are
// what the customer asked to scan. The lines follow this setup's ranges in the order above and, for
// each, the other setups in the order they were added, and a line that comes up twice (a range typed
// twice) is given once. A new list comes back each time. It is empty for an id that no setup has,
// and for an account of one setup.
export function rangeOverlaps(a: NetworkAgentAccount, setupId: string): string[] {
  const setup = a.setups.find(({ id }) => id === setupId)
  if (setup === undefined) return []
  const others = a.setups
    .filter(({ id }) => id !== setupId)
    .map((other) => ({ name: other.name, ranges: rangesOf(savedMonitor(other) ?? other.monitor) }))
  const lines = new Set<string>()
  for (const mine of rangesOf(setup.monitor)) {
    for (const { name, ranges } of others) {
      if (ranges.some((theirs) => mine.start <= theirs.end && theirs.start <= mine.end)) {
        lines.add(`${mine.text} overlaps ${name}`)
      }
    }
  }
  return [...lines]
}
