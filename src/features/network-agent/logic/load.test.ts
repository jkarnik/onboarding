import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { CustomizedProfile, NetworkAgentState } from '../types'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { addExclusionRule, excludeDevices, includeDevice } from './exclusions'
import type { Device } from './inventory'
import {
  COLLECTOR_CAPACITY, COLLECTOR_LIMIT, FILL, PING_LOAD, capacityAtLoads, capacityAtSettings,
  filledDevices, monitoredLoads, snmpLoads, totalLoad,
} from './load'
import { setDefault, setOverride } from './polling'
import { resetToStandard, saveCustomizedProfile } from './profileEditor'
import { profileIdOf } from './profiles'
import { startSetup } from './setup'
import { connectInRegion, filledSample, pollEvery } from './testStates'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  filledSample(connectInRegion(startSetup(initialState())))

// The same demo with discovery run to the end, so the 10,156 devices outside the lab (never scanned)
// are found. The sample's rules exclude the last 280 of them, so 9,870 are monitored.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

// A hostname rule that takes out the 238 devices whose names hold NV-: the four stores' devices.
const HOSTNAME = 'NV-'

// The Poly VVX phones, the biggest profile: 5,030 of the 9,870 devices monitored. The tests turn SNMP
// off for them to make devices that are only pinged.
const POLY = 'poly-vvx'

// One of the devices found, as the inventory has it.
function deviceOf(s: NetworkAgentState, id: string): Readonly<Device> {
  const device = foundDevices(s).find((d) => d.id === id)
  if (device === undefined) throw new Error(`No device ${id} has been found`)
  return device
}

// What each monitored device loads, by device id.
const loadsById = (s: NetworkAgentState): Map<string, number> =>
  new Map(monitoredLoads(s).map(({ device, load }) => [device.id, load]))

// The different loads, smallest first, of the monitored devices that `isIn` picks and of the rest.
function loadsOf(s: NetworkAgentState, isIn: (device: Readonly<Device>) => boolean) {
  const inside = new Set<number>()
  const outside = new Set<number>()
  for (const { device, load } of monitoredLoads(s)) (isIn(device) ? inside : outside).add(load)
  const sorted = (loads: Set<number>) => [...loads].sort((a, b) => a - b)
  return { inside: sorted(inside), outside: sorted(outside) }
}

// The devices that use one profile: a standard profile, or the draft of a new device model.
const usesProfile = (id: string) => (device: Readonly<Device>) => profileIdOf(device) === id

// A profile as the editor's save gives it. Only the counts matter here.
const customizedOf = (metrics: number, customMetrics: number): CustomizedProfile => ({
  selection: {
    version: 1, device: 'Cisco ISR4451-X', sys_object_id: '', selected_oids: [], extends: [],
    static_tags: [],
  },
  metrics,
  customMetrics,
})

test('a collector takes up to 875 load units, 85% of its 1,030', () => {
  expect(COLLECTOR_CAPACITY).toBe(1030)
  expect(FILL).toBe(0.85)
  expect(COLLECTOR_LIMIT).toBe(875)
  expect(PING_LOAD).toBe(0.1)
})

test('every sample device loads 1', () => {
  const s = discovered()
  const loads = monitoredLoads(s)

  expect(loads).toHaveLength(9870)
  expect(loads.every(({ load }) => load === 1)).toBe(true)
  // In the order the devices were found, each entry carrying the device itself. The 280 the sample's
  // rules exclude are the last found, so these are the first 9,870 of them.
  const monitored = foundDevices(s).slice(0, 9870)
  expect(loads.map(({ device }) => device.id)).toEqual(monitored.map((d) => d.id))
  expect(loads[0].device).toBe(monitored[0])
  expect(loads[0].device.id).toBe('dev-1')
})

