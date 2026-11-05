import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import type { DraftStage, NetworkAgentState } from '../types'
import { PAGE_SIZE, deviceCounts, deviceRows, effectiveMonitoring, pageOf } from './deviceRows'
import type { DeviceRow, DeviceShow } from './deviceRows'
import { devicesInRange, setMonitorMode, setPolling } from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  addExclusionRule, excludeDevices, includeDevice, removeExclusionRule, rulePreviews,
} from './exclusions'
import { connectAgentNow } from './install'
import type { Device } from './inventory'
import { fillSampleMonitor } from './monitor'
import { setProfilePolling } from './profiles'
import { startSetup } from './setup'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found, 344 of them excluded
// by the sample's three rules. The drafts of the three new device types are still waiting.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

const RANGE = '10.64.60.0/24'
const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'

// The state with one model's draft at a stage.
const withStage = (
  s: NetworkAgentState,
  id: DraftModelId,
  stage: DraftStage,
): NetworkAgentState => ({
  ...s, drafts: { ...s.drafts, [id]: { ...s.drafts[id], stage } },
})

// The row of one device in the full table.
function rowOf(s: NetworkAgentState, id: string): DeviceRow {
  const row = deviceRows(s, '', 'all').find((r) => r.id === id)
  if (row === undefined) throw new Error(`The table has no row for ${id}`)
  return row
}

// The ids of the devices found inside a range.
function inRange(s: NetworkAgentState, range: string): string[] {
  const ids = devicesInRange(s, range)
  if (ids === null) throw new Error(`${range} is not a range`)
  return ids
}

// One of the devices found, as the inventory has it.
function deviceOf(s: NetworkAgentState, id: string): Readonly<Device> {
  const device = foundDevices(s).find((d) => d.id === id)
  if (device === undefined) throw new Error(`No device ${id} has been found`)
  return device
}

test('builds a row per found device', () => {
  const s = discovered()
  const rows = deviceRows(s, '', 'all')

  expect(rows).toHaveLength(10214)
  expect(rows.map((row) => row.id)).toEqual(foundDevices(s).map((device) => device.id))
  expect(rows[0]).toEqual({
    id: 'dev-1',
    hostname: 'NY-NYC-HQ01-RTR1',
    ip: '10.10.24.1',
    vendorModel: 'Cisco ISR4451-X',
    profileName: 'Cisco ISR 4000 routers',
    monitoring: 'SNMP',
    polling: '60 s',
    status: 'Ready',
    excludedBy: null,
  })
})

test('lists only the devices found so far, none before discovery starts', () => {
  expect(deviceRows(sampleReady(), '', 'all')).toEqual([])

  // 30 ticks into discovery: the offices and data centers are found, not the stores.
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < 30; i++) s = advanceDiscovery(s)
  const found = foundDevices(s)
  expect(found.length).toBeGreaterThan(0)
  expect(found.length).toBeLessThan(10214)
  expect(deviceRows(s, '', 'all').map((row) => row.id)).toEqual(found.map((device) => device.id))
  expect(deviceCounts(s).all).toBe(found.length)
})

