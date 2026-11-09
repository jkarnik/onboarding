import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { PAGE_SIZE, pageOf } from './deviceRows'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { excludeRows, excludeShowCounts, monitoredIds } from './excludeRows'
import type { ExcludeRow, ExcludeShow } from './excludeRows'
import {
  addExclusionRule, excludeCounts, excludeDevices, includeDevice, removeExclusionRule,
} from './exclusions'
import { connectAgentNow } from './install'
import { fillSampleMonitor } from './monitor'
import { monitoredElsewhere } from './ownership'
import { addScheduled, ignoreScheduled, pendingDevices } from './scheduled'
import { startSetup } from './setup'
import { DC_IDS, LINKWAVE_IDS, eventFound, idsOf, liveOver, withoutRules } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2, which comes with
// its three exclusion rules: rule-1 to rule-3, so the rule these tests add is rule-4.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found, 344 of them
// excluded by the sample's three rules.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// The same demo 30 ticks into discovery: the offices and data centers are found, not the stores.
function midway(): NetworkAgentState {
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < 30; i++) s = advanceDiscovery(s)
  return s
}

// A device each of the sample's rules excludes: the first of the 38 printers, of the 242 Axis
// cameras and of the lab's 64 devices. The first device found is one nothing excludes.
const ROUTER = 'dev-1'
const PRINTER = 'dev-9885'
const CAMERA = 'dev-9923'
const LAB = 'dev-10165'

// The row of one device in the full table, as it reads with the devices other setups monitor (none
// unless a test gives them).
function rowOf(
  s: NetworkAgentState,
  id: string,
  elsewhere?: ReadonlyMap<string, string>,
): ExcludeRow {
  const row = excludeRows(s, '', 'all', elsewhere).find((r) => r.id === id)
  if (row === undefined) throw new Error(`The table has no row for ${id}`)
  return row
}

test('one row per device found, in found order', () => {
  const s = discovered()
  const rows = excludeRows(s, '', 'all')
  const found = foundDevices(s)

  expect(rows).toHaveLength(10214)
  expect(rows.map((row) => row.id)).toEqual(found.map((device) => device.id))
  expect(rows[0]).toEqual({
    id: 'dev-1',
    hostname: 'NY-NYC-HQ01-RTR1',
    ip: '10.10.24.1',
    vendorModel: 'Cisco ISR4451-X',
    status: 'monitored',
    statusText: 'Monitored',
  })
  // The columns are the device's own, with its vendor and model together in one.
  const wrong = rows.filter((row, i) => {
    const device = found[i]
    return (
      row.hostname !== device.hostname ||
      row.ip !== device.ip ||
      row.vendorModel !== `${device.vendor} ${device.model}`
    )
  })
  expect(wrong).toEqual([])
})

test('lists only the devices found so far, none before discovery starts', () => {
  const before = sampleReady()
  expect(excludeRows(before, '', 'all')).toEqual([])
  expect(excludeShowCounts(before)).toEqual({ all: 0, monitored: 0, excluded: 0 })

  // Part of the way in, some devices are found and discovery is not done.
  const s = midway()
  const found = foundDevices(s)
  expect(found.length).toBeGreaterThan(0)
  expect(found.length).toBeLessThan(10214)
  expect(excludeRows(s, '', 'all').map((row) => row.id)).toEqual(found.map((d) => d.id))
  expect(excludeShowCounts(s).all).toBe(found.length)
})

test("the rows page 50 at a time with round 1's pageOf, whatever Show keeps", () => {
  const s = discovered()
  const rows = excludeRows(s, '', 'all')
  expect(PAGE_SIZE).toBe(50)

  expect(pageOf(rows, 1)).toMatchObject({ page: 1, pages: 205, from: 1, to: 50 })
  const last = pageOf(rows, 205)
  expect(last).toMatchObject({ from: 10201, to: 10214 })
  expect(last.rows).toEqual(rows.slice(10200))
  // The pages are those of the rows kept: 344 excluded devices are 7 pages, the last of 44 rows.
  expect(pageOf(excludeRows(s, '', 'excluded'), 7)).toMatchObject({ pages: 7, from: 301, to: 344 })
})

