import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_NEVER_SCAN, SAMPLE_TARGETS_TEXT } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { PAGE_SIZE, effectiveMonitoring, pageOf } from './deviceRows'
import { devicesPolledBy } from './deviceStatus'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  chosenIds, excludeLineCounts, excludeRows, excludeShowCounts, monitoredIds, movedIds, pingOnlyIds,
  selectableIds, selectionActions,
} from './excludeRows'
import { NOT_CHOSEN } from './excludeRows'
import type { ExcludeRow, ExcludeShow } from './excludeRows'
import {
  addExclusionRule, excludeCounts, excludeDevices, includeDevice, removeExclusionRule,
} from './exclusions'
import { fillSampleMonitor } from './monitor'
import { setOverride } from './polling'
import { addScheduled, ignoreScheduled, pendingDevices, triggerScheduledDiscovery } from './scheduled'
import { cutSecretAccess } from './secretAccess'
import { startSetup } from './setup'
import { CANT_IDENTIFY, UNIDENTIFIED_DEVICES } from './unidentified'
import { alsoMonitoredBy, OUTSIDE_AGENT } from './sharedDevices'
import {
  DC_IDS, LINKWAVE_IDS, accountOf, connectInRegion, filledSample, idsOf, labLive, liveOver,
  nameOf, secretLive, testCluster, withCluster,
} from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2, with its two
// exclusion rules (filledSample adds step 4's two to the fill): rule-1 and rule-2, so the rule these
// tests add is rule-3.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,156 devices are found (the lab's 64, on the
// Never scan list, are not), 280 of them excluded by the sample's two rules.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// Production as the presenter's sample leaves it: live over the three /16 ranges, with the lab's
// 10.10.30.0/24 on its Never scan list, as the fill puts it (liveOver() clears the list unless it is
// given one).
const production = (): NetworkAgentState => liveOver(SAMPLE_TARGETS_TEXT, SAMPLE_NEVER_SCAN)

// The state after the trigger: the scheduled discovery has found its 14 devices over Production, and
// nobody has decided about any of them yet.
const eventFound = (): NetworkAgentState => triggerScheduledDiscovery(production())

// The same demo 30 ticks into discovery: the offices and data centers are found, not the stores.
function midway(): NetworkAgentState {
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < 30; i++) s = advanceDiscovery(s)
  return s
}

// A device each of the sample's rules excludes: the first of the 38 printers and of the 242 Axis
// cameras, and a device of the lab, whose 64 devices are on the Never scan list and so are never found.
// The first device found is one nothing excludes.
const ROUTER = 'dev-1'
const PRINTER = 'dev-9885'
const CAMERA = 'dev-9923'
const LAB = 'dev-10165'

// The row of one device in the full table, as it reads with the devices other agents monitor too
// (none unless a test gives them).
function rowOf(
  s: NetworkAgentState,
  id: string,
  alsoBy?: ReadonlyMap<string, string>,
): ExcludeRow {
  const row = excludeRows(s, '', 'all', alsoBy).find((r) => r.id === id)
  if (row === undefined) throw new Error(`The table has no row for ${id}`)
  return row
}

test('one row per device found, in found order, and then one per device that answers only ping', () => {
  const s = discovered()
  const all = excludeRows(s, '', 'all')
  const found = foundDevices(s)

  expect(all).toHaveLength(10156 + 542)
  const rows = all.slice(0, 10156)
  expect(rows.map((row) => row.id)).toEqual(found.map((device) => device.id))
  expect(all.slice(10156).every((row) => row.kind === 'ping-responder')).toBe(true)
  expect(rows.every((row) => row.kind === 'snmp')).toBe(true)
  expect(rows[0]).toEqual({
    id: 'dev-1',
    hostname: 'NY-NYC-HQ01-RTR1',
    ip: '10.10.24.1',
    vendor: 'Cisco',
    model: 'ISR4451-X',
    kind: 'snmp',
    status: 'monitored',
    statusWord: 'Monitored',
    statusText: 'SNMP and ping',
    alsoBy: null,
    answeredTo: 'SNMPv3 user nr-poller',
    cluster: null,
    answersPing: true,
  })
  // The columns are the device's own, with its vendor and its model in a column each.
  const wrong = rows.filter((row, i) => {
    const device = found[i]
    return (
      row.hostname !== device.hostname ||
      row.ip !== device.ip ||
      row.vendor !== device.vendor ||
      row.model !== device.model
    )
  })
  expect(wrong).toEqual([])
})

test('lists only the devices found so far, none before discovery starts', () => {
  const before = sampleReady()
  expect(excludeRows(before, '', 'all')).toEqual([])
  expect(excludeShowCounts(before)).toEqual({
    all: 0, monitored: 0, excluded: 0, shared: 0, 'ping-only': 0,
  })

  // Part of the way in, some devices are found and discovery is not done.
  const s = midway()
  const found = foundDevices(s)
  expect(found.length).toBeGreaterThan(0)
  expect(found.length).toBeLessThan(10156)
  // The devices that answer only ping found so far follow them.
  const responders = excludeRows(s, '', 'ping-only')
  expect(responders.length).toBeGreaterThan(0)
  expect(responders.length).toBeLessThan(542)
  expect(excludeRows(s, '', 'all').map((row) => row.id))
    .toEqual([...found.map((d) => d.id), ...responders.map((row) => row.id)])
  expect(excludeShowCounts(s).all).toBe(found.length + responders.length)
})

test("the rows page 50 at a time with round 1's pageOf, whatever Show keeps", () => {
  const s = discovered()
  const rows = excludeRows(s, '', 'all')
  expect(PAGE_SIZE).toBe(50)

  expect(pageOf(rows, 1)).toMatchObject({ page: 1, pages: 214, from: 1, to: 50 })
  const last = pageOf(rows, 214)
  expect(last).toMatchObject({ from: 10651, to: 10698 })
  expect(last.rows).toEqual(rows.slice(10650))
  // The pages are those of the rows kept: the 286 excluded devices and the 542 that answer only ping and
  // nobody chose, which read Excluded too, are 828 rows, 17 pages, the last of 28 rows.
  expect(pageOf(excludeRows(s, '', 'excluded'), 17)).toMatchObject({ pages: 17, from: 801, to: 828 })
})

