// What a customer asks the agent to scan (or never scan): one CIDR range, single IP or
// start–end range per line. An address is an unsigned 32-bit number, built with multiplication
// because a bit shift turns anything above 127.255.255.255 negative.

export type TargetKind = 'cidr' | 'ip' | 'range'

// One good line. `start` and `end` are the first and last address, both included. `line`
// counts from 1 in the text as typed, blank lines included.
export interface TargetEntry {
  line: number
  text: string
  kind: TargetKind
  start: number
  end: number
  count: number
}

// One line that could not be read, with the reason to show beside it.
export interface TargetProblem {
  line: number
  text: string
  message: string
}

const NOT_A_TARGET = 'Not an IP address, CIDR range or start–end range'
const START_AFTER_END = 'The start address is after the end address'
const TOO_LARGE = 'Use a /8 or smaller range'

// The most addresses one line may cover: a /8.
const MAX_ADDRESSES = 16777216

// A whole number written the usual way, or null. A leading zero is refused because some tools
// read "010" as 10 and others as octal 8, and a scan must not guess which network is meant.
function wholeNumber(text: string, max: number): number | null {
  if (!/^(0|[1-9]\d*)$/.test(text)) return null
  const n = Number(text)
  return n <= max ? n : null
}

// Four dotted octets from 0 to 255 and nothing else. Spaces around the address are not
// ignored here, so the caller trims first.
export function ipToNumber(ip: string): number | null {
  const octets = ip.split('.')
  if (octets.length !== 4) return null
  let n = 0
  for (const text of octets) {
    const octet = wholeNumber(text, 255)
    if (octet === null) return null
    n = n * 256 + octet
  }
  return n
}

// The addresses one good line covers.
interface Span {
  kind: TargetKind
  start: number
  end: number
}

// "10.64.0.0/16". Host bits are dropped, so "10.64.12.0/16" is the network it sits in.
function readCidr(address: string, prefix: string): Span | string {
  const ip = ipToNumber(address)
  const bits = wholeNumber(prefix, 32)
  if (ip === null || bits === null) return NOT_A_TARGET
  if (bits < 8) return TOO_LARGE
  const size = 2 ** (32 - bits)
  const start = Math.floor(ip / size) * size
  return { kind: 'cidr', start, end: start + size - 1 }
}

// "10.10.1.1-10.10.1.200", with or without spaces around the dash. The dash can also be an en dash
// or an em dash, which is what word processors and chat tools turn a typed hyphen into.
function readRange(from: string, to: string): Span | string {
  const start = ipToNumber(from.trim())
  const end = ipToNumber(to.trim())
  if (start === null || end === null) return NOT_A_TARGET
  if (start > end) return START_AFTER_END
  if (end - start + 1 > MAX_ADDRESSES) return TOO_LARGE
  return { kind: 'range', start, end }
}

// What can sit between the start and the end of a range: a hyphen, an en dash (U+2013) or an em
// dash (U+2014).
const RANGE_DASH = /[-\u2013\u2014]/

// What a trimmed, non-blank line covers, or the message for why it can't be read.
function readLine(text: string): Span | string {
  const cidr = text.split('/')
  if (cidr.length === 2) return readCidr(cidr[0], cidr[1])
  const range = text.split(RANGE_DASH)
  if (range.length === 2) return readRange(range[0], range[1])
  const ip = ipToNumber(text)
  return ip === null ? NOT_A_TARGET : { kind: 'ip', start: ip, end: ip }
}

// Reads a list typed one entry per line. Spaces around a line and blank lines are ignored.
// Good lines come back as entries and bad ones as problems, both in line order.
export function parseTargets(text: string): { entries: TargetEntry[]; problems: TargetProblem[] } {
  const entries: TargetEntry[] = []
  const problems: TargetProblem[] = []
  text.split('\n').forEach((raw, i) => {
    const line = i + 1
    const trimmed = raw.trim()
    if (trimmed === '') return
    const read = readLine(trimmed)
    if (typeof read === 'string') {
      problems.push({ line, text: trimmed, message: read })
    } else {
      entries.push({ line, text: trimmed, ...read, count: read.end - read.start + 1 })
    }
  })
  return { entries, problems }
}

// How many lines of a list of targets are ranges (a CIDR or a start–end range) and how many are single
// addresses, for the screens that say what is scanned in words ("3 ranges and 1 IP"). Lines that can't
// be read count for neither. This is not countTargetIps, which counts the addresses the lines cover.
export function countTargetLines(text: string): { ranges: number; ips: number } {
  const { entries } = parseTargets(text)
  const ips = entries.filter(({ kind }) => kind === 'ip').length
  return { ranges: entries.length - ips, ips }
}

// Whether an address, as a number, is inside one of the entries: at or after the start of one and at
// or before its end. A list with no entry holds no address.
export function inTargets(entries: readonly TargetEntry[], address: number): boolean {
  return entries.some((entry) => address >= entry.start && address <= entry.end)
}

