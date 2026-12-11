import { expect, test } from 'vitest'
import {
  answerCounts, countOf, countTargetIps, countTargetLines, discoveryEstimate, formatCount, inTargets,
  ipToNumber, parseTargets, type TargetEntry,
} from './targets'

const NOT_A_TARGET = 'Not an IP address, CIDR range or start–end range'
const START_AFTER_END = 'The start address is after the end address'
const TOO_LARGE = 'Use a /8 or smaller range'

// The number behind a dotted address, so a test can name a range by its addresses.
function ip(address: string): number {
  const n = ipToNumber(address)
  if (n === null) throw new Error(`${address} is not an address`)
  return n
}

// The valid lines of a list of targets.
const entriesOf = (text: string): TargetEntry[] => parseTargets(text).entries

test('reads dotted addresses as unsigned 32-bit numbers', () => {
  expect(ipToNumber('0.0.0.0')).toBe(0)
  expect(ipToNumber('1.2.3.4')).toBe(16909060)
  expect(ipToNumber('10.64.0.0')).toBe(171966464)
  // Above 2^31 the number stays positive.
  expect(ipToNumber('128.0.0.0')).toBe(2147483648)
  expect(ipToNumber('255.255.255.255')).toBe(4294967295)

  // Four plain octets from 0 to 255 and nothing else. Spaces are not trimmed here.
  const bad = [
    '', 'banana', '1.2.3', '1.2.3.4.5', '1.2.3.4.', '.1.2.3.4', '1.2..4', '256.1.1.1', '1.2.3.999',
    '1.2.3.-4', '+1.2.3.4', '1.2.3.x', '1e1.2.3.4', '0x1.2.3.4', ' 1.2.3.4', '1.2.3.4 ', '1.2.3.4\n',
    '01.2.3.4', '1.2.3.04',
  ]
  for (const text of bad) expect(ipToNumber(text), JSON.stringify(text)).toBeNull()
})

test('parses CIDRs, single IPs and start–end ranges', () => {
  const { entries, problems } = parseTargets('10.64.0.0/16\n10.10.5.20\n10.10.1.1-10.10.1.200')
  expect(problems).toEqual([])
  expect(entries).toEqual([
    {
      line: 1, text: '10.64.0.0/16', kind: 'cidr',
      start: ip('10.64.0.0'), end: ip('10.64.255.255'), count: 65536,
    },
    {
      line: 2, text: '10.10.5.20', kind: 'ip',
      start: ip('10.10.5.20'), end: ip('10.10.5.20'), count: 1,
    },
    {
      line: 3, text: '10.10.1.1-10.10.1.200', kind: 'range',
      start: ip('10.10.1.1'), end: ip('10.10.1.200'), count: 200,
    },
  ])

  // A CIDR with host bits set is read as the network it sits in.
  expect(entriesOf('10.64.12.0/16')).toEqual([
    {
      line: 1, text: '10.64.12.0/16', kind: 'cidr',
      start: ip('10.64.0.0'), end: ip('10.64.255.255'), count: 65536,
    },
  ])
  expect(entriesOf('10.64.12.7/24')[0]).toMatchObject({
    start: ip('10.64.12.0'), end: ip('10.64.12.255'), count: 256,
  })

  // The edges of the prefix: one address, and the biggest range that is allowed.
  expect(entriesOf('10.1.2.3/32')[0]).toMatchObject({
    kind: 'cidr', start: ip('10.1.2.3'), end: ip('10.1.2.3'), count: 1,
  })
  expect(entriesOf('10.99.99.99/8')[0]).toMatchObject({
    start: ip('10.0.0.0'), end: ip('10.255.255.255'), count: 16777216,
  })
  expect(entriesOf('10.0.0.0-10.255.255.255')[0]).toMatchObject({ kind: 'range', count: 16777216 })
})

