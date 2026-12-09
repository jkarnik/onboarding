import type { DiscoverySnapshot, NetworkAgentState } from '../types'
import { discoveryView } from './discovery'
import { isMachineFailed } from './machines'
import { countOf, countTargetLines } from './targets'

// How step 3 says a discovery is split among containers: a few containers on each connected machine
// scan the ranges side by side, so a big scan finishes sooner. Nothing is saved for it. The count and
// the line are worked out from the machines, the failed ones and the snapshot's addresses each time,
// so a machine that joins mid-scan adds its containers at once, and the time left stays as it was
// (how much the split speeds a scan up is not modelled). Every function here is pure.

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

// How many containers scan the discovery's addresses: 4 for each connected machine that has not
// failed, and no more than one for each 1,024 addresses scanned, so a /24 is not split. A machine
// that is offline or has failed adds none. 0 before discovery starts.
export function discoveryContainers(s: NetworkAgentState): number {
  if (startedSnapshot(s) === null) return 0
  const machines = s.machines.filter(
    ({ name, status }) => status === 'connected' && !isMachineFailed(s, name),
  ).length
  const wanted = Math.ceil(discoveryView(s).ipCount / ADDRESSES_PER_CONTAINER)
  return Math.min(DISCOVERY_CONTAINERS_PER_MACHINE * machines, wanted)
}

// What is scanned, in words: ranges (a CIDR or start–end) counted apart from single addresses, joined
// by " and ", as the setup summary says the lines of step 2 (rangesLine in setupSummary.ts). A count of 0
// is left out, and a scan with nothing to read says "0 ranges".
function scannedWords(targetsText: string): string {
  const { ranges, ips } = countTargetLines(targetsText)
  const counts = [
    ranges > 0 ? countOf(ranges, 'range') : null,
    ips > 0 ? countOf(ips, 'IP') : null,
  ].filter((count) => count !== null)
  return counts.length === 0 ? countOf(0, 'range') : counts.join(' and ')
}

// The line under step 3's progress bar, or null before discovery starts. Running: "Discovering 3
// ranges · split across 4 containers to finish faster", the split part only from 2 containers. Done:
// "Discovered 3 ranges", with no count of containers, which a machine joining at step 6 would make
// wrong.
export function discoverySplitLine(s: NetworkAgentState): string | null {
  const snapshot = startedSnapshot(s)
  if (snapshot === null) return null
  const scanned = scannedWords(snapshot.targetsText)
  if (s.discovery.status === 'done') return `Discovered ${scanned}`
  const containers = discoveryContainers(s)
  const split = containers >= 2 ? ` · split across ${containers} containers to finish faster` : ''
  return `Discovering ${scanned}${split}`
}