test("statuses read as the spec's", () => {
  const s = discovered()

  expect(rowOf(s, ROUTER)).toMatchObject({ status: 'monitored', statusText: 'SNMP and ping' })
  // A device of each of the sample's two rules, each naming its rule.
  expect(rowOf(s, PRINTER)).toMatchObject({
    hostname: 'printer-hq-01',
    status: 'rule',
    statusText: 'Excluded by rule: hostname contains printer',
  })
  expect(rowOf(s, CAMERA)).toMatchObject({
    status: 'rule',
    statusText: 'Excluded by rule: MAC vendor Axis Communications',
  })
  // The lab is on the Never scan list, so its devices are never found and have no row at all.
  expect(excludeRows(s, '', 'all').some((row) => row.id === LAB)).toBe(false)
  expect(excludeRows(s, '10.10.30.', 'all')).toEqual([])

  // Every row says one of five things: SNMP and ping for 9,870, the rules' 38 and 242, the error for the 6
  // devices discovery cannot identify, and the reason of the 542 devices that answer only ping.
  const said: Record<string, number> = {}
  for (const { statusText } of excludeRows(s, '', 'all')) {
    said[statusText] = (said[statusText] ?? 0) + 1
  }
  expect(said).toEqual({
    'SNMP and ping': 9870,
    [NOT_CHOSEN]: 542,
    'Excluded by rule: hostname contains printer': 38,
    'Excluded by rule: MAC vendor Axis Communications': 242,
    [CANT_IDENTIFY]: 6,
  })

  // A device the customer excluded says so, and says it of any device no rule matches.
  const byYou = excludeDevices(s, [ROUTER])
  expect(rowOf(byYou, ROUTER)).toMatchObject({ status: 'you', statusText: 'Excluded by you' })
  expect(rowOf(byYou, 'dev-2')).toMatchObject({ status: 'monitored', statusText: 'SNMP and ping' })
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
  expect(rowOf(exception, PRINTER)).toMatchObject({ status: 'monitored', statusText: 'SNMP and ping' })
  const takenBack = includeDevice(excludeDevices(s, [ROUTER]), ROUTER)
  expect(rowOf(takenBack, ROUTER)).toMatchObject({ status: 'monitored', statusText: 'SNMP and ping' })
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
  expect(excludeShowCounts(s)).toEqual({ all: 10698, monitored: 9870, excluded: 828, shared: 0, 'ping-only': 542 })
  expect(monitored).toHaveLength(9870)
  expect(excluded).toHaveLength(828)
  expect(monitored.every((row) => row.status === 'monitored')).toBe(true)
  // The excluded are those a rule or a missing profile takes, and the 542 that answer only ping.
  expect(excluded.every((row) => row.statusWord === 'Excluded')).toBe(true)

  // Each keeps the rows of All it stands for, those very rows, in the order they were found.
  expect(monitored).toEqual(all.filter((row) => row.status === 'monitored'))
  expect(excluded).toEqual(all.filter((row) => row.statusWord === 'Excluded'))
  expect(excluded[0]).toBe(all.find((row) => row.id === excluded[0].id))

  // The counts follow what the customer does, and are the numbers of the count line. Three
  // devices excluded by you are three more out, and one printer included is one back.
  const changed = includeDevice(excludeDevices(s, [ROUTER, 'dev-2', 'dev-3']), PRINTER)
  expect(excludeShowCounts(changed)).toEqual({
    all: 10698, monitored: 9868, excluded: 830, shared: 0, 'ping-only': 542,
  })
  // That holds for a device a rule excludes that you excluded as well, and for a scan under way.
  for (const state of [s, changed, excludeDevices(s, [PRINTER]), midway()]) {
    const { found, monitored: toMonitor, excluded: out } = excludeCounts(state)
    const answerPing = excludeRows(state, '', 'ping-only').length
    expect(excludeShowCounts(state)).toEqual({
      all: found + answerPing, monitored: toMonitor, excluded: out + answerPing, shared: 0, 'ping-only': answerPing,
    })
  }
  // Each count is the number of rows its choice shows.
  for (const show of ['all', 'monitored', 'excluded', 'shared', 'ping-only'] as const) {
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
  expect(excludeShowCounts(one)).toEqual({ all: 10698, monitored: 9871, excluded: 827, shared: 0, 'ping-only': 542 })
})

test('a choice of Show that is none of the four is read as All', () => {
  const s = excludeDevices(discovered(), [ROUTER])
  const all = excludeRows(s, '', 'all')
  const printers = excludeRows(s, 'printer', 'all')

  // A select can hand over any text, and every object has names of its own, like "constructor".
  // The answers are compared as the very same array, so a failure does not print 10,698 rows.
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
  expect(excludeRows(s, '', 'excluded')).toHaveLength(829)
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
      [row.hostname, row.ip, `${row.vendor} ${row.model}`].some((column) => column.toLowerCase().includes(lower))
    expect(excludeRows(s, text, 'all').length, text).toBeGreaterThan(0)
    expect(excludeRows(s, text, 'all'), text).toEqual(all.filter(has))
  }
})

test('a search is trimmed, and finds text within one column and not in the status', () => {
  // The first device is excluded by you, so its status reads "Excluded by you".
  const s = excludeDevices(discovered(), [ROUTER])
  const ids = (text: string) => excludeRows(s, text, 'all').map((row) => row.id)

  expect(excludeRows(s, '   ', 'all')).toHaveLength(10156 + 542)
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
  expect(excludeRows(changed, '', 'excluded')).toHaveLength(829)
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

  expect(excludeRows(waiting, '', 'all')).toHaveLength(10156 + 542) // the 14 are in the review list, not here
  expect(rowOf(s, LINKWAVE_A)).toEqual({
    id: 'dev-9883',
    hostname: 'LW-AX3000-7F2C',
    ip: '10.10.40.12',
    vendor: 'Linkwave',
    model: 'AX3000',
    kind: 'snmp',
    status: 'you',
    statusWord: 'Excluded',
    statusText: 'Excluded by you',
    alsoBy: null,
    answeredTo: 'SNMPv2c community 1',
    cluster: null,
    answersPing: true,
  })
  expect(rowOf(s, LINKWAVE_B).statusText).toBe('Excluded by you')
  // Found after the 10,156 of discovery, so the last of the devices that answer SNMP, ahead of the 542
  // that answer only ping; not monitored, so under Excluded.
  expect(excludeRows(s, '', 'all').slice(10156, 10158).map((row) => row.id)).toEqual(LINKWAVE_IDS)
  expect(excludeRows(s, '', 'excluded').filter((row) => row.kind === 'snmp').slice(-2).map((row) => row.id))
    .toEqual(LINKWAVE_IDS)
  expect(excludeRows(s, '', 'monitored')).toHaveLength(9870)
  expect(excludeRows(s, 'lw-ax3000', 'all')).toHaveLength(2)
  expect(excludeShowCounts(s)).toEqual({ all: 10700, monitored: 9870, excluded: 830, shared: 0, 'ping-only': 542 })
  expect(excludeCounts(s)).toEqual({ found: 10158, monitored: 9870, excluded: 288 })
})

