import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { DraftModelId } from '../data/profiles'
import type { DraftStage, NetworkAgentState } from '../types'
import { PAGE_SIZE, deviceCounts, deviceRows, effectiveMonitoring, pageOf } from './deviceRows'
import type { DeviceRow, DeviceShow } from './deviceRows'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import {
  addExclusionRule, excludeDevices, includeDevice, removeExclusionRule, rulePreviews,
} from './exclusions'
import { connectInRegion, filledSample, testCluster, withCluster } from './testStates'
import type { Device } from './inventory'
import { fillSampleMonitor } from './monitor'
import { setDefault, setOverride } from './polling'
import { profileIdOf } from './profiles'
import { startSetup } from './setup'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,156 devices are found (the 64 of the lab, on the
// Never scan list, are not), 280 of them excluded by the sample's two rules. The drafts of the three new
// device types are still waiting.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// One store, whose 60 devices have a hostname that starts the same way: a hostname rule on it removes 58
// of them, as the 2 cameras are excluded by the sample's rule already, and 42 of the 58 are Poly phones.
const STORE = 'NV-LAS-STR212'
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

// The ids of the devices found in the store, in the order they are found.
function inStore(s: NetworkAgentState): string[] {
  return foundDevices(s)
    .filter((device) => device.hostname.includes(STORE))
    .map(({ id }) => id)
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

  expect(rows).toHaveLength(10156)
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
  expect(found.length).toBeLessThan(10156)
  expect(deviceRows(s, '', 'all').map((row) => row.id)).toEqual(found.map((device) => device.id))
  expect(deviceCounts(s).all).toBe(found.length)
})

test('shows how each device is monitored and polled', () => {
  const base = discovered()
  const [member] = inStore(base)

  // A device is monitored with SNMP at the interval of its profile, which is 60 s until the customer
  // sets another for the profile.
  expect(rowOf(base, 'dev-1')).toMatchObject({
    monitoring: 'SNMP', polling: '60 s', status: 'Ready', excludedBy: null,
  })
  const [ruckus] = foundDevices(base).filter((device) => device.profileId === 'ruckus-icx')
  const slow = setOverride(base, 'ruckus-icx', 'snmp', 120)
  expect(rowOf(slow, ruckus.id)).toMatchObject({ monitoring: 'SNMP', polling: '120 s' })
  expect(rowOf(slow, 'dev-1')).toMatchObject({ polling: '60 s' }) // a device of another profile

  // A device of a profile with SNMP off is pinged only, at the Ping interval: 60 s by the default, the
  // default's own when that moves, and the profile's own when it has one.
  const phones = setOverride(base, 'poly-vvx', 'snmp', 'off')
  const [phone] = foundDevices(base).filter((device) => device.profileId === 'poly-vvx')
  expect(rowOf(phones, phone.id)).toMatchObject({
    monitoring: 'Ping only', polling: '60 s', status: 'Ready', excludedBy: null,
  })
  expect(rowOf(setDefault(phones, 'ping', { on: true, seconds: 30 }), phone.id)).toMatchObject({
    monitoring: 'Ping only', polling: '30 s',
  })
  expect(rowOf(setOverride(phones, 'poly-vvx', 'ping', 120), phone.id)).toMatchObject({
    monitoring: 'Ping only', polling: '120 s',
  })
  expect(rowOf(phones, 'dev-1')).toMatchObject({ monitoring: 'SNMP', polling: '60 s' })

  // A rule names itself on the rows it removes, and only on those.
  const ruled = addExclusionRule(base, 'hostname', STORE)
  expect(rowOf(ruled, member)).toMatchObject({
    monitoring: '—', polling: '—', status: 'Excluded', excludedBy: `Hostname contains ${STORE}`,
  })
  expect(rowOf(ruled, 'dev-1')).toMatchObject({ status: 'Ready', excludedBy: null })
  // With the rule gone the device is monitored again.
  expect(rowOf(removeExclusionRule(ruled, 'rule-3'), member)).toMatchObject({
    monitoring: 'SNMP', polling: '60 s', status: 'Ready', excludedBy: null,
  })
})