test("statuses read as the spec's", () => {
  const s = discovered()

  expect(rowOf(s, ROUTER)).toMatchObject({ status: 'monitored', statusText: 'Monitored' })
  // A device of each of the sample's three rules, each naming its rule.
  expect(rowOf(s, PRINTER)).toMatchObject({
    hostname: 'printer-hq-01',
    status: 'rule',
    statusText: 'Excluded by rule: hostname contains printer',
  })
  expect(rowOf(s, CAMERA)).toMatchObject({
    status: 'rule',
    statusText: 'Excluded by rule: MAC vendor is Axis Communications',
  })
  expect(rowOf(s, LAB)).toMatchObject({
    status: 'rule',
    statusText: 'Excluded by rule: IP range 10.10.30.0/24',
  })

  // Every row says one of four things: Monitored for 9,870, and the rules' 38, 242 and 64.
  const said: Record<string, number> = {}
  for (const { statusText } of excludeRows(s, '', 'all')) {
    said[statusText] = (said[statusText] ?? 0) + 1
  }
  expect(said).toEqual({
    Monitored: 9870,
    'Excluded by rule: hostname contains printer': 38,
    'Excluded by rule: MAC vendor is Axis Communications': 242,
    'Excluded by rule: IP range 10.10.30.0/24': 64,
  })

  // A device the customer excluded says so, and says it of any device no rule matches.
  const byYou = excludeDevices(s, [ROUTER])
  expect(rowOf(byYou, ROUTER)).toMatchObject({ status: 'you', statusText: 'Excluded by you' })
  expect(rowOf(byYou, 'dev-2')).toMatchObject({ status: 'monitored', statusText: 'Monitored' })
})

test('what the customer decided about a device comes before the rules', () => {
  const s = discovered()

  // Excluded by you as well as by a rule, the device reads as the customer's.
  expect(rowOf(excludeDevices(s, [PRINTER]), PRINTER)).toMatchObject({
    status: 'you', statusText: 'Excluded by you',
  })
  // Include on a device a rule excludes makes it an exception, so it reads Monitored, and Include
  // on a device the customer excluded takes it back.
  const exception = includeDevice(s, PRINTER)
  expect(rowOf(exception, PRINTER)).toMatchObject({ status: 'monitored', statusText: 'Monitored' })
  const takenBack = includeDevice(excludeDevices(s, [ROUTER]), ROUTER)
  expect(rowOf(takenBack, ROUTER)).toMatchObject({ status: 'monitored', statusText: 'Monitored' })
})

test('a device names the first rule in the list that matches it', () => {
  // "hq" is in the printers' names and in the router's, and the printers' rule comes first.
  const later = addExclusionRule(discovered(), 'hostname', 'hq')
  expect(rowOf(later, PRINTER).statusText).toBe('Excluded by rule: hostname contains printer')
  expect(rowOf(later, ROUTER)).toMatchObject({
    status: 'rule', statusText: 'Excluded by rule: hostname contains hq',
  })
  // With the first rule gone the printers go to the one after it.
  const first = removeExclusionRule(later, 'rule-1')
  expect(rowOf(first, PRINTER).statusText).toBe('Excluded by rule: hostname contains hq')
})

test('Show keeps monitored or excluded rows', () => {
  const s = discovered()
  const all = excludeRows(s, '', 'all')
  const monitored = excludeRows(s, '', 'monitored')
  const excluded = excludeRows(s, '', 'excluded')

  // The numbers beside the choices: the devices to monitor and the devices out of monitoring.
  expect(excludeShowCounts(s)).toEqual({ all: 10214, monitored: 9870, excluded: 344 })
  expect(monitored).toHaveLength(9870)
  expect(excluded).toHaveLength(344)
  expect(monitored.every((row) => row.status === 'monitored')).toBe(true)
  expect(excluded.every((row) => row.status === 'rule')).toBe(true)

  // Each keeps the rows of All it stands for, those very rows, in the order they were found.
  expect(monitored).toEqual(all.filter((row) => row.status === 'monitored'))
  expect(excluded).toEqual(all.filter((row) => row.status !== 'monitored'))
  expect(excluded[0]).toBe(all.find((row) => row.id === excluded[0].id))

  // The counts follow what the customer does, and are the numbers of the count line. Three
  // devices excluded by you are three more out, and one printer included is one back.
  const changed = includeDevice(excludeDevices(s, [ROUTER, 'dev-2', 'dev-3']), PRINTER)
  expect(excludeShowCounts(changed)).toEqual({ all: 10214, monitored: 9868, excluded: 346 })
  // That holds for a device a rule excludes that you excluded as well, and for a scan under way.
  for (const state of [s, changed, excludeDevices(s, [PRINTER]), midway()]) {
    const { found, monitored: toMonitor, excluded: out } = excludeCounts(state)
    expect(excludeShowCounts(state)).toEqual({ all: found, monitored: toMonitor, excluded: out })
  }
  // Each count is the number of rows its choice shows.
  for (const show of ['all', 'monitored', 'excluded'] as const) {
    expect(excludeRows(changed, '', show), show).toHaveLength(excludeShowCounts(changed)[show])
  }
})

