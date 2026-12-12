import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState, SetupStepKey } from '../types'
import { clustersInForce } from './clusters'
import { addCluster, removeCluster } from './clusterEdits'
import { keepCredential } from './credentials'
import { setRegistrySource } from './install'
import { joinMachine } from './joining'
import { addCredential, replaceCredential } from './monitor'
import { setOverride } from './polling'
import { secretCredentials } from './secretManagers'
import {
  OVERVIEW_PATH, SETUP_STEPS, SETUP_SUMMARY_PATH, advancedInUse, completeStep, isSetupStepKey,
  isStepReachable, previousStep, setSetupMode, setupPath, simpleRefusal, startSetup, stepIndex,
} from './setup'
import { customizedOf, discovered, filledSample, secretLive, withClustersLive } from './testStates'

// A demo partway through setup, built directly so these tests don't depend on startSetup.
const inSetup = (currentStep: SetupStepKey): NetworkAgentState => ({
  ...initialState(),
  status: 'setup',
  currentStep,
})

test('lists the six steps in order', () => {
  expect(SETUP_STEPS).toEqual([
    { key: 'install', label: 'Install', target: 'About 2 min' },
    { key: 'monitor', label: 'What to monitor', target: 'About 3 min' },
    { key: 'discover', label: 'Discover', target: 'Up to 2 hours, in the background' },
    { key: 'exclude', label: 'Exclude devices', target: 'About 5 min' },
    { key: 'review', label: 'Review and customize', target: 'About 10 min' },
    { key: 'go-live', label: 'Go live', target: 'About 2 min, plus about 2 min per extra machine' },
  ])
  expect(SETUP_STEPS.map(({ key }) => stepIndex(key))).toEqual([0, 1, 2, 3, 4, 5])
})

// Back on a step opens the one before it. Install is the first, so it has none: Back there leaves
// setup, which is for the page to do and not for the list of steps.
test('previousStep goes one step back, and none from Install', () => {
  expect(SETUP_STEPS.map(({ key }) => previousStep(key))).toEqual([
    null, 'install', 'monitor', 'discover', 'exclude', 'review',
  ])
})

test('startSetup moves an empty demo to step 1 and leaves a started one alone', () => {
  const empty = initialState()
  const started = startSetup(empty)

  expect(started).toEqual({ ...initialState(), status: 'setup', currentStep: 'install' })
  expect(empty).toEqual(initialState()) // the input is not changed
  // Step 1 is the first step, whatever step an empty demo had saved.
  expect(startSetup({ ...empty, currentStep: 'review' }).currentStep).toBe('install')

  // A demo that has started or gone live comes back as the same object, so the store skips the write.
  expect(startSetup(started)).toBe(started)
  const resumed = inSetup('review')
  expect(startSetup(resumed)).toBe(resumed)
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(startSetup(live)).toBe(live)
})

test('completeStep advances only from the current step and stops at the last', () => {
  const atInstall = inSetup('install')

  // Moves one step forward and keeps the rest of the state.
  const atMonitor = completeStep(atInstall, 'install')
  expect(atMonitor).toEqual({ ...atInstall, currentStep: 'monitor' })
  expect(atInstall.currentStep).toBe('install') // the input is not changed

  // Any step other than the current one changes nothing, whether it is ahead or behind.
  expect(completeStep(atInstall, 'monitor')).toBe(atInstall)
  expect(completeStep(atInstall, 'go-live')).toBe(atInstall)
  expect(completeStep(atMonitor, 'install')).toBe(atMonitor)

  // Completing each step in turn visits every step once, in order.
  const visited: SetupStepKey[] = [atInstall.currentStep]
  let s = atInstall
  for (const { key } of SETUP_STEPS.slice(0, -1)) {
    s = completeStep(s, key)
    visited.push(s.currentStep)
  }
  expect(visited).toEqual(SETUP_STEPS.map(({ key }) => key))

  // The last step has no next step.
  expect(completeStep(s, 'go-live')).toBe(s)
  expect(s.currentStep).toBe('go-live')
})