test("an ignored device included in step 4 is monitored and stays out of the review list: step 4's row says Monitored", () => {
  const ignored = ignoreScheduled(eventFound(), LINKWAVE_IDS)
  const s = includeDevice(ignored, LINKWAVE_A)

  expect(rowOf(s, LINKWAVE_A)).toMatchObject({ status: 'monitored', statusText: 'SNMP and ping' })
  expect(rowOf(s, LINKWAVE_B).statusText).toBe('Excluded by you')
  expect(excludeShowCounts(s)).toEqual({ all: 10700, monitored: 9871, excluded: 829, shared: 0, 'ping-only': 542 })
  expect(pendingDevices(s).map(({ device }) => device.id)).not.toContain(LINKWAVE_A)
  // It is a device found like any other, so the customer can exclude it again.
  expect(rowOf(excludeDevices(s, [LINKWAVE_A]), LINKWAVE_A).statusText).toBe('Excluded by you')
})

test('added new devices are rows that say SNMP and ping', () => {
  const s = addScheduled(eventFound(), DC_IDS)

  expect(rowOf(s, DC_IDS[0])).toMatchObject({ hostname: 'NJ-SEC-DC02-SW421', statusText: 'SNMP and ping' })
  expect(excludeShowCounts(s)).toEqual({ all: 10707, monitored: 9879, excluded: 828, shared: 0, 'ping-only': 542 })
})

// An ignored device stays excluded when discovery is started again, as the exclusions of step 4 do.
test('a new device ignored stays excluded in a later discovery', () => {
  const s = skipDiscovery(startDiscovery(ignoreScheduled(eventFound(), LINKWAVE_IDS)))

  expect(rowOf(s, LINKWAVE_A).statusText).toBe('Excluded by you')
  expect(excludeShowCounts(s)).toEqual({ all: 10700, monitored: 9870, excluded: 830, shared: 0, 'ping-only': 542 })
})

// Several setups. A device that more than one setup monitors is monitored in each of them, and its
// row says who else monitors it (alsoMonitoredBy gives the map). Production is the setup added
// first and the Lab the second; Production also shares its 2 devices that an agent outside the
// setups polls.
const LAB_SETUP = 'Acme Retail – Lab'
const PRODUCTION_SETUP = 'Acme Retail – Production'

// HQ01's four core switches, which Production and the Lab both monitor, and the 2 routers an agent
// outside the setups polls too.
const SWITCHES = ['dev-9', 'dev-10', 'dev-11', 'dev-12']


// How many rows say each thing in the Status column.
function saidBy(rows: ReadonlyArray<ExcludeRow>): Record<string, number> {
  const said: Record<string, number> = {}
  for (const { statusText } of rows) said[statusText] = (said[statusText] ?? 0) + 1
  return said
}

test('a device another setup monitors too is monitored here, with who else does', () => {
  const a = accountOf(production(), labLive())
  const [p, l] = a.setups
  const rows = excludeRows(p, '', 'all', alsoMonitoredBy(a, 'setup-1'))

  // Production: the 4 switches are monitored, as the Lab's too, and so are the 2 routers an agent
  // outside polls. Every other row reads as it did before.
  expect(saidBy(rows)).toEqual({
    'SNMP and ping': 9864,
    [NOT_CHOSEN]: 542,
    [`Also monitored by ${LAB_SETUP}`]: 4,
    [`Also monitored by ${OUTSIDE_AGENT}`]: 2,
    'Excluded by rule: hostname contains printer': 38,
    'Excluded by rule: MAC vendor Axis Communications': 242,
    [CANT_IDENTIFY]: 6,
  })
  expect(rows.filter((row) => row.alsoBy !== null).every((row) => row.status === 'monitored'))
    .toBe(true)
  expect(rows.find((row) => row.id === 'dev-9')).toEqual({
    id: 'dev-9',
    hostname: 'NY-NYC-HQ01-SW1',
    ip: '10.10.24.9',
    vendor: 'Cisco',
    model: 'Catalyst 9300-48P',
    status: 'monitored',
    statusWord: 'Monitored',
    statusText: `Also monitored by ${LAB_SETUP}`,
    alsoBy: LAB_SETUP,
    kind: 'snmp',
    answeredTo: 'SNMPv3 user nr-poller',
    cluster: null,
    answersPing: true,
  })
  expect(rowOf(p, 'dev-2061', alsoMonitoredBy(a, 'setup-1')).alsoBy).toBe(OUTSIDE_AGENT)
  // The rows are in the order the devices were found, the shared ones among them.
  expect(idsOf(rows.slice(0, 10156))).toEqual(idsOf(foundDevices(p)))

  // The Lab: its 64 devices, which Production never scans, and the 4 switches, which Production monitors too.
  expect(saidBy(excludeRows(l, '', 'all', alsoMonitoredBy(a, 'setup-2')))).toEqual({
    'SNMP and ping': 64,
    [`Also monitored by ${PRODUCTION_SETUP}`]: 4,
  })
})

test('a device this setup excludes carries no warning', () => {
  // Production's customer excludes SW1: it reads Excluded by you, with no one named.
  const a = accountOf(excludeDevices(production(), ['dev-9']), labLive())
  const [p, l] = a.setups
  const own = alsoMonitoredBy(a, 'setup-1')

  expect(rowOf(p, 'dev-9', own)).toMatchObject({
    status: 'you', statusText: 'Excluded by you', alsoBy: null,
  })
  expect(rowOf(p, 'dev-10', own)).toMatchObject({ statusText: `Also monitored by ${LAB_SETUP}` })
  // The Lab's SW1 reads SNMP and ping: Production does not monitor it any longer, so nobody is named.
  expect(rowOf(l, 'dev-9', alsoMonitoredBy(a, 'setup-2'))).toMatchObject({
    status: 'monitored', statusText: 'SNMP and ping', alsoBy: null,
  })

  // A map that holds a device this setup does not monitor changes nothing for it: a customer's
  // exclusion, and a rule's, are what the row says.
  const held = new Map([
    [ROUTER, LAB_SETUP], [PRINTER, LAB_SETUP], [CAMERA, LAB_SETUP], [LAB, LAB_SETUP],
  ])
  const s = excludeDevices(discovered(), [ROUTER])
  expect(rowOf(s, ROUTER, held)).toMatchObject({
    status: 'you', statusText: 'Excluded by you', alsoBy: null,
  })
  expect(rowOf(s, PRINTER, held)).toMatchObject({
    status: 'rule', statusText: 'Excluded by rule: hostname contains printer', alsoBy: null,
  })
  // A device Production never scans has no row, whoever else monitors it.
  expect(excludeRows(s, '', 'all', held).some((row) => row.id === LAB)).toBe(false)
  expect(rowOf(includeDevice(s, PRINTER), PRINTER, held)).toMatchObject({
    status: 'monitored', statusText: `Also monitored by ${LAB_SETUP}`, alsoBy: LAB_SETUP,
  })
})

