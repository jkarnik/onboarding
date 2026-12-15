import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import type { CustomizedProfile, DraftStage, NetworkAgentState } from '../types'
import { deviceRows } from './deviceRows'
import { advanceDiscovery, foundDevices, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { addExclusionRule, excludeDevices, excludingRule, removeExclusionRule } from './exclusions'
import type { Device } from './inventory'
import { setTargetsText } from './monitor'
import { profilePolling, setOverride } from './polling'
import type { OidData } from './profileEditor'
import {
  editorTargetFor, resetToStandard, saveCustomizedProfile, selectionCounts, startSelectionOf,
} from './profileEditor'
import type { ProfileRow } from './profiles'
import { profileIdOf, profileRows, resetProfile } from './profiles'
import { startSetup } from './setup'
import { connectInRegion, customizedOf, filledSample, withoutRules } from './testStates'
import { isUnidentified } from './unidentified'

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

// The repo root, four folders above this test.
const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')

// The OID data the profile editor opens a profile with, read from its file under public/.
function dataOf(s: NetworkAgentState, profileId: string): OidData {
  const target = editorTargetFor(s, profileId)
  if (target === null) throw new Error(`${profileId} does not open in the editor`)
  return JSON.parse(readFileSync(resolve(ROOT, `public${target.dataFile}`), 'utf8'))
}

// A demo with the agent connected and the sample in step 2, and discovery run to the end so the 10,156
// devices outside the lab are found (the lab's 64 are on Never scan), 9,870 of them monitored.
const discovered = (): NetworkAgentState =>
  skipDiscovery(startDiscovery(filledSample(connectInRegion(startSetup(initialState())))))

const RUCKUS = 'ruckus-icx'
const LTE = 'northlink-lte-200'

const usesRuckus = (device: Readonly<Device>) => device.profileId === RUCKUS
const isLte = (device: Readonly<Device>) => device.draftModelId === LTE

// The different texts the Polling column has for the devices that `isIn` picks, and for the rest. The
// devices a rule removes, and those discovery cannot identify, are left out: they poll at no interval, and
// say so with a dash. Each device is
// paired with its row by the device's id, so the order of the rows does not matter.
function textsOf(s: NetworkAgentState, isIn: (device: Readonly<Device>) => boolean) {
  const textById = new Map(deviceRows(s, '', 'all').map((row) => [row.id, row.polling]))
  const inside = new Set<string>()
  const outside = new Set<string>()
  for (const device of foundDevices(s)) {
    if (excludingRule(s, device) !== null || isUnidentified(device)) continue
    const text = textById.get(device.id)
    if (text === undefined) throw new Error(`The table has no row for ${device.id}`)
    const group = isIn(device) ? inside : outside
    group.add(text)
  }
  return { inside: [...inside], outside: [...outside] }
}

test("sets a profile's interval", () => {
  const base = discovered()
  expect(foundDevices(base).filter(usesRuckus).length).toBeGreaterThan(0)
  // Nothing is overridden yet, so every device polls once a minute.
  expect(base.polling.overrides).toEqual({})
  expect(textsOf(base, usesRuckus)).toEqual({ inside: ['60 s'], outside: ['60 s'] })

  // Ruckus ICX switches to 120 s: its devices follow, and no other device does.
  const slower = setOverride(base, RUCKUS, 'snmp', 120)
  expect(slower.polling.overrides).toEqual({ 'ruckus-icx': { snmp: 120 } })
  expect(profilePolling(slower, RUCKUS)).toEqual({ ping: 60, snmp: 120 })
  expect(profilePolling(slower, 'cisco-asa')).toEqual({ ping: 60, snmp: 60 })
  expect(textsOf(slower, usesRuckus)).toEqual({ inside: ['120 s'], outside: ['60 s'] })
  expect(base.polling.overrides).toEqual({}) // the state it was given is not changed

  // Back to the default takes the override out, so nothing is saved for the profile, and the table is
  // as it was.
  const back = setOverride(slower, RUCKUS, 'snmp', 'default')
  expect(back.polling.overrides).toEqual({})
  expect(textsOf(back, usesRuckus)).toEqual({ inside: ['60 s'], outside: ['60 s'] })
})

test("a draft's interval", () => {
  const base = discovered()
  expect(foundDevices(base).filter(isLte).length).toBeGreaterThan(0)
  // A device of a model with no profile has no profile id, and its draft model's id stands for it.
  const s = setOverride(base, LTE, 'snmp', 300)

  expect(s.polling.overrides).toEqual({ 'northlink-lte-200': { snmp: 300 } })
  expect(profilePolling(s, LTE)).toEqual({ ping: 60, snmp: 300 })
  expect(textsOf(s, isLte)).toEqual({ inside: ['300 s'], outside: ['60 s'] })
  expect(textsOf(setOverride(s, LTE, 'snmp', 'default'), isLte)).toEqual({
    inside: ['60 s'], outside: ['60 s'],
  })
})

test('names the profile of a device: its profile, else its draft model', () => {
  const found = foundDevices(discovered())
  const standard = found.find(usesRuckus)
  const draft = found.find(isLte)
  if (standard === undefined || draft === undefined) throw new Error('The sample has no such device')

  expect(profileIdOf(standard)).toBe('ruckus-icx')
  expect(profileIdOf(draft)).toBe('northlink-lte-200')
  // The profiles of the devices found are the 29 standard ones and the 3 draft models, 32 in all. The
  // cameras' is used only by devices the sample's rules exclude, so the table lists the other 31. The 6
  // devices discovery cannot identify have no profile at all (the empty id).
  expect(new Set(found.map(profileIdOf)).size).toBe(33)
  expect(new Set(found.filter((device) => !isUnidentified(device)).map(profileIdOf)).size).toBe(32)
})

test("saving a Customized profile or resetting it leaves the profile's override alone", () => {
  const customized: CustomizedProfile = {
    selection: {
      version: 1, device: 'RUCKUS ICX 7150-48P', sys_object_id: '', selected_oids: [], extends: [],
      static_tags: [],
    },
    metrics: 114,
    customMetrics: 4,
  }
  const slower = setOverride(discovered(), RUCKUS, 'snmp', 120)

  const saved = saveCustomizedProfile(slower, RUCKUS, customized)
  expect(saved.profiles).toEqual({ customized: { 'ruckus-icx': customized } })
  expect(saved.polling).toEqual(slower.polling)
  const reset = resetToStandard(saved, RUCKUS)
  expect(reset.profiles).toEqual({ customized: {} })
  expect(reset.polling).toEqual(slower.polling)
  // And the other way round: giving the profile back to the default keeps the Customized profile.
  const back = setOverride(saved, RUCKUS, 'snmp', 'default')
  expect(back.profiles).toEqual({ customized: { 'ruckus-icx': customized } })
  expect(back.polling.overrides).toEqual({})
})

// The profiles table. The row of one profile, which a test needs to be in the table.
function rowOf(s: NetworkAgentState, id: string): ProfileRow {
  const row = profileRows(s).find((r) => r.id === id)
  if (row === undefined) throw new Error(`The table has no row for ${id}`)
  return row
}

test('lists the 31 profiles in use', () => {
  const rows = profileRows(discovered())
  const standard = rows.slice(3)

  expect(rows).toHaveLength(31)
  expect(new Set(rows.map((row) => row.id)).size).toBe(31)
  // The three drafts are Local profiles, so they come first, in the order of the catalog, with all the
  // devices of their models.
  expect(rows.slice(0, 3).map((row) => [row.id, row.devices, row.type])).toEqual([
    ['ruckus-icx-8200-48pf', 48, 'local'],
    ['northlink-lte-200', 30, 'local'],
    ['voltrix-pdu-24', 40, 'local'],
  ])
  // Then the 28 standard profiles, the one used by the most devices first.
  expect(standard.map((row) => row.type)).toEqual(Array(28).fill('standard'))
  expect(rows.some((row) => row.greyed)).toBe(false)
  expect(standard.slice(0, 3).map((row) => [row.id, row.devices])).toEqual([
    ['poly-vvx', 5030], ['ruckus-r-series', 720], ['servertech-pro2', 600],
  ])
  expect(standard[27]).toMatchObject({ id: 'cisco-isr-4000', devices: 4 })
  const inOrder = standard.every((row, i) => {
    const before = standard[i - 1]
    return before === undefined || before.devices > row.devices ||
      (before.devices === row.devices && before.name.localeCompare(row.name, 'en') < 0)
  })
  expect(inOrder).toBe(true)
  // Profiles with the same number of devices go by name, in the order a person reads it.
  const idsWith = (devices: number) => standard.filter((row) => row.devices === devices).map((row) => row.id)
  expect(idsWith(150)).toEqual(['arista-7280', 'juniper-qfx'])
  expect(idsWith(120)).toEqual(
    ['apc-rack-pdu', 'apc-smart-ups', 'cisco-isr-1100', 'fortinet-fortigate', 'zebra-zt'],
  )
  // Every device monitored is used by one profile. The customer has excluded none here, and the
  // sample's rules remove 280 of the 10,156 devices found, and 6 that discovery cannot identify are not
  // monitored either.
  const monitored = deviceRows(discovered(), '', 'all').filter((row) => row.monitoring !== '—')
  expect(rows.reduce((sum, row) => sum + row.devices, 0)).toBe(monitored.length)
  expect(monitored).toHaveLength(foundDevices(discovered()).length - 280 - 6)
  expect(foundDevices(discovered())).toHaveLength(10156)
  expect(monitored).toHaveLength(9870)
})

// The ids of the devices found that use a profile and that no rule removes, in the order they were
// found. The lab's 8 Ruckus ICX switches are never scanned, so they are not found and not among them.
const idsOf = (s: NetworkAgentState, profileId: string): string[] =>
  foundDevices(s)
    .filter((device) => profileIdOf(device) === profileId && excludingRule(s, device) === null)
    .map((device) => device.id)

test('used by counts the devices monitored', () => {
  const base = discovered()
  const ids = (s: NetworkAgentState) => profileRows(s).map((row) => row.id)
  expect(rowOf(base, 'poly-vvx')).toMatchObject({ devices: 5030, type: 'standard' })

  // A MAC vendor rule for Polycom takes all 5,030 Poly VVX phones out of monitoring. Nothing uses the
  // profile and it is not a Local one, so its row is gone, and the other rows are as they were.
  const ruled = addExclusionRule(base, 'mac-vendor', 'Polycom')
  expect(ids(ruled)).toEqual(ids(base).filter((id) => id !== 'poly-vvx'))
  expect(rowOf(ruled, RUCKUS)).toEqual(rowOf(base, RUCKUS))
  // With the rule taken away the phones are monitored again, and the table is as it was.
  expect(profileRows(removeExclusionRule(ruled, 'rule-3'))).toEqual(profileRows(base)) // after the sample's two

  // Excluding 7 of the 192 Ruckus ICX switches leaves 185 monitored, and no other row changes.
  const ruckus = idsOf(base, RUCKUS)
  expect(ruckus).toHaveLength(192)
  const someExcluded = excludeDevices(base, ruckus.slice(0, 7))
  expect(rowOf(someExcluded, RUCKUS)).toEqual({ ...rowOf(base, RUCKUS), devices: 185 })
  expect(rowOf(someExcluded, 'cisco-asa')).toEqual(rowOf(base, 'cisco-asa'))

  // With all 192 excluded the profile is used by none, so it drops out of the table.
  expect(ids(excludeDevices(base, ruckus))).not.toContain(RUCKUS)
  // An interval set for it keeps nothing there: it is a setting of the row, not a change to the profile.
  const slowAndExcluded = excludeDevices(setOverride(base, RUCKUS, 'snmp', 120), ruckus)
  expect(ids(slowAndExcluded)).toEqual(ids(excludeDevices(base, ruckus)))
  expect(profileRows(slowAndExcluded)).toHaveLength(30)
  // A Local profile stays, with 0 devices, and so does the greyed row of the standard one it extends.
  const localAndExcluded = excludeDevices(saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4)), ruckus)
  expect(rowOf(localAndExcluded, RUCKUS)).toMatchObject({ type: 'local', devices: 0, resettable: true })
  expect(profileRows(localAndExcluded).filter((row) => row.greyed)).toHaveLength(1)
  expect(profileRows(localAndExcluded)).toHaveLength(32)
})

