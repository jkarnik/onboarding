import { EXTRA_SCAN_TICKS, snapshotTicks } from '../logic/discovery'
import { parseTargets } from '../logic/targets'
import type { DiscoverySnapshot, DiscoveryState, ExtraScan, SnapshotCluster } from '../types'
import { booleanOr, isOneOf, isRecord, stringOr, tickCountOr } from './normalizeHelpers'
import { isClusterSeq } from './normalizeMonitor'

// The discovery part of the saved state: step 3's progress. The rules every normalizer follows are
// in normalize.ts.

// The values a saved status may hold. The list is built from a record keyed by its type, so a
// status added to the type and left out of the record fails to compile. A list typed out by hand
// would still compile, and a demo saved with the new status would load back as not started. The
// list is exported so a test can pin what it holds.
const DISCOVERY_STATUS_MEMBERS: Record<DiscoveryState['status'], true> = {
  idle: true, running: true, done: true,
}

export const DISCOVERY_STATUSES: readonly DiscoveryState['status'][] =
  Object.keys(DISCOVERY_STATUS_MEMBERS) as Array<DiscoveryState['status']>

// What the credentials fingerprint of a snapshot looks like: up to 8 hexadecimal digits, as the
// discovery writes it (a 32-bit hash). One that is not shaped so was not written by the discovery.
const FINGERPRINT = /^[0-9a-f]{1,8}$/

// A cluster of a saved snapshot: its answers as typed, with a text or rate that is missing coming
// out as '' and an answer as false, and `credentialIds` null unless it is a list, when it holds the
// list's strings. Null when it is not a record or its id is not text or is empty, as a cluster of
// step 2 with none is dropped (normalizeMonitor): no cluster in force has one to match. Its number
// must be one a cluster of step 2 can have (isClusterSeq), and a cluster without one is dropped the
// same way: unlike a cluster of step 2 it has no list to be numbered from, and a made-up number would
// give the cluster other addresses than the ones it was saved with.
function normalizeSnapshotCluster(saved: unknown): SnapshotCluster | null {
  if (!isRecord(saved) || typeof saved.id !== 'string' || saved.id === '') return null
  if (!isClusterSeq(saved.seq)) return null
  const { credentialIds } = saved
  return {
    id: saved.id,
    seq: saved.seq,
    targetsText: stringOr(saved.targetsText, ''),
    neverScanText: stringOr(saved.neverScanText, ''),
    excludeText: stringOr(saved.excludeText, ''),
    credentialIds: Array.isArray(credentialIds)
      ? credentialIds.filter((id): id is string => typeof id === 'string')
      : null,
    flow: booleanOr(saved.flow, false),
    flowRate: stringOr(saved.flowRate, ''),
    syslog: booleanOr(saved.syslog, false),
    syslogRate: stringOr(saved.syslogRate, ''),
  }
}

// The clusters a saved list stands for, in their order. Each is read on its own: one that cannot be
// read is left out, and so is one whose id an earlier one has.
function normalizeSnapshotClusters(saved: readonly unknown[]): SnapshotCluster[] {
  const clusters: SnapshotCluster[] = []
  for (const item of saved) {
    const cluster = normalizeSnapshotCluster(item)
    if (cluster !== null && !clusters.some(({ id }) => id === cluster.id)) clusters.push(cluster)
  }
  return clusters
}

// The entries of a saved record whose value is text that `fits`, so one that can't be read is left out.
// Null when the value is not a record.
function normalizeEntries(saved: unknown, fits: (text: string) => boolean): Record<string, string> | null {
  if (!isRecord(saved)) return null
  const kept: Record<string, string> = {}
  for (const [key, text] of Object.entries(saved)) if (typeof text === 'string' && fits(text)) kept[key] = text
  return kept
}

// The matches a saved snapshot kept for its credentials: any text, and a credential whose match can't be
// read is read as one the sample has not met.
const normalizeMatches = (saved: unknown) => normalizeEntries(saved, () => true)

// The matches a saved snapshot found its devices with beyond the credentials it lists (`foundWith`): the
// entries that read as an owner, a bar and a match, each once. Anything else is dropped, and a value that
// is no list has none.
function normalizeFoundWith(saved: unknown): string[] {
  if (!Array.isArray(saved)) return []
  const entries = saved.filter((entry): entry is string => typeof entry === 'string' && /^[^|]*\|[^|]+$/.test(entry))
  return [...new Set(entries)]
}

// The fingerprints a saved snapshot kept for each of its credentials: those shaped as the discovery
// writes them. A credential whose fingerprint can't be read has none, which reads as one that was not
// edited in place.
const normalizeFingerprints = (saved: unknown) => normalizeEntries(saved, (text) => FINGERPRINT.test(text))