test('reads ranges, spaces and the top of the address space the way a customer types them', () => {
  // A range can cross an octet boundary, and both ends can be the same address.
  expect(entriesOf('10.10.1.250-10.10.2.5')[0]).toMatchObject({ kind: 'range', count: 12 })
  expect(entriesOf('10.10.1.7-10.10.1.7')[0]).toMatchObject({ kind: 'range', count: 1 })
  // Spaces around the dash are fine; the entry keeps the line as typed, minus the outer spaces.
  expect(entriesOf('  10.10.1.1 - 10.10.1.200  ')).toEqual([
    {
      line: 1, text: '10.10.1.1 - 10.10.1.200', kind: 'range',
      start: ip('10.10.1.1'), end: ip('10.10.1.200'), count: 200,
    },
  ])
  // Windows line ends leave nothing behind on the entries.
  expect(entriesOf('10.0.0.1\r\n10.0.0.2\r\n').map(({ text }) => text)).toEqual(['10.0.0.1', '10.0.0.2'])

  // Above 2^31 the start, the end and the count stay positive and exact.
  expect(entriesOf('255.0.0.0/8')[0]).toMatchObject({
    start: ip('255.0.0.0'), end: 4294967295, count: 16777216,
  })
  expect(entriesOf('255.255.255.255')[0]).toMatchObject({ start: 4294967295, end: 4294967295, count: 1 })
  expect(entriesOf('255.255.0.0-255.255.255.255')[0]).toMatchObject({
    start: ip('255.255.0.0'), end: 4294967295, count: 65536,
  })

  // Nothing typed, nothing found.
  expect(parseTargets('')).toEqual({ entries: [], problems: [] })
  expect(parseTargets('\n  \n\t\n')).toEqual({ entries: [], problems: [] })
})

const EN_DASH = '\u2013'
const EM_DASH = '\u2014'

// Text pasted from a document or a chat often has an en dash or an em dash where a hyphen was typed.
test('reads an en dash or an em dash between the start and the end', () => {
  const range = (text: string, line = 1): TargetEntry => ({
    line, text, kind: 'range', start: ip('10.10.1.1'), end: ip('10.10.1.200'), count: 200,
  })

  for (const dash of [EN_DASH, EM_DASH]) {
    // With or without spaces around the dash. The entry keeps the line as typed, dash and all,
    // minus the outer spaces.
    for (const typed of [`10.10.1.1${dash}10.10.1.200`, `10.10.1.1 ${dash} 10.10.1.200`]) {
      expect(parseTargets(typed), typed).toEqual({ entries: [range(typed)], problems: [] })
    }
    expect(parseTargets(`  10.10.1.1${dash} 10.10.1.200  `)).toEqual({
      entries: [range(`10.10.1.1${dash} 10.10.1.200`)], problems: [],
    })
  }

  // One list can mix the three, and each line still counts on its own.
  const mixed = ['10.10.1.1-10.10.1.200', `10.10.1.1${EN_DASH}10.10.1.200`, `10.10.1.1${EM_DASH}10.10.1.200`]
  const { entries, problems } = parseTargets(mixed.join('\n'))
  expect(problems).toEqual([])
  expect(entries.map(({ line, kind, count }) => ({ line, kind, count }))).toEqual([
    { line: 1, kind: 'range', count: 200 },
    { line: 2, kind: 'range', count: 200 },
    { line: 3, kind: 'range', count: 200 },
  ])
  // The same addresses written three ways are counted once.
  expect(countTargetIps(entries)).toBe(200)
})

test('gives the same reasons for a bad range whichever dash is used', () => {
  for (const dash of [EN_DASH, EM_DASH]) {
    const cases: Array<[string, string]> = [
      [`10.1.1.2${dash}10.1.1.1`, START_AFTER_END],
      [`10.0.0.0${dash}11.0.0.0`, TOO_LARGE], // one address over a /8
      [`10.1.1.1${dash}`, NOT_A_TARGET],
      [`${dash}10.1.1.1`, NOT_A_TARGET],
      [`10.1.1.1${dash}10.1.1`, NOT_A_TARGET],
      [`10.1.1.1${dash}10.1.1.5${dash}10.1.1.9`, NOT_A_TARGET], // two dashes are not a range
      [`10.1.1.1${dash}10.1.1.5-10.1.1.9`, NOT_A_TARGET],
      [`10.1.1.1${dash}10.1.1.5/24`, NOT_A_TARGET],
    ]
    for (const [text, message] of cases) {
      expect(parseTargets(text), text).toEqual({ entries: [], problems: [{ line: 1, text, message }] })
    }
  }
})