test('only the devices found so far have a load, none before discovery starts', () => {
  expect(monitoredLoads(sampleReady())).toEqual([])

  // 30 ticks into the 60 of the scan: some of the devices are found, and not yet all of them.
  let s = startDiscovery(sampleReady())
  for (let i = 0; i < 30; i++) s = advanceDiscovery(s)
  const found = foundDevices(s)
  expect(found.length).toBeGreaterThan(0)
  expect(found.length).toBeLessThan(10156)
  expect(monitoredLoads(s).map(({ device }) => device.id)).toEqual(found.map((d) => d.id))
})

test('polling scales the load', () => {
  const base = discovered()
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const mine = usesProfile(profile)
  expect(STANDARD_PROFILES.some((p) => p.id === profile)).toBe(true)
  expect(foundDevices(base).filter(mine).length).toBeGreaterThan(1)

  // The profile of dev-1 at 30 s: its devices poll twice as often, so each loads 2, and no other
  // device does. At 120 s they poll half as often and load 0.5, at 300 s a fifth.
  expect(loadsOf(setOverride(base, profile, 'snmp', 30), mine)).toEqual({ inside: [2], outside: [1] })
  expect(loadsOf(setOverride(base, profile, 'snmp', 120), mine)).toEqual({ inside: [0.5], outside: [1] })
  expect(loadsOf(setOverride(base, profile, 'snmp', 300), mine)).toEqual({ inside: [0.2], outside: [1] })
})

test('a profile loads by the SNMP default until it has an interval of its own', () => {
  const base = discovered()
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const mine = usesProfile(profile)
  const snmpEvery = (s: NetworkAgentState, seconds: 30 | 60 | 120 | 300) =>
    setDefault(s, 'snmp', { on: true, seconds })

  // The default moves every profile that follows it: SNMP every 120 s halves every load, every 30 s
  // doubles it.
  expect(loadsOf(snmpEvery(base, 120), mine)).toEqual({ inside: [0.5], outside: [0.5] })
  expect(loadsOf(snmpEvery(base, 30), mine)).toEqual({ inside: [2], outside: [2] })

  // A profile with an interval of its own keeps it when the default moves, even one that equals the
  // default's 60 s, and the other profiles follow the default.
  const own = setOverride(base, profile, 'snmp', 60)
  const moved = snmpEvery(own, 120)
  expect(loadsOf(moved, mine)).toEqual({ inside: [1], outside: [0.5] })
  // Handed back to the default, it follows the default again.
  expect(loadsOf(setOverride(moved, profile, 'snmp', 'default'), mine)).toEqual({
    inside: [0.5], outside: [0.5],
  })
})

test('metrics scale the load', () => {
  const base = discovered()
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const mine = usesProfile(profile)
  const shipped = STANDARD_PROFILES.find((p) => p.id === profile)?.metrics ?? 0
  expect(shipped).toBe(82)

  // A profile saved with twice the metrics it ships with: its devices load 2, and no other does.
  const doubled = saveCustomizedProfile(base, profile, customizedOf(shipped * 2, shipped))
  expect(loadsOf(doubled, mine)).toEqual({ inside: [2], outside: [1] })
  // Half the metrics, half the load. Both scalings combine with the polling interval.
  const halved = saveCustomizedProfile(base, profile, customizedOf(shipped / 2, 0))
  expect(loadsOf(halved, mine)).toEqual({ inside: [0.5], outside: [1] })
  expect(loadsOf(setOverride(doubled, profile, 'snmp', 30), mine)).toEqual({ inside: [4], outside: [1] })
  expect(loadsOf(setOverride(doubled, profile, 'snmp', 120), mine)).toEqual({ inside: [1], outside: [1] })
  // Customized with the metrics it ships with is no change.
  expect(loadsOf(saveCustomizedProfile(base, profile, customizedOf(shipped, 0)), mine)).toEqual({
    inside: [1], outside: [1],
  })
  // Given back to the standard profile, the load goes back to 1.
  expect(loadsOf(resetToStandard(doubled, profile), mine)).toEqual({ inside: [1], outside: [1] })
})