test("says how a device is monitored once its profile's polling and the rules are applied", () => {
  const base = discovered()
  const [member] = inStore(base)
  const how = (s: NetworkAgentState, id: string) => effectiveMonitoring(s, deviceOf(s, id))
  const NOT_MONITORED = { mode: 'none', pollingSeconds: null }

  // A device is on SNMP, at the interval of its profile: 60 s until the profile is given another,
  // and a device of another profile is not touched by that.
  expect(how(base, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const other = foundDevices(base).find((device) => profileIdOf(device) !== profile)
  if (other === undefined) throw new Error('Every device found has the same profile')
  const slow = setOverride(base, profile, 'snmp', 300)
  expect(how(slow, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 300 })
  expect(how(slow, other.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })

  // A device a rule removes is neither monitored nor polled, and it is again as it was once the rule
  // goes. The devices the rule leaves are as they were.
  const before = how(slow, member)
  const ruled = addExclusionRule(slow, 'hostname', STORE)
  expect(how(ruled, member)).toEqual(NOT_MONITORED)
  expect(how(ruled, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 300 })
  expect(how(removeExclusionRule(ruled, 'rule-3'), member)).toEqual(before)

  // A phone of a profile with SNMP off is on Ping only, at the Ping interval of its profile. The rule
  // takes it out like any device, and it is on Ping only again once the rule goes.
  const phones = setOverride(setOverride(base, 'poly-vvx', 'snmp', 'off'), 'poly-vvx', 'ping', 300)
  const phone = inStore(base).find((id) => profileIdOf(deviceOf(base, id)) === 'poly-vvx')
  if (phone === undefined) throw new Error('The store has no Poly phone')
  expect(how(phones, phone)).toEqual({ mode: 'ping', pollingSeconds: 300 })
  expect(how(phones, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  const ruledPhones = addExclusionRule(phones, 'hostname', STORE)
  expect(how(ruledPhones, phone)).toEqual(NOT_MONITORED)
  expect(how(removeExclusionRule(ruledPhones, 'rule-3'), phone)).toEqual({
    mode: 'ping', pollingSeconds: 300,
  })
})

test('the SNMP default moves profiles with no override, and SNMP off leaves a profile pinged only', () => {
  const base = discovered()
  const how = (s: NetworkAgentState, id: string) => effectiveMonitoring(s, deviceOf(s, id))
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const other = foundDevices(base).find((device) => profileIdOf(device) !== profile)
  if (other === undefined) throw new Error('Every device found has the same profile')

  // The default SNMP interval is the interval of every profile that has not set its own.
  const slower = setDefault(base, 'snmp', { on: true, seconds: 120 })
  expect(how(slower, 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 120 })
  expect(rowOf(slower, 'dev-1')).toMatchObject({ monitoring: 'SNMP', polling: '120 s' })
  expect(how(setOverride(slower, profile, 'snmp', 30), 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 30 })

  // SNMP off for one profile makes its devices ping only, at its Ping interval, and no other device.
  const pingOnly = setOverride(setOverride(base, profile, 'snmp', 'off'), profile, 'ping', 10)
  expect(how(pingOnly, 'dev-1')).toEqual({ mode: 'ping', pollingSeconds: 10 })
  expect(rowOf(pingOnly, 'dev-1')).toMatchObject({
    monitoring: 'Ping only', polling: '10 s', status: 'Ready',
  })
  expect(how(pingOnly, other.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(deviceCounts(pingOnly).ping).toBeGreaterThan(0)

  // A rule or the customer excluding the device still wins over how the profile polls.
  expect(how(excludeDevices(pingOnly, ['dev-1']), 'dev-1')).toEqual({ mode: 'none', pollingSeconds: null })
})

test('a device moved to ping only is Ping only, at its profile\'s ping interval', () => {
  const base = discovered()
  const how = (s: NetworkAgentState, id: string) => effectiveMonitoring(s, deviceOf(s, id))
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const moved = (s: NetworkAgentState, ids: string[]): NetworkAgentState => ({
    ...s, review: { ...s.review, pingOnly: ids },
  })

  // The profile still polls SNMP, but dev-1 was moved: it is pinged at the default Ping interval, and
  // the table says Ping only. A device of the same profile that was not moved stays on SNMP.
  const one = moved(base, ['dev-1'])
  expect(how(one, 'dev-1')).toEqual({ mode: 'ping', pollingSeconds: 60 })
  expect(rowOf(one, 'dev-1')).toMatchObject({ monitoring: 'Ping only', polling: '60 s', status: 'Ready' })
  const sibling = foundDevices(base).find((d) => d.id !== 'dev-1' && profileIdOf(d) === profile)
  if (sibling === undefined) throw new Error('No other device has the profile of dev-1')
  expect(how(one, sibling.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(deviceCounts(one).ping).toBe(deviceCounts(base).ping + 1)

  // Its Ping interval is the one its profile has, whether that is the default or its own.
  expect(how(setDefault(one, 'ping', { on: true, seconds: 30 }), 'dev-1')).toEqual({ mode: 'ping', pollingSeconds: 30 })
  const own = setOverride(one, profile, 'ping', 300)
  expect(how(own, 'dev-1')).toEqual({ mode: 'ping', pollingSeconds: 300 })
  expect(rowOf(own, 'dev-1')).toMatchObject({ monitoring: 'Ping only', polling: '300 s' })

  // A device moved and also in a profile with SNMP off is Ping only once, at the same interval.
  const both = setOverride(one, profile, 'snmp', 'off')
  expect(how(both, 'dev-1')).toEqual({ mode: 'ping', pollingSeconds: 60 })

  // A device that is excluded stays excluded, moved or not: the exclusion comes first.
  const excluded = excludeDevices(one, ['dev-1'])
  expect(how(excluded, 'dev-1')).toEqual({ mode: 'none', pollingSeconds: null })
  expect(rowOf(excluded, 'dev-1')).toMatchObject({
    monitoring: '—', polling: '—', status: 'Excluded', excludedBy: 'you',
  })
})

test('a device the customer excluded is not monitored, and an exception to a rule is', () => {
  const base = discovered()
  const NOT_MONITORED = { mode: 'none', pollingSeconds: null }
  const how = (s: NetworkAgentState, id: string) => effectiveMonitoring(s, deviceOf(s, id))
  const counts = (s: NetworkAgentState) => deviceCounts(s)

  // Excluded by hand: not monitored and not polled. The row says who excluded it, and the counts of
  // the Show choices still add up to All.
  const yours = excludeDevices(base, ['dev-1'])
  expect(how(yours, 'dev-1')).toEqual(NOT_MONITORED)
  expect(rowOf(yours, 'dev-1')).toMatchObject({
    monitoring: '—', polling: '—', status: 'Excluded', excludedBy: 'you',
  })
  expect(counts(yours)).toMatchObject({ all: 10156, snmp: 9869, excluded: 287 })
  expect(deviceRows(yours, '', 'excluded')).toHaveLength(287)
  // Included again, it is monitored at its profile's interval.
  expect(how(includeDevice(yours, 'dev-1'), 'dev-1')).toEqual({ mode: 'snmp', pollingSeconds: 60 })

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
  expect(counts(included)).toMatchObject({ all: 10156, snmp: 9871, excluded: 285 })
})

test("a device polls at its profile's interval, if it is monitored at all", () => {
  const base = discovered()
  const [a, b, c, d] = foundDevices(base).filter((device) => device.profileId === 'ruckus-icx')
  const [other] = foundDevices(base).filter((device) => device.profileId === 'cisco-asa')
  // Ruckus ICX switches poll every 120 s. Of four of them, `c` is excluded by the customer and `d`
  // is taken out by a rule on its hostname.
  let s = setOverride(base, 'ruckus-icx', 'snmp', 120)
  s = excludeDevices(s, [c.id])
  s = addExclusionRule(s, 'hostname', d.hostname)
  const how = (id: string) => effectiveMonitoring(s, deviceOf(s, id))

  expect(how(a.id)).toEqual({ mode: 'snmp', pollingSeconds: 120 })
  expect(how(b.id)).toEqual({ mode: 'snmp', pollingSeconds: 120 })
  expect(how(c.id)).toEqual({ mode: 'none', pollingSeconds: null })
  expect(how(d.id)).toEqual({ mode: 'none', pollingSeconds: null })
  expect([a, b, c, d].map((device) => rowOf(s, device.id).polling)).toEqual([
    '120 s', '120 s', '—', '—',
  ])
  // A device of another profile still polls at 60 s.
  expect(how(other.id)).toEqual({ mode: 'snmp', pollingSeconds: 60 })
  expect(rowOf(s, other.id).polling).toBe('60 s')
})

test('every row reads its monitoring and polling from how the device is monitored', () => {
  const base = discovered()
  // Two profiles at their own intervals, the Poly phones on Ping only every 120 s, two devices excluded
  // by hand, and a hostname rule that removes the devices of a store.
  let s = setOverride(setOverride(base, 'ruckus-icx', 'snmp', 120), 'cisco-asa', 'snmp', 300)
  s = setOverride(setOverride(s, 'poly-vvx', 'snmp', 'off'), 'poly-vvx', 'ping', 120)
  s = excludeDevices(s, ['dev-4', 'dev-5'])
  s = addExclusionRule(s, 'hostname', STORE)

  const MONITORING = { snmp: 'SNMP', ping: 'Ping only', none: '—' }
  const rows = deviceRows(s, '', 'all')
  const tally = { snmp: 0, ping: 0, none: 0 }
  const disagreements: string[] = []
  foundDevices(s).forEach((device, i) => {
    const { mode, pollingSeconds } = effectiveMonitoring(s, device)
    const row = rows[i]
    tally[mode]++
    // Not monitored is not polled, and it is exactly the status that takes a device out.
    const polls = pollingSeconds === null
      ? row.polling === '—'
      : row.polling === `${pollingSeconds} s`
    const out = row.status === 'Excluded'
    const consistent = (pollingSeconds === null) === (mode === 'none') && (mode === 'none') === out
    if (row.id !== device.id || row.monitoring !== MONITORING[mode] || !polls || !consistent) {
      disagreements.push(`${device.id}: ${JSON.stringify(row)} but ${mode}, ${pollingSeconds}`)
    }
  })
  expect(disagreements).toEqual([])
  // The answers add up to the counts beside the filters: 2 excluded by hand, 58 removed by the
  // hostname rule, 280 by the sample's rules and the 6 devices discovery cannot identify. Of the 5,030 phones, 42 are in that store, so 4,988 are
  // on Ping only.
  const counts = deviceCounts(s)
  expect(tally).toEqual({ snmp: counts.snmp, ping: counts.ping, none: counts.excluded })
  expect(tally).toEqual({ snmp: 9870 - 2 - 58 - 4988, ping: 4988, none: 2 + 58 + 280 + 6 })
})

test('names the first rule in the list that removes a device', () => {
  const base = discovered()
  const POLYCOM = 'MAC vendor Polycom'
  const STORE_RULE = `Hostname contains ${STORE}`
  // The sample's two rules come first in the list, and name the 280 devices they remove. The 6 devices
  // discovery cannot identify are named for that, whatever the rules say.
  const SAMPLE: Array<[string | null, number]> = [
    ['Hostname contains printer', 38], ['MAC vendor Axis Communications', 242],
    ['identity not resolved', 6],
  ]
  // How many rows name each label, and how many name none.
  const named = (s: NetworkAgentState) => {
    const counts = new Map<string | null, number>()
    for (const { excludedBy } of deviceRows(s, '', 'all')) {
      counts.set(excludedBy, (counts.get(excludedBy) ?? 0) + 1)
    }
    return counts
  }

  // The store holds 58 devices the sample's rules leave, 42 of them Polycom phones, and 5,030 devices are
  // Polycom's.
  const onlyPoly = addExclusionRule(base, 'mac-vendor', 'Polycom')
  const vendorFirst = addExclusionRule(onlyPoly, 'hostname', STORE)
  expect(named(vendorFirst)).toEqual(
    new Map([...SAMPLE, [null, 9870 - 5030 - 16], [POLYCOM, 5030], [STORE_RULE, 16]]),
  )
  expect(rulePreviews(vendorFirst).map((preview) => preview.removes)).toEqual([38, 242, 5030, 16])

  const onlyStore = addExclusionRule(base, 'hostname', STORE)
  const storeFirst = addExclusionRule(onlyStore, 'mac-vendor', 'Polycom')
  expect(named(storeFirst)).toEqual(
    new Map([...SAMPLE, [null, 9870 - 58 - 4988], [STORE_RULE, 58], [POLYCOM, 4988]]),
  )
  expect(rulePreviews(storeFirst).map((preview) => preview.removes)).toEqual([38, 242, 58, 4988])
  expect(deviceCounts(storeFirst).excluded).toBe(286 + 58 + 4988)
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

test('a device that is excluded is not shown as building a profile', () => {
  const s = discovered()
  const [first] = deviceRows(s, '', 'building')

  const yours = excludeDevices(s, [first.id])
  expect(rowOf(yours, first.id)).toMatchObject({
    status: 'Excluded', excludedBy: 'you', profileName: 'Building a profile automatically',
  })
  expect(deviceCounts(yours).building).toBe(117)

  // A store's LTE router, a Northlink LTE-200 whose profile is being drafted, is the only device with its
  // hostname.
  const lte = 'TX-DAL-STR405-LTE1'
  const removed = addExclusionRule(s, 'hostname', lte)
  expect(rowOf(removed, 'dev-2923')).toMatchObject({
    hostname: lte, status: 'Excluded', excludedBy: `Hostname contains ${lte}`,
  })
  expect(deviceCounts(removed).building).toBe(117)
})

test('a device that is only pinged is still waiting for its profile, so it is building one too', () => {
  const s = discovered()
  // The 30 Northlink LTE-200 devices have a profile still being drafted. With SNMP off for it they are on
  // Ping only, and they are still waiting for it.
  const ids = foundDevices(s)
    .filter((device) => profileIdOf(device) === 'northlink-lte-200')
    .map(({ id }) => id)
  expect(ids).toHaveLength(30)
  const ping = setOverride(s, 'northlink-lte-200', 'snmp', 'off')
  for (const id of ids) {
    expect(rowOf(ping, id)).toMatchObject({ monitoring: 'Ping only', status: 'Building profile' })
  }
  expect(deviceCounts(ping)).toMatchObject({ snmp: 9870 - 30, ping: 30, building: 118 })
  expect(deviceRows(ping, '', 'building').map((row) => row.id)).toEqual(
    deviceRows(s, '', 'building').map((row) => row.id),
  )
  expect(deviceRows(ping, '', 'ping').map((row) => row.id)).toEqual(ids)
})

test('searches and filters', () => {
  const base = discovered()
  expect(deviceRows(base, 'KIOSK', 'all')).toHaveLength(60) // the store's 58 devices and its 2 cameras
  expect(deviceRows(base, '10.64.60.2', 'all')).toHaveLength(64)

  // The 2 cameras are Excluded by the sample's rules, so the 58 others are on SNMP. No device is on
  // Ping only: a device is monitored with SNMP or not at all.
  const [kiosk] = deviceRows(base, 'kiosk', 'snmp')
  expect(deviceRows(base, 'kiosk', 'snmp')).toHaveLength(58)
  expect(deviceRows(base, 'kiosk', 'excluded')).toHaveLength(2)
  expect(deviceRows(base, '', 'snmp')).toHaveLength(9870)
  expect(deviceRows(base, '', 'ping')).toEqual([])
  expect(deviceCounts(base)).toEqual({
    all: 10156, snmp: 9870, ping: 0, excluded: 286, building: 118,
  })

  // The Poly phones with SNMP off are on Ping only, and the two filters share the 9,870 between them.
  // The kiosk store's phones are the ones its Ping only rows show.
  const phones = setOverride(base, 'poly-vvx', 'snmp', 'off')
  const phoneIds = (rows: readonly DeviceRow[]) =>
    rows.filter((row) => row.profileName === 'Poly VVX phones').map((row) => row.id)
  expect(deviceRows(phones, '', 'ping')).toHaveLength(5030)
  expect(deviceRows(phones, '', 'snmp')).toHaveLength(9870 - 5030)
  expect(phoneIds(deviceRows(base, 'kiosk', 'snmp')).length).toBeGreaterThan(0)
  expect(deviceRows(phones, 'kiosk', 'ping').map((row) => row.id)).toEqual(
    phoneIds(deviceRows(base, 'kiosk', 'snmp')),
  )
  expect(deviceCounts(phones)).toEqual({
    all: 10156, snmp: 9870 - 5030, ping: 5030, excluded: 286, building: 118,
  })

  // Two devices excluded by hand and a hostname rule, on top of the sample's two. The rule takes every
  // kiosk, so each is Excluded now and counts as that and nothing else. The counts add up to the
  // devices found.
  const yours = excludeDevices(base, ['dev-3', 'dev-4'])
  const mixed = addExclusionRule(yours, 'hostname', 'kiosk')
  expect(rowOf(mixed, kiosk.id)).toMatchObject({ monitoring: '—', status: 'Excluded' })
  expect(deviceRows(mixed, '', 'excluded')).toHaveLength(286 + 2 + 58)
  expect(deviceRows(mixed, 'kiosk', 'excluded')).toHaveLength(60)
  expect(deviceRows(mixed, 'kiosk', 'snmp')).toEqual([])
  const { all, snmp, ping, excluded } = deviceCounts(mixed)
  expect([snmp, ping, excluded]).toEqual([9870 - 2 - 58, 0, 286 + 2 + 58])
  expect(snmp + ping + excluded).toBe(all)
})

test('a choice of Show that is none of the five is read as All', () => {
  const s = excludeDevices(discovered(), ['dev-1'])
  const all = deviceRows(s, '', 'all')
  const kiosks = deviceRows(s, 'kiosk', 'all')
  expect(all).toHaveLength(10156)
  expect(kiosks).toHaveLength(60)

  // A select can hand over any text, and every object has names of its own, like "constructor".
  // The answers are compared as the very same array, so a failure does not print 10,156 rows.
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
  expect(deviceRows(s, 'ny-nyc-hq01-rtr1', 'excluded').map((row) => row.id)).toEqual(['dev-1'])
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
  const s = excludeDevices(base, ['dev-1'])

  expect(deviceRows(s, '', 'all')).toHaveLength(10156)
  expect(deviceRows(s, '   ', 'all')).toEqual(deviceRows(s, '', 'all'))
  expect(deviceRows(s, '  kiosk ', 'all')).toEqual(deviceRows(s, 'kiosk', 'all'))
  expect(deviceRows(s, 'no such device', 'all')).toEqual([])
  // It does not run from one column into the next: the name ends in RTR1 and the IP starts 10.10.
  expect(deviceRows(s, 'RTR1 10.10', 'all')).toEqual([])
  expect(deviceRows(s, 'RTR110.10', 'all')).toEqual([])
  // Only the four columns are searched, not the status, monitoring or polling. dev-1 says "Excluded"
  // as its status when it is excluded and "SNMP" as its monitoring when it is not, and neither word
  // finds it. What other devices say in their four columns does not matter to this.
  expect(rowOf(s, 'dev-1').status).toBe('Excluded')
  expect(deviceRows(s, 'excluded', 'all').map((row) => row.id)).not.toContain('dev-1')
  expect(rowOf(base, 'dev-1').monitoring).toBe('SNMP')
  expect(deviceRows(base, 'SNMP', 'all').map((row) => row.id)).not.toContain('dev-1')
})

test('counts add up to every device found', () => {
  const base = discovered()
  expect(deviceCounts(base)).toEqual({
    all: 10156, snmp: 9870, ping: 0, excluded: 286, building: 118,
  })

  const yours = excludeDevices(base, ['dev-1', 'dev-2', 'dev-3'])
  const mixed = addExclusionRule(yours, 'hostname', STORE)
  const counts = deviceCounts(mixed)
  expect(counts).toEqual({
    all: 10156, snmp: 9870 - 3 - 58, ping: 0, excluded: 286 + 3 + 58, building: 118,
  })
  expect(counts.snmp + counts.ping + counts.excluded).toBe(counts.all)

  // With the Poly phones on Ping only they add up the same way: 42 of the phones are in the store.
  const pinged = deviceCounts(setOverride(mixed, 'poly-vvx', 'snmp', 'off'))
  expect(pinged).toEqual({
    all: 10156, snmp: 9870 - 3 - 58 - 4988, ping: 4988, excluded: 286 + 3 + 58, building: 118,
  })
  expect(pinged.snmp + pinged.ping + pinged.excluded).toBe(pinged.all)

  // Each count is the number of rows its filter shows, and building is part of SNMP and Ping only.
  for (const show of ['all', 'snmp', 'ping', 'excluded', 'building'] as const) {
    expect(deviceRows(mixed, '', show), show).toHaveLength(counts[show])
  }
  expect(deviceRows(mixed, '', 'building').every((row) => row.monitoring !== '—')).toBe(true)
  expect(counts.all).toBe(foundDevices(mixed).length)
})

test('pages the rows', () => {
  const rows = deviceRows(discovered(), '', 'all')
  expect(PAGE_SIZE).toBe(50)

  const first = pageOf(rows, 1)
  expect(first).toMatchObject({ page: 1, pages: 204, from: 1, to: 50 })
  expect(first.rows).toEqual(rows.slice(0, 50))

  // 10,156 rows are 203 whole pages and 6 more, so the last page holds the 6.
  const last = pageOf(rows, 999)
  expect(last).toMatchObject({ page: 204, pages: 204, from: 10151, to: 10156 })
  expect(last.rows).toEqual(rows.slice(10150))
  expect(last.rows).toHaveLength(6)

  // The 60 rows of a search are a page and a part of one.
  const kiosks = deviceRows(discovered(), 'kiosk', 'all')
  const part = pageOf(kiosks, 2)
  expect(part).toMatchObject({ page: 2, pages: 2, from: 51, to: 60 })
  expect(part.rows).toEqual(kiosks.slice(50))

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
  const excluded = deviceRows(s, '', 'excluded')

  expect(deviceRows(s, '', 'all')).toBe(all)
  expect(deviceRows(s, 'kiosk', 'all')).toBe(kiosks)
  expect(deviceRows(s, '', 'excluded')).toBe(excluded)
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
  expect(deviceRows(s, '', 'excluded')).toBe(excluded)

  // A change to a state makes a new state, with a table of its own.
  const changed = excludeDevices(s, ['dev-1'])
  expect(deviceRows(changed, '', 'excluded')).toHaveLength(excluded.length + 1)
  expect(deviceRows(s, '', 'excluded')).toBe(excluded)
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

// A cluster's own Never scan: its devices are not found, so the Devices page has no row for them.
test("a device in a cluster's Never scan is not found, so the Devices page has no row for it", () => {
  const configured = withCluster(
    fillSampleMonitor(startSetup(initialState())),
    testCluster('data-center', 'Data center', '10.10.0.0/20\n10.10.16.0/21', {
      neverScanText: '10.10.19.0/27',
    }),
  )
  const s = skipDiscovery(startDiscovery(configured))
  expect(deviceRows(s, 'NJ-SEC-DC02-PDU278', 'all')).toEqual([])
  expect(deviceRows(s, 'NJ-SEC-DC02-PDU277', 'all')).toHaveLength(1)
  expect(deviceCounts(s)).toMatchObject({ all: 10156 - 32, excluded: 6 })
})