test("shared devices count as monitored, and Show's fourth choice keeps them", () => {
  const a = accountOf(production(), labLive())
  const [p, l] = a.setups
  const own = alsoMonitoredBy(a, 'setup-1')

  // The 6 are among the 9,870 to monitor: the count line and Monitored don't move.
  expect(excludeShowCounts(p, own)).toEqual({
    all: 10698, monitored: 9870, excluded: 828, shared: 6, 'ping-only': 542,
  })
  const shared = excludeRows(p, '', 'shared', own)
  expect(idsOf(shared)).toEqual([...SWITCHES, 'dev-2061', 'dev-2062'])
  expect(shared.every((row) => row.status === 'monitored' && row.alsoBy !== null)).toBe(true)
  // Each is one of Monitored's rows, those very rows.
  const monitored = excludeRows(p, '', 'monitored', own)
  expect(monitored).toHaveLength(9870)
  expect(shared.every((row) => monitored.includes(row))).toBe(true)
  // A search narrows it like any other choice.
  expect(idsOf(excludeRows(p, 'NJ-SEC-DC02', 'shared', own))).toEqual(['dev-2061', 'dev-2062'])

  // The Lab: its 68 devices are all to monitor, and the 4 switches are the shared ones.
  expect(excludeShowCounts(l, alsoMonitoredBy(a, 'setup-2'))).toEqual({
    all: 68, monitored: 68, excluded: 0, shared: 4, 'ping-only': 0,
  })
  expect(idsOf(excludeRows(l, '', 'shared', alsoMonitoredBy(a, 'setup-2')))).toEqual(SWITCHES)
  // Excluded holds no shared device, whichever setup asks.
  expect(excludeRows(p, '', 'excluded', own).some((row) => row.alsoBy !== null)).toBe(false)
  // With no one else, nothing is shared.
  expect(excludeRows(production(), '', 'shared')).toEqual([])
})

test('a device the other setup excludes is like any other', () => {
  // The Lab's customer excludes SW1. Production still monitors it, and no one else does.
  const a = accountOf(production(), excludeDevices(labLive(), ['dev-9']))
  const [p, l] = a.setups
  const own = alsoMonitoredBy(a, 'setup-1')

  expect(rowOf(p, 'dev-9', own)).toMatchObject({
    status: 'monitored', statusText: 'SNMP and ping', alsoBy: null,
  })
  expect(excludeShowCounts(p, own)).toEqual({
    all: 10698, monitored: 9870, excluded: 828, shared: 5, 'ping-only': 542,
  })
  // And the Lab, which excluded it, has one monitored device fewer.
  expect(excludeShowCounts(l, alsoMonitoredBy(a, 'setup-2'))).toEqual({
    all: 68, monitored: 67, excluded: 1, shared: 3, 'ping-only': 0,
  })
  expect(rowOf(l, 'dev-9', alsoMonitoredBy(a, 'setup-2')).statusText).toBe('Excluded by you')
})

// The devices other setups monitor come from the account and not from the state, so a state's
// table depends on them: the same state asked with another map has other rows.
test('the table is kept for the state and for the map of devices another setup monitors', () => {
  const s = discovered()
  const alsoBy = new Map([[ROUTER, LAB_SETUP]])
  const rows = excludeRows(s, '', 'all', alsoBy)

  expect(excludeRows(s, '', 'all', alsoBy)).toBe(rows)
  expect(excludeRows(s, 'rtr', 'all', alsoBy)).toBe(excludeRows(s, 'rtr', 'all', alsoBy))
  expect(excludeShowCounts(s, alsoBy)).toBe(excludeShowCounts(s, alsoBy))
  expect(excludeShowCounts(s, alsoBy)).toEqual({
    all: 10698, monitored: 9870, excluded: 828, shared: 1, 'ping-only': 542,
  })

  // Another map is a table of its own, and so is no map. None of them changes another's rows. A
  // map that holds only a device this state excludes shares nothing.
  const other = new Map([[PRINTER, PRODUCTION_SETUP]])
  expect(excludeRows(s, '', 'all', other)).not.toBe(rows)
  expect(excludeRows(s, '', 'all')).not.toBe(rows)
  expect(excludeShowCounts(s, other)).toEqual({
    all: 10698, monitored: 9870, excluded: 828, shared: 0, 'ping-only': 542,
  })
  expect(excludeShowCounts(s)).toEqual({ all: 10698, monitored: 9870, excluded: 828, shared: 0, 'ping-only': 542 })
  expect(rowOf(s, ROUTER).statusText).toBe('SNMP and ping')
  expect(rowOf(s, ROUTER, alsoBy).statusText).toBe(`Also monitored by ${LAB_SETUP}`)
  expect(excludeRows(s, '', 'all', alsoBy)).toBe(rows)

  // An empty map shares nothing, so it reads as no map does. The two are not told apart by being
  // the same object.
  expect(excludeRows(s, '', 'all', new Map())).toEqual(excludeRows(s, '', 'all'))
})

test('the monitored ids include the shared devices', () => {
  const s = discovered()
  const alsoBy = new Map([[ROUTER, LAB_SETUP], [PRINTER, LAB_SETUP]])

  const own = monitoredIds(s)
  expect(own.size).toBe(9870)
  expect(own.has(ROUTER)).toBe(true)
  expect(own.has(PRINTER)).toBe(false)
  // A shared device is this setup's too, to select and to exclude. A device it excludes is not,
  // whatever else a map says of it.
  const ids = monitoredIds(s, alsoBy)
  expect(ids.size).toBe(9870)
  expect(ids.has(ROUTER)).toBe(true)
  expect(ids.has(PRINTER)).toBe(false)
  expect(ids).toEqual(new Set(idsOf(excludeRows(s, '', 'monitored', alsoBy))))

  // Worked out once for the state and the map, like the rows.
  expect(monitoredIds(s, alsoBy)).toBe(ids)
  expect(monitoredIds(s)).toBe(own)
  expect(monitoredIds(s, new Map(alsoBy))).not.toBe(ids)

  // The real map of Production beside the Lab: its 4 switches and 2 outside routers are selectable.
  const a = accountOf(production(), labLive())
  const real = monitoredIds(a.setups[0], alsoMonitoredBy(a, 'setup-1'))
  expect(real.size).toBe(9870)
  expect(['dev-9', 'dev-12', 'dev-2061'].every((id) => real.has(id))).toBe(true)
})