test("a draft's load goes by the metrics of its draft model", () => {
  const base = discovered()
  const lte = DRAFT_MODELS.find((model) => model.id === 'northlink-lte-200')
  if (lte === undefined) throw new Error('The catalog has no Northlink LTE-200 draft')
  const mine = usesProfile(lte.id)
  const devicesOfLte = foundDevices(base).filter(mine)
  expect(devicesOfLte).toHaveLength(lte.devices)

  // The draft as it ships loads 1, whatever its count is, because the count is its own standard.
  expect(loadsOf(base, mine)).toEqual({ inside: [1], outside: [1] })
  // Saved with twice its metrics, only the devices of that model load 2.
  const doubled = saveCustomizedProfile(base, lte.id, customizedOf(lte.metrics * 2, lte.metrics))
  expect(loadsOf(doubled, mine)).toEqual({ inside: [2], outside: [1] })
})

test('a profile with SNMP off is ping only and loads PING_LOAD', () => {
  const base = discovered()
  const phones = setOverride(base, POLY, 'snmp', 'off')
  const loads = monitoredLoads(phones)

  // Ping only is still monitoring, so all 9,870 devices are counted. The phones load PING_LOAD each and
  // every other device is on SNMP at 1, in the order the devices were found.
  expect(loads).toHaveLength(9870)
  expect(loads.map(({ device }) => device.id)).toEqual(monitoredLoads(base).map(({ device }) => device.id))
  expect(loadsOf(phones, usesProfile(POLY))).toEqual({ inside: [PING_LOAD], outside: [1] })
  expect(loads.filter(({ mode }) => mode === 'ping')).toHaveLength(5030)
  expect(totalLoad(loads)).toBeCloseTo(4840 + 5030 * PING_LOAD, 6)

  // The setting belongs to the profile: another profile can still poll at an interval of its own, and
  // the phones stay on Ping only beside it.
  const ruckus = setOverride(phones, 'ruckus-icx', 'snmp', 120)
  expect(loadsOf(ruckus, usesProfile('ruckus-icx'))).toEqual({ inside: [0.5], outside: [0.1, 1] })

  // SNMP off by default makes every device ping only. A profile with an SNMP interval of its own is on
  // SNMP again, and loads by that interval.
  const pinged = setDefault(base, 'snmp', { on: false, seconds: 60 })
  expect(monitoredLoads(pinged).every(({ mode, load }) => mode === 'ping' && load === PING_LOAD)).toBe(true)
  expect(loadsOf(setOverride(pinged, POLY, 'snmp', 120), usesProfile(POLY))).toEqual({
    inside: [0.5], outside: [PING_LOAD],
  })
})

test('Ping only loads 0.1, whatever its interval and the metrics of its profile', () => {
  const base = discovered()
  const phones = setOverride(base, POLY, 'snmp', 'off')
  const mine = usesProfile(POLY)
  const shipped = STANDARD_PROFILES.find((p) => p.id === POLY)?.metrics ?? 0
  const heavy = saveCustomizedProfile(phones, POLY, customizedOf(shipped * 3, shipped * 2))

  // The seconds between pings, by the default or the profile's own, and the metrics the profile collects
  // do not change it.
  const same = { inside: [0.1], outside: [1] }
  expect(loadsOf(phones, mine)).toEqual(same)
  expect(loadsOf(setDefault(phones, 'ping', { on: true, seconds: 10 }), mine)).toEqual(same)
  expect(loadsOf(setOverride(phones, POLY, 'ping', 300), mine)).toEqual(same)
  expect(loadsOf(heavy, mine)).toEqual(same)

  // Back on SNMP, the devices load by the interval and the metrics again: three times the metrics at
  // 30 s is 3 × 2, and a profile handed back to the default is 3 at 60 s.
  expect(loadsOf(setOverride(heavy, POLY, 'snmp', 30), mine)).toEqual({ inside: [6], outside: [1] })
  expect(loadsOf(setOverride(heavy, POLY, 'snmp', 'default'), mine)).toEqual({ inside: [3], outside: [1] })
})