// The snapshot a saved value stands for, built again from its known fields, or null when the value
// has no targets text to work from. The other fields come out at their defaults when they are
// missing or of the wrong kind: nothing never scanned, no credentials, and flow and syslog off. The
// credentials fingerprint, the two expected volumes, the clusters and the credentials' matches and
// fingerprints have no default (nor do the matches the devices were found with beyond the lists, left out
// when there are none): a snapshot made before they were kept has none of them, and the live
// step 2 reads a snapshot without one as unchanged in that respect (without the matches, every device in
// the ranges is found), so one that is missing or damaged is left out and not made up. A volume is text
// as typed, so any text is kept, whether or not it is a number. Fields that are not part of a snapshot
// are not kept, so the extra flow answer a round 1 save may hold is dropped. The go-live normalizer
// repairs its baseline with this too, because the baseline is a snapshot.
// The traps answer is kept when it is true or false. One that is missing or damaged is `traps` when
// that is given, which is step 2's own answer for the discovery's snapshot: a save made before the
// answer was kept had traps in force at once, so step 2's was the answer in force. With no `traps`
// given, as for the baseline, which nothing compares the answer of, it is left out.
export function normalizeSnapshot(saved: unknown, traps?: boolean): DiscoverySnapshot | null {
  if (!isRecord(saved) || typeof saved.targetsText !== 'string') return null
  const {
    credentialIds, credentialsFingerprint, flowRate, syslogRate, clusters, credentialMatches,
    credentialFingerprints, foundWith,
  } = saved
  const snapshot: DiscoverySnapshot = {
    targetsText: saved.targetsText,
    neverScanText: stringOr(saved.neverScanText, ''),
    credentialIds: Array.isArray(credentialIds)
      ? credentialIds.filter((id): id is string => typeof id === 'string')
      : [],
    flow: booleanOr(saved.flow, false),
    syslog: booleanOr(saved.syslog, false),
  }
  const answer = typeof saved.traps === 'boolean' ? saved.traps : traps
  if (answer !== undefined) snapshot.traps = answer
  if (typeof credentialsFingerprint === 'string' && FINGERPRINT.test(credentialsFingerprint)) {
    snapshot.credentialsFingerprint = credentialsFingerprint
  }
  if (typeof flowRate === 'string') snapshot.flowRate = flowRate
  if (typeof syslogRate === 'string') snapshot.syslogRate = syslogRate
  if (Array.isArray(clusters)) snapshot.clusters = normalizeSnapshotClusters(clusters)
  const matches = normalizeMatches(credentialMatches)
  if (matches !== null) snapshot.credentialMatches = matches
  const prints = normalizeFingerprints(credentialFingerprints)
  if (prints !== null) snapshot.credentialFingerprints = prints
  const found = normalizeFoundWith(foundWith)
  if (found.length > 0) snapshot.foundWith = found
  return snapshot
}

// A range of a saved scan of added ranges: the text of the one range or address it reads as, or null
// for anything else, such as a value that is not text, a line that cannot be read, or several lines.
function rangeLine(saved: unknown): string | null {
  if (typeof saved !== 'string') return null
  const { entries, problems } = parseTargets(saved)
  return entries.length === 1 && problems.length === 0 ? entries[0].text : null
}

// The scan of added ranges a saved value stands for, or null when it holds no range that can be
// read. Each range is kept or left out on its own, and one saved twice is kept once. Its ticks are
// a whole number from 0 up to the last, EXTRA_SCAN_TICKS, where the scan stays: ticks that are not
// one come out as 0, so the scan is made again, and ticks past the last are the last.
function normalizeExtraScan(saved: unknown): ExtraScan | null {
  if (!isRecord(saved) || !Array.isArray(saved.ranges)) return null
  const lines = saved.ranges.map(rangeLine)
  const ranges = lines.filter((line, i): line is string => line !== null && lines.indexOf(line) === i)
  if (ranges.length === 0) return null
  return { ranges, ticks: Math.min(tickCountOr(saved.ticks, 0), EXTRA_SCAN_TICKS) }
}

// `traps` is step 2's traps answer as repaired (normalizeMonitor), which a snapshot saved before it kept
// the answer takes (normalizeSnapshot).
export function normalizeDiscovery(saved: unknown, initial: DiscoveryState, traps: boolean): DiscoveryState {
  if (!isRecord(saved)) return initial
  const snapshot = normalizeSnapshot(saved.snapshot, traps)
  const status = isOneOf(DISCOVERY_STATUSES, saved.status) ? saved.status : initial.status
  // A discovery that is running or done has a snapshot to run over, and one that has not started
  // has none. A save that says otherwise is taken as not started, and step 2 starts it again.
  if (snapshot === null || status === 'idle') return initial
  // A discovery is never further along than its size allows: the ticks it takes follow from the
  // snapshot. A running one that has made them all is done, and a done one has made them all. Only
  // a discovery that is done has a scan of added ranges beside it.
  const total = snapshotTicks(snapshot)
  const ticks = tickCountOr(saved.ticks, 0)
  if (status === 'done' || ticks >= total) {
    return { status: 'done', ticks: total, snapshot, extraScan: normalizeExtraScan(saved.extraScan) }
  }
  return { status: 'running', ticks, snapshot, extraScan: null }
}