test('the counts add up to the devices the table of devices monitors', () => {
  const base = discovered()
  const total = (s: NetworkAgentState) => profileRows(s).reduce((sum, row) => sum + row.devices, 0)
  const monitored = (s: NetworkAgentState) =>
    deviceRows(s, '', 'all').filter((row) => row.monitoring !== '—').length

  // A hostname rule for NV- removes 230 devices, and 7 Ruckus switches are excluded besides.
  const ruled = addExclusionRule(base, 'hostname', 'NV-')
  const s = excludeDevices(ruled, idsOf(base, RUCKUS).slice(0, 7))
  expect(monitored(s)).toBeLessThanOrEqual(9870 - 230)
  expect(total(s)).toBe(monitored(s))

  // A phone that is excluded and also removed by a rule is left out once, not twice.
  const phones = excludeDevices(base, idsOf(base, 'poly-vvx'))
  const both = addExclusionRule(phones, 'mac-vendor', 'Polycom')
  expect(total(both)).toBe(9870 - 5030)
  expect(monitored(both)).toBe(9870 - 5030)

  // The standard profiles stay in order of the devices monitored. With 4,500 of its 5,030 phones
  // excluded, Poly VVX has 530 left and comes after the profiles used by 720 and 600.
  const fewer = excludeDevices(base, idsOf(base, 'poly-vvx').slice(0, 4500))
  const order = profileRows(fewer).map((row) => row.id)
  expect(rowOf(fewer, 'poly-vvx').devices).toBe(530)
  expect(order.slice(3, 5)).toEqual(['ruckus-r-series', 'servertech-pro2'])
  expect(order.indexOf('poly-vvx')).toBeGreaterThan(4)
})