test("Ping's interval doesn't change the load of an SNMP device", () => {
  const base = discovered()
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const mine = usesProfile(profile)

  // Ping is on beside SNMP at the defaults, every 60 s. Pinging every 10 s or every 300 s, by the default
  // or for the profile, leaves every device on SNMP at the load it had, and so does asking for Ping off,
  // which is passed over since Ping is always on.
  const asBefore = [
    setDefault(base, 'ping', { on: true, seconds: 10 }),
    setDefault(base, 'ping', { on: true, seconds: 300 }),
    setDefault(base, 'ping', { on: false, seconds: 60 }),
    setOverride(base, profile, 'ping', 10),
    setOverride(base, profile, 'ping', 'off'),
  ]
  for (const s of asBefore) {
    expect(loadsOf(s, mine)).toEqual({ inside: [1], outside: [1] })
    expect(monitoredLoads(s).every(({ mode }) => mode === 'snmp')).toBe(true)
  }

  // The SNMP interval is what counts. At 120 s every load halves, whether Ping is every 10 s or every
  // 300 s.
  const slow = setDefault(base, 'snmp', { on: true, seconds: 120 })
  for (const ping of [10, 300] as const) {
    const s = setDefault(slow, 'ping', { on: true, seconds: ping })
    expect(loadsOf(s, mine)).toEqual({ inside: [0.5], outside: [0.5] })
  }
})

test('each load says whether its device is on SNMP or Ping only', () => {
  const base = discovered()
  const modeOf = (s: NetworkAgentState, id: string) =>
    monitoredLoads(s).find(({ device }) => device.id === id)?.mode

  // Every sample device is on SNMP. A device of a profile with SNMP off says Ping only, and its
  // neighbours of other profiles do not.
  expect(monitoredLoads(base).every(({ mode }) => mode === 'snmp')).toBe(true)
  const phone = foundDevices(base).find(usesProfile(POLY))
  const other = foundDevices(base).find((device) => !usesProfile(POLY)(device))
  if (phone === undefined || other === undefined) throw new Error('The sample has no such devices')
  const phones = setOverride(base, POLY, 'snmp', 'off')
  expect(modeOf(phones, phone.id)).toBe('ping')
  expect(modeOf(phones, other.id)).toBe('snmp')

  // The mode is how the device is monitored, not how much it loads: a device whose profile polls
  // every 300 s loads 0.2 and is still on SNMP, and a profile given SNMP again says so again.
  const slow = setOverride(base, profileIdOf(deviceOf(base, 'dev-3')), 'snmp', 300)
  expect(modeOf(slow, 'dev-3')).toBe('snmp')
  expect(loadsById(slow).get('dev-3')).toBe(0.2)
  expect(modeOf(setOverride(phones, POLY, 'snmp', 'default'), phone.id)).toBe('snmp')
})

test('devices a rule or the customer excluded are left out', () => {
  const base = discovered()
  const members = foundDevices(base)
    .filter(({ hostname }) => hostname.toLowerCase().includes(HOSTNAME.toLowerCase())).map(({ id }) => id)
  expect(members.length).toBeGreaterThan(0)
  expect(members).not.toContain('dev-1')
  const idsOf = (s: NetworkAgentState) => monitoredLoads(s).map(({ device }) => device.id)
  // The devices found that the sample's rules leave, the first 9,870, less `gone`.
  const without = (gone: readonly string[]) => {
    const out = new Set(gone)
    return foundDevices(base).slice(0, 9870).map((d) => d.id).filter((id) => !out.has(id))
  }

  // Two devices excluded by hand, and a hostname rule that takes out the 238 devices named NV-: 230
  // monitored ones, and 8 cameras the sample's rules have excluded already. Whatever is left stays in the
  // order the devices were found.
  expect(members).toHaveLength(238)
  const yours = excludeDevices(base, ['dev-1', 'dev-2'])
  const ruled = addExclusionRule(yours, 'hostname', HOSTNAME)
  expect(idsOf(yours)).toEqual(without(['dev-1', 'dev-2']))
  expect(idsOf(addExclusionRule(base, 'hostname', HOSTNAME))).toEqual(without(members))
  expect(idsOf(ruled)).toEqual(without(['dev-1', 'dev-2', ...members]))
  expect(monitoredLoads(ruled)).toHaveLength(9870 - 2 - 230)

  // A device that is excluded by hand and removed by a rule is left out once.
  const both = excludeDevices(ruled, [members[0]])
  expect(idsOf(both)).toEqual(idsOf(ruled))
})