test('isStepReachable allows the current and earlier steps only', () => {
  const reachableFrom = (current: SetupStepKey) =>
    SETUP_STEPS.map(({ key }) => key).filter((key) => isStepReachable(inSetup(current), key))

  expect(reachableFrom('install')).toEqual(['install'])
  expect(reachableFrom('discover')).toEqual(['install', 'monitor', 'discover'])
  expect(reachableFrom('go-live')).toEqual(['install', 'monitor', 'discover', 'exclude', 'review', 'go-live'])
})

test('isSetupStepKey rejects unknown values', () => {
  for (const unknown of ['nope', undefined, '', 'Install', 'go_live', 'constructor']) {
    expect(isSetupStepKey(unknown)).toBe(false)
  }
  for (const { key } of SETUP_STEPS) expect(isSetupStepKey(key)).toBe(true)

  // The guard narrows a route param to a step key. This line compiles only if it does.
  const param = 'monitor' as string | undefined
  expect(isSetupStepKey(param) ? stepIndex(param) : -1).toBe(1)
})

test('setupPath builds the step URL', () => {
  // The address the setup page route opens, one per step, in step order.
  expect(SETUP_STEPS.map(({ key }) => setupPath(key))).toEqual([
    '/network-agent/setup/install',
    '/network-agent/setup/monitor',
    '/network-agent/setup/discover',
    '/network-agent/setup/exclude',
    '/network-agent/setup/review',
    '/network-agent/setup/go-live',
  ])
})

// The page behind Edit. The route, step 2's button once live, the Integrations row's Edit and the
// Overview's Edit setup all take the address from this one constant, so they cannot drift apart. It is
// beside the setup steps, not under them: the route of a step reads whatever follows /setup/ as a step.
test('the setup summary has an address of its own, outside the steps', () => {
  expect(SETUP_SUMMARY_PATH).toBe('/network-agent/setup-summary')
  expect(SETUP_STEPS.map(({ key }) => setupPath(key))).not.toContain(SETUP_SUMMARY_PATH)
  expect(SETUP_SUMMARY_PATH.startsWith('/network-agent/setup/')).toBe(false)
})

// The Overview: where Back from the first step leads, where a visit to the setup summary or to a step of
// an empty demo is sent, and where Devices and Profiles lead a demo that has not started setup. The pages
// that go there take the address from this one constant, so they cannot drift apart. The area is rooted at
// it, so the setup steps and the summary stand under it.
test('the Overview is the root of the area, and the setup pages stand under it', () => {
  expect(OVERVIEW_PATH).toBe('/network-agent')
  for (const path of [SETUP_SUMMARY_PATH, ...SETUP_STEPS.map(({ key }) => setupPath(key))]) {
    expect(path.startsWith(`${OVERVIEW_PATH}/`)).toBe(true)
  }
})

test('a key that is not a step is never reachable, never advances and has no step before it', () => {
  const bogus: SetupStepKey = JSON.parse('"bogus"') // saved state is parsed, not checked against the type
  const atInstall = inSetup('install')
  expect(isStepReachable(atInstall, bogus)).toBe(false)
  expect(completeStep(atInstall, bogus)).toBe(atInstall)
  expect(previousStep(bogus)).toBeNull()

  const stuck = inSetup(bogus)
  expect(completeStep(stuck, bogus)).toBe(stuck)
})

// The simple or advanced choice in step 1. Going back to simple has its own rules (below), so this only
// sets the mode on a setup with nothing advanced in use and leaves everything else as it was.
test('setSetupMode sets the mode and changes nothing else', () => {
  const simple = inSetup('monitor')
  expect(simple.mode).toBe('simple')
  const advanced = setSetupMode(simple, 'advanced')
  expect(advanced.mode).toBe('advanced')
  expect({ ...advanced, mode: 'simple' }).toEqual(simple)
  expect(setSetupMode(advanced, 'simple').mode).toBe('simple')
})

test('setSetupMode with the mode already set comes back unchanged', () => {
  const s = inSetup('install')
  expect(setSetupMode(s, 'simple')).toBe(s)
})