test('a standard profile is a Standard row with Customize', () => {
  const base = discovered()

  // As it ships: no metrics added, no interval set, and the editor opens it.
  expect(rowOf(base, RUCKUS)).toEqual({
    id: 'ruckus-icx', name: 'Ruckus ICX switches', type: 'standard', detail: null, devices: 192,
    metrics: 110, customMetrics: 0, ping: 'Default', snmp: 'Default', greyed: false,
    action: 'customize', resettable: false,
  })
  // The editor opens every standard profile, on the same OID data, so each has the button.
  expect(rowOf(base, 'poly-vvx')).toMatchObject({
    type: 'standard', detail: null, devices: 5030, action: 'customize', resettable: false,
  })
})

test('customizing makes a Local row and a greyed base row', () => {
  const base = discovered()
  const saved = saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4))
  const rows = profileRows(saved)

  // The Local profile extends the standard one with the four metrics, and has its devices.
  expect(rowOf(saved, RUCKUS)).toEqual({
    id: 'ruckus-icx', name: 'Ruckus ICX switches (Acme)', type: 'local',
    detail: 'extends Ruckus ICX switches · +4 metrics', devices: 192, metrics: 114, customMetrics: 4,
    ping: 'Default', snmp: 'Default', greyed: false, action: 'edit', resettable: true,
  })
  // The standard row stays, greyed, with none of them, and it follows the Local row.
  const greyed = rows.filter((row) => row.greyed)
  expect(greyed).toEqual([{
    id: 'ruckus-icx:standard', name: 'Ruckus ICX switches', type: 'standard',
    detail: 'customized as Ruckus ICX switches (Acme)', devices: 0, metrics: 110, customMetrics: 0,
    ping: '', snmp: '', greyed: true, action: null, resettable: false,
  }])
  expect(rows[rows.findIndex((row) => row.id === RUCKUS) + 1]).toBe(greyed[0])
  // One row more than before, no device counted twice, and no other row changed. No two rows share an
  // id, so what is kept by it (the load of the profile's devices) finds the Local profile.
  expect(rows).toHaveLength(32)
  expect(new Set(rows.map((row) => row.id)).size).toBe(32)
  expect(rows.reduce((sum, row) => sum + row.devices, 0)).toBe(9870)
  expect(rowOf(saved, 'cisco-asa')).toEqual(rowOf(base, 'cisco-asa'))
  // A single metric added is a metric, not "metrics".
  const one = saveCustomizedProfile(base, RUCKUS, customizedOf(111, 1))
  expect(rowOf(one, RUCKUS).detail).toBe('extends Ruckus ICX switches · +1 metric')
})

test('Reset to standard takes the Local row and the greyed one away and the devices back', () => {
  const base = discovered()
  const saved = saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4))

  const reset = resetProfile(saved, RUCKUS)

  // The table is the one it was before customizing, and the Standard row has its devices again.
  expect(profileRows(reset)).toEqual(profileRows(base))
  expect(rowOf(reset, RUCKUS)).toMatchObject({ type: 'standard', devices: 192, metrics: 110, customMetrics: 0 })
  expect(editorTargetFor(reset, RUCKUS)?.selection).toBeNull()
})