// Phase 04 Task 3: a row says what its device answered to, its cluster, and whether it answers ping
// and SNMP, or only ping. The fill's discovery excludes none: the lab's 64 devices, on its Never scan
// list, are not found.
const fillDone = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(fillSampleMonitor(startSetup(initialState()))))
const hostRow = (s: NetworkAgentState, hostname: string): ExcludeRow =>
  excludeRows(s, '', 'all').find((r) => r.hostname === hostname)!
const withPingOnly = (s: NetworkAgentState, ...ids: string[]): NetworkAgentState => ({
  ...s, review: { ...s.review, pingOnly: ids },
})

test('a device shows the credential it answered to, never the community string', () => {
  expect(hostRow(fillDone(), 'NY-NYC-HQ01-RTR1')).toMatchObject({
    answeredTo: 'SNMPv3 user nr-poller', statusText: 'SNMP and ping', status: 'monitored',
    cluster: null, answersPing: true, kind: 'snmp',
  })
  expect(JSON.stringify(excludeRows(fillDone(), '', 'all'))).not.toContain('acme-ro-7Rq2')
  // A device that answers to a community says its place in the list, and every label reads like one.
  const labels = new Set(excludeRows(fillDone(), '', 'all').map((r) => r.answeredTo))
  expect(labels.has('SNMPv2c community 1')).toBe(true)
  for (const label of labels) expect(label === null || /^SNMPv(3 user \S+|2c community \d+)$/.test(label)).toBe(true)
})

test('a device in a cluster says which, and a device in none says null', () => {
  expect(excludeRows(fillDone(), '', 'all').every((r) => r.cluster === null)).toBe(true)
  const withDc = skipDiscovery(startDiscovery(withCluster(
    fillSampleMonitor(startSetup(initialState())),
    testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21'),
  )))
  expect(hostRow(withDc, 'TX-DAL-DC01-SW1').cluster).toBe('Data center')
  expect(hostRow(withDc, 'NY-NYC-HQ01-RTR1').cluster).toBeNull()
  // A device that answers only ping sits in a cluster by its address too (dev-10229 at 10.10.2.199).
  expect(excludeRows(withDc, '10.10.2.199', 'ping-only')[0]).toMatchObject({ id: 'dev-10229', cluster: 'Data center' })
})

test('moved by the customer, or by its profile', () => {
  const s = fillDone()
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  const moved = withPingOnly(s, rtr.id)
  expect(hostRow(moved, 'NY-NYC-HQ01-RTR1')).toMatchObject({
    status: 'ping-you', statusText: 'Ping only · moved by you', kind: 'snmp',
  })
  // A device moved is still monitored: in Monitored, not in Excluded.
  expect(excludeRows(moved, '', 'monitored').some((r) => r.id === rtr.id)).toBe(true)
  expect(excludeRows(moved, '', 'excluded').some((r) => r.id === rtr.id)).toBe(false)
  // A profile with SNMP off puts all its devices on ping only.
  const profileId = foundDevices(s).find((d) => d.id === rtr.id)!.profileId!
  const off = setOverride(s, profileId, 'snmp', 'off')
  expect(hostRow(off, 'NY-NYC-HQ01-RTR1')).toMatchObject({
    status: 'ping-profile', statusText: 'Ping only · its profile has SNMP off',
  })
  // The customer's own move is named before the profile's.
  expect(hostRow(withPingOnly(off, rtr.id), 'NY-NYC-HQ01-RTR1').statusText).toBe('Ping only · moved by you')
})

test("a device on a draft model's profile with SNMP off is ping only too", () => {
  const s = fillDone()
  const pdu = foundDevices(s).find((d) => d.draftModelId === 'voltrix-pdu-24')!
  // The Voltrix PDU has no standard profile yet: its draft model's id is its profile's.
  expect(pdu.profileId).toBeNull()
  expect(hostRow(s, pdu.hostname)).toMatchObject({ status: 'monitored', statusText: 'SNMP and ping' })
  const off = setOverride(s, 'voltrix-pdu-24', 'snmp', 'off')
  expect(hostRow(off, pdu.hostname)).toMatchObject({
    status: 'ping-profile', statusText: 'Ping only · its profile has SNMP off',
  })
  // The row and the one place that says how a device is polled agree.
  expect(effectiveMonitoring(off, pdu).mode).toBe('ping')
})

test('a device that answers only ping is listed, not monitored until chosen', () => {
  const s = fillDone()
  const responders = excludeRows(s, '', 'ping-only')
  expect(responders).toHaveLength(542)
  expect(responders[0]).toMatchObject({
    kind: 'ping-responder', answeredTo: null, statusText: NOT_CHOSEN, status: 'not-monitored',
    statusWord: 'Excluded', hostname: responders[0].ip, vendor: '', model: '', answersPing: true,
  })
  const added = withPingOnly(s, responders[0].id)
  expect(excludeRows(added, '', 'ping-only')[0]).toMatchObject({
    statusText: 'Ping only · added by you', status: 'ping-added', statusWord: 'Monitored',
  })
  // Chosen or not, all 542 stay in the list.
  expect(excludeRows(added, '', 'ping-only')).toHaveLength(542)
})

test('an excluded device stays excluded, ping only or not', () => {
  const s = fillDone()
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  const both = excludeDevices(withPingOnly(s, rtr.id), [rtr.id])
  expect(hostRow(both, 'NY-NYC-HQ01-RTR1')).toMatchObject({ status: 'you', statusText: 'Excluded by you' })
})

test("the two data center firewalls don't answer ping", () => {
  expect(hostRow(fillDone(), 'TX-DAL-DC01-FW1').answersPing).toBe(false)
  expect(hostRow(fillDone(), 'TX-DAL-DC01-SW1').answersPing).toBe(true)
})