test('devices the customer excluded are left out, and an exception to a rule is in', () => {
  const base = discovered()
  const idsOf = (s: NetworkAgentState) => monitoredLoads(s).map(({ device }) => device.id)
  const monitored = foundDevices(base).slice(0, 9870).map((d) => d.id)

  // Two devices excluded by hand are left out, and the rest stay in the order they were found.
  const gone = new Set(['dev-1', 'dev-2'])
  const excluded = excludeDevices(base, [...gone])
  expect(idsOf(excluded)).toEqual(monitored.filter((id) => !gone.has(id)))

  // A printer the sample's rule excludes, included, is monitored like any device: on SNMP, loading
  // 1, last in the order found because the printers were found last.
  const printer = foundDevices(base).find((d) => d.hostname.toLowerCase().includes('printer'))
  if (printer === undefined) throw new Error('The sample has no printer')
  const included = includeDevice(base, printer.id)
  expect(idsOf(included)).toEqual([...monitored, printer.id])
  expect(loadsById(included).get(printer.id)).toBe(1)
  const loads = monitoredLoads(included)
  expect(loads[loads.length - 1].mode).toBe('snmp')
})

test('excluded devices load nothing, whatever their profile polls', () => {
  const base = discovered()
  const phoneIds = foundDevices(base).filter(usesProfile(POLY)).map(({ id }) => id)
  expect(phoneIds).toHaveLength(5030)
  const phones = setOverride(base, POLY, 'snmp', 'off')
  const total = (s: NetworkAgentState) => totalLoad(monitoredLoads(s))

  // A phone the customer excluded has no load at all, not even PING_LOAD, and the others keep theirs.
  const three = excludeDevices(phones, phoneIds.slice(0, 3))
  expect(monitoredLoads(three)).toHaveLength(9870 - 3)
  expect(loadsById(three).has(phoneIds[0])).toBe(false)
  expect(total(three)).toBeCloseTo(total(phones) - 3 * PING_LOAD, 6)

  // A rule that removes the Polycom phones takes all of them out, and what is left is the 4,840
  // devices on SNMP at 1 each, whether the phones are on SNMP or Ping only.
  const ruled = addExclusionRule(phones, 'mac-vendor', 'Polycom')
  expect(monitoredLoads(ruled)).toHaveLength(4840)
  expect(monitoredLoads(ruled).every(({ mode, load }) => mode === 'snmp' && load === 1)).toBe(true)
  expect(total(ruled)).toBe(4840)
  expect(monitoredLoads(addExclusionRule(base, 'mac-vendor', 'Polycom'))).toHaveLength(4840)

  // An exception to the rule is monitored the way its profile is: only pinged, loading PING_LOAD.
  const exception = includeDevice(ruled, phoneIds[0])
  expect(loadsById(exception).get(phoneIds[0])).toBe(PING_LOAD)
  expect(monitoredLoads(exception).find(({ device }) => device.id === phoneIds[0])?.mode).toBe('ping')
})