test('Show and a search keep the rows that are both', () => {
  const s = discovered()
  // All 38 printers are excluded, so Monitored finds none of them.
  expect(excludeRows(s, 'printer', 'all')).toHaveLength(38)
  expect(excludeRows(s, 'printer', 'excluded')).toHaveLength(38)
  expect(excludeRows(s, 'printer', 'monitored')).toEqual([])

  // Include on one of them, and it is the one printer Monitored finds.
  const one = includeDevice(s, PRINTER)
  expect(excludeRows(one, 'printer', 'monitored').map((row) => row.id)).toEqual([PRINTER])
  expect(excludeRows(one, 'printer', 'excluded')).toHaveLength(37)
  expect(excludeShowCounts(one)).toEqual({ all: 10214, monitored: 9871, excluded: 343 })
})

test('a choice of Show that is none of the three is read as All', () => {
  const s = excludeDevices(discovered(), [ROUTER])
  const all = excludeRows(s, '', 'all')
  const printers = excludeRows(s, 'printer', 'all')

  // A select can hand over any text, and every object has names of its own, like "constructor".
  // The answers are compared as the very same array, so a failure does not print 10,214 rows.
  const odd = ['bogus', '', 'ALL', 'Excluded', 'excluded ', 'constructor', 'toString', '__proto__']
  for (const text of odd) {
    const show = text as ExcludeShow
    expect(excludeRows(s, '', show) === all, `"${text}" with no search`).toBe(true)
    expect(excludeRows(s, 'printer', show) === printers, `"${text}" with a search`).toBe(true)
  }
  for (const show of [undefined, null, 7] as unknown as ExcludeShow[]) {
    expect(excludeRows(s, '', show) === all, `${show}`).toBe(true)
  }
  // The choices that are there still keep their rows.
  expect(excludeRows(s, '', 'excluded')).toHaveLength(345)
})

test('search looks in hostname, IP and vendor and model, in any case', () => {
  const s = discovered()
  const all = excludeRows(s, '', 'all')
  const ids = (text: string) => excludeRows(s, text, 'all').map((row) => row.id)

  expect(ids('ny-nyc-hq01-rtr1')).toEqual([ROUTER]) // the hostname
  expect(ids('Ny-Nyc-HQ01-rTr1')).toEqual([ROUTER]) // in any case
  expect(ids('10.10.24.1')[0]).toBe(ROUTER) // the IP address
  expect(ids('isr4451-x')[0]).toBe(ROUTER) // the model
  expect(ids('CISCO')[0]).toBe(ROUTER) // the vendor
  expect(ids('cisco isr4451')[0]).toBe(ROUTER) // the vendor and the model, as the column reads

  // Each answer holds the rows with the text in one of the three columns, and no other.
  for (const text of ['kiosk', '10.64.60.2', 'cisco isr', 'axis', 'LaserJet', 'x']) {
    const lower = text.toLowerCase()
    const has = (row: ExcludeRow) =>
      [row.hostname, row.ip, row.vendorModel].some((column) => column.toLowerCase().includes(lower))
    expect(excludeRows(s, text, 'all').length, text).toBeGreaterThan(0)
    expect(excludeRows(s, text, 'all'), text).toEqual(all.filter(has))
  }
})