// The Status column says Monitored or Excluded and nothing else, and the reason stays in `statusText`. A
// device that answers only ping and nobody chose says Excluded, with its reason.
test('the status word is Monitored or Excluded, whatever the reason', () => {
  const s = fillDone()
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  const word = (state: NetworkAgentState, id: string, alsoBy?: ReadonlyMap<string, string>) => {
    const { statusWord, statusText } = rowOf(state, id, alsoBy)
    return [statusWord, statusText]
  }
  expect(word(s, rtr.id)).toEqual(['Monitored', 'SNMP and ping'])
  expect(word(withPingOnly(s, rtr.id), rtr.id)).toEqual(['Monitored', 'Ping only · moved by you'])
  expect(word(setOverride(s, foundDevices(s).find((d) => d.id === rtr.id)!.profileId!, 'snmp', 'off'), rtr.id))
    .toEqual(['Monitored', 'Ping only · its profile has SNMP off'])
  expect(word(s, rtr.id, new Map([[rtr.id, LAB_SETUP]]))).toEqual(['Monitored', `Also monitored by ${LAB_SETUP}`])
  expect(word(excludeDevices(s, [rtr.id]), rtr.id)).toEqual(['Excluded', 'Excluded by you'])
  expect(word(addExclusionRule(s, 'hostname', 'rtr1'), rtr.id))
    .toEqual(['Excluded', 'Excluded by rule: hostname contains rtr1'])
  const [first, second] = excludeRows(s, '', 'ping-only')
  expect(word(s, first.id)).toEqual(['Excluded', NOT_CHOSEN])
  expect(word(withPingOnly(s, first.id), first.id)).toEqual(['Monitored', 'Ping only · added by you'])
  expect(word(addExclusionRule(withPingOnly(s, second.id), 'hostname', second.ip), second.id)[0]).toBe('Excluded')
  // Every row of the table has one of the two, and an excluded row is exactly one that says Excluded. The
  // fill excludes none of the devices that answer SNMP, so a rule takes some.
  const ruled = addExclusionRule(s, 'hostname', 'rtr1')
  const rows = excludeRows(ruled, '', 'all')
  expect(new Set(rows.map((row) => row.statusWord))).toEqual(new Set(['Monitored', 'Excluded']))
  expect(rows.filter((row) => row.statusWord === 'Excluded')).toEqual(excludeRows(ruled, '', 'excluded'))
})

test('the ids of the devices monitored with ping only are the moved, the profile\'s and the chosen', () => {
  const s = fillDone()
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  expect(pingOnlyIds(s).size).toBe(0)
  const moved = withPingOnly(s, rtr.id)
  expect([...pingOnlyIds(moved)]).toEqual([rtr.id])
  // A device another agent monitors too is still ping only: its words say who else monitors it.
  expect([...pingOnlyIds(moved, new Map([[rtr.id, LAB_SETUP]]))]).toEqual([rtr.id])
  const [first] = excludeRows(s, '', 'ping-only')
  expect([...pingOnlyIds(withPingOnly(s, first.id))]).toEqual([first.id])
  const off = setOverride(s, foundDevices(s).find((d) => d.id === rtr.id)!.profileId!, 'snmp', 'off')
  expect(pingOnlyIds(off).has(rtr.id)).toBe(true)
  // An excluded device is out, ping only or not.
  expect(pingOnlyIds(excludeDevices(moved, [rtr.id])).size).toBe(0)
})

test('also monitored by comes before the ping only texts', () => {
  const s = fillDone()
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  const moved = withPingOnly(s, rtr.id)
  expect(excludeRows(moved, '', 'all', new Map([[rtr.id, LAB_SETUP]])).find((r) => r.id === rtr.id))
    .toMatchObject({ statusText: `Also monitored by ${LAB_SETUP}`, alsoBy: LAB_SETUP, status: 'monitored' })
  // A chosen responder two setups monitor says so too; one nobody chose does not.
  const [first, second] = excludeRows(s, '', 'ping-only')
  const chosen = withPingOnly(s, first.id)
  const shared = new Map([[first.id, LAB_SETUP], [second.id, LAB_SETUP]])
  const rows = excludeRows(chosen, '', 'ping-only', shared)
  expect(rows[0].statusText).toBe(`Also monitored by ${LAB_SETUP}`)
  expect(rows[1].statusText).toBe(NOT_CHOSEN)
})

test('a device that answers only ping is excluded by a rule like any other', () => {
  const s = fillDone()
  const responder = (state: NetworkAgentState) =>
    excludeRows(state, '10.10.2.199', 'ping-only')[0]
  expect(responder(s)).toMatchObject({ id: 'dev-10229', statusText: NOT_CHOSEN })
  // A rule by hostname reads the address, the hostname of a device that answers only ping.
  const byRule = addExclusionRule(s, 'hostname', '10.10.2.199')
  expect(responder(byRule)).toMatchObject({
    status: 'rule', statusText: 'Excluded by rule: hostname contains 10.10.2.199',
  })
  // It was excluded already, as every device that answers only ping and nobody chose is.
  expect(excludeShowCounts(byRule)).toMatchObject({ monitored: 10150, excluded: 548, 'ping-only': 542 })
  // A rule comes before a choice to monitor it.
  const byChosen = addExclusionRule(withPingOnly(s, 'dev-10229'), 'hostname', '10.10.2.199')
  expect(responder(byChosen)).toMatchObject({
    status: 'rule', statusText: 'Excluded by rule: hostname contains 10.10.2.199',
  })
})

test('Show counts the devices that answer only ping in All, and in Answer only ping', () => {
  const s = fillDone()
  const counts = excludeShowCounts(s)
  expect(counts).toEqual({ all: 10698, monitored: 10150, excluded: 548, shared: 0, 'ping-only': 542 })
  expect(excludeRows(s, '', 'all')).toHaveLength(10698)
  // Choosing a responder to monitor with ping only moves it from Excluded to Monitored.
  const [first] = excludeRows(s, '', 'ping-only')
  expect(excludeShowCounts(withPingOnly(s, first.id))).toEqual({
    all: 10698, monitored: 10151, excluded: 547, shared: 0, 'ping-only': 542,
  })
  // Moving a device to ping only changes no count: it was monitored and is.
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  expect(excludeShowCounts(withPingOnly(s, rtr.id))).toEqual(counts)
  // excludeCounts, over the SNMP devices only, does not change.
  expect(excludeCounts(s)).toMatchObject({ found: 10156, monitored: 10150, excluded: 6 })
})

test('Answer only ping is always a choice, with none to list before discovery or in the Lab', () => {
  expect(excludeShowCounts(sampleReady())['ping-only']).toBe(0)
  expect(excludeRows(sampleReady(), '', 'ping-only')).toEqual([])
  expect(excludeShowCounts(labLive())['ping-only']).toBe(0)
})

test('a responder is found by its address, and its status is not searched', () => {
  const s = fillDone()
  const [first] = excludeRows(s, '', 'ping-only')
  const found = excludeRows(s, first.ip, 'all').filter((r) => r.kind === 'ping-responder')
  expect(found.map((r) => r.id)).toContain(first.id)
  expect(excludeRows(s, 'not monitored until', 'all')).toEqual([])
})

