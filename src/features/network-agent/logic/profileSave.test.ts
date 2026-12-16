import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { NetworkAgentState, SavedSelection } from '../types'
import { clusterPlans } from './clusterPlan'
import { skipDiscovery, startDiscovery } from './discovery'
import { addSampleExclusionRules } from './exclusions'
import { snmpLoads } from './load'
import { fillSampleMonitor } from './monitor'
import type { OidData } from './profileEditor'
import { saveCustomizedProfile, savedCounts, startSelectionOf } from './profileEditor'
import { profileRows } from './profiles'
import { completeStep, setSetupMode, startSetup } from './setup'
import { provisionRows, roleNeeds, totalNeeded } from './sizing'
import { connectInRegion, settle } from './testStates'

// What saving a profile in the editor does to its counts, the load of its devices and the plan of
// machines. Every standard profile opens on the one OID data file there is, the Ruckus walk's.

// The repo has no type definitions for Node, so its modules are loaded without types.
const node = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await node('node:fs')
const { dirname, resolve } = await node('node:path')
const { fileURLToPath } = await node('node:url')

const ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const DATA: OidData = JSON.parse(
  readFileSync(resolve(ROOT, 'public/profile-editor/oid-data/ruckus-icx-8200-48pf.json'), 'utf8'),
)

const SLOW = 60_000

const shipped = (id: string): number => {
  const profile = [...STANDARD_PROFILES, ...DRAFT_MODELS].find((p) => p.id === id)
  if (profile === undefined) throw new Error(`no profile ${id}`)
  return profile.metrics
}

// The four IF-MIB counters the Ruckus data leaves out of its start, as records the editor would save.
const COUNTERS = ['ifInBroadcastPkts', 'ifInMulticastPkts', 'ifOutBroadcastPkts', 'ifOutMulticastPkts']
const counterRecords = (): Array<Record<string, unknown>> => {
  const found: Array<Record<string, unknown>> = []
  for (const section of DATA) {
    for (const oid of section.oids) {
      const named = COUNTERS.includes(String(oid.name))
      if (named && oid.origin === undefined && typeof oid.oid === 'string') {
        found.push({ oid: oid.oid, name: oid.name, role: 'metric', selected: true })
      }
    }
  }
  return found
}

// What the editor saves when the customer changes nothing.
const unchanged = (): SavedSelection => startSelectionOf(DATA)

test('saving a standard profile with no changes keeps the metrics it ships with', () => {
  for (const profile of STANDARD_PROFILES) {
    expect(savedCounts(DATA, unchanged(), profile.id)).toEqual({ metrics: profile.metrics, customMetrics: 0 })
  }
  for (const model of DRAFT_MODELS) {
    expect(savedCounts(DATA, unchanged(), model.id).customMetrics).toBe(0)
  }
})

test("adding or taking out metrics moves the profile's count by exactly that many", () => {
  const added = counterRecords()
  expect(added).toHaveLength(4)
  const start = unchanged()

  // Poly VVX phones ship with 22: four more is 26, and the four are the ones added by hand.
  expect(savedCounts(DATA, { ...start, selected_oids: [...start.selected_oids, ...added] }, 'poly-vvx'))
    .toEqual({ metrics: 26, customMetrics: 4 })
  // Taking out the six applied base profiles takes out their 87 metrics: 110 to 23 on the Ruckus profile.
  expect(savedCounts(DATA, { ...start, extends: [] }, 'ruckus-icx')).toEqual({ metrics: 23, customMetrics: 0 })
  // A count does not go below nothing.
  expect(savedCounts(DATA, { ...start, extends: [] }, 'poly-vvx').metrics).toBe(0)
})

// The advanced sample after Fill in, Start discovery, Skip discovery and step 4's Fill in, with the
// presenter's exclusion rules. Stores is the cluster with the most devices.
const advancedAtStep4 = (): NetworkAgentState => {
  const filled = settle(skipDiscovery(startDiscovery(fillSampleMonitor(
    connectInRegion(setSetupMode(startSetup(initialState()), 'advanced')),
  ))))
  return addSampleExclusionRules((['install', 'monitor', 'discover'] as const).reduce(completeStep, filled))
}

const storesMachines = (s: NetworkAgentState): number =>
  Number(provisionRows(s).find(({ label }) => label === 'SNMP polling · Stores')?.machines)

test('Customize, then Save with no changes, leaves the profile, its load and the plan as they were', () => {
  const before = advancedAtStep4()
  const rowBefore = profileRows(before).find(({ id }) => id === 'poly-vvx')
  const customized = { selection: unchanged(), ...savedCounts(DATA, unchanged(), 'poly-vvx') }
  const after = saveCustomizedProfile(before, 'poly-vvx', customized)
  const rowAfter = profileRows(after).find(({ id }) => id === 'poly-vvx')

  expect(rowBefore?.metrics).toBe(22)
  expect(rowAfter?.metrics).toBe(22)
  expect(rowAfter?.customMetrics).toBe(0)
  expect(snmpLoads(after).map(({ load }) => load)).toEqual(snmpLoads(before).map(({ load }) => load))
  expect(clusterPlans(after).map(({ cluster, machines }) => [cluster.id, machines]))
    .toEqual(clusterPlans(before).map(({ cluster, machines }) => [cluster.id, machines]))
  expect(storesMachines(before)).toBe(8)
  expect(storesMachines(after)).toBe(8)
  expect(roleNeeds(after)).toEqual(roleNeeds(before))
  expect(totalNeeded(after)).toBe(totalNeeded(before))
}, SLOW)

test('Customize and Save with four metrics added reads 4 more metrics and loads that much more', () => {
  const before = advancedAtStep4()
  const start = unchanged()
  const selection = { ...start, selected_oids: [...start.selected_oids, ...counterRecords()] }
  const after = saveCustomizedProfile(before, 'poly-vvx', { selection, ...savedCounts(DATA, selection, 'poly-vvx') })
  const row = profileRows(after).find(({ id }) => id === 'poly-vvx')

  expect(row?.metrics).toBe(26)
  expect(row?.customMetrics).toBe(4)
  // The Poly phones' load is 26/22 of what it was, so the loads together are more and no more than that.
  const sum = (s: NetworkAgentState) => snmpLoads(s).reduce((total, { load }) => total + load, 0)
  expect(sum(after)).toBeGreaterThan(sum(before))
  expect(sum(after)).toBeLessThan(sum(before) * 1.2)
  expect(shipped('poly-vvx')).toBe(22)
}, SLOW)
