import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState, SetupStepKey } from '../types'
import {
  OVERVIEW_PATH, SETUP_STEPS, SETUP_SUMMARY_PATH, completeStep, isSetupStepKey, isStepReachable,
  previousStep, setSetupMode, setupPath, startSetup, stepIndex,
} from './setup'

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

// The simple or advanced choice in step 1. Going back to simple has its own rules in phase 10, so this
// only sets the mode and leaves everything else the customer set up as it was.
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