// A run of addresses, first and last both included.
type Run = [first: number, last: number]

// The entries as separate runs in order. Entries that overlap or touch become one run, so
// nothing is counted twice. Builds new arrays: the entries themselves are never reordered.
function mergeRuns(entries: TargetEntry[]): Run[] {
  const sorted = entries.map(({ start, end }): Run => [start, end]).sort((a, b) => a[0] - b[0])
  const runs: Run[] = []
  for (const [start, end] of sorted) {
    const previous = runs[runs.length - 1]
    if (previous !== undefined && start <= previous[1] + 1) previous[1] = Math.max(previous[1], end)
    else runs.push([start, end])
  }
  return runs
}

// How many addresses two runs share.
function overlap(a: Run, b: Run): number {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]) + 1)
}

// How many addresses discovery will visit: every address in `entries`, once, minus every
// address in `exclude` (the never-scan list). An exclusion outside every entry takes nothing off.
export function countTargetIps(entries: TargetEntry[], exclude: TargetEntry[] = []): number {
  const targets = mergeRuns(entries)
  const skipped = mergeRuns(exclude)
  let total = targets.reduce((sum, [first, last]) => sum + (last - first + 1), 0)
  // Each list is in order with no overlaps inside it, so one pass over the two finds every
  // address that is both a target and never-scan.
  let t = 0
  let s = 0
  while (t < targets.length && s < skipped.length) {
    total -= overlap(targets[t], skipped[s])
    // The run that ends first can't overlap anything further along; move past it.
    if (targets[t][1] < skipped[s][1]) t++
    else s++
  }
  return total
}

// The design's sample (three /16 ranges, 196,608 IPs) takes about 90 minutes to discover.
// Every other size scales from that in a straight line.
const SAMPLE_IPS = 196608
const SAMPLE_MINUTES = 90

// The discovery time for a number of IPs, like "≈1 h 30 min", or '' when there is nothing to
// scan. Up to 10 minutes the figure is a whole minute (never less than 1); above that it is
// rounded to the nearest 5, so it never looks more exact than it is. An hour or more shows
// hours and minutes, and leaves the minutes out when they round to 0.
export function discoveryEstimate(ipCount: number): string {
  if (!Number.isFinite(ipCount) || ipCount <= 0) return ''
  const minutes = Math.max(1, (ipCount * SAMPLE_MINUTES) / SAMPLE_IPS)
  const rounded = minutes > 10 ? Math.round(minutes / 5) * 5 : Math.round(minutes)
  if (rounded < 60) return `≈${rounded} min`
  // Rounding first means 58 minutes becomes "≈1 h" and 1 h 58 min becomes "≈2 h".
  const hours = Math.floor(rounded / 60)
  const rest = rounded % 60
  return rest === 0 ? `≈${hours} h` : `≈${hours} h ${rest} min`
}

// A count with thousands separators: 196608 reads "196,608".
export function formatCount(n: number): string {
  return n.toLocaleString('en-US')
}

// A count with the thing it counts: "1 device", "0 devices", "5,030 devices". The count is written
// with formatCount. The noun is given in the singular and takes a plain "s" for any count but 1, so
// a noun with another plural, like "entry", can't use it.
export function countOf(n: number, noun: string): string {
  return `${formatCount(n)} ${noun}${n === 1 ? '' : 's'}`
}

// The two counts that follow the devices found in step 3's banner and in step 4's count line: "10,214 answer
// SNMP" and "542 answer ping only". The verb follows the number as it does in speech, "1 answers SNMP".
export function answerCounts(answerSnmp: number, answerPingOnly: number): [snmp: string, pingOnly: string] {
  const answer = (n: number) => (n === 1 ? 'answers' : 'answer')
  return [
    `${formatCount(answerSnmp)} ${answer(answerSnmp)} SNMP`,
    `${formatCount(answerPingOnly)} ${answer(answerPingOnly)} ping only`,
  ]
}

// What an expected volume is written as: digits, or digits in threes with commas between them, as in
// "12000" and "12,000". Nothing else is a volume, so "12,00", "12.5" and "1e4" are not.
const VOLUME_TEXT = /^(\d+|\d{1,3}(,\d{3})+)$/

// The number a typed volume stands for, or null when it isn't one: a whole number above 0, written
// with digits, commas allowed and spaces round it. A number too big to count on isn't one either.
// What sizing reads (expectedVolumes, discovery.ts) and what volumeProblem checks are both this.
export function parseVolume(text: string): number | null {
  const typed = text.trim()
  if (!VOLUME_TEXT.test(typed)) return null
  const volume = Number(typed.replace(/,/g, ''))
  return Number.isSafeInteger(volume) && volume > 0 ? volume : null
}