test('reports bad lines with their line numbers', () => {
  // Blank lines count as lines, so a number matches what the customer sees in the box.
  const text = ['banana', '', '  10.1.1.300 ', '10.10.1.9-10.10.1.1', '   ', '10.0.0.0/7', '10.2.0.0/24']
  const { entries, problems } = parseTargets(text.join('\n'))
  expect(problems).toEqual([
    { line: 1, text: 'banana', message: NOT_A_TARGET },
    { line: 3, text: '10.1.1.300', message: NOT_A_TARGET },
    { line: 4, text: '10.10.1.9-10.10.1.1', message: START_AFTER_END },
    { line: 6, text: '10.0.0.0/7', message: TOO_LARGE },
  ])
  // The good line is still read, with its own line number.
  expect(entries.map(({ line, text }) => ({ line, text }))).toEqual([{ line: 7, text: '10.2.0.0/24' }])
})

test('says what is wrong with each kind of bad entry', () => {
  const cases: Array<[string, string]> = [
    // Not an address, a CIDR range or a start-end range at all.
    ['10.1.1', NOT_A_TARGET],
    ['10.1.1.1/33', NOT_A_TARGET],
    ['10.1.1.1/', NOT_A_TARGET],
    ['10.1.1.1/-1', NOT_A_TARGET],
    ['10.1.1.1/8/8', NOT_A_TARGET],
    ['10.1.1.300/24', NOT_A_TARGET],
    ['10.1.1.1-10.1.1', NOT_A_TARGET],
    ['10.1.1.1-', NOT_A_TARGET],
    ['-10.1.1.1', NOT_A_TARGET],
    ['10.1.1.1-10.1.1.5-10.1.1.9', NOT_A_TARGET],
    ['10.1.1.1-10.1.1.5/24', NOT_A_TARGET],
    ['10.1.1.1, 10.1.1.2', NOT_A_TARGET], // one entry per line
    ['10.1.1.1 10.1.1.2', NOT_A_TARGET],
    // Both ends are addresses, in the wrong order.
    ['10.1.1.2-10.1.1.1', START_AFTER_END],
    ['11.0.0.0-10.0.0.0', START_AFTER_END],
    // Bigger than a /8 (16,777,216 addresses), whichever way it is written.
    ['10.0.0.0/0', TOO_LARGE],
    ['10.0.0.0/7', TOO_LARGE],
    ['10.0.0.0-11.0.0.0', TOO_LARGE], // one address over
    ['0.0.0.0-255.255.255.255', TOO_LARGE],
  ]
  for (const [text, message] of cases) {
    expect(parseTargets(text), text).toEqual({ entries: [], problems: [{ line: 1, text, message }] })
  }
})

test('counts overlaps once and subtracts never-scan', () => {
  const targets = entriesOf('10.10.0.0/16\n10.10.5.20')
  // The single IP sits inside the /16, so it adds nothing.
  expect(countTargetIps(targets)).toBe(65536)
  // Never-scan comes off the total.
  expect(countTargetIps(targets, entriesOf('10.10.250.0/24'))).toBe(65280)
  // A never-scan range outside every target takes nothing off, even right next door.
  expect(countTargetIps(targets, entriesOf('192.168.0.0/16'))).toBe(65536)
  expect(countTargetIps(targets, entriesOf('10.11.0.0/16'))).toBe(65536)
  expect(countTargetIps(targets, [])).toBe(65536)

  // Neither list is reordered, even when its lines come out of order.
  const later = entriesOf('10.20.0.0/24\n10.10.0.0/24')
  const skip = entriesOf('10.20.0.5\n10.10.0.5')
  expect(countTargetIps(later, skip)).toBe(510)
  expect(later.map(({ text }) => text)).toEqual(['10.20.0.0/24', '10.10.0.0/24'])
  expect(skip.map(({ text }) => text)).toEqual(['10.20.0.5', '10.10.0.5'])

  // Nothing to scan counts as nothing, with or without a never-scan list.
  expect(countTargetIps([])).toBe(0)
  expect(countTargetIps([], entriesOf('10.0.0.0/8'))).toBe(0)
})