test("overrides don't make a profile Local", () => {
  const base = discovered()
  const set = setOverride(setOverride(base, RUCKUS, 'ping', 30), RUCKUS, 'snmp', 'off')

  // The cells say what was set, and nothing else about the row changes: still Standard, still with
  // Customize, with no greyed row and nothing to reset.
  expect(rowOf(set, RUCKUS)).toEqual({ ...rowOf(base, RUCKUS), ping: 'Every 30 s', snmp: 'Off · Ping only' })
  expect(profileRows(set)).toHaveLength(31)
  expect(rowOf(set, 'cisco-asa')).toEqual(rowOf(base, 'cisco-asa'))
  // A draft is Local whatever it is set to poll at, and no more for the interval.
  const draft = setOverride(base, LTE, 'snmp', 300)
  expect(rowOf(draft, LTE)).toEqual({ ...rowOf(base, LTE), snmp: 'Every 5 min' })
})

test('the Ping and SNMP cells read an interval in seconds up to 30 and in minutes from 60', () => {
  const base = discovered()
  const cell = (kind: 'ping' | 'snmp', value: 'default' | 'off' | number) =>
    rowOf(setOverride(base, RUCKUS, kind, value), RUCKUS)[kind]

  expect([10, 30, 60, 120, 300].map((seconds) => cell('ping', seconds))).toEqual([
    'Every 10 s', 'Every 30 s', 'Every 1 min', 'Every 2 min', 'Every 5 min',
  ])
  expect([30, 60, 120, 300].map((seconds) => cell('snmp', seconds))).toEqual([
    'Every 30 s', 'Every 1 min', 'Every 2 min', 'Every 5 min',
  ])
  expect(cell('snmp', 'off')).toBe('Off · Ping only')
  // Ping has no Off, since it is always on: asking for it leaves the cell as it was.
  expect(cell('ping', 'off')).toBe('Default')
  // Given back to the default, a profile says Default again.
  const slower = setOverride(base, RUCKUS, 'snmp', 120)
  expect(rowOf(setOverride(slower, RUCKUS, 'snmp', 'default'), RUCKUS).snmp).toBe('Default')
})

// The state with these models at a stage of their draft. A scan that is skipped to the end leaves
// every model waiting, so a test that needs a draft built or under way sets the stage itself. Only the
// stage is set: no ticks are done in it, and the pull request has not merged.
function atStage(s: NetworkAgentState, stage: DraftStage, ...ids: DraftModelId[]): NetworkAgentState {
  const drafts = { ...s.drafts }
  for (const id of ids) drafts[id] = { stage, ticksInStage: 0, merged: false }
  return { ...s, drafts }
}

// The drafts of these models are built: each model is monitoring, and its pull request is open.
const built = (s: NetworkAgentState, ...ids: DraftModelId[]) => atStage(s, 'monitoring', ...ids)

// The three draft models, in the order of the catalog.
const MODELS: DraftModelId[] = DRAFT_MODELS.map(({ id }) => id)

test('drafts are Local rows', () => {
  const base = discovered()
  const [ruckus, lte] = DRAFT_MODELS
  const draft = {
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF', type: 'local', devices: 48,
    metrics: ruckus.metrics, customMetrics: 0, ping: 'Default', snmp: 'Default', greyed: false,
    resettable: false,
  } as const

  // Until the model is monitoring the profile is being drafted, and there is nothing to edit yet.
  for (const stage of ['waiting', 'walk', 'draft'] as const) {
    expect(rowOf(atStage(base, stage, ruckus.id), ruckus.id), stage).toEqual({
      ...draft, detail: 'being drafted from an SNMP walk', action: null,
    })
  }
  // Then it is in use, proposed to New Relic's library, and opens in the editor.
  expect(rowOf(built(base, ruckus.id), ruckus.id)).toEqual({
    ...draft, detail: "drafted for you from an SNMP walk · proposed to New Relic's library", action: 'edit',
  })
  // Each model's row follows its own stage.
  const mixed = atStage(built(base, ruckus.id), 'walk', lte.id)
  expect(rowOf(mixed, ruckus.id)).toMatchObject({ action: 'edit' })
  expect(rowOf(mixed, lte.id)).toMatchObject({ detail: 'being drafted from an SNMP walk', action: null })
  // The three the first discovery finds come first in the table, in the order of the catalog, and a
  // draft has no greyed row. The fourth model has no device until a scheduled discovery finds one.
  const all = profileRows(built(base, ...MODELS))
  expect(all.slice(0, 3).map((row) => row.id)).toEqual(MODELS.slice(0, 3))
  expect(all).toHaveLength(31)
})

test('a draft the customer changed says so, and has no Reset to standard', () => {
  const [ruckus] = DRAFT_MODELS
  const edited = saveCustomizedProfile(
    built(discovered(), ...MODELS), ruckus.id, customizedOf(ruckus.metrics + 3, 3),
  )

  // It stays the draft's Local profile, with the metrics the customer added.
  expect(rowOf(edited, ruckus.id)).toEqual({
    id: 'ruckus-icx-8200-48pf', name: 'RUCKUS ICX 8200-48PF', type: 'local',
    detail: 'drafted for you from an SNMP walk · changed by you', devices: 48,
    metrics: ruckus.metrics + 3, customMetrics: 3, ping: 'Default', snmp: 'Default', greyed: false,
    action: 'edit', resettable: false,
  })
  // A draft extends no standard profile, so no row is greyed.
  expect(profileRows(edited)).toHaveLength(31)
  // Before the model is monitoring the profile is still being drafted, changed or not.
  const early = saveCustomizedProfile(
    atStage(discovered(), 'draft', ruckus.id), ruckus.id, customizedOf(ruckus.metrics + 3, 3),
  )
  expect(rowOf(early, ruckus.id)).toMatchObject({
    detail: 'being drafted from an SNMP walk', metrics: ruckus.metrics + 3, action: null,
  })
})