test('a search is trimmed, and finds text within one column and not in the status', () => {
  // The first device is excluded by you, so its status reads "Excluded by you".
  const s = excludeDevices(discovered(), [ROUTER])
  const ids = (text: string) => excludeRows(s, text, 'all').map((row) => row.id)

  expect(excludeRows(s, '   ', 'all')).toHaveLength(10214)
  expect(excludeRows(s, '  kiosk ', 'all')).toEqual(excludeRows(s, 'kiosk', 'all'))
  expect(excludeRows(s, 'no such device', 'all')).toEqual([])
  // It does not run from one column into the next: the name ends in RTR1, the IP address starts
  // 10.10 and ends .1, and the vendor that follows it starts Cisco.
  expect(ids('RTR1 10.10')).toEqual([])
  expect(ids('RTR110.10')).toEqual([])
  expect(ids('10.10.24.1 Cisco')).toEqual([])
  expect(ids('10.10.24.1Cisco')).toEqual([])
  // Only those three columns are searched, and the status is not one of them.
  expect(rowOf(s, ROUTER).statusText).toBe('Excluded by you')
  expect(rowOf(s, PRINTER).statusText).toBe('Excluded by rule: hostname contains printer')
  for (const text of ['excluded by', 'by you', 'monitored', 'hostname contains']) {
    expect(ids(text), text).toEqual([])
  }
})

test('the same question gives the same array', () => {
  const s = discovered()
  const all = excludeRows(s, '', 'all')
  const kiosks = excludeRows(s, 'kiosk', 'all')
  const excluded = excludeRows(s, '', 'excluded')

  expect(excludeRows(s, '', 'all')).toBe(all)
  expect(excludeRows(s, 'kiosk', 'all')).toBe(kiosks)
  expect(excludeRows(s, '', 'excluded')).toBe(excluded)
  expect(excludeShowCounts(s)).toBe(excludeShowCounts(s))
  // The rows are the same objects whatever the choice, and a search that means the same is the same
  // answer.
  expect(kiosks[0]).toBe(all.find((row) => row.id === kiosks[0].id))
  expect(excludeRows(s, ' KIOSK ', 'all')).toBe(kiosks)
  expect(excludeRows(s, '  ', 'all')).toBe(all)

  // A new state is a new answer, even when it would read the same, and the old state's stays.
  const next = { ...s }
  expect(excludeRows(next, '', 'all')).not.toBe(all)
  expect(excludeRows(next, '', 'all')).toEqual(all)
  expect(excludeShowCounts(next)).not.toBe(excludeShowCounts(s))
  expect(excludeRows(s, '', 'all')).toBe(all)
  expect(excludeRows(s, 'kiosk', 'all')).toBe(kiosks)

  // Typing a search a key at a time makes an answer for each key, and the latest ones are kept.
  const typed = ['k', 'ki', 'kio', 'kios', 'kiosk'].map((text) => excludeRows(s, text, 'all'))
  expect(typed[4]).toBe(kiosks)
  expect(excludeRows(s, 'kios', 'all')).toBe(typed[3])
  expect(excludeRows(s, '', 'excluded')).toBe(excluded)

  // A choice on a state makes a new state, with a table of its own.
  const changed = excludeDevices(s, [ROUTER])
  expect(excludeRows(changed, '', 'excluded')).toHaveLength(345)
  expect(excludeRows(s, '', 'excluded')).toBe(excluded)
})

test('keeps the last answers of a state and not every one', () => {
  const s = discovered()
  const first = excludeRows(s, 'a', 'all')
  const second = excludeRows(s, 'b', 'all')
  for (let i = 0; i < 7; i++) excludeRows(s, `c${i}`, 'all') // 9 answers in all, and 8 are kept

  expect(excludeRows(s, 'b', 'all')).toBe(second)
  expect(excludeRows(s, 'a', 'all')).not.toBe(first)
  expect(excludeRows(s, 'a', 'all')).toEqual(first)
})

// The devices a scheduled discovery finds after go live. Until the customer decides about one it is only
// in the review list, with no row here. An added one is a row that says Monitored, and an ignored one a
// row that says Excluded by you, which step 4 can include again like any other device the customer
// excluded.
const [LINKWAVE_A, LINKWAVE_B] = LINKWAVE_IDS