// A cluster's own Never scan (Task 3b): its devices are not found, so step 4's table has no row for them.
test("a device in a cluster's Never scan is not found, so step 4 has no row for it", () => {
  const dataCenter = testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', {
    neverScanText: '10.10.19.0/27',
  })
  const s = skipDiscovery(
    startDiscovery(withCluster(fillSampleMonitor(startSetup(initialState())), dataCenter)),
  )
  expect(excludeRows(s, 'NJ-SEC-DC02-PDU278', 'all')).toEqual([])
  expect(excludeRows(s, 'NJ-SEC-DC02-PDU277', 'all')).toHaveLength(1)
  // The 32 PDUs of the range are not found, and none is listed as excluded: All is the 10,156 the setup
  // finds less them, and the 542 that answer only ping; the excluded are the 6 devices that cannot be
  // identified and those 542.
  expect(excludeShowCounts(s)).toMatchObject({ all: 10156 - 32 + 542, monitored: 10150 - 32, excluded: 548 })
})

// The numbers of the count lines, taken from the rows that Show counts.
test('the count lines add up from the same rows', () => {
  // The fill's Never scan keeps the lab's 64 devices from being found, so of the 10,156 devices found the 10,150
  // that discovery can identify are to monitor, and the 6 it cannot and the 542 that answer only ping are
  // excluded.
  const s = fillDone()
  expect(excludeLineCounts(s)).toEqual({
    found: 10698, answerSnmp: 10156, answerPingOnly: 542, monitored: 10150, excluded: 548, pingOnly: 0,
  })
})

test('the count lines count the devices that are ping only, whatever their words say', () => {
  const s = fillDone()
  const [first, second] = excludeRows(s, '', 'ping-only')
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  // A device moved, one chosen, and the devices whose profile has SNMP off.
  const profileId = foundDevices(s).find((d) => d.hostname === 'NY-NYC-HQ01-RTR2')!.profileId!
  const off = setOverride(withPingOnly(s, rtr.id, first.id), profileId, 'snmp', 'off')
  const before = excludeLineCounts(s)
  const after = excludeLineCounts(off)
  // The two, and each device whose profile has SNMP off (the router's own move is named before the
  // profile's).
  const byProfile = excludeRows(off, '', 'all').filter((r) => r.status === 'ping-profile').map((r) => r.id)
  expect(byProfile.length).toBeGreaterThan(0)
  expect(after.pingOnly).toBe(new Set([rtr.id, first.id, ...byProfile]).size)
  // Who monitors a device with it does not change that: the row says "Also monitored by", and counts.
  const shared = excludeLineCounts(off, new Map([[rtr.id, LAB_SETUP], [second.id, LAB_SETUP]]))
  expect(shared.pingOnly).toBe(after.pingOnly)
  // A chosen device that answers only ping is one more to monitor; the rest do not move.
  expect(after.monitored).toBe(before.monitored + 1)
  // One fewer excluded, as that device is monitored now; found and the SNMP and ping-only counts stay.
  expect({ ...after, monitored: 0, excluded: 0, pingOnly: 0 }).toEqual({ ...before, monitored: 0, excluded: 0, pingOnly: 0 })
  expect(after.excluded).toBe(before.excluded - 1)
})

test('a device that answers only ping and a rule excludes is one of the excluded and of those found', () => {
  const s = fillDone()
  const [first] = excludeRows(s, '', 'ping-only')
  const ruled = addExclusionRule(s, 'hostname', first.ip)
  expect(excludeShowCounts(ruled)).toMatchObject({ all: 10698, excluded: 548 })
  expect(excludeLineCounts(ruled)).toMatchObject({ found: 10698, answerSnmp: 10156, answerPingOnly: 542 })
})

test('a moved device that another setup monitors too is still one SNMP again can move back', () => {
  const s = fillDone()
  const rtr = hostRow(s, 'NY-NYC-HQ01-RTR1')
  const alsoBy = new Map([[rtr.id, LAB_SETUP]])
  expect(movedIds(withPingOnly(s, rtr.id), alsoBy).has(rtr.id)).toBe(true)
  expect(movedIds(withPingOnly(s, rtr.id)).has(rtr.id)).toBe(true)
  expect(movedIds(s, alsoBy).has(rtr.id)).toBe(false)
  // One excluded is not monitored, so there is nothing to move back; one chosen among those that answer
  // only ping answers no SNMP, so nothing to go back to.
  const [first] = excludeRows(s, '', 'ping-only')
  expect(movedIds(excludeDevices(withPingOnly(s, rtr.id), [rtr.id])).has(rtr.id)).toBe(false)
  expect(movedIds(withPingOnly(s, first.id)).has(first.id)).toBe(false)
})

test('a selection can hold every device nobody excludes, those that answer only ping included', () => {
  const s = excludeDevices(discovered(), ['dev-1'])
  const [first] = excludeRows(s, '', 'ping-only')
  const selectable = selectableIds(s)
  expect(selectable.has('dev-2')).toBe(true)
  expect(selectable.has(first.id)).toBe(true)
  expect(selectable.has('dev-1')).toBe(false)
  // One a rule excludes, and a device that is not in the table, are no choice.
  expect(selectable.has(PRINTER)).toBe(false)
  expect(selectable.has('dev-99999')).toBe(false)
  expect(selectable.size).toBe(10698 - 286 - 1)
})

test('what a selection does: Exclude takes those that answer SNMP, Ping only those not ping only yet', () => {
  const s = withPingOnly(discovered(), 'dev-1')
  const [first, second] = excludeRows(s, '', 'ping-only')
  const chosen = withPingOnly(s, 'dev-1', second.id)
  const ids = ['dev-2', 'dev-1', first.id, second.id, PRINTER, 'dev-99999']
  // dev-1 is ping only, and answers SNMP, so it is excluded and not moved. The device chosen from those
  // that answer only ping has nothing for Exclude and nothing to move. The printer is excluded by a rule
  // and the last id is no device, so neither does anything.
  expect(selectionActions(chosen, ids)).toEqual({
    exclude: ['dev-2', 'dev-1'],
    pingOnly: ['dev-2', first.id],
  })
  expect(selectionActions(s, [])).toEqual({ exclude: [], pingOnly: [] })
  // A device another agent monitors too is moved and excluded like any other.
  expect(selectionActions(s, ['dev-9'], new Map([['dev-9', LAB_SETUP]])))
    .toEqual({ exclude: ['dev-9'], pingOnly: ['dev-9'] })
})