test("a merged flag saved at the draft stage leaves the row a draft's", () => {
  // Only a model that is monitoring can merge, but a saved state may carry the flag on an earlier stage.
  const base = discovered()
  const [ruckus] = DRAFT_MODELS
  const early: NetworkAgentState = {
    ...base,
    drafts: { ...base.drafts, [ruckus.id]: { stage: 'draft', ticksInStage: 1, merged: true } },
  }

  // The model has not got to monitoring, so its row is a draft being made, as the row of a model that
  // is waiting is. Its flag changes nothing.
  expect(rowOf(early, ruckus.id)).toMatchObject({
    name: 'RUCKUS ICX 8200-48PF', type: 'local', detail: 'being drafted from an SNMP walk', action: null,
  })
  expect(rowOf(early, ruckus.id)).toEqual(rowOf(base, ruckus.id))
})

test('every standard row has Customize, and a draft has Edit once it is monitoring', () => {
  const s = built(discovered(), ...MODELS)
  const rows = profileRows(s)

  // The editor opens every standard profile, and the three drafts, so every one of the 31 rows is its.
  expect(rows).toHaveLength(31)
  expect(rows.every((row) => editorTargetFor(s, row.id) !== null)).toBe(true)
  const standard = rows.filter((row) => row.type === 'standard')
  expect(standard).toHaveLength(28)
  expect(standard.every((row) => row.action === 'customize')).toBe(true)
  // A draft is Local and has Edit.
  expect(rows.filter((row) => row.type === 'local').map((row) => [row.id, row.action])).toEqual([
    ['ruckus-icx-8200-48pf', 'edit'], ['northlink-lte-200', 'edit'], ['voltrix-pdu-24', 'edit'],
  ])
  // A Local profile made from any other has Edit too, and can be reset to standard.
  const changed = saveCustomizedProfile(s, 'cisco-asa', customizedOf(60, 2))
  expect(rowOf(changed, 'cisco-asa')).toMatchObject({ type: 'local', action: 'edit', resettable: true })
  // Before the drafts are built, a draft has nothing to edit yet, and every standard profile has its button.
  const early = profileRows(discovered())
  expect(early.filter((row) => row.action !== null).map((row) => row.type))
    .toEqual(Array(28).fill('standard'))
})

// The pull requests of these drafts merge. A model has to be monitoring for that, which a state that
// skipped to the end of discovery has not got to, so each one is built first.
function merged(s: NetworkAgentState, ...ids: DraftModelId[]): NetworkAgentState {
  return ids.reduce((state, id) => mergeDraftPr(built(state, id), id), s)
}

test('a merged unchanged draft turns Standard; a changed one stays Local', () => {
  const base = built(discovered(), ...MODELS)
  const [ruckus, lte, pdu] = DRAFT_MODELS
  const edited = saveCustomizedProfile(base, pdu.id, customizedOf(pdu.metrics + 2, 2))
  const s = merged(edited, lte.id, pdu.id)

  // The Northlink draft was left as it was, so it is the library's profile: a Standard row like any
  // other, with Customize and nothing left of the draft.
  expect(rowOf(s, lte.id)).toEqual({
    id: 'northlink-lte-200', name: 'Northlink LTE-200', type: 'standard', detail: null, devices: 30,
    metrics: lte.metrics, customMetrics: 0, ping: 'Default', snmp: 'Default', greyed: false,
    action: 'customize', resettable: false,
  })
  // The Voltrix draft was changed, so it stays Local and in use, and nothing more happens to it.
  expect(rowOf(s, pdu.id)).toEqual({
    id: 'voltrix-pdu-24', name: 'Voltrix PDU-24', type: 'local',
    detail: 'drafted for you from an SNMP walk · changed by you', devices: 40,
    metrics: pdu.metrics + 2, customMetrics: 2, ping: 'Default', snmp: 'Default', greyed: false,
    action: 'edit', resettable: false,
  })
  expect(s.profiles.customized).toBe(edited.profiles.customized) // the merge leaves what was saved
  // The Local rows come first, the Ruckus draft that is still proposed and the changed Voltrix one. The
  // merged Northlink profile is among the Standard rows, which go by devices.
  const rows = profileRows(s)
  expect(rows).toHaveLength(31)
  expect(rows.slice(0, 2).map((row) => row.id)).toEqual([ruckus.id, pdu.id])
  const standard = rows.slice(2)
  const devices = standard.map((row) => row.devices)
  expect(standard.every((row) => row.type === 'standard')).toBe(true)
  expect(devices).toEqual([...devices].sort((a, b) => b - a))
  expect(standard.map((row) => row.id)).toContain(lte.id)
  // Reset takes the changed draft's copy away, and the row is the one the library's profile has.
  expect(rowOf(resetProfile(s, pdu.id), pdu.id)).toEqual(rowOf(merged(base, pdu.id), pdu.id))
  // An interval alone changes nothing about a draft, so it turns Standard too and keeps the interval.
  expect(rowOf(merged(setOverride(base, lte.id, 'snmp', 300), lte.id), lte.id)).toMatchObject({
    name: 'Northlink LTE-200', type: 'standard', detail: null, snmp: 'Every 5 min', action: 'customize',
  })
})