test('merges overlapping, repeated and touching entries', () => {
  expect(countTargetIps(entriesOf('10.0.0.1\n10.0.0.1'))).toBe(1)
  expect(countTargetIps(entriesOf('10.0.0.0/24\n10.0.1.0/24'))).toBe(512) // touching
  expect(countTargetIps(entriesOf('10.0.0.0-10.0.0.99\n10.0.0.50-10.0.0.149'))).toBe(150)
  expect(countTargetIps(entriesOf('10.0.0.5\n10.0.0.0/16\n10.0.0.0/24'))).toBe(65536) // nested
  // The same answer whichever way round the lines come.
  expect(countTargetIps(entriesOf('10.0.0.50-10.0.0.149\n10.0.0.0-10.0.0.99'))).toBe(150)

  const block = entriesOf('10.0.0.0/24')
  expect(countTargetIps(block, entriesOf('10.0.0.100'))).toBe(255) // a hole in the middle
  expect(countTargetIps(block, entriesOf('10.0.0.0-10.0.0.9'))).toBe(246) // a bite off the edge
  expect(countTargetIps(block, entriesOf('10.0.0.0/16'))).toBe(0) // all of it
  // Never-scan entries that overlap each other come off once.
  expect(countTargetIps(block, entriesOf('10.0.0.0-10.0.0.99\n10.0.0.50-10.0.0.149'))).toBe(106)
  // One never-scan range can cut into two targets, and into the gap between them.
  const two = entriesOf('10.0.0.0/25\n10.0.1.0/25')
  expect(countTargetIps(two, entriesOf('10.0.0.100-10.0.1.20'))).toBe(207) // 256 - 28 - 21
})

// A made-up entry, for lists that need no parsing.
function span(start: number, end: number): TargetEntry {
  return { line: 1, text: `${start}-${end}`, kind: 'range', start, end, count: end - start + 1 }
}

test('matches a count made address by address', () => {
  // A fixed seed gives the same lists on every run (Park-Miller, small enough to stay exact).
  let seed = 20231031
  const next = (below: number): number => {
    seed = (seed * 48271) % 2147483647
    return seed % below
  }
  const randomList = (): TargetEntry[] =>
    Array.from({ length: next(6) }, () => {
      const start = next(60)
      return span(start, Math.min(63, start + next(20)))
    })
  const addressesOf = (list: TargetEntry[]): Set<number> => {
    const all = new Set<number>()
    for (const { start, end } of list) for (let a = start; a <= end; a++) all.add(a)
    return all
  }

  for (let round = 0; round < 500; round++) {
    const targets = randomList()
    const never = randomList()
    const left = addressesOf(targets)
    expect(countTargetIps(targets)).toBe(left.size)
    for (const a of addressesOf(never)) left.delete(a)
    expect(countTargetIps(targets, never)).toBe(left.size)
  }
})

test('estimates discovery time', () => {
  expect(discoveryEstimate(196608)).toBe('≈1 h 30 min') // the sample: three /16s
  expect(discoveryEstimate(131072)).toBe('≈1 h')
  expect(discoveryEstimate(65536)).toBe('≈30 min')
  expect(discoveryEstimate(1024)).toBe('≈1 min')
  expect(discoveryEstimate(0)).toBe('')
  // A count that can't be a number of IPs shows nothing, not "≈NaN min".
  for (const count of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(discoveryEstimate(count), String(count)).toBe('')
  }

  // Never less than a minute once there is something to scan.
  expect(discoveryEstimate(1)).toBe('≈1 min')
  // Up to 10 minutes the figure is a whole minute, from 10 up it is rounded to the nearest 5.
  expect(discoveryEstimate(14000)).toBe('≈6 min') // 6.4
  expect(discoveryEstimate(17000)).toBe('≈8 min') // 7.8
  expect(discoveryEstimate(21846)).toBe('≈10 min') // 10.0003
  expect(discoveryEstimate(24000)).toBe('≈10 min') // 10.99
  expect(discoveryEstimate(28000)).toBe('≈15 min') // 12.8
  expect(discoveryEstimate(98304)).toBe('≈45 min') // 45 exactly
  expect(discoveryEstimate(120000)).toBe('≈55 min') // 54.9
  // Minutes that round up to an hour read as an hour.
  expect(discoveryEstimate(126000)).toBe('≈1 h') // 57.7
  // From an hour up the minutes are rounded to the nearest 5, and left out when they are 0.
  expect(discoveryEstimate(141995)).toBe('≈1 h 5 min') // 65.0
  expect(discoveryEstimate(163840)).toBe('≈1 h 15 min') // 75 exactly
  expect(discoveryEstimate(262144)).toBe('≈2 h') // 120 exactly
  expect(discoveryEstimate(257776)).toBe('≈2 h') // 118.0: the minutes carry into the hours
  expect(discoveryEstimate(16777216)).toBe('≈128 h') // a whole /8
})