// Going back to simple (phase 10): a setup can go advanced at any time, and back to simple only while
// nothing advanced is in use. The refusal names what to remove, in the order advancedInUse lists it.
const advanced = (): NetworkAgentState => ({ ...initialState(), mode: 'advanced' })

test('nothing advanced in use, back to simple', () => {
  expect(advancedInUse(advanced())).toEqual([])
  expect(simpleRefusal(advanced())).toBeNull()
  expect(setSetupMode(advanced(), 'simple').mode).toBe('simple')
})

test('clusters and the company registry stop the switch, and say so', () => {
  let s = advanced()
  for (const name of ['A', 'B', 'C', 'D']) s = addCluster(s, name)
  s = setRegistrySource(s, 'company')
  expect(advancedInUse(s)).toEqual(['the 4 clusters', 'the company registry'])
  expect(simpleRefusal(s)).toBe('Remove the 4 clusters and the company registry first.')
  expect(setSetupMode(s, 'simple')).toBe(s)
})

test('one cluster is "the cluster", and the registry alone is named alone', () => {
  expect(advancedInUse(addCluster(advanced(), 'West'))).toEqual(['the cluster'])
  expect(simpleRefusal(setRegistrySource(advanced(), 'company'))).toBe(
    'Remove the company registry first.',
  )
})

test("polling overrides stop it too, a Local profile doesn't", () => {
  const withOverride = setOverride(advanced(), 'ruckus-icx', 'snmp', 30)
  expect(withOverride.polling.overrides).toEqual({ 'ruckus-icx': { snmp: 30 } })
  expect(simpleRefusal(withOverride)).toBe('Remove the polling overrides first.')
  const withLocal = { ...advanced(), profiles: { customized: { 'ruckus-icx': customizedOf(114, 4) } } }
  expect(simpleRefusal(withLocal)).toBeNull()
  expect(setSetupMode(withLocal, 'simple').mode).toBe('simple')
})

test('everything in use is listed in the order the setup shows it', () => {
  const s = setOverride(setRegistrySource(addCluster(advanced(), 'West'), 'company'), 'ruckus-icx', 'snmp', 30)
  expect(simpleRefusal(s)).toBe(
    'Remove the cluster, the company registry and the polling overrides first.',
  )
})

test('a simple setup can always switch to advanced', () => {
  expect(setSetupMode(initialState(), 'advanced').mode).toBe('advanced')
})

// A cluster counts from the moment step 2 lists it. Once the first discovery is done, the clusters in
// force leave out one added since, but its next Save puts it in force in a setup that shows no
// Clusters section to remove it from, so the switch is refused for it already.
test('a cluster added after discovery and not saved still refuses the switch', () => {
  const added = addCluster({ ...discovered(), mode: 'advanced' }, 'West')
  expect(added.monitor.clusters).toHaveLength(1)
  expect(clustersInForce(added)).toHaveLength(0)
  expect(advancedInUse(added)).toEqual(['the cluster'])
  expect(setSetupMode(added, 'simple')).toBe(added)
})

// After go live a removed cluster leaves its machines as they were, still run with its -e NR_CLUSTERS,
// so the switch waits for those machines as well. A removal here is removeCluster on a live setup.
const REMOVED = 'the machines still set up for a removed cluster'
const liveWithWestMachine = (): NetworkAgentState => {
  const live = { ...withClustersLive(), mode: 'advanced' as const }
  const joined = joinMachine(live, { clusters: ['west'] })
  expect(joined.machines.some((m) => m.clusters.includes('west'))).toBe(true)
  return joined
}

test('machines still set up for a removed cluster refuse the switch, after the clusters', () => {
  const live = liveWithWestMachine()
  // West is still step 2's, so its machine is no problem: only the 2 clusters are named.
  expect(advancedInUse(live)).toEqual(['the 2 clusters'])

  const west = removeCluster(live, 'west')
  expect(west.machines.some((m) => m.clusters.includes('west'))).toBe(true)
  expect(advancedInUse(west)).toEqual(['the cluster', REMOVED])
  expect(simpleRefusal(west)).toBe(`Remove the cluster and ${REMOVED} first.`)

  const none = removeCluster(west, 'north')
  expect(advancedInUse(none)).toEqual([REMOVED])
  expect(simpleRefusal(none)).toBe(`Remove ${REMOVED} first.`)
  expect(setSetupMode(none, 'simple')).toBe(none)
})

