import type { DiscoverySnapshot, SnapshotCluster } from '../types'
import { parseTargets } from './targets'
import type { TargetEntry } from './targets'

// The addresses a discovery scans, as runs of addresses in order: the main list's ranges and the
// clusters', less the never-scan lists, the setup's and each cluster's own. It lives apart from
// discovery.ts because data/scheduled.ts needs it too (the devices of a scheduled discovery are the ones
// the snapshot scans), and discovery.ts imports that file. It imports only types and the reading of
// target ranges, and every function here is pure.

// The first and last address of a stretch of addresses, both included.
export type Run = readonly [first: number, last: number]

// Runs of addresses in order, where runs that overlap or touch make one.
export function joinRuns(runs: readonly Run[]): Run[] {
  const sorted = runs.map(([first, last]): [number, number] => [first, last]).sort((a, b) => a[0] - b[0])
  const joined: Array<[number, number]> = []
  for (const [start, end] of sorted) {
    const last = joined[joined.length - 1]
    if (last !== undefined && start <= last[1] + 1) last[1] = Math.max(last[1], end)
    else joined.push([start, end])
  }
  return joined
}

// The lines as runs of addresses in order, where lines that overlap or touch make one run.
export function runsOf(entries: readonly TargetEntry[]): Run[] {
  return joinRuns(entries.map(({ start, end }): Run => [start, end]))
}

// The addresses of `from` that none of `taken` holds. Both are runs in order, none touching another,
// and so is what comes back.
export function minusRuns(from: readonly Run[], taken: readonly Run[]): Run[] {
  const left: Run[] = []
  for (const [first, last] of from) {
    let next = first
    for (const [start, end] of taken) {
      if (end < next) continue
      if (start > last) break
      if (start > next) left.push([next, start - 1])
      next = end + 1
      if (next > last) break
    }
    if (next <= last) left.push([next, last])
  }
  return left
}

// The addresses that both hold.
export const intersectRuns = (a: readonly Run[], b: readonly Run[]): Run[] => minusRuns(a, minusRuns(a, b))

// Whether an address, as a number, is in one of the runs.
export const inRuns = (runs: readonly Run[], address: number): boolean =>
  runs.some(([first, last]) => address >= first && address <= last)

// How many addresses these runs hold.
export const sizeOfRuns = (runs: readonly Run[]): number =>
  runs.reduce((sum, [first, last]) => sum + (last - first + 1), 0)

// How many addresses of `ranges` a never-scan list takes off. An address of the list that no range holds
// takes nothing off, and an address on two lines counts once.
export const neverScanSkips = (ranges: readonly TargetEntry[], neverScan: readonly TargetEntry[]): number =>
  sizeOfRuns(intersectRuns(runsOf(ranges), runsOf(neverScan)))

// The two lists of a cluster that decide which of its addresses are scanned: its ranges and its own
// never-scan list, as step 2 reads them.
export interface RangeLists {
  entries: TargetEntry[]
  neverScan: TargetEntry[]
}

// A cluster of a snapshot with those lists.
export interface ClusterRanges extends RangeLists {
  cluster: SnapshotCluster
}

export function clustersOf({ clusters }: DiscoverySnapshot): ClusterRanges[] {
  return (clusters ?? []).map((cluster) => ({
    cluster,
    entries: parseTargets(cluster.targetsText).entries,
    neverScan: parseTargets(cluster.neverScanText).entries,
  }))
}

// The addresses scanned, from the lines of the main list, the setup's never-scan list and the clusters:
// the main list's ranges less the clusters' ranges (an address of a cluster belongs to the cluster, inside
// a range of the main list or not), the clusters' ranges each less its own never-scan list, and all of
// them less the setup's never-scan list. So a cluster's never-scan list takes off only addresses of its
// own ranges, wherever the main list reaches (minusRuns leaves an entry outside them with nothing to
// take), while the setup's takes off an address wherever it is. An address that two clusters hold, which
// step 2 is to refuse, belongs to the first in the list. This is the one place that cuts a cluster's
// never-scan list down to its own ranges: the scope of a discovery and the counts step 2 shows
// (monitorTargets) both come through it, so they agree.
export function scannedRuns(
  main: readonly TargetEntry[], neverScan: readonly TargetEntry[], clusters: readonly RangeLists[],
): Run[] {
  let held: Run[] = []
  const own = clusters.flatMap((c) => {
    const ranges = runsOf(c.entries)
    const mine = minusRuns(ranges, held)
    held = joinRuns([...held, ...ranges])
    return minusRuns(mine, runsOf(c.neverScan))
  })
  return minusRuns(joinRuns([...minusRuns(runsOf(main), held), ...own]), runsOf(neverScan))
}

// The addresses a snapshot scans (scannedRuns).
export function scopeRuns(snapshot: DiscoverySnapshot): Run[] {
  const { targetsText, neverScanText } = snapshot
  return scannedRuns(
    parseTargets(targetsText).entries, parseTargets(neverScanText).entries, clustersOf(snapshot),
  )
}