test('capacity at the settings', () => {
  const base = discovered()
  const all = foundDevices(base).map((d) => d.id)

  // The sample's settings are what 1,030 devices to a collector is counted at.
  expect(capacityAtSettings(base)).toBe(1030)
  // Every profile polling every 30 s: twice the load, half the devices. 515 goes up to 520.
  expect(capacityAtSettings(pollEvery(base, 30))).toBe(520)
  expect(capacityAtSettings(pollEvery(base, 120))).toBe(2060)
  expect(capacityAtSettings(pollEvery(base, 300))).toBe(5150)
  // It is the average that counts: one profile of a few devices polled more often changes it only a
  // little.
  expect(capacityAtSettings(setOverride(base, 'northlink-lte-200', 'snmp', 30))).toBe(1030)
  // Devices that are only pinged are on the Ping only machines, so they are not averaged in. The Poly
  // phones on Ping only leave 4,840 devices at 1 each, so a collector takes the 1,030 it did. (It was
  // 1,900 while the phones' 0.1 loads were on the collectors.)
  expect(capacityAtSettings(setOverride(base, POLY, 'snmp', 'off'))).toBe(1030)
  // The phones on Ping only with the others polled every 30 s: the 4,840 devices load 2 each.
  expect(capacityAtSettings(pollEvery(setOverride(base, POLY, 'snmp', 'off'), 30))).toBe(520)
  // Every device on Ping only, by SNMP off by default: no device is on a collector, so there is no
  // load to average and the capacity is the plain 1,030.
  expect(capacityAtSettings(setDefault(base, 'snmp', { on: false, seconds: 60 }))).toBe(1030)

  // Only the devices that are monitored are averaged, not every device found. With half of them
  // excluded, the other half still load 1 each, so 1,030 stays; polled every 30 s they load 2 each,
  // and it is 520. Dividing by all 9,870 devices the rules leave, excluded ones too, would give 2,060
  // and 1,030.
  const excludedHalf = excludeDevices(base, all.filter((_, i) => i % 2 === 0))
  expect(monitoredLoads(excludedHalf)).toHaveLength(4935)
  expect(capacityAtSettings(excludedHalf)).toBe(1030)
  expect(capacityAtSettings(pollEvery(excludedHalf, 30))).toBe(520)

  // Nothing monitored: before discovery has found a device, and with all of them excluded.
  expect(capacityAtSettings(sampleReady())).toBe(1030)
  expect(capacityAtSettings(excludeDevices(base, all))).toBe(1030)
})

test('capacity at any loads, not only those of a state', () => {
  const s = discovered()
  const loads = monitoredLoads(s)
  const scaled = (factor: number) => loads.map((entry) => ({ ...entry, load: entry.load * factor }))

  // The state's own loads give the state's capacity.
  expect(capacityAtLoads(loads)).toBe(1030)
  expect(capacityAtLoads(loads)).toBe(capacityAtSettings(s))
  // The same devices at half the load take twice as many to a collector, and at twice the load half
  // as many. 515 goes up to 520.
  expect(capacityAtLoads(scaled(0.5))).toBe(2060)
  expect(capacityAtLoads(scaled(2))).toBe(520)
  // No devices, or devices that load nothing, leave nothing to divide by.
  expect(capacityAtLoads([])).toBe(1030)
  expect(capacityAtLoads(scaled(0))).toBe(1030)
})

test('a collector is filled to its limit scaled with its capacity', () => {
  // At the sample's capacity this is the limit itself. Polling half as often doubles the capacity
  // to 2,060 and this to 1,750. Polling twice as often halves the capacity to 520 (515 rounded up)
  // and this to 875 × 520 / 1,030 = 441.7, which is 442.
  expect(filledDevices(COLLECTOR_CAPACITY)).toBe(COLLECTOR_LIMIT)
  expect(filledDevices(2060)).toBe(1750)
  expect(filledDevices(520)).toBe(442)
  // It follows the capacity of the state it is given.
  expect(filledDevices(capacityAtSettings(discovered()))).toBe(875)
})