test('formats counts with thousands separators', () => {
  expect(formatCount(0)).toBe('0')
  expect(formatCount(256)).toBe('256')
  expect(formatCount(65536)).toBe('65,536')
  expect(formatCount(196608)).toBe('196,608')
  expect(formatCount(16777216)).toBe('16,777,216')
})

test('writes a count with its noun, in the singular only for exactly one', () => {
  expect(countOf(1, 'device')).toBe('1 device')
  // Nothing is a plural too, as are two and more, with the separators of formatCount.
  expect(countOf(0, 'device')).toBe('0 devices')
  expect(countOf(2, 'device')).toBe('2 devices')
  expect(countOf(5030, 'device')).toBe('5,030 devices')
  // The noun is the caller's.
  expect(countOf(1, 'machine')).toBe('1 machine')
  expect(countOf(3, 'machine')).toBe('3 machines')
})

// Whether an address is inside one of the entries: the first and the last address of an entry are in,
// the ones beside them are not, and a list with no entry holds nothing.
test('tells whether an address is inside one of the entries', () => {
  const entries = entriesOf('10.64.0.0/24\n10.10.1.5\n10.10.2.1-10.10.2.9')

  expect(inTargets(entries, ip('10.64.0.0'))).toBe(true)
  expect(inTargets(entries, ip('10.64.0.255'))).toBe(true)
  expect(inTargets(entries, ip('10.63.255.255'))).toBe(false)
  expect(inTargets(entries, ip('10.64.1.0'))).toBe(false)
  expect(inTargets(entries, ip('10.10.1.5'))).toBe(true) // a single address
  expect(inTargets(entries, ip('10.10.1.6'))).toBe(false)
  expect(inTargets(entries, ip('10.10.2.9'))).toBe(true) // the end of a start–end range
  expect(inTargets(entries, ip('10.10.2.10'))).toBe(false)
  expect(inTargets([], ip('10.64.0.1'))).toBe(false)
})

// CIDRs and start–end ranges are ranges and single addresses are IPs, whatever their order, a line that
// can't be read is neither, and a list with nothing in it has none of either.
test('counts the lines that are ranges apart from those that are single addresses', () => {
  expect(countTargetLines('10.64.0.0/16\n10.10.1.5\n10.10.2.1-10.10.2.9\n10.10.3.3')).toEqual({ ranges: 2, ips: 2 })
  expect(countTargetLines('10.10.1.5/32\n  10.10.2.1 \n\nnot an address\n10.10.9.9-10.10.9.1')).toEqual({ ranges: 1, ips: 1 })
  expect(countTargetLines('')).toEqual({ ranges: 0, ips: 0 })
})

// The two counts of step 3's banner and step 4's count line: the verb follows the number as it does in speech.
test('the counts of the devices that answer SNMP and those that answer only ping', () => {
  expect(answerCounts(10214, 542)).toEqual(['10,214 answer SNMP', '542 answer ping only'])
  expect(answerCounts(1, 0)).toEqual(['1 answers SNMP', '0 answer ping only'])
  expect(answerCounts(0, 1)).toEqual(['0 answer SNMP', '1 answers ping only'])
})
