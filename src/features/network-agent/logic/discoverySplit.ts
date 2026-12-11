import type { DiscoverySnapshot, NetworkAgentState } from '../types'
import { discoveryView, extraScanView } from './discovery'
import { isMachineFailed } from './machines'
import { intersectRuns, runsOf, scopeRuns, sizeOfRuns } from './scanRuns'
import { countOf, countTargetLines, parseTargets } from './targets'

// How step 3 says a discovery is split among containers: a few containers on each connected machine
// scan the ranges side by side, so a big scan finishes sooner. Nothing is saved for it. The count and
// the line are worked out from the machines, the failed ones and the snapshot's addresses each time,
// so a machine that joins mid-scan adds its containers at once, and the time left stays as it was
// (how much the split speeds a scan up is not modelled). While a scan of added ranges runs after the
// first discovery is done, the containers are on those ranges alone, and the line says so. Every
// function here is pure.

// The containers a connected machine that has not failed adds to the discovery.
export const DISCOVERY_CONTAINERS_PER_MACHINE = 4

// A container is worth its place only for this many addresses, so a small scan gets fewer containers
// than the machines could run.
export const ADDRESSES_PER_CONTAINER = 1024

// The snapshot the discovery runs over, or null before it has started: until Start discovery is
// pressed there is no snapshot, and a discovery that is idle has none to scan. Both functions below ask it,
// so what "not started" means is written once.
function startedSnapshot(s: NetworkAgentState): DiscoverySnapshot | null {
  return s.discovery.status === 'idle' ? null : s.discovery.snapshot
}

// The lines a discovery scans: the main list's, and each cluster's, less a cluster line that is inside a
// range of the main list, which is one range already. Every other line counts, as typed.
function scannedLines(snapshot: DiscoverySnapshot): string {
  const main = parseTargets(snapshot.targetsText).entries
  const own = (snapshot.clusters ?? [])
    .flatMap((cluster) => parseTargets(cluster.targetsText).entries)
    .filter(({ start, end }) => !main.some((range) => start >= range.start && end <= range.end))
  return [snapshot.targetsText, ...own.map(({ text }) => text)].join('\n')
}

// What the containers are scanning now: the lines and how many addresses they hold. That is the
// discovery's targets and its clusters' (scannedLines), or, while a scan of added ranges is running, only
// those ranges, with the addresses of them that the snapshot still scans (discoveryView leaves their
// addresses out until the scan ends).
function scannedNow(s: NetworkAgentState, snapshot: DiscoverySnapshot): { lines: string; addresses: number } {
  const added = extraScanView(s)
  if (added === null || !added.running) {
    return { lines: scannedLines(snapshot), addresses: discoveryView(s).ipCount }
  }
  const lines = added.ranges.join('\n')
  const addresses = sizeOfRuns(intersectRuns(runsOf(parseTargets(lines).entries), scopeRuns(snapshot)))
  return { lines, addresses }
}

// How many containers scan what is being scanned: 4 for each connected machine that has not failed, and
// no more than one for each 1,024 addresses, so a /24 is not split. A machine that is offline or has
// failed adds none. 0 before discovery starts.
export function discoveryContainers(s: NetworkAgentState): number {
  const snapshot = startedSnapshot(s)
  if (snapshot === null) return 0
  const machines = s.machines.filter(
    ({ name, status }) => status === 'connected' && !isMachineFailed(s, name),
  ).length
  const wanted = Math.ceil(scannedNow(s, snapshot).addresses / ADDRESSES_PER_CONTAINER)
  return Math.min(DISCOVERY_CONTAINERS_PER_MACHINE * machines, wanted)
}

// What is scanned, in words: ranges (a CIDR or start–end) counted apart from single addresses, joined
// by " and ", as the setup summary says the lines of step 2 (rangesLine in setupSummary.ts). A count of 0
// is left out, and a scan with nothing to read says "0 ranges".
function scannedWords(lines: string): string {
  const { ranges, ips } = countTargetLines(lines)
  const counts = [
    ranges > 0 ? countOf(ranges, 'range') : null,
    ips > 0 ? countOf(ips, 'IP') : null,
  ].filter((count) => count !== null)
  return counts.length === 0 ? countOf(0, 'range') : counts.join(' and ')
}

// The line under step 3's progress bar, or null before discovery starts. Running: "Discovering 3
// ranges · split across 4 containers to finish faster", the split part only from 2 containers. Done:
// "Discovered 3 ranges", with no count of containers, which a machine joining at step 6 would make
// wrong. While a scan of added ranges runs, it is that scan the line describes, "Discovering 1 range ·
// split across 4 containers to finish faster", and not the first discovery, which has finished. A
// cluster's lines count with the main list's (scannedLines), so the line says 4 ranges for 3 and a
// cluster's own.
export function discoverySplitLine(s: NetworkAgentState): string | null {
  const snapshot = startedSnapshot(s)
  if (snapshot === null) return null
  const scanning = extraScanView(s)?.running === true
  if (s.discovery.status === 'done' && !scanning) return `Discovered ${scannedWords(scannedLines(snapshot))}`
  const containers = discoveryContainers(s)
  const split = containers >= 2 ? ` · split across ${containers} containers to finish faster` : ''
  return `Discovering ${scannedWords(scannedNow(s, snapshot).lines)}${split}`
}
