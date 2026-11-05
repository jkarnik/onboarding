import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { CustomizedProfile, NetworkAgentState } from '../types'
import { devicesInRange, setMonitorMode, setPolling } from './devices'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { addExclusionRule, excludeDevices, includeDevice } from './exclusions'
import { connectAgentNow } from './install'
import type { Device } from './inventory'
import {
  COLLECTOR_CAPACITY, COLLECTOR_LIMIT, FILL, PING_LOAD, capacityAtLoads, capacityAtSettings,
  filledDevices, monitoredLoads, totalLoad,
} from './load'
import { fillSampleMonitor } from './monitor'
import { resetToStandard, saveCustomizedProfile } from './profileEditor'
import { profileIdOf, setProfilePolling } from './profiles'
import { startSetup } from './setup'

// A demo in setup with the agent connected and the presenter's sample in step 2.
const sampleReady = (): NetworkAgentState =>
  fillSampleMonitor(connectAgentNow(startSetup(initialState())))

// The same demo with discovery run to the end, so all 10,214 devices are found. The sample's rules
// exclude the last 344 of them, so 9,870 are monitored.
const discovered = (): NetworkAgentState => skipDiscovery(startDiscovery(sampleReady()))

const RANGE = '10.64.60.0/24'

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
  // In the order the devices were found, each entry carrying the device itself. The 344 the sample's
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
  expect(found.length).toBeLessThan(10214)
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
  expect(loadsOf(setProfilePolling(base, profile, 30), mine)).toEqual({ inside: [2], outside: [1] })
  expect(loadsOf(setProfilePolling(base, profile, 120), mine)).toEqual({ inside: [0.5], outside: [1] })
  expect(loadsOf(setProfilePolling(base, profile, 300), mine)).toEqual({ inside: [0.2], outside: [1] })

  // dev-1's own interval of 300 s loads it 0.2, and the other devices of its profile stay at 1.
  const own = setPolling(base, ['dev-1'], 300)
  expect(loadsById(own).get('dev-1')).toBe(0.2)
  expect(loadsOf(own, mine)).toEqual({ inside: [0.2, 1], outside: [1] })

  // An own interval wins over the profile's, whichever way it differs, 60 s included.
  const slow = setProfilePolling(base, profile, 120)
  expect(loadsById(setPolling(slow, ['dev-1'], 300)).get('dev-1')).toBe(0.2)
  expect(loadsById(setPolling(slow, ['dev-1'], 30)).get('dev-1')).toBe(2)
  expect(loadsById(setPolling(slow, ['dev-1'], 60)).get('dev-1')).toBe(1)
  expect(loadsOf(setPolling(slow, ['dev-1'], 60), mine)).toEqual({ inside: [0.5, 1], outside: [1] })
  // Given back to its profile, the device follows it again.
  expect(loadsById(setPolling(setPolling(slow, ['dev-1'], 300), ['dev-1'], null)).get('dev-1')).toBe(0.5)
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
  expect(loadsOf(setProfilePolling(doubled, profile, 30), mine)).toEqual({ inside: [4], outside: [1] })
  expect(loadsOf(setProfilePolling(doubled, profile, 120), mine)).toEqual({ inside: [1], outside: [1] })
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

test('Ping only loads 0.1', () => {
  const base = discovered()
  const ping = setMonitorMode(base, ['dev-1', 'dev-2'], 'ping')
  const loads = loadsById(ping)

  // Still monitored, so still counted; a device on SNMP is as it was.
  expect(monitoredLoads(ping)).toHaveLength(9870)
  expect(loads.get('dev-1')).toBe(0.1)
  expect(loads.get('dev-2')).toBe(0.1)
  expect(loads.get('dev-3')).toBe(1)

  // Its interval and its profile's metrics do not change it. Ping only loads 0.1 whatever they say.
  const profile = profileIdOf(deviceOf(base, 'dev-1'))
  const changed = setPolling(setProfilePolling(ping, profile, 30), ['dev-2'], 300)
  const shipped = STANDARD_PROFILES.find((p) => p.id === profile)?.metrics ?? 0
  const heavy = saveCustomizedProfile(changed, profile, customizedOf(shipped * 3, shipped * 2))
  for (const s of [changed, heavy]) {
    expect(loadsById(s).get('dev-1')).toBe(0.1)
    expect(loadsById(s).get('dev-2')).toBe(0.1)
  }
  // Back on SNMP, the device loads by its interval and metrics again.
  expect(loadsById(setMonitorMode(changed, ['dev-1'], 'snmp')).get('dev-1')).toBe(2)
})

