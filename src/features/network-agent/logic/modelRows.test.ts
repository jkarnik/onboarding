import { beforeEach, expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { advanceDiscovery, skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr } from './drafts'
import { NO_PROFILE_MARK, modelRows, noProfileLine, noProfileModels } from './modelRows'
import { NO_PROFILE_CAN_BE_BUILT } from './unidentified'
import { saveCustomizedProfile } from './profileEditor'
import { customizedOf, discovered, sampleReady } from './testStates'

beforeEach(() => localStorage.clear())

const done = () => skipDiscovery(startDiscovery(sampleReady()))
const rowOf = (s: NetworkAgentState, draft: string) => modelRows(s).find((r) => r.draft === draft)!

test('34 rows: the 3 models with no profile first in pull request order, the 2 kinds of device that cannot be identified, then the most devices first', () => {
  const rows = modelRows(done())
  expect([...rows.slice(0, 3), ...rows.slice(5, 7)].map((r) => [r.name, r.profile, r.devices.length])).toEqual([
    ['RUCKUS ICX 8200-48PF', NO_PROFILE_MARK, 48], ['Northlink LTE-200', NO_PROFILE_MARK, 30],
    ['Voltrix PDU-24', NO_PROFILE_MARK, 40], ['Poly VVX 450', 'Poly VVX phones · Standard', 5030],
    ['RUCKUS R650', 'Ruckus R-series access points · Standard', 720]])
  expect([rows.length, rows.reduce((n, r) => n + r.devices.length, 0), noProfileModels(done())]).toEqual([34, 10156, 3])
  expect(rowOf(done(), 'ruckus-icx-8200-48pf').devices.slice(0, 3).map((d) => `${d.ip} ${d.hostname}`)).toEqual([
    '10.64.18.138 TX-AUS-STR165-SW1', '10.64.18.142 TX-AUS-STR165-SW2', '10.64.18.202 CA-LAX-STR166-SW1'])
  expect(NO_PROFILE_MARK).toBe('No profile · drafting one from an SNMP walk')
})
test('a merged draft shows its profile: Standard unchanged, Local when changed first', () => {
  let s = saveCustomizedProfile(discovered(), 'ruckus-icx-8200-48pf', customizedOf(112, 2))
  s = mergeDraftPr(mergeDraftPr(s, 'ruckus-icx-8200-48pf'), 'northlink-lte-200')
  expect([rowOf(s, 'ruckus-icx-8200-48pf').profile, rowOf(s, 'northlink-lte-200').profile, modelRows(s)[0].name])
    .toEqual(['RUCKUS ICX 8200-48PF · Local', 'Northlink LTE-200 · Standard', 'Voltrix PDU-24'])
  expect(noProfileLine(s)).toBe('1 model has no profile. A profile is drafted for it from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically.')
})
test('no rows before discovery starts, and fewer than all 32 after one tick', () => {
  const idle = sampleReady()
  expect([modelRows(idle).length, noProfileModels(idle), noProfileLine(idle)]).toEqual([0, 0, null])
  const early = advanceDiscovery(startDiscovery(idle))
  const count = modelRows(early).reduce((n, r) => n + r.devices.length, 0)
  expect(modelRows(early).length).toBeGreaterThan(0)
  expect(modelRows(early).length).toBeLessThan(32)
  expect(count).toBeLessThan(10156)
})
test('a customized standard profile shows as Local, with the name of the Local profile', () => {
  const s = saveCustomizedProfile(done(), 'ruckus-icx', customizedOf(113, 3))
  const row = modelRows(s).find((r) => r.name === 'RUCKUS ICX 7150-48P')!
  expect(row.profile).toBe('Ruckus ICX switches (Acme) · Local')
  expect([row.draft, row.noProfile]).toEqual([null, false])
  expect(modelRows(done()).find((r) => r.name === 'RUCKUS ICX 7150-48P')!.profile).toBe('Ruckus ICX switches · Standard')
})
test('a draft merged unchanged turns Local again once it is customized', () => {
  const merged = mergeDraftPr(discovered(), 'voltrix-pdu-24')
  expect(rowOf(merged, 'voltrix-pdu-24').profile).toBe('Voltrix PDU-24 · Standard')
  const saved = saveCustomizedProfile(merged, 'voltrix-pdu-24', customizedOf(29, 1))
  expect(rowOf(saved, 'voltrix-pdu-24').profile).toBe('Voltrix PDU-24 (Acme) · Local')
  expect(rowOf(saved, 'voltrix-pdu-24').noProfile).toBe(false)
})
test('the done sample says the Values text for 3 models, and the rows are kept for a state', () => {
  const s = done()
  expect(noProfileLine(s)).toBe('3 models have no profile. For each, a profile is drafted from an SNMP walk and used at once, and a pull request to the public profile library is raised automatically.')
  expect(modelRows(s)).toBe(modelRows(s))
  expect(noProfileLine(initialState())).toBeNull()
})
test('the line counts 2 models once one merges, and every name is unique', () => {
  const s = mergeDraftPr(discovered(), 'northlink-lte-200')
  expect(noProfileLine(s)).toMatch(/^2 models have no profile\. For each, /)
  const names = modelRows(s).map((r) => r.name)
  expect(new Set(names).size).toBe(names.length)
})

// The devices discovery cannot identify are listed as rows of their own, one for each kind, with the
// mark that no profile can be built, and after the three models whose profile is being drafted.
test('the devices that cannot be identified are two more rows, "identity not resolved", after the drafted models', () => {
  const rows = modelRows(done())
  expect(rows).toHaveLength(34)
  expect(rows.slice(3, 5).map((r) => [r.name, r.profile, r.devices.length, r.noProfile, r.draft, r.unresolved])).toEqual([
    ['Identity not resolved · sysObjectID 0.0', NO_PROFILE_CAN_BE_BUILT, 3, false, null, true],
    ['Identity not resolved · sysObjectID 1.3.6.1.4.1.8072.3.2.10', NO_PROFILE_CAN_BE_BUILT, 3, false, null, true],
  ])
  expect(rows.slice(3, 5).flatMap((r) => r.devices.map(({ hostname }) => hostname))).toEqual([
    'NJ-SEC-DC02-ENV1', 'NJ-SEC-DC02-ENV2', 'NJ-SEC-DC02-ENV3',
    'NY-NYC-HQ01-APPL1', 'NY-NYC-HQ01-APPL2', 'NY-NYC-HQ01-APPL3',
  ])
  expect(rows.filter((r) => r.unresolved)).toHaveLength(2)
  expect(rows.reduce((n, r) => n + r.devices.length, 0)).toBe(10156)
  // They carry no mark for a profile being drafted, so that line still counts 3.
  expect(noProfileModels(done())).toBe(3)
})