test('the devices that answer only ping and were chosen are the ones with "Don\'t monitor"', () => {
  const s = discovered()
  const [first, second] = excludeRows(s, '', 'ping-only')
  expect(chosenIds(s).size).toBe(0)
  const chosen = withPingOnly(s, first.id, 'dev-1')
  // The responder chosen, and not the router moved, which has SNMP again instead.
  expect([...chosenIds(chosen)]).toEqual([first.id])
  expect([...movedIds(chosen)]).toEqual(['dev-1'])
  // Whoever else monitors it, it is chosen all the same; one nobody chose is not.
  expect(chosenIds(chosen, new Map([[first.id, LAB_SETUP], [second.id, LAB_SETUP]])).has(first.id))
    .toBe(true)
  expect(chosenIds(chosen).has(second.id)).toBe(false)
  // One a rule excludes is out, so there is nothing to take back.
  expect(chosenIds(addExclusionRule(chosen, 'hostname', first.ip)).has(first.id)).toBe(false)
})

// Task 9 (phase 16): the row says what the device answers to now, so a device whose machine can't read
// the secret it was found with moves on to the next credential it accepts, or to none.
test("a device whose machine can't read the secret shows the credential it answers to now", () => {
  const polled = (s: NetworkAgentState): Set<string> => new Set(devicesPolledBy(s, nameOf(1)))
  const answers = (s: NetworkAgentState, ids: Set<string>) =>
    new Set(excludeRows(s, '', 'all').filter(({ id }) => ids.has(id)).map((row) => row.answeredTo))

  const kept = secretLive()
  const theirs = polled(kept)
  expect(theirs.size).toBeGreaterThan(0)
  expect(answers(kept, theirs)).toEqual(new Set(['SNMPv3 secret snmp/acme-retail-v3']))
  const cut = cutSecretAccess(kept)
  expect(answers(cut, theirs)).toEqual(new Set([null]))
  // The devices of other machines say what they said.
  const others = new Set(devicesPolledBy(kept, nameOf(2)))
  expect(answers(cut, others)).toEqual(answers(kept, others))

  const withUser = secretLive({ dcPoller: true })
  expect(answers(cutSecretAccess(withUser), polled(withUser))).toEqual(new Set(['SNMPv3 user dc-poller']))
})

// The devices discovery cannot identify answer SNMP, so each has a row of the first kind, and each reads
// Excluded with the error as the reason behind the word: they are not monitored until a profile exists.
test('a device discovery cannot identify reads Excluded, with the error as its reason, and cannot be selected', () => {
  const s = discovered()
  const [linux, zero] = [UNIDENTIFIED_DEVICES[0], UNIDENTIFIED_DEVICES[3]]
  expect(rowOf(s, linux.id)).toMatchObject({
    hostname: 'NY-NYC-HQ01-APPL1', ip: '10.10.27.200', vendor: '', model: '', kind: 'snmp',
    status: 'unidentified', statusWord: 'Excluded', statusText: CANT_IDENTIFY, alsoBy: null,
  })
  expect(rowOf(s, zero.id)).toMatchObject({ hostname: 'NJ-SEC-DC02-ENV1', statusWord: 'Excluded', statusText: CANT_IDENTIFY })
  const ids = UNIDENTIFIED_DEVICES.map(({ id }) => id)
  for (const id of ids) {
    expect([selectableIds(s).has(id), monitoredIds(s).has(id)]).toEqual([false, false])
  }
  expect(selectionActions(s, ids)).toEqual({ exclude: [], pingOnly: [] })
  const snmpExcluded = excludeRows(s, '', 'excluded').filter((row) => row.kind === 'snmp')
  expect(snmpExcluded.slice(-6).map((row) => row.id)).toEqual(ids)
  expect(excludeRows(s, '', 'monitored').some((row) => ids.includes(row.id))).toBe(false)
  // Searched by name, like any device.
  expect(excludeRows(s, 'appl2', 'all').map((row) => row.hostname)).toEqual(['NY-NYC-HQ01-APPL2'])
})

test('the counts of step 4 take the devices that cannot be identified as found and excluded, not monitored', () => {
  const s = discovered()
  expect(excludeShowCounts(s)).toEqual({
    all: 10156 + 542, monitored: 9870, excluded: 286 + 542, shared: 0, 'ping-only': 542,
  })
  expect(excludeLineCounts(s)).toEqual({
    found: 10156 + 542, answerSnmp: 10156, answerPingOnly: 542, monitored: 9870, excluded: 286 + 542, pingOnly: 0,
  })
})

// Status is only Monitored or Excluded. A device that answers only ping, and that nobody set to ping
// monitoring, is not monitored, so it reads Excluded, with its reason as the tooltip, and Show counts it
// with Excluded: the two choices add up to All.
test('a device that answers only ping and nobody chose reads Excluded, with its reason, and Show counts it Excluded', () => {
  const s = discovered()
  const [first] = excludeRows(s, '', 'ping-only')
  expect(first).toMatchObject({
    kind: 'ping-responder', status: 'not-monitored', statusWord: 'Excluded', statusText: NOT_CHOSEN,
  })
  expect(new Set(excludeRows(s, '', 'all').map((row) => row.statusWord))).toEqual(new Set(['Monitored', 'Excluded']))

  // Show: the 542 are Excluded as well as the 286 devices an exclusion or a missing profile takes out, so
  // Monitored and Excluded add up to All.
  expect(excludeShowCounts(s)).toEqual({
    all: 10698, monitored: 9870, excluded: 286 + 542, shared: 0, 'ping-only': 542,
  })
  expect(excludeRows(s, '', 'excluded').filter((row) => row.kind === 'ping-responder')).toHaveLength(542)
  expect(excludeRows(s, '', 'monitored').some((row) => row.kind === 'ping-responder')).toBe(false)
  expect(excludeLineCounts(s)).toMatchObject({ found: 10698, monitored: 9870, excluded: 828 })

  // They keep their box, to be chosen, which a device that cannot be monitored at all has not.
  expect(selectableIds(s).has(first.id)).toBe(true)
  expect(selectionActions(s, [first.id])).toEqual({ exclude: [], pingOnly: [first.id] })

  // Chosen, it reads Monitored, and the counts follow: one more to monitor, one fewer excluded.
  const chosen = withPingOnly(s, first.id)
  expect(rowOf(chosen, first.id)).toMatchObject({
    status: 'ping-added', statusWord: 'Monitored', statusText: 'Ping only · added by you',
  })
  expect(excludeShowCounts(chosen)).toMatchObject({ all: 10698, monitored: 9871, excluded: 286 + 542 - 1 })
})