test('ignoring a new device excludes it: step 4 lists it as Excluded by you', () => {
  const waiting = eventFound()
  const s = ignoreScheduled(waiting, LINKWAVE_IDS)

  expect(excludeRows(waiting, '', 'all')).toHaveLength(10214) // the 14 are in the review list, not here
  expect(rowOf(s, LINKWAVE_A)).toEqual({
    id: 'dev-9883',
    hostname: 'LW-AX3000-7F2C',
    ip: '10.10.40.12',
    vendorModel: 'Linkwave AX3000',
    status: 'you',
    statusText: 'Excluded by you',
  })
  expect(rowOf(s, LINKWAVE_B).statusText).toBe('Excluded by you')
  // Found after the 10,214 of discovery, so last in the table; not monitored, so under Excluded.
  expect(excludeRows(s, '', 'all').slice(-2).map((row) => row.id)).toEqual(LINKWAVE_IDS)
  expect(excludeRows(s, '', 'excluded').slice(-2).map((row) => row.id)).toEqual(LINKWAVE_IDS)
  expect(excludeRows(s, '', 'monitored')).toHaveLength(9870)
  expect(excludeRows(s, 'lw-ax3000', 'all')).toHaveLength(2)
  expect(excludeShowCounts(s)).toEqual({ all: 10216, monitored: 9870, excluded: 346 })
  expect(excludeCounts(s)).toEqual({ found: 10216, monitored: 9870, excluded: 346 })
})

test("an ignored device included in step 4 is monitored and stays out of the review list: step 4's row says Monitored", () => {
  const ignored = ignoreScheduled(eventFound(), LINKWAVE_IDS)
  const s = includeDevice(ignored, LINKWAVE_A)

  expect(rowOf(s, LINKWAVE_A)).toMatchObject({ status: 'monitored', statusText: 'Monitored' })
  expect(rowOf(s, LINKWAVE_B).statusText).toBe('Excluded by you')
  expect(excludeShowCounts(s)).toEqual({ all: 10216, monitored: 9871, excluded: 345 })
  expect(pendingDevices(s).map(({ device }) => device.id)).not.toContain(LINKWAVE_A)
  // It is a device found like any other, so the customer can exclude it again.
  expect(rowOf(excludeDevices(s, [LINKWAVE_A]), LINKWAVE_A).statusText).toBe('Excluded by you')
})

test('added new devices are rows that say Monitored', () => {
  const s = addScheduled(eventFound(), DC_IDS)

  expect(rowOf(s, DC_IDS[0])).toMatchObject({ hostname: 'NJ-SEC-DC02-SW421', statusText: 'Monitored' })
  expect(excludeShowCounts(s)).toEqual({ all: 10223, monitored: 9879, excluded: 344 })
})

// An ignored device stays excluded when discovery is started again, as the exclusions of step 4 do.
test('a new device ignored stays excluded in a later discovery', () => {
  const s = skipDiscovery(startDiscovery(ignoreScheduled(eventFound(), LINKWAVE_IDS)))

  expect(rowOf(s, LINKWAVE_A).statusText).toBe('Excluded by you')
  expect(excludeShowCounts(s)).toEqual({ all: 10216, monitored: 9870, excluded: 346 })
})

// Several setups. A device is monitored by one setup at most, so step 4 shows a device another
// setup monitors as that setup's (monitoredElsewhere), whatever this setup's rules say of it, and
// it counts as excluded here. Production is the setup added first and the Lab the second.
const LAB_SETUP = 'Acme Retail – Lab'
const PRODUCTION_SETUP = 'Acme Retail – Production'

// Production as the presenter's sample leaves it: live over the three /16 ranges, with the lab's
// 10.10.30.0/24 among its exclusion rules.
const production = (): NetworkAgentState => liveOver()

// The Lab: live over 10.10.30.0/24 with no rule, so it monitors the 64 devices Production excludes.
const lab = (): NetworkAgentState => ({
  ...withoutRules(liveOver('10.10.30.0/24')), id: 'setup-2', name: LAB_SETUP,
})