test('each load says whether its device is on SNMP or Ping only', () => {
  const base = discovered()
  const modeOf = (s: NetworkAgentState, id: string) =>
    monitoredLoads(s).find(({ device }) => device.id === id)?.mode

  // Every sample device is on SNMP. A device set to Ping only says so, and its neighbours do not.
  expect(monitoredLoads(base).every(({ mode }) => mode === 'snmp')).toBe(true)
  const ping = setMonitorMode(base, ['dev-1', 'dev-2'], 'ping')
  expect(modeOf(ping, 'dev-1')).toBe('ping')
  expect(modeOf(ping, 'dev-2')).toBe('ping')
  expect(modeOf(ping, 'dev-3')).toBe('snmp')
  expect(monitoredLoads(ping).filter(({ mode }) => mode === 'ping')).toHaveLength(2)

  // The mode is how the device is monitored, not how much it loads: a device polled every 300 s
  // loads 0.2 and is still on SNMP, and one set back to SNMP says so again.
  const slow = setPolling(ping, ['dev-3'], 300)
  expect(modeOf(slow, 'dev-3')).toBe('snmp')
  expect(loadsById(slow).get('dev-3')).toBe(0.2)
  expect(modeOf(setMonitorMode(ping, ['dev-1'], 'snmp'), 'dev-1')).toBe('snmp')
})

test('ignored and excluded devices are left out', () => {
  const base = discovered()
  const members = devicesInRange(base, RANGE) ?? []
  expect(members.length).toBeGreaterThan(0)
  expect(members).not.toContain('dev-1')
  const idsOf = (s: NetworkAgentState) => monitoredLoads(s).map(({ device }) => device.id)
  // The devices found that the sample's rules leave, the first 9,870, less `gone`.
  const without = (gone: readonly string[]) => {
    const out = new Set(gone)
    return foundDevices(base).slice(0, 9870).map((d) => d.id).filter((id) => !out.has(id))
  }

  // Two ignored devices, and a range that takes out the four stores at 10.64.60.0/24: their 232
  // devices, and 8 cameras the sample's rules have excluded already. Whatever is left stays in the
  // order the devices were found.
  expect(members).toHaveLength(240)
  const ignored = setMonitorMode(base, ['dev-1', 'dev-2'], 'ignored')
  const ruled = addExclusionRule(ignored, 'range', RANGE)
  expect(idsOf(ignored)).toEqual(without(['dev-1', 'dev-2']))
  expect(idsOf(addExclusionRule(base, 'range', RANGE))).toEqual(without(members))
  expect(idsOf(ruled)).toEqual(without(['dev-1', 'dev-2', ...members]))
  expect(monitoredLoads(ruled)).toHaveLength(9870 - 2 - 232)

  // A device that is ignored and removed by a rule is left out once. The choices made for a
  // device that is left out do not bring it back, and once it is monitored again it counts as chosen.
  const [member] = members
  const both = setPolling(setMonitorMode(ruled, [member], 'ignored'), ['dev-1', member], 30)
  expect(idsOf(both)).toEqual(idsOf(ruled))
  expect(loadsById(setMonitorMode(both, ['dev-1'], 'snmp')).get('dev-1')).toBe(2)
  expect(loadsById(setMonitorMode(both, ['dev-1'], 'ping')).get('dev-1')).toBe(0.1)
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

test('capacity at the settings', () => {
  const base = discovered()
  const all = foundDevices(base).map((d) => d.id)

  // The sample's settings are what 1,030 devices to a collector is counted at.
  expect(capacityAtSettings(base)).toBe(1030)
  // Every device on its own interval of 30 s: twice the load, half the devices. 515 goes up to 520.
  expect(capacityAtSettings(setPolling(base, all, 30))).toBe(520)
  expect(capacityAtSettings(setPolling(base, all, 120))).toBe(2060)
  expect(capacityAtSettings(setPolling(base, all, 300))).toBe(5150)
  // Every other device on Ping only: 4,935 devices at 0.1 and 4,935 at 1 average 0.55, and
  // 1,030 ÷ 0.55 is 1,872.7, which is 1,870 to the nearest 10.
  const half = all.filter((_, i) => i % 2 === 0)
  expect(capacityAtSettings(setMonitorMode(base, half, 'ping'))).toBe(1870)
  // It is the average that counts: a few heavier devices change it only a little.
  expect(capacityAtSettings(setPolling(base, ['dev-1', 'dev-2'], 30))).toBe(1030)

  // Only the devices that are monitored are averaged, not every device found. With half of them
  // ignored, the other half still load 1 each, so 1,030 stays; polled every 30 s they load 2 each,
  // and it is 520. Dividing by all 9,870 devices the rules leave, ignored ones too, would give 2,060
  // and 1,030.
  const ignoredHalf = setMonitorMode(base, half, 'ignored')
  const otherHalf = all.filter((_, i) => i % 2 === 1)
  expect(monitoredLoads(ignoredHalf)).toHaveLength(4935)
  expect(capacityAtSettings(ignoredHalf)).toBe(1030)
  expect(capacityAtSettings(setPolling(ignoredHalf, otherHalf, 30))).toBe(520)

  // Nothing monitored: before discovery has found a device, and with all of them ignored.
  expect(capacityAtSettings(sampleReady())).toBe(1030)
  expect(capacityAtSettings(setMonitorMode(base, all, 'ignored'))).toBe(1030)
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
  const next = setPolling(s, ['dev-1'], 30)
  expect(monitoredLoads(next)).not.toBe(monitoredLoads(s))
  expect(loadsById(next).get('dev-1')).toBe(2)
  expect(loadsById(s).get('dev-1')).toBe(1)
})