test('totalLoad adds up what the devices load', () => {
  const loads = monitoredLoads(discovered())
  expect(totalLoad(loads)).toBe(9870)
  expect(totalLoad([])).toBe(0)
  // Anything that has a load counts, such as the units and the collectors of the plan.
  expect(totalLoad([{ load: 875 }, { load: 0.5 }])).toBe(875.5)
  // The loads are added one after another from the first, which is the one order every total of a
  // load keeps: 0.1 + 0.2 + 0.3 comes to 0.6000000000000001, and 0.1 + (0.2 + 0.3) to 0.6.
  expect(totalLoad([{ load: 0.1 }, { load: 0.2 }, { load: 0.3 }])).toBe(0.1 + 0.2 + 0.3)
  expect(totalLoad([{ load: 0.1 }, { load: 0.2 }, { load: 0.3 }])).not.toBe(0.6)
})

test('the loads of a state are worked out once, and each state has its own', () => {
  const s = discovered()
  expect(monitoredLoads(s)).toBe(monitoredLoads(s))

  // The next state is worked out on its own, and the first state's answer is as it was.
  const next = setOverride(s, profileIdOf(deviceOf(s, 'dev-1')), 'snmp', 30)
  expect(monitoredLoads(next)).not.toBe(monitoredLoads(s))
  expect(loadsById(next).get('dev-1')).toBe(2)
  expect(loadsById(s).get('dev-1')).toBe(1)
})

test('a device moved to ping only loads PING_LOAD, whatever its profile polls', () => {
  const base = discovered()
  const ids = foundDevices(base).filter(usesProfile(POLY)).slice(0, 3).map(({ id }) => id)
  const moved = { ...base, review: { ...base.review, pingOnly: ids } }
  const loads = monitoredLoads(moved)

  // Only the three change, to Ping only at a flat PING_LOAD, and every device is still counted in
  // the order it was found.
  expect(loads).toHaveLength(9870)
  expect(loads.map(({ device }) => device.id)).toEqual(monitoredLoads(base).map(({ device }) => device.id))
  expect(loads.filter(({ mode }) => mode === 'ping').map(({ device }) => device.id)).toEqual(ids)
  for (const id of ids) expect(loadsById(moved).get(id)).toBe(PING_LOAD)
  expect(totalLoad(loads)).toBeCloseTo(9870 - 3 * (1 - PING_LOAD), 6)

  // The profile's own interval makes no difference to what the device loads, as for any Ping only one.
  const polled = setOverride(moved, POLY, 'snmp', 300)
  for (const id of ids) expect(loadsById(polled).get(id)).toBe(PING_LOAD)

  // A device the customer excluded is not monitored, moved or not.
  const excluded = excludeDevices(moved, [ids[0]])
  expect(monitoredLoads(excluded)).toHaveLength(9869)
  expect(loadsById(excluded).has(ids[0])).toBe(false)
})

test('the SNMP loads leave out the devices that are only pinged, and so does the capacity', () => {
  const base = discovered()
  expect(snmpLoads(base)).toHaveLength(9870)
  expect(snmpLoads(base)).toBe(snmpLoads(base))

  // The phones with SNMP off, and three devices moved: none of them is on an SNMP machine now. The
  // devices that are left load 1 each, so a collector takes what it did, and not the 1,900 it took
  // while the 0.1 loads of the phones brought the average down.
  const phones = setOverride(base, POLY, 'snmp', 'off')
  expect(snmpLoads(phones)).toHaveLength(4840)
  expect(snmpLoads(phones).every(({ mode }) => mode === 'snmp')).toBe(true)
  expect(capacityAtSettings(phones)).toBe(1030)
  const moved = { ...base, review: { ...base.review, pingOnly: ['dev-1', 'dev-2', 'dev-3'] } }
  expect(snmpLoads(moved)).toHaveLength(9867)
  expect(capacityAtSettings(moved)).toBe(1030)

  // With every device only pinged no SNMP machine has a load to average, so it is the plain 1,030.
  const pinged = setDefault(base, 'snmp', { on: false, seconds: 60 })
  expect(snmpLoads(pinged)).toHaveLength(0)
  expect(capacityAtSettings(pinged)).toBe(1030)
})