test('shows each choice', () => {
  const base = discovered()
  const [member] = inRange(base, RANGE)

  // Ping only with an interval of its own, and Ping only with the profile's.
  const chosen = setPolling(setMonitorMode(base, ['dev-1', 'dev-2'], 'ping'), ['dev-1'], 120)
  expect(rowOf(chosen, 'dev-1')).toMatchObject({
    monitoring: 'Ping only', polling: '120 s · device', status: 'Ready', excludedBy: null,
  })
  expect(rowOf(chosen, 'dev-2')).toMatchObject({ monitoring: 'Ping only', polling: '60 s' })
  // SNMP with an interval of its own.
  expect(rowOf(setPolling(base, ['dev-3'], 300), 'dev-3')).toMatchObject({
    monitoring: 'SNMP', polling: '300 s · device', status: 'Ready',
  })
  // A chosen interval of 60 is still the device's own, so it reads as one, unlike the profile's 60.
  expect(rowOf(setPolling(base, ['dev-3'], 60), 'dev-3')).toMatchObject({
    monitoring: 'SNMP', polling: '60 s · device', status: 'Ready',
  })

  // An ignored device has no monitoring and no polling, even when it has an interval chosen.
  const ignored = setMonitorMode(setPolling(base, ['dev-1'], 30), ['dev-1'], 'ignored')
  expect(rowOf(ignored, 'dev-1')).toMatchObject({
    monitoring: '—', polling: '—', status: 'Ignored', excludedBy: null,
  })

  // A rule names itself on the rows it removes, and only on those.
  const ruled = addExclusionRule(base, 'range', RANGE)
  expect(rowOf(ruled, member)).toMatchObject({
    monitoring: '—', polling: '—', status: 'Excluded', excludedBy: 'Range 10.64.60.0/24',
  })
  expect(rowOf(ruled, 'dev-1')).toMatchObject({ status: 'Ready', excludedBy: null })
  // The choices made for a removed device are kept, and the row does not show them.
  const chosenAndRuled = addExclusionRule(
    setPolling(setMonitorMode(base, [member], 'ping'), [member], 300), 'range', RANGE,
  )
  expect(rowOf(chosenAndRuled, member)).toMatchObject({
    monitoring: '—', polling: '—', status: 'Excluded',
  })
  expect(rowOf(removeExclusionRule(chosenAndRuled, 'rule-4'), member)).toMatchObject({
    monitoring: 'Ping only', polling: '300 s · device', status: 'Ready',
  })

  // A device that is ignored and removed by a rule is Excluded, and Ignored again without the rule.
  const both = addExclusionRule(setMonitorMode(base, [member], 'ignored'), 'range', RANGE)
  expect(rowOf(both, member)).toMatchObject({
    status: 'Excluded', excludedBy: 'Range 10.64.60.0/24',
  })
  expect(rowOf(removeExclusionRule(both, 'rule-4'), member)).toMatchObject({
    monitoring: '—', polling: '—', status: 'Ignored', excludedBy: null,
  })
})