const accountOf = (...setups: NetworkAgentState[]): NetworkAgentAccount => ({
  setups, pickedId: setups[0].id, nextSetupSeq: setups.length + 1, localProfiles: {},
})

// How many rows say each thing in the Status column.
function saidBy(rows: ReadonlyArray<ExcludeRow>): Record<string, number> {
  const said: Record<string, number> = {}
  for (const { statusText } of rows) said[statusText] = (said[statusText] ?? 0) + 1
  return said
}

test("Production's step 4 shows the lab devices as Monitored by Acme Retail – Lab", () => {
  const a = accountOf(production(), lab())
  const elsewhere = monitoredElsewhere(a, 'setup-1')
  const rows = excludeRows(a.setups[0], '', 'all', elsewhere)

  // The lab's 64 devices are the Lab's, though Production's own rule excludes them too. Every other
  // row reads as it did before.
  expect(saidBy(rows)).toEqual({
    Monitored: 9870,
    'Excluded by rule: hostname contains printer': 38,
    'Excluded by rule: MAC vendor is Axis Communications': 242,
    [`Monitored by ${LAB_SETUP}`]: 64,
  })
  const theirs = rows.filter((row) => row.status === 'elsewhere')
  expect(idsOf(theirs).sort()).toEqual(idsOf(foundDevices(a.setups[1])).sort())
  expect(rowOf(a.setups[0], LAB, elsewhere)).toMatchObject({
    id: LAB, status: 'elsewhere', statusText: 'Monitored by Acme Retail – Lab',
  })
  // The rows are in the order the devices were found, the lab's among them.
  expect(idsOf(rows)).toEqual(idsOf(foundDevices(a.setups[0])))
})

test("a device another setup monitors reads as that setup's whatever this setup says of it", () => {
  const elsewhere = new Map([[ROUTER, LAB_SETUP], [PRINTER, LAB_SETUP], [LAB, PRODUCTION_SETUP]])
  // Here a rule excludes the printer and the lab device, and the customer excluded the router.
  const s = excludeDevices(discovered(), [ROUTER])

  expect(rowOf(s, ROUTER)).toMatchObject({ status: 'you' })
  expect(rowOf(s, ROUTER, elsewhere)).toMatchObject({
    status: 'elsewhere', statusText: `Monitored by ${LAB_SETUP}`,
  })
  expect(rowOf(s, PRINTER, elsewhere).statusText).toBe(`Monitored by ${LAB_SETUP}`)
  // Each is named for the setup that has it. An exception to the rules is the other setup's too.
  expect(rowOf(s, LAB, elsewhere).statusText).toBe(`Monitored by ${PRODUCTION_SETUP}`)
  expect(rowOf(includeDevice(s, PRINTER), PRINTER, elsewhere).status).toBe('elsewhere')
  // A device it does not have is as it was.
  expect(rowOf(s, 'dev-2', elsewhere)).toMatchObject({ status: 'monitored' })
  expect(rowOf(s, CAMERA, elsewhere).statusText).toBe(
    'Excluded by rule: MAC vendor is Axis Communications',
  )
})

test('devices another setup monitors count as excluded', () => {
  // Production, added first, does not exclude the lab: it monitors all 10,214 devices it finds, the
  // lab's 64 among them, so the Lab has its own 64 as Production's.
  const ruleless = removeExclusionRule(production(), 'rule-3')
  const a = accountOf(ruleless, lab())
  const l = a.setups[1]
  const elsewhere = monitoredElsewhere(a, 'setup-2')

  expect(excludeShowCounts(l)).toEqual({ all: 64, monitored: 64, excluded: 0 })
  expect(excludeShowCounts(l, elsewhere)).toEqual({ all: 64, monitored: 0, excluded: 64 })
  expect(excludeRows(l, '', 'monitored', elsewhere)).toEqual([])
  expect(excludeRows(l, '', 'excluded', elsewhere)).toHaveLength(64)
  expect(saidBy(excludeRows(l, '', 'all', elsewhere))).toEqual({
    [`Monitored by ${PRODUCTION_SETUP}`]: 64,
  })

  // Production's own step 4 in the sample: the 64 are among its 344 excluded, and Monitored holds
  // none of them.
  const sample = accountOf(production(), lab())
  const [p] = sample.setups
  const own = monitoredElsewhere(sample, 'setup-1')
  expect(excludeShowCounts(p, own)).toEqual({ all: 10214, monitored: 9870, excluded: 344 })
  expect(excludeRows(p, '', 'monitored', own).some((row) => row.id === LAB)).toBe(false)
  expect(excludeRows(p, 'NY-NYC-LAB', 'excluded', own)).toHaveLength(64)
})