test('Customize on a merged draft makes a customized Standard profile, with Reset to standard', () => {
  const base = built(discovered(), ...MODELS)
  const [, lte] = DRAFT_MODELS
  const accepted = merged(base, lte.id) // left as it was at the merge: the library's profile now
  const saved = saveCustomizedProfile(accepted, lte.id, customizedOf(lte.metrics + 2, 2))
  const rows = profileRows(saved)

  // The copy came after the merge, so it customizes a Standard profile as for any other: the Local
  // profile that extends it, with the metrics added, and the standard row greyed below it.
  expect(rowOf(saved, lte.id)).toEqual({
    id: 'northlink-lte-200', name: 'Northlink LTE-200 (Acme)', type: 'local',
    detail: 'extends Northlink LTE-200 · +2 metrics', devices: 30, metrics: lte.metrics + 2,
    customMetrics: 2, ping: 'Default', snmp: 'Default', greyed: false, action: 'edit', resettable: true,
  })
  expect(rows.filter((row) => row.greyed)).toEqual([{
    id: 'northlink-lte-200:standard', name: 'Northlink LTE-200', type: 'standard',
    detail: 'customized as Northlink LTE-200 (Acme)', devices: 0, metrics: lte.metrics, customMetrics: 0,
    ping: '', snmp: '', greyed: true, action: null, resettable: false,
  }])
  // The drafts still being proposed come first, then the Local profile and its greyed row.
  expect(rows).toHaveLength(32)
  expect(rows.slice(0, 4).map((row) => row.name)).toEqual([
    'RUCKUS ICX 8200-48PF', 'Voltrix PDU-24', 'Northlink LTE-200 (Acme)', 'Northlink LTE-200',
  ])
  // Reset to standard gives back the table as it was after the merge.
  expect(profileRows(resetProfile(saved, lte.id))).toEqual(profileRows(accepted))
})

test('a draft changed before the merge stays a Local draft, saved again after it', () => {
  const base = built(discovered(), ...MODELS)
  const [, , pdu] = DRAFT_MODELS
  const edited = saveCustomizedProfile(base, pdu.id, customizedOf(pdu.metrics + 2, 2))
  const again = saveCustomizedProfile(merged(edited, pdu.id), pdu.id, customizedOf(pdu.metrics + 3, 3))

  // The merge found the customer's copy there, so the draft is theirs to keep: saving it again changes
  // the copy and nothing else. It does not become "(Acme)", and it has no greyed row.
  expect(rowOf(again, pdu.id)).toEqual({
    id: 'voltrix-pdu-24', name: 'Voltrix PDU-24', type: 'local',
    detail: 'drafted for you from an SNMP walk · changed by you', devices: 40,
    metrics: pdu.metrics + 3, customMetrics: 3, ping: 'Default', snmp: 'Default', greyed: false,
    action: 'edit', resettable: false,
  })
  expect(profileRows(again).filter((row) => row.greyed)).toEqual([])
})

test("giving up a changed draft's copy makes the next copy a customization of the Standard profile", () => {
  const base = built(discovered(), ...MODELS)
  const [, , pdu] = DRAFT_MODELS
  const edited = saveCustomizedProfile(base, pdu.id, customizedOf(pdu.metrics + 2, 2))
  const reset = resetProfile(merged(edited, pdu.id), pdu.id)

  // With no copy it is the library's profile, a Standard row. A copy saved now comes after the merge
  // that kept the draft Local, so it is a customization like any other, and no longer the draft.
  expect(rowOf(reset, pdu.id)).toMatchObject({ name: 'Voltrix PDU-24', type: 'standard', action: 'customize' })
  const again = saveCustomizedProfile(reset, pdu.id, customizedOf(pdu.metrics + 2, 2))
  expect(rowOf(again, pdu.id)).toMatchObject({
    name: 'Voltrix PDU-24 (Acme)', type: 'local', detail: 'extends Voltrix PDU-24 · +2 metrics',
    resettable: true,
  })
})

test('keeps a Local profile with no device found', () => {
  // A scan of 10.10.0.0/16 alone finds 2,960 devices, 2,920 of them monitored, of 20 profiles. It finds
  // no Ruckus ICX switch (the lab's 8 are on Never scan), no Poly phone, and no device of the Ruckus 8200
  // and the LTE draft models, but the Voltrix PDUs.
  const sample = filledSample(connectInRegion(startSetup(initialState())))
  const scan = skipDiscovery(startDiscovery(setTargetsText(sample, '10.10.0.0/16')))
  // An earlier scan built the LTE draft, and a narrower scan leaves it built.
  const narrow = built(scan, LTE)
  const ids = (s: NetworkAgentState) => profileRows(s).map((row) => row.id)

  expect(foundDevices(narrow)).toHaveLength(2966)
  expect(profileRows(narrow)).toHaveLength(20)
  expect(ids(narrow)).toContain('voltrix-pdu-24')
  for (const id of [RUCKUS, 'poly-vvx', LTE, 'ruckus-icx-8200-48pf']) expect(ids(narrow)).not.toContain(id)

  // A profile and a draft the customer changed, and a profile with only an interval set.
  const ruckusChanged = saveCustomizedProfile(narrow, RUCKUS, customizedOf(114, 4))
  const changed = saveCustomizedProfile(ruckusChanged, LTE, customizedOf(40, 5))
  const s = setOverride(changed, 'poly-vvx', 'snmp', 120)
  const rows = profileRows(s)

  // The two Local profiles are listed with no device, and the interval alone lists nothing. The changed
  // draft is among the drafts, in the catalog's order, and the Local profile made from a standard one
  // follows them with its greyed row under it.
  expect(rows).toHaveLength(23)
  expect(rows.slice(0, 4).map((row) => [row.id, row.devices])).toEqual([
    [LTE, 0], ['voltrix-pdu-24', 40], [RUCKUS, 0], ['ruckus-icx:standard', 0],
  ])
  expect(ids(s)).not.toContain('poly-vvx')
  expect(rowOf(s, RUCKUS)).toMatchObject({
    devices: 0, metrics: 114, customMetrics: 4, action: 'edit', resettable: true,
  })
  expect(rowOf(s, LTE)).toMatchObject({
    type: 'local', devices: 0, metrics: 40, customMetrics: 5,
    detail: 'drafted for you from an SNMP walk · changed by you', resettable: false,
  })
  // Once reset they are gone, and with no device found there is nothing to list. The interval is a
  // setting of the profile's row and stays.
  const reset = resetProfile(resetProfile(s, RUCKUS), LTE)
  expect(ids(reset)).toEqual(ids(narrow))
  expect(reset.polling.overrides).toEqual({ 'poly-vvx': { snmp: 120 } })
})