test('a removed cluster that had no machine lets the live setup go back to simple', () => {
  const live = { ...withClustersLive(), mode: 'advanced' as const }
  const none = removeCluster(removeCluster(live, 'west'), 'north')
  expect(none.golive.started).toBe(true)
  expect(advancedInUse(none)).toEqual([])
  expect(setSetupMode(none, 'simple').mode).toBe('simple')
})

// A credential kept in a secret manager keeps a setup advanced (phase 16): a simple setup has no choice of
// where an SNMPv3 credential is kept, so it could never move one back. The advanced fill of the sample
// keeps cred-2 in AWS Secrets Manager, which is what these start from.
const kept = (): NetworkAgentState =>
  filledSample(setSetupMode(startSetup(initialState()), 'advanced'))
const cred2BackInNewRelic = (s: NetworkAgentState): NetworkAgentState => {
  const cred2 = s.monitor.credentials.find((c) => c.id === 'cred-2')
  if (cred2 === undefined) throw new Error('the sample has no cred-2')
  return replaceCredential(s, keepCredential(cred2, 'new-relic'))
}

test('a credential kept in the secret manager refuses the switch to simple, and says so', () => {
  const s = kept()
  expect(advancedInUse(s)).toEqual(['the secret manager'])
  expect(simpleRefusal(s)).toBe('Keep every SNMPv3 credential in New Relic first.')
  expect(setSetupMode(s, 'simple')).toBe(s)
})

// The secret manager is not a part to remove, so the refusal tells what to do with the credentials in its own
// sentence, after the parts to remove: the registry and the polling overrides keep their sentence.
test('with the company registry and the polling overrides, the credentials come last, in a sentence of their own', () => {
  const withRegistry = setRegistrySource(kept(), 'company')
  expect(simpleRefusal(withRegistry)).toBe(
    'Remove the company registry first. Keep every SNMPv3 credential in New Relic first.',
  )
  expect(setSetupMode(withRegistry, 'simple')).toBe(withRegistry)
  const all = setOverride(addCluster(withRegistry, 'West'), 'ruckus-icx', 'snmp', 30)
  expect(advancedInUse(all)).toEqual(
    ['the cluster', 'the company registry', 'the secret manager', 'the polling overrides'],
  )
  expect(simpleRefusal(all)).toBe(
    'Remove the cluster, the company registry and the polling overrides first. ' +
    'Keep every SNMPv3 credential in New Relic first.',
  )
})

test('the switch to simple goes through once cred-2 is back in New Relic', () => {
  const back = cred2BackInNewRelic(kept())
  expect(advancedInUse(back)).toEqual([])
  expect(simpleRefusal(back)).toBeNull()
  expect(setSetupMode(back, 'simple').mode).toBe('simple')
})

// Once discovery is done a credential step 2 added since is not in force until it is saved, but the next Save
// would put it in force in a setup that offers no choice of where it is kept, so a secret that step 2 holds
// counts as well, as a cluster added and not saved does. A credential moved back to New Relic acts at once.
test('a secret that step 2 holds and has not saved refuses the switch, and one moved back does not', () => {
  const live = secretLive()
  expect(advancedInUse(live)).toEqual(['the secret manager'])
  expect(advancedInUse(cred2BackInNewRelic(live))).toEqual([])
  // The sample as discovered, with a third credential added to step 2 and kept in the secret manager.
  const base = { ...discovered(), mode: 'advanced' as const }
  const added = replaceCredential(addCredential(base, 'v3'), {
    id: `cred-${base.monitor.nextCredentialSeq}`, version: 'v3', secretName: 'snmp/acme-retail-v3',
  })
  expect(secretCredentials(added)).toEqual([])
  expect(advancedInUse(added)).toEqual(['the secret manager'])
  expect(setSetupMode(added, 'simple')).toBe(added)
})