test('a device the other setup excludes is like any other', () => {
  // Production monitors the lab's devices but one, which its customer excluded. The Lab has that one
  // free to monitor, and the other 63 as Production's.
  const freed = excludeDevices(removeExclusionRule(production(), 'rule-3'), [LAB])
  const a = accountOf(freed, lab())
  const l = a.setups[1]
  const elsewhere = monitoredElsewhere(a, 'setup-2')

  expect(rowOf(l, LAB, elsewhere)).toMatchObject({ status: 'monitored', statusText: 'Monitored' })
  expect(excludeShowCounts(l, elsewhere)).toEqual({ all: 64, monitored: 1, excluded: 63 })
  expect(idsOf(excludeRows(l, '', 'monitored', elsewhere))).toEqual([LAB])
})

// The devices another setup monitors come from the account and not from the state, so a state's
// table depends on them: the same state asked with another map has other rows.
test('the table is kept for the state and for the map of devices another setup monitors', () => {
  const s = discovered()
  const elsewhere = new Map([[ROUTER, LAB_SETUP]])
  const rows = excludeRows(s, '', 'all', elsewhere)

  expect(excludeRows(s, '', 'all', elsewhere)).toBe(rows)
  expect(excludeRows(s, 'rtr', 'all', elsewhere)).toBe(excludeRows(s, 'rtr', 'all', elsewhere))
  expect(excludeShowCounts(s, elsewhere)).toBe(excludeShowCounts(s, elsewhere))
  expect(excludeShowCounts(s, elsewhere)).toEqual({ all: 10214, monitored: 9869, excluded: 345 })

  // Another map is a table of its own, and so is no map. None of them changes another's rows.
  const other = new Map([[PRINTER, PRODUCTION_SETUP]])
  expect(excludeRows(s, '', 'all', other)).not.toBe(rows)
  expect(excludeRows(s, '', 'all')).not.toBe(rows)
  expect(excludeShowCounts(s, other)).toEqual({ all: 10214, monitored: 9870, excluded: 344 })
  expect(excludeShowCounts(s)).toEqual({ all: 10214, monitored: 9870, excluded: 344 })
  expect(rowOf(s, ROUTER).statusText).toBe('Monitored')
  expect(rowOf(s, ROUTER, elsewhere).statusText).toBe(`Monitored by ${LAB_SETUP}`)
  expect(excludeRows(s, '', 'all', elsewhere)).toBe(rows)

  // An empty map is no devices elsewhere, so it reads as no map does.
  expect(excludeRows(s, '', 'all', new Map())).toEqual(excludeRows(s, '', 'all'))
})

test('the monitored ids are those of the rows that say Monitored', () => {
  const s = discovered()
  const elsewhere = new Map([[ROUTER, LAB_SETUP], [PRINTER, LAB_SETUP]])

  const own = monitoredIds(s)
  expect(own.size).toBe(9870)
  expect(own.has(ROUTER)).toBe(true)
  expect(own.has(PRINTER)).toBe(false)
  // A device another setup monitors is not this setup's to select, whatever else is said of it.
  const ids = monitoredIds(s, elsewhere)
  expect(ids.size).toBe(9869)
  expect(ids.has(ROUTER)).toBe(false)
  expect(ids.has('dev-2')).toBe(true)
  expect(ids).toEqual(new Set(idsOf(excludeRows(s, '', 'monitored', elsewhere))))

  // Worked out once for the state and the map, like the rows.
  expect(monitoredIds(s, elsewhere)).toBe(ids)
  expect(monitoredIds(s)).toBe(own)
  expect(monitoredIds(s, new Map(elsewhere))).not.toBe(ids)
})