test('a merged draft with no device found is listed only while it is a Local profile', () => {
  // The same scan of 10.10.0.0/16 alone: the Voltrix PDUs are found and the Northlink LTE routers not.
  const sample = filledSample(connectInRegion(startSetup(initialState())))
  const narrow = skipDiscovery(startDiscovery(setTargetsText(sample, '10.10.0.0/16')))
  const ids = (s: NetworkAgentState) => profileRows(s).map((row) => row.id)
  const [, lte] = DRAFT_MODELS

  expect(ids(merged(narrow, lte.id))).not.toContain(lte.id)
  const changed = merged(saveCustomizedProfile(narrow, lte.id, customizedOf(40, 5)), lte.id)
  expect(rowOf(changed, lte.id)).toMatchObject({
    name: 'Northlink LTE-200', type: 'local', devices: 0,
    detail: 'drafted for you from an SNMP walk · changed by you',
  })
  expect(ids(resetProfile(changed, lte.id))).not.toContain(lte.id)
})

test('lists what discovery has found so far', () => {
  expect(profileRows(initialState())).toEqual([])

  let s = startDiscovery(filledSample(connectInRegion(startSetup(initialState()))))
  expect(profileRows(s)).toEqual([])
  for (let tick = 0; tick < 12; tick++) s = advanceDiscovery(s)
  const rows = profileRows(s)

  // Part of the devices are found, and so only some of the profiles are listed.
  expect(foundDevices(s).length).toBeGreaterThan(0)
  expect(foundDevices(s).length).toBeLessThan(10214)
  expect(rows.length).toBeGreaterThan(0)
  expect(rows.length).toBeLessThan(31)
  expect(rows.every((row) => row.devices > 0)).toBe(true)
  expect(rows.reduce((sum, row) => sum + row.devices, 0)).toBe(foundDevices(s).length)
})

test('works the rows out once for a state', () => {
  const s = discovered()
  const rows = profileRows(s)

  expect(profileRows(s)).toBe(rows)
  // A new state has rows of its own, and the old state keeps its.
  const next = setOverride(s, RUCKUS, 'snmp', 120)
  expect(profileRows(next)).not.toBe(rows)
  expect(profileRows(s)).toBe(rows)
  expect(rowOf(s, RUCKUS).snmp).toBe('Default')
})

test('resets a profile: its local copy goes, its overrides and the other profiles stay', () => {
  const base = discovered()
  const both = setOverride(saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4)), RUCKUS, 'snmp', 120)
  const other = setOverride(saveCustomizedProfile(both, LTE, customizedOf(40, 5)), 'cisco-asa', 'snmp', 300)
  const kept = (now: NetworkAgentState) => ({
    customized: now.profiles.customized, overrides: now.polling.overrides,
  })

  // Only the local copy goes. An interval is a setting of the profile's row and not a change to the
  // profile, so the Standard row has the interval the Local row had.
  expect(kept(resetProfile(both, RUCKUS))).toEqual({ customized: {}, overrides: { [RUCKUS]: { snmp: 120 } } })
  expect(rowOf(resetProfile(both, RUCKUS), RUCKUS)).toEqual({ ...rowOf(base, RUCKUS), snmp: 'Every 2 min' })
  // An interval alone is nothing to reset.
  const onlyInterval = setOverride(base, RUCKUS, 'snmp', 30)
  expect(resetProfile(onlyInterval, RUCKUS)).toBe(onlyInterval)
  // The profiles that are not reset keep what they had.
  expect(kept(resetProfile(other, RUCKUS))).toEqual({
    customized: { [LTE]: customizedOf(40, 5) },
    overrides: { [RUCKUS]: { snmp: 120 }, 'cisco-asa': { snmp: 300 } },
  })
  expect(resetProfile(other, 'cisco-asa')).toBe(other)
  expect(other.profiles.customized[RUCKUS]).toBeDefined() // the state it was given is not changed
  expect(profilePolling(other, RUCKUS)).toEqual({ ping: 60, snmp: 120 })
})

test("excluded devices don't count", () => {
  const base = discovered()

  // The sample's rules exclude all 242 Axis cameras, so no device uses their profile and it is not listed.
  expect(profileRows(base).some((row) => row.id === 'axis-q-series')).toBe(false)
  // With the rules taken away the cameras are monitored again, and their profile is listed with them.
  const open = withoutRules(base)
  expect(rowOf(open, 'axis-q-series')).toMatchObject({
    name: 'Axis network cameras', type: 'standard', devices: 242, metrics: 48,
  })
  expect(profileRows(open)).toHaveLength(32)
  // Cameras the customer excludes are not counted either, and a profile with all its devices excluded
  // is not listed.
  const cameras = idsOf(open, 'axis-q-series')
  expect(rowOf(excludeDevices(open, cameras.slice(0, 2)), 'axis-q-series').devices).toBe(240)
  expect(profileRows(excludeDevices(open, cameras)).some((row) => row.id === 'axis-q-series')).toBe(false)
})

test('reset gives back the same state when there is nothing to reset', () => {
  const base = discovered()
  const s = setOverride(saveCustomizedProfile(base, RUCKUS, customizedOf(114, 4)), 'cisco-asa', 'snmp', 300)

  expect(resetProfile(base, RUCKUS)).toBe(base)
  expect(resetProfile(s, LTE)).toBe(s)
  expect(resetProfile(s, 'poly-vvx')).toBe(s)
  // Nor is a name that is no profile's, including those every object has.
  for (const id of ['', 'nope', 'constructor', '__proto__', 'toString']) expect(resetProfile(s, id)).toBe(s)
  // After a reset there is nothing left to reset.
  const reset = resetProfile(s, RUCKUS)
  expect(resetProfile(reset, RUCKUS)).toBe(reset)
})