test('says how a device is monitored once its choices and the rules are applied', () => {
  const base = discovered()
  const [member] = inRange(base, RANGE)
  const how = (s: NetworkAgentState, id: string) => effectiveMonitoring(s, deviceOf(s, id))
  const NOT_MONITORED = { mode: 'none', pollingSeconds: null }

  // A device nobody has chosen for is on SNMP, at the interval of its profile.
  expect(how(base, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  // Its own interval wins, on SNMP and on Ping only, and so does an own interval of 60.
  const snmp300 = setPolling(base, ['dev-1'], 300)
  expect(how(snmp300, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 300 })
  const ping = setPolling(setMonitorMode(base, ['dev-1', 'dev-2'], 'ping'), ['dev-1'], 120)
  expect(how(ping, 'dev-1')).toEqual({ mode: 'ping', pollingSeconds: 120 })
  expect(how(ping, 'dev-2')).toEqual({ mode: 'ping', pollingSeconds: 60 })
  expect(how(ping, 'dev-3')).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  const snmp60 = setPolling(base, ['dev-3'], 60)
  expect(how(snmp60, 'dev-3')).toEqual({ mode: 'snmp', pollingSeconds: 60 })

  // An ignored device is not monitored and not polled, whatever interval it was given.
  const ignored = setMonitorMode(setPolling(base, ['dev-1'], 30), ['dev-1'], 'ignored')
  expect(how(ignored, 'dev-1')).toEqual(NOT_MONITORED)

  // A device a rule removes is neither, whatever was chosen for it, and it is again as chosen once
  // the rule goes. The devices the rule leaves are as they were.
  const chosen = setPolling(setMonitorMode(base, [member], 'ping'), [member], 300)
  const ruled = addExclusionRule(chosen, 'range', RANGE)
  expect(how(ruled, member)).toEqual(NOT_MONITORED)
  expect(how(ruled, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(how(removeExclusionRule(ruled, 'rule-4'), member)).toEqual({
    mode: 'ping', pollingSeconds: 300,
  })

  // Ignored and removed by a rule is not monitored, with the rule and without it.
  const both = addExclusionRule(setMonitorMode(base, [member], 'ignored'), 'range', RANGE)
  expect(how(both, member)).toEqual(NOT_MONITORED)
  expect(how(removeExclusionRule(both, 'rule-4'), member)).toEqual(NOT_MONITORED)
})

test('a device the customer excluded is not monitored, and an exception to a rule is', () => {
  const base = discovered()
  const NOT_MONITORED = { mode: 'none', pollingSeconds: null }
  const how = (s: NetworkAgentState, id: string) => effectiveMonitoring(s, deviceOf(s, id))
  const counts = (s: NetworkAgentState) => deviceCounts(s)

  // Excluded by hand, with an interval chosen for it: not monitored and not polled. The row says
  // who excluded it, and the counts of the Show choices still add up to All.
  const yours = excludeDevices(setPolling(base, ['dev-1'], 30), ['dev-1'])
  expect(how(yours, 'dev-1')).toEqual(NOT_MONITORED)
  expect(rowOf(yours, 'dev-1')).toMatchObject({
    monitoring: '—', polling: '—', status: 'Excluded', excludedBy: 'you',
  })
  expect(counts(yours)).toMatchObject({ all: 10214, snmp: 9869, ignored: 0, excluded: 345 })
  expect(deviceRows(yours, '', 'excluded')).toHaveLength(345)
  // Included again, it is as chosen: the interval of 30 s was kept.
  expect(how(includeDevice(yours, 'dev-1'), 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 30 })

  // A printer the sample's rule excludes, included, is an exception: monitored, not Excluded.
  const printer = foundDevices(base).find((d) => d.hostname.toLowerCase().includes('printer'))
  if (printer === undefined) throw new Error('The sample has no printer')
  expect(rowOf(base, printer.id)).toMatchObject({
    status: 'Excluded', excludedBy: 'Hostname contains printer',
  })
  const included = includeDevice(base, printer.id)
  expect(how(included, printer.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(rowOf(included, printer.id)).toMatchObject({ monitoring: 'SNMP', excludedBy: null })
  expect(rowOf(included, printer.id).status).not.toBe('Excluded')
  expect(counts(included)).toMatchObject({ all: 10214, snmp: 9871, excluded: 343 })
})

test("a device with no interval of its own polls at its profile's, if it is monitored at all", () => {
  const base = discovered()
  const [a, b, c, d, e] = foundDevices(base).filter((device) => device.profileId === 'ruckus-icx')
  const [other] = foundDevices(base).filter((device) => device.profileId === 'cisco-asa')
  // Ruckus ICX switches poll every 120 s. Of five of them, `b` is on Ping only, `c` has an interval
  // of its own that is 60 s, `d` is ignored, and `e` is taken out by a rule on its address.
  let s = setProfilePolling(base, 'ruckus-icx', 120)
  s = setMonitorMode(s, [b.id], 'ping')
  s = setPolling(s, [c.id], 60)
  s = setMonitorMode(s, [d.id], 'ignored')
  s = addExclusionRule(s, 'range', e.ip)
  const how = (id: string) => effectiveMonitoring(s, deviceOf(s, id))

  expect(how(a.id)).toEqual({ mode: 'snmp', pollingSeconds: 120 })
  expect(how(b.id)).toEqual({ mode: 'ping', pollingSeconds: 120 })
  expect(how(c.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(how(d.id)).toEqual({ mode: 'none', pollingSeconds: null })
  expect(how(e.id)).toEqual({ mode: 'none', pollingSeconds: null })
  expect([a, b, c, d, e].map((device) => rowOf(s, device.id).polling)).toEqual([
    '120 s', '120 s', '60 s · device', '—', '—',
  ])
  // A device of another profile still polls at 60 s.
  expect(how(other.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(rowOf(s, other.id).polling).toBe('60 s')
})

test('every row reads its monitoring and polling from how the device is monitored', () => {
  const base = discovered()
  const [member] = inRange(base, RANGE)
  // Ping only with and without an interval, SNMP with an own interval of 60 and of 300, ignored
  // devices with an interval, and a range that removes a device that was chosen for.
  let s = setMonitorMode(base, ['dev-1', 'dev-2', 'dev-3', member], 'ping')
  s = setPolling(setPolling(s, ['dev-2'], 120), ['dev-7'], 60)
  s = setPolling(s, ['dev-8', member], 300)
  s = setMonitorMode(setPolling(s, ['dev-4', 'dev-5'], 300), ['dev-4', 'dev-5'], 'ignored')
  s = addExclusionRule(s, 'range', RANGE)

  const MONITORING = { snmp: 'SNMP', ping: 'Ping only', none: '—' }
  const rows = deviceRows(s, '', 'all')
  const tally = { snmp: 0, ping: 0, none: 0 }
  const disagreements: string[] = []
  foundDevices(s).forEach((device, i) => {
    const { mode, pollingSeconds } = effectiveMonitoring(s, device)
    const row = rows[i]
    tally[mode]++
    // Not monitored is not polled, and it is exactly the two statuses that take a device out.
    const polls = pollingSeconds === null
      ? row.polling === '—'
      : row.polling.startsWith(`${pollingSeconds} s`)
    const out = row.status === 'Excluded' || row.status === 'Ignored'
    const consistent = (pollingSeconds === null) === (mode === 'none') && (mode === 'none') === out
    if (row.id !== device.id || row.monitoring !== MONITORING[mode] || !polls || !consistent) {
      disagreements.push(`${device.id}: ${JSON.stringify(row)} but ${mode}, ${pollingSeconds}`)
    }
  })
  expect(disagreements).toEqual([])
  // The answers add up to the counts beside the filters: 3 on Ping only, 2 ignored, 232 removed by
  // the range and 344 by the sample's rules.
  const counts = deviceCounts(s)
  expect(tally).toEqual({
    snmp: counts.snmp, ping: counts.ping, none: counts.ignored + counts.excluded,
  })
  expect(tally).toEqual({ snmp: 9870 - 3 - 2 - 232, ping: 3, none: 2 + 232 + 344 })
})

test('names the first rule in the list that removes a device', () => {
  const base = discovered()
  const POLYCOM = 'MAC vendor Polycom'
  const SUBNET = 'Range 10.64.60.0/24'
  // The sample's three rules come first in the list, and name the 344 devices they remove.
  const SAMPLE: Array<[string | null, number]> = [
    ['Hostname contains printer', 38], ['MAC vendor Axis Communications', 242],
    ['Range 10.10.30.0/24', 64],
  ]
  // How many rows name each label, and how many name none.
  const named = (s: NetworkAgentState) => {
    const counts = new Map<string | null, number>()
    for (const { excludedBy } of deviceRows(s, '', 'all')) {
      counts.set(excludedBy, (counts.get(excludedBy) ?? 0) + 1)
    }
    return counts
  }

  // The range holds 232 devices, 168 of them Polycom phones, and 5,030 devices are Polycom's.
  const polyFirst = addExclusionRule(base, 'mac-vendor', 'Polycom')
  const vendorFirst = addExclusionRule(polyFirst, 'range', RANGE)
  expect(named(vendorFirst)).toEqual(
    new Map([...SAMPLE, [null, 9870 - 5030 - 64], [POLYCOM, 5030], [SUBNET, 64]]),
  )
  expect(rulePreviews(vendorFirst).map((preview) => preview.removes)).toEqual([38, 242, 64, 5030, 64])

  const subnetFirst = addExclusionRule(base, 'range', RANGE)
  const rangeFirst = addExclusionRule(subnetFirst, 'mac-vendor', 'Polycom')
  expect(named(rangeFirst)).toEqual(
    new Map([...SAMPLE, [null, 9870 - 232 - 4862], [SUBNET, 232], [POLYCOM, 4862]]),
  )
  expect(rulePreviews(rangeFirst).map((preview) => preview.removes)).toEqual([38, 242, 64, 232, 4862])
  expect(deviceCounts(rangeFirst).excluded).toBe(344 + 232 + 4862)
})

test('marks devices whose profile is still being built', () => {
  const s = discovered() // the drafts are waiting

  const building = deviceRows(s, '', 'building')
  expect(building).toHaveLength(118)
  expect(new Set(building.map((row) => row.status))).toEqual(new Set(['Building profile']))
  expect(new Set(building.map((row) => row.profileName))).toEqual(
    new Set(['Building a profile automatically']),
  )
  // A device is monitored and polled while its profile is built.
  expect(new Set(building.map((row) => row.monitoring))).toEqual(new Set(['SNMP']))
  expect(new Set(building.map((row) => row.polling))).toEqual(new Set(['60 s']))
  for (const stage of ['walk', 'draft'] as const) {
    expect(deviceRows(withStage(s, RUCKUS, stage), '', 'building')).toHaveLength(118)
  }

  // The 48 Ruckus switches are ready once their draft is monitoring.
  const monitoring = withStage(s, RUCKUS, 'monitoring')
  expect(deviceRows(monitoring, '', 'building')).toHaveLength(70)
  const ruckus = deviceRows(monitoring, 'RUCKUS ICX 8200-48PF', 'all')
  expect(ruckus).toHaveLength(48)
  expect(new Set(ruckus.map((row) => row.status))).toEqual(new Set(['Ready']))
  expect(new Set(ruckus.map((row) => row.profileName))).toEqual(
    new Set(['RUCKUS ICX 8200-48PF (draft)']),
  )
})

test('a device that is ignored or removed is not shown as building a profile', () => {
  const s = discovered()
  const [first, second, third] = deviceRows(s, '', 'building')

  const ignored = setMonitorMode(s, [first.id], 'ignored')
  expect(rowOf(ignored, first.id)).toMatchObject({
    status: 'Ignored', profileName: 'Building a profile automatically',
  })
  expect(deviceCounts(ignored).building).toBe(117)

  const removed = addExclusionRule(s, 'range', second.ip) // one IP address is a range of one
  expect(rowOf(removed, second.id)).toMatchObject({
    status: 'Excluded', excludedBy: `Range ${second.ip}`,
  })
  expect(deviceCounts(removed).building).toBe(117)

  // A device on Ping only is still waiting for its profile, so it counts as building one too.
  const ping = setMonitorMode(s, [third.id], 'ping')
  expect(rowOf(ping, third.id)).toMatchObject({
    monitoring: 'Ping only', status: 'Building profile',
  })
  expect(deviceCounts(ping)).toMatchObject({ snmp: 9869, ping: 1, building: 118 })
  expect(deviceRows(ping, '', 'building').map((row) => row.id)).toContain(third.id)
  expect(deviceRows(ping, '', 'ping').map((row) => row.id)).toEqual([third.id])
})

test('searches and filters', () => {
  const base = discovered()
  expect(deviceRows(base, 'KIOSK', 'all')).toHaveLength(60) // the store's 58 devices and its 2 cameras
  expect(deviceRows(base, '10.64.60.2', 'all')).toHaveLength(64)

  // Ping only on 3 devices, one of them a kiosk.
  const [kiosk] = deviceRows(base, 'kiosk', 'all')
  const three = setMonitorMode(base, ['dev-1', 'dev-2', kiosk.id], 'ping')
  expect(deviceRows(three, '', 'ping').map((row) => row.id)).toEqual(['dev-1', 'dev-2', kiosk.id])
  expect(deviceRows(three, '', 'snmp')).toHaveLength(9867)
  expect(deviceRows(three, 'kiosk', 'ping').map((row) => row.id)).toEqual([kiosk.id])
  expect(deviceRows(three, 'kiosk', 'snmp')).toHaveLength(57)
  expect(deviceCounts(three)).toEqual({
    all: 10214, snmp: 9867, ping: 3, ignored: 0, excluded: 344, building: 118,
  })

  // Two ignored devices and a range rule, on top of the sample's three. Every kiosk is in that range,
  // so the one on Ping only is Excluded now and counts as that and nothing else. The counts add up to
  // the devices found.
  const ignored = setMonitorMode(three, ['dev-3', 'dev-4'], 'ignored')
  const mixed = addExclusionRule(ignored, 'range', RANGE)
  expect(rowOf(mixed, kiosk.id)).toMatchObject({ monitoring: '—', status: 'Excluded' })
  expect(deviceRows(mixed, '', 'ping').map((row) => row.id)).toEqual(['dev-1', 'dev-2'])
  expect(deviceRows(mixed, '', 'ignored').map((row) => row.id)).toEqual(['dev-3', 'dev-4'])
  expect(deviceRows(mixed, '', 'excluded')).toHaveLength(344 + 232)
  expect(deviceRows(mixed, '10.64.60.2', 'excluded')).toHaveLength(64)
  expect(deviceRows(mixed, '10.64.60.2', 'ignored')).toEqual([])
  const { all, snmp, ping, ignored: ignoredCount, excluded } = deviceCounts(mixed)
  expect([snmp, ping, ignoredCount, excluded]).toEqual([9870 - 2 - 2 - 232, 2, 2, 344 + 232])
  expect(snmp + ping + ignoredCount + excluded).toBe(all)
})

test('a choice of Show that is none of the six is read as All', () => {
  const s = setMonitorMode(discovered(), ['dev-1'], 'ping')
  const all = deviceRows(s, '', 'all')
  const kiosks = deviceRows(s, 'kiosk', 'all')
  expect(all).toHaveLength(10214)
  expect(kiosks).toHaveLength(60)

  // A select can hand over any text, and every object has names of its own, like "constructor".
  // The answers are compared as the very same array, so a failure does not print 10,214 rows.
  const odd = ['bogus', '', 'ALL', 'Ping', 'ping ', 'constructor', 'toString', '__proto__']
  for (const text of odd) {
    const show = text as DeviceShow
    expect(deviceRows(s, '', show) === all, `"${text}" with no search`).toBe(true)
    expect(deviceRows(s, 'kiosk', show) === kiosks, `"${text}" with a search`).toBe(true)
  }
  for (const show of [undefined, null, 7] as unknown as DeviceShow[]) {
    expect(deviceRows(s, '', show) === all, `${show}`).toBe(true)
  }
  // They are All's answers, so they push none of the answers a screen asked for out of the cache,
  // and the choices that are there still keep their rows.
  expect(deviceRows(s, 'kiosk', 'all') === kiosks).toBe(true)
  expect(deviceRows(s, '', 'ping').map((row) => row.id)).toEqual(['dev-1'])
})

test('searches the name, IP, vendor and model, and profile, in any case', () => {
  const s = discovered()

  expect(deviceRows(s, 'kiosk', 'all')).toHaveLength(60)
  expect(deviceRows(s, 'ny-nyc-hq01-rtr1', 'all')[0].id).toBe('dev-1') // the name
  expect(deviceRows(s, '10.10.24.1', 'all')[0].id).toBe('dev-1') // the IP address
  expect(deviceRows(s, 'isr4451-x', 'all')[0].id).toBe('dev-1') // the model
  expect(deviceRows(s, 'CISCO ISR 4000 ROUTERS', 'all')[0].id).toBe('dev-1') // the profile
  expect(deviceRows(s, 'building', 'all')).toHaveLength(118) // the profile column as it reads

  // Each answer holds the rows with the text in one of the four columns, and no other.
  const all = deviceRows(s, '', 'all')
  for (const text of ['kiosk', '10.64.60.2', 'cisco isr', 'building', 'ruckus', 'x']) {
    const has = (row: DeviceRow) =>
      [row.hostname, row.ip, row.vendorModel, row.profileName]
        .some((column) => column.toLowerCase().includes(text))
    expect(deviceRows(s, text, 'all'), text).toEqual(all.filter(has))
  }
})

test('a search is trimmed, and finds text within one of four columns and no other', () => {
  const base = discovered()
  const s = setMonitorMode(base, ['dev-1'], 'ignored')

  expect(deviceRows(s, '', 'all')).toHaveLength(10214)
  expect(deviceRows(s, '   ', 'all')).toEqual(deviceRows(s, '', 'all'))
  expect(deviceRows(s, '  kiosk ', 'all')).toEqual(deviceRows(s, 'kiosk', 'all'))
  expect(deviceRows(s, 'no such device', 'all')).toEqual([])
  // It does not run from one column into the next: the name ends in RTR1 and the IP starts 10.10.
  expect(deviceRows(s, 'RTR1 10.10', 'all')).toEqual([])
  expect(deviceRows(s, 'RTR110.10', 'all')).toEqual([])
  // Only the four columns are searched, not the status, monitoring or polling. dev-1 says "Ignored"
  // as its status when it is ignored and "SNMP" as its monitoring when it is not, and neither word
  // finds it. What other devices say in their four columns does not matter to this.
  expect(rowOf(s, 'dev-1').status).toBe('Ignored')
  expect(deviceRows(s, 'ignored', 'all').map((row) => row.id)).not.toContain('dev-1')
  expect(rowOf(base, 'dev-1').monitoring).toBe('SNMP')
  expect(deviceRows(base, 'SNMP', 'all').map((row) => row.id)).not.toContain('dev-1')
})

test('counts add up to every device found', () => {
  const base = discovered()
  expect(deviceCounts(base)).toEqual({
    all: 10214, snmp: 9870, ping: 0, ignored: 0, excluded: 344, building: 118,
  })

  const chosen = setMonitorMode(base, ['dev-1', 'dev-2', 'dev-3'], 'ping')
  const ignored = setMonitorMode(chosen, ['dev-4', 'dev-5'], 'ignored')
  const mixed = addExclusionRule(ignored, 'range', RANGE)
  const counts = deviceCounts(mixed)
  expect(counts).toEqual({
    all: 10214, snmp: 9870 - 3 - 2 - 232, ping: 3, ignored: 2, excluded: 344 + 232, building: 118,
  })
  expect(counts.snmp + counts.ping + counts.ignored + counts.excluded).toBe(counts.all)

  // Each count is the number of rows its filter shows, and building is part of SNMP and Ping only.
  for (const show of ['all', 'snmp', 'ping', 'ignored', 'excluded', 'building'] as const) {
    expect(deviceRows(mixed, '', show), show).toHaveLength(counts[show])
  }
  expect(deviceRows(mixed, '', 'building').every((row) => row.monitoring !== '—')).toBe(true)
  expect(counts.all).toBe(foundDevices(mixed).length)
})

test('pages the rows', () => {
  const rows = deviceRows(discovered(), '', 'all')
  expect(PAGE_SIZE).toBe(50)

  const first = pageOf(rows, 1)
  expect(first).toMatchObject({ page: 1, pages: 205, from: 1, to: 50 })
  expect(first.rows).toEqual(rows.slice(0, 50))

  const last = pageOf(rows, 999)
  expect(last).toMatchObject({ page: 205, pages: 205, from: 10201, to: 10214 })
  expect(last.rows).toEqual(rows.slice(10200))
  expect(last.rows).toHaveLength(14)

  expect(pageOf(rows, 3)).toMatchObject({ page: 3, from: 101, to: 150 })
  expect(pageOf([], 1)).toEqual({ rows: [], page: 1, pages: 1, from: 0, to: 0 })
  expect(pageOf([], 7)).toEqual({ rows: [], page: 1, pages: 1, from: 0, to: 0 })
})

test('a page number is held to the pages there are', () => {
  const rows = Array.from({ length: 101 }, (_, i) => i + 1)

  expect(pageOf(rows, 3)).toEqual({ rows: [101], page: 3, pages: 3, from: 101, to: 101 })
  for (const odd of [0, -4, NaN, -Infinity]) expect(pageOf(rows, odd).page, `${odd}`).toBe(1)
  expect(pageOf(rows, Infinity).page).toBe(3)
  expect(pageOf(rows, 2.9).page).toBe(2)

  // Whole pages: 50 rows are one page and 51 are two.
  expect(pageOf(rows.slice(0, 50), 2)).toMatchObject({ page: 1, pages: 1, from: 1, to: 50 })
  expect(pageOf(rows.slice(0, 51), 2)).toMatchObject({ page: 2, pages: 2, from: 51, to: 51 })

  // The rows given are only read, so a list that is read-only can be paged.
  expect(pageOf(Object.freeze([1, 2, 3]), 1).rows).toEqual([1, 2, 3])
})

test('memoizes per state', () => {
  const s = discovered()
  const all = deviceRows(s, '', 'all')
  const kiosks = deviceRows(s, 'kiosk', 'all')
  const ping = deviceRows(s, '', 'ping')

  expect(deviceRows(s, '', 'all')).toBe(all)
  expect(deviceRows(s, 'kiosk', 'all')).toBe(kiosks)
  expect(deviceRows(s, '', 'ping')).toBe(ping)
  expect(deviceCounts(s)).toBe(deviceCounts(s))
  // The rows are the same objects whatever the filter, and a search that means the same is the same
  // answer.
  expect(kiosks[0]).toBe(all.find((row) => row.id === kiosks[0].id))
  expect(deviceRows(s, ' KIOSK ', 'all')).toBe(kiosks)

  // A new state is a new answer, even when it would read the same, and the old state's stays.
  const next = { ...s }
  expect(deviceRows(next, '', 'all')).not.toBe(all)
  expect(deviceRows(next, '', 'all')).toEqual(all)
  expect(deviceCounts(next)).not.toBe(deviceCounts(s))
  expect(deviceRows(s, '', 'all')).toBe(all)
  expect(deviceRows(s, 'kiosk', 'all')).toBe(kiosks)

  // Typing a search a key at a time makes an answer for each key, and the latest ones are kept.
  const typed = ['k', 'ki', 'kio', 'kios', 'kiosk'].map((text) => deviceRows(s, text, 'all'))
  expect(typed[4]).toBe(kiosks)
  expect(deviceRows(s, 'kios', 'all')).toBe(typed[3])
  expect(deviceRows(s, '', 'ping')).toBe(ping)

  // A choice on a state makes a new state, with a table of its own.
  const changed = setMonitorMode(s, ['dev-1'], 'ping')
  expect(deviceRows(changed, '', 'ping').map((row) => row.id)).toEqual(['dev-1'])
  expect(deviceRows(s, '', 'ping')).toBe(ping)
})

test('keeps the last answers of a state and not every one', () => {
  const s = discovered()
  const first = deviceRows(s, 'a', 'all')
  const second = deviceRows(s, 'b', 'all')
  for (let i = 0; i < 7; i++) deviceRows(s, `c${i}`, 'all') // 9 answers in all, and 8 are kept

  expect(deviceRows(s, 'b', 'all')).toBe(second)
  expect(deviceRows(s, 'a', 'all')).not.toBe(first)
  expect(deviceRows(s, 'a', 'all')).toEqual(first)
})
