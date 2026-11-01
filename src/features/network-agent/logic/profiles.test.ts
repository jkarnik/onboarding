import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { CustomizedProfile, NetworkAgentState, PollingSeconds } from '../types'
import { deviceRows, effectiveMonitoring } from './deviceRows'
import { setPolling } from './devices'
import { foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { connectAgentNow } from './install'
import type { Device } from './inventory'
import { fillSampleMonitor } from './monitor'
import { resetToStandard, saveCustomizedProfile } from './profileEditor'
import { profileIdOf, profilePolling, setProfilePolling } from './profiles'
import { startSetup } from './setup'

// A demo with the agent connected and the sample in step 2, and discovery run to the end so all
// 9,870 devices are found.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(fillSampleMonitor(connectAgentNow(startSetup(initialState())))))

const RUCKUS = 'ruckus-icx'
const LTE = 'northlink-lte-200'

const usesRuckus = (device: Readonly<Device>) => device.profileId === RUCKUS
const isLte = (device: Readonly<Device>) => device.draftModelId === LTE

// The different texts the Polling column has for the devices that `isIn` picks, and for the rest.
// The rows are in the order the devices were found, so row i is the row of device i.
function textsOf(s: NetworkAgentState, isIn: (device: Readonly<Device>) => boolean) {
  const rows = deviceRows(s, '', 'all')
  const inside = new Set<string>()
  const outside = new Set<string>()
  foundDevices(s).forEach((device, i) => (isIn(device) ? inside : outside).add(rows[i].polling))
  return { inside: [...inside], outside: [...outside] }
}

// What the Polling column says for one device.
function pollingOf(s: NetworkAgentState, id: string): string | undefined {
  return deviceRows(s, '', 'all').find((row) => row.id === id)?.polling
}

test("sets a profile's interval", () => {
  const base = discovered()
  expect(foundDevices(base).filter(usesRuckus).length).toBeGreaterThan(0)
  // Nothing is set yet, so every device polls once a minute.
  expect(base.profiles.polling).toEqual({})
  expect(textsOf(base, usesRuckus)).toEqual({ inside: ['60 s'], outside: ['60 s'] })

  // Ruckus ICX switches to 120 s: its devices follow, and no other device does.
  const slower = setProfilePolling(base, RUCKUS, 120)
  expect(slower.profiles.polling).toEqual({ 'ruckus-icx': 120 })
  expect(profilePolling(slower, RUCKUS)).toBe(120)
  expect(profilePolling(slower, 'cisco-asa')).toBe(60)
  expect(textsOf(slower, usesRuckus)).toEqual({ inside: ['120 s'], outside: ['60 s'] })
  expect(base.profiles.polling).toEqual({}) // the state it was given is not changed

  // Back to 60 s takes the entry out, so nothing is saved for the profile, and the table is as it was.
  const back = setProfilePolling(slower, RUCKUS, 60)
  expect(back.profiles.polling).toEqual({})
  expect(textsOf(back, usesRuckus)).toEqual({ inside: ['60 s'], outside: ['60 s'] })
})

test('a device override still wins', () => {
  const base = discovered()
  const [mine, other] = foundDevices(base).filter(usesRuckus)
  // One Ruckus switch has 30 s of its own, and then the profile is set to 120 s.
  const s = setProfilePolling(setPolling(base, [mine.id], 30), RUCKUS, 120)

  expect(pollingOf(s, mine.id)).toBe('30 s · device')
  expect(pollingOf(s, other.id)).toBe('120 s')
  expect(effectiveMonitoring(s, mine)).toEqual({ mode: 'snmp', pollingSeconds: 30 })
  expect(effectiveMonitoring(s, other)).toEqual({ mode: 'snmp', pollingSeconds: 120 })

  // An interval of its own that equals the profile's is still its own, and so is 60 s.
  expect(pollingOf(setPolling(s, [mine.id], 120), mine.id)).toBe('120 s · device')
  expect(pollingOf(setPolling(s, [mine.id], 60), mine.id)).toBe('60 s · device')
  // Given back to its profile, the device polls at the profile's interval.
  expect(pollingOf(setPolling(s, [mine.id], null), mine.id)).toBe('120 s')
  // The override stays when the profile goes back to 60 s.
  expect(pollingOf(setProfilePolling(s, RUCKUS, 60), mine.id)).toBe('30 s · device')
})

test("a draft's interval", () => {
  const base = discovered()
  expect(foundDevices(base).filter(isLte).length).toBeGreaterThan(0)
  // A device of a model with no profile has no profile id, and its draft model's id stands for it.
  const s = setProfilePolling(base, LTE, 300)

  expect(s.profiles.polling).toEqual({ 'northlink-lte-200': 300 })
  expect(profilePolling(s, LTE)).toBe(300)
  expect(textsOf(s, isLte)).toEqual({ inside: ['300 s'], outside: ['60 s'] })
  expect(textsOf(setProfilePolling(s, LTE, null), isLte)).toEqual({ inside: ['60 s'], outside: ['60 s'] })
})

test('names the profile of a device: its profile, else its draft model', () => {
  const found = foundDevices(discovered())
  const standard = found.find(usesRuckus)
  const draft = found.find(isLte)
  if (standard === undefined || draft === undefined) throw new Error('The sample has no such device')

  expect(profileIdOf(standard)).toBe('ruckus-icx')
  expect(profileIdOf(draft)).toBe('northlink-lte-200')
  // The profiles in use are the 28 standard ones and the 3 draft models, each with devices found.
  expect(new Set(found.map(profileIdOf)).size).toBe(31)
})

test('a profile with no interval, or an id that is no profile, polls at 60 s', () => {
  const s = setProfilePolling(discovered(), RUCKUS, 120)

  expect(profilePolling(s, 'cisco-asa')).toBe(60)
  // An object answers to names of its own, which are no profile and must not be read as one.
  for (const id of ['nope', '', 'constructor', '__proto__', 'toString']) {
    expect(profilePolling(s, id)).toBe(60)
  }
})

test('60 s or null takes the interval out, and the others are kept', () => {
  const base = discovered()
  const two = setProfilePolling(setProfilePolling(base, RUCKUS, 120), 'cisco-asa', 300)
  expect(two.profiles.polling).toEqual({ 'ruckus-icx': 120, 'cisco-asa': 300 })

  expect(setProfilePolling(two, RUCKUS, 60).profiles.polling).toEqual({ 'cisco-asa': 300 })
  expect(setProfilePolling(two, RUCKUS, null).profiles.polling).toEqual({ 'cisco-asa': 300 })
  // Another interval replaces it. Nothing else in the state is touched.
  const faster = setProfilePolling(two, RUCKUS, 30)
  expect(faster.profiles.polling).toEqual({ 'ruckus-icx': 30, 'cisco-asa': 300 })
  expect(faster).toEqual({ ...two, profiles: { ...two.profiles, polling: faster.profiles.polling } })
  expect(faster.profiles.customized).toBe(two.profiles.customized)
})

test('gives back the same state when nothing changes', () => {
  const base = discovered()
  const slower = setProfilePolling(base, RUCKUS, 120)

  expect(setProfilePolling(base, RUCKUS, 60)).toBe(base)
  expect(setProfilePolling(base, RUCKUS, null)).toBe(base)
  expect(setProfilePolling(slower, RUCKUS, 120)).toBe(slower)
  // An id that is no profile could not be kept, and an interval that is no choice could not be
  // read back, so neither changes anything.
  for (const id of ['nope', '', 'constructor', '__proto__']) {
    expect(setProfilePolling(slower, id, 300)).toBe(slower)
  }
  expect(setProfilePolling(slower, RUCKUS, 45 as unknown as PollingSeconds)).toBe(slower)
  expect(setProfilePolling(slower, RUCKUS, Number.NaN as unknown as PollingSeconds)).toBe(slower)
})

test("saving a Customized profile or resetting it leaves the profile's interval alone", () => {
  const customized: CustomizedProfile = {
    selection: {
      version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
      static_tags: [],
    },
    metrics: 114,
    customMetrics: 4,
  }
  const slower = setProfilePolling(discovered(), RUCKUS, 120)

  const saved = saveCustomizedProfile(slower, RUCKUS, customized)
  expect(saved.profiles).toEqual({ customized: { 'ruckus-icx': customized }, polling: { 'ruckus-icx': 120 } })
  expect(resetToStandard(saved, RUCKUS).profiles).toEqual({ customized: {}, polling: { 'ruckus-icx': 120 } })
  // And the other way round: setting the interval keeps the Customized profile.
  expect(setProfilePolling(saved, RUCKUS, null).profiles).toEqual({
    customized: { 'ruckus-icx': customized }, polling: {},
  })
})