// What a profile ships with is what its data file starts with: the metrics of the OIDs the data
// picks, and of the base profiles it applies. The counts in the catalog are checked against the files
// the editor opens them with, so a change to a file shows up here.
test('draft metric counts match their data', () => {
  const s = discovered()

  for (const model of DRAFT_MODELS) {
    const data = dataOf(s, model.id)
    const start = startSelectionOf(data)
    const { metrics, customMetrics } = selectionCounts(data, start)

    expect(customMetrics, `${model.id}: metrics its start has added by hand`).toBe(0)
    expect(start.selected_oids, `${model.id}: OIDs its start picks`).toHaveLength(model.oidsPicked)
    expect(
      model.metrics,
      `DRAFT_MODELS says ${model.id} collects ${model.metrics} metrics, but its data file starts with ${metrics}`,
    ).toBe(metrics)
  }
})

// What a model's SNMP walk is said to have found, read from its data file the way the editor starts:
// the device OIDs the data picks itself (`auto_selected`, on the first row of an OID) and every OID of
// a base profile that the start applies (`origin` is `extends`). A counted OID with no suggested role
// or the role `metric` is a metric and one with `metric_tag` is a tag. The MIBs are the distinct
// sections holding a counted OID, and `first` is the first three metrics in the order the data lists
// them, each with its MIB.
function walkFactsOf(data: OidData) {
  const seen = new Set<string>()
  const mibs = new Set<unknown>()
  const metrics: Array<{ name: string; mib: string }> = []
  let tags = 0
  for (const section of data) {
    for (const oid of section.oids) {
      let counted = false
      if (oid.origin === 'extends') counted = true
      else if (oid.origin !== 'extends_available' && typeof oid.oid === 'string' && !seen.has(oid.oid)) {
        seen.add(oid.oid)
        counted = oid.auto_selected === true
      }
      if (!counted) continue
      mibs.add(section.mib)
      if (oid.suggested_role === 'metric_tag') tags++
      else if (oid.suggested_role === undefined || oid.suggested_role === '' || oid.suggested_role === 'metric') {
        metrics.push({ name: String(oid.name), mib: String(section.mib) })
      }
    }
  }
  return { mibs: mibs.size, metrics: metrics.length, tags, first: metrics.slice(0, 3) }
}

test.each(DRAFT_MODELS.map((m) => [m.id, m] as const))('%s: its walk facts are its data file\'s', (_, model) => {
  const f = walkFactsOf(dataOf(discovered(), model.id))
  expect([model.walkMibs, model.metrics, model.walkTags, model.walkMetrics]).toEqual([f.mibs, f.metrics, f.tags, f.first])
})

test('the walk facts are the ones the screen was designed with', () => {
  expect(DRAFT_MODELS.map((m) => [m.walkMibs, m.walkTags, m.walkMetrics[0].name])).toEqual([
    [9, 31, 'snAgGblCpuUtil1MinAvg'], [3, 17, 'nlSysCpuLoad'], [3, 16, 'vtInputVoltage'], [3, 13, 'lwSysCpuLoad']])
})

test('the Ruckus ICX switches count is the start of the data they open on', () => {
  const data = dataOf(discovered(), RUCKUS)
  const start = startSelectionOf(data)
  const { metrics } = selectionCounts(data, start)
  const says = STANDARD_PROFILES.find(({ id }) => id === RUCKUS)?.metrics

  // The 23 metrics among the 41 picks and the 87 of the six applied base profiles.
  expect(start.selected_oids).toHaveLength(41)
  expect(start.extends).toHaveLength(6)
  expect(says, `Ruckus ICX switches say ${says} metrics, but their data file starts with ${metrics}`).toBe(metrics)
  expect(metrics).toBe(110)
})

test("a data file's start: the OIDs it picks and the base profiles it applies", () => {
  const data: OidData = [
    { mib: 'M', group: 'g', oids: [
      { name: 'a', oid: '1.1', suggested_role: 'metric', auto_selected: true },
      { name: 'b', oid: '1.2', suggested_role: 'metric' }, // not picked
      { name: 'c', oid: '1.3', suggested_role: 'metric_tag', auto_selected: true },
      { name: 'd', oid: '1.4', auto_selected: true }, // no role: the editor takes it as a metric
      { name: 'e', oid: '1.1', suggested_role: 'metric', auto_selected: true }, // again: picked once
      { name: 'f', suggested_role: 'metric', auto_selected: true }, // no OID to pick
      // A base profile's OID is in through extends, and is not a pick even if the data flags it.
      { name: 'p', oid: '2.1', suggested_role: 'metric', origin: 'extends', extends_profile: 'p.yml',
        auto_selected: true },
      { name: 'q', oid: '2.2', origin: 'extends' }, // applied from a profile with no name
      { name: 'r', oid: '3.1', suggested_role: 'metric', origin: 'extends_available',
        extends_profile: 'r.yml' }, // available, not applied
    ] },
  ]
  const start = startSelectionOf(data)

  // The OIDs picked, in the order the data lists them, and only the base profiles that are applied.
  expect(start.selected_oids.map(({ oid, role }) => [oid, role])).toEqual([
    ['1.1', 'metric'], ['1.3', 'metric_tag'], ['1.4', 'metric'],
  ])
  expect(start.extends).toEqual(['p.yml', '(unknown)'])
  expect(start).toMatchObject({ version: 1, device: '', sys_object_id: '', static_tags: [] })
  // The metrics are a, d, p and q, none added by hand.
  expect(selectionCounts(data, start)).toEqual({ metrics: 4, customMetrics: 0 })
  expect(startSelectionOf([])).toEqual({
    version: 1, device: '', sys_object_id: '', selected_oids: [], extends: [], static_tags: [],
  })
})
