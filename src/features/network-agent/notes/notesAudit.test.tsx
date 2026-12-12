import { beforeEach, describe, expect, test } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setNotesOn } from '../../../components/notes/notesStore'
import { initialState, updateState } from '../data/networkAgentStore'
import type { SetupNoteKey } from './setupNotes'
import { SETUP_NOTES, setupNote } from './setupNotes'
import { networkAgentFeature } from '../networkAgent.feature'
import { expectPinned, numbersOf, once, renderRoutesAt } from '../testing'
import { draftedProfilePath } from '../logic/draftedProfile'
import { markCopied, setInstallRegion } from '../logic/install'
import { fillSampleMonitor } from '../logic/monitor'
import { SETUP_STEPS, completeStep, setSetupMode, setupPath, startSetup, stepIndex } from '../logic/setup'
import { connectInRegion, dcJoined, discovered, sampleReady, withPingOnly } from '../logic/testStates'
import type { Change } from '../logic/testStates'
import type { NetworkAgentState, SetupMode, SetupStepKey } from '../types'

// The notes audit of SETUP_NOTES. Revision 2's design (§4, "Notes to write", and the additions' §11) lists
// the notes that sit beside the UI. A note is only any use if a screen pins it, so each key of
// SETUP_NOTES has a case that opens the screen state where its element shows, with the notes on, and
// finds the note's card in the page's rail and its pin on the page. A key whose element moves, goes or
// loses its `Noted` fails its case, and a key with no case fails the check that every key is audited.
// The cases build their states from the Demo's reducers and testStates.ts, and press only what a state
// can't be built without. Where a note's wording depends on the setup's kind, the case looks for the
// wording of that kind. The other two lists have audits of their own: LIVE_NOTES in
// notes/notesAudit.live.test.tsx and NM_NOTES in src/features/network-management/notesAudit.test.tsx.

beforeEach(() => {
  localStorage.clear()
  setNotesOn(true)
})

// The feature's own routes, as the app mounts them.
const renderAt = (path: string) => renderRoutesAt(networkAgentFeature.routes, path)

type User = ReturnType<typeof userEvent.setup>

// A screen state to audit: the setup's kind, the setup step it is on (or the path to open instead),
// how the state is built, a change that goes through the store after it (as the Demo's buttons do,
// since the store settles some things a built state doesn't), and what the customer presses to bring
// the element up.
interface Scenario {
  name: string
  mode: SetupMode
  path: string
  state: () => NetworkAgentState
  after?: Change
  open?: (user: User) => Promise<void>
}

// A step of the setup page. The state is made to stand on that step, as the Continue buttons of the
// steps before it leave it.
function onStep(
  name: string, mode: SetupMode, step: SetupStepKey, build: () => NetworkAgentState,
  more: Pick<Scenario, 'after' | 'open'> = {},
): Scenario {
  const state = once(() =>
    SETUP_STEPS.slice(0, stepIndex(step)).reduce((s, { key }) => completeStep(s, key), build()))
  return { name, mode, path: setupPath(step), state, ...more }
}

// Puts the scenario on the page and opens what it needs open.
async function show(scenario: Scenario) {
  updateState(() => scenario.state())
  if (scenario.after) updateState(scenario.after)
  renderAt(scenario.path)
  await scenario.open?.(userEvent.setup())
}

// SETUP_NOTES: the notes on the six setup steps, the cluster screen and the drafted profile screen.

// The states the setup keys are shown in. Step 1 has the region chosen in all of them, since the
// command, its Copy and the rules to allow need one, and the panel of a machine waiting to connect
// needs Copy pressed.
const withRegion = (mode: SetupMode) => () =>
  setInstallRegion(setSetupMode(startSetup(initialState()), mode), 'US')

const STEP_1 = onStep('step 1 of a simple setup', 'simple', 'install', withRegion('simple'))
const STEP_1_ADVANCED = onStep('step 1 of an advanced setup', 'advanced', 'install', withRegion('advanced'))
const STEP_1_WAITING = onStep(
  'step 1 after Copy, waiting for the agent', 'simple', 'install', () => markCopied(withRegion('simple')()),
)
// The first machine connected, then the sample filled in: the fill keeps a credential in the secret
// manager, which the machine's command didn't carry, so it is listed to run the command again. The
// fill goes through the store, which is what notices that.
const STEP_1_RERUN = onStep(
  'step 1 of an advanced setup whose first machine must run the command again', 'advanced', 'install',
  () => connectInRegion(setSetupMode(startSetup(initialState()), 'advanced')),
  { after: fillSampleMonitor },
)

const STEP_2 = onStep('step 2 of a simple setup', 'simple', 'monitor', sampleReady)
const STEP_2_ADVANCED = onStep(
  'step 2 of an advanced setup', 'advanced', 'monitor', () => setSetupMode(sampleReady(), 'advanced'),
)
// Add cluster opens the cluster's own screen in place of step 2.
const CLUSTER_SCREEN: Scenario = {
  ...STEP_2_ADVANCED,
  name: "a new cluster's screen",
  open: (user) => user.click(screen.getByRole('button', { name: '+ Add cluster' })),
}

const STEP_3 = onStep('step 3 once discovery is done', 'simple', 'discover', discovered)
const STEP_4 = onStep('step 4 once discovery is done', 'simple', 'exclude', discovered)
const STEP_5 = onStep('step 5 of a simple setup', 'simple', 'review', discovered)
const STEP_5_ADVANCED = onStep(
  'step 5 of an advanced setup', 'advanced', 'review', () => setSetupMode(discovered(), 'advanced'),
)

// Step 6 of Data center, which keeps its flow and syslog on machines of its own, with its machines in
// and traps on, and the 58 PDUs ping only, so that every note of the step shows: the Ping only row is
// for devices in no cluster, and some of the PDUs are in none. Clusters belong to an advanced setup.
const dataCenterWithPingOnly = () => setSetupMode(withPingOnly(dcJoined(), 58), 'advanced')
const STEP_6 = onStep('step 6 of Data center with machines in', 'advanced', 'go-live', dataCenterWithPingOnly)

// A drafted profile's own screen, opened from step 3.
const DRAFTED_PROFILE: Scenario = {
  name: "a drafted profile's screen",
  mode: 'simple',
  path: draftedProfilePath('ruckus-icx-8200-48pf', setupPath('discover')),
  state: once(discovered),
}

// A key and the state where its element shows. The three notes of step 5's defaults that a simple
// setup words differently have a case in each kind of setup.
interface SetupCase {
  key: SetupNoteKey
  at: Scenario
}
const on = (at: Scenario, ...keys: SetupNoteKey[]): SetupCase[] => keys.map((key) => ({ key, at }))

const SETUP_CASES: SetupCase[] = [
  ...on(
    STEP_1, 'installMode', 'installRegion', 'installFirewall', 'installProxy', 'installControlPlane',
    'installCopy',
  ),
  ...on(STEP_1_ADVANCED, 'installRegistry', 'installRegistryScope'),
  ...on(STEP_1_WAITING, 'installConnect'),
  ...on(STEP_1_RERUN, 'installRerun'),
  ...on(STEP_2, 'monitorExclusions', 'monitorCredentials', 'monitorVolumes', 'monitorTraps'),
  ...on(STEP_2_ADVANCED, 'monitorSecretManager', 'monitorClusters'),
  ...on(CLUSTER_SCREEN, 'monitorClusterLists', 'monitorClusterCredentials', 'monitorClusterData'),
  ...on(STEP_3, 'discoverProgress', 'discoverModels', 'discoverSeparate'),
  ...on(DRAFTED_PROFILE, 'discoverDraftedProfile'),
  ...on(
    STEP_4, 'excludeCredentialScope', 'excludeShared', 'excludeDevices', 'excludeAnsweredTo',
    'excludePingResponders', 'excludePingOnly',
  ),
  ...on(STEP_5, 'reviewEntity', 'reviewDefaults', 'reviewPingAlways', 'reviewOfflineAfter', 'reviewDrafts'),
  ...on(STEP_5_ADVANCED, 'reviewDefaults', 'reviewPingAlways', 'reviewOfflineAfter', 'reviewCustomize'),
  ...on(
    STEP_6, 'goLiveSizing', 'goLiveEndpoints', 'goLiveTrapAddresses', 'goLiveTraps', 'goLiveClusterMachines',
    'goLiveCommand', 'goLiveClusters', 'goLiveAllowList', 'goLivePingOnly', 'goLiveStart',
  ),
]

// The notes of step 5's defaults that a simple setup words without a profile's own polling.
const WORDED_BY_KIND: SetupNoteKey[] = ['reviewDefaults', 'reviewPingAlways', 'reviewOfflineAfter']

// The first case to open a scenario builds its state, which is shared after that: step 6's (goLiveSizing)
// is the heaviest, and took longer than vitest's 5 s under load on a busy machine, so every case has more.
const SLOW_CASE_MS = 30_000

describe('SETUP_NOTES', () => {
  test.each(SETUP_CASES)('$key is pinned on $at.name', async ({ key, at }) => {
    await show(at)

    expectPinned(setupNote(key, at.mode))
  }, SLOW_CASE_MS)

  test('every key of SETUP_NOTES has a case, and no case is for a key the list lacks', () => {
    expect(SETUP_CASES.length).toBeGreaterThan(0) // else the comparison below proves nothing
    expect([...new Set(SETUP_CASES.map(({ key }) => key))].sort()).toEqual(Object.keys(SETUP_NOTES).sort())
  })

  describe.each(WORDED_BY_KIND)('%s, which a simple setup words by itself', (key) => {
    test('is audited in both kinds of setup, in wording that differs', () => {
      const kinds = SETUP_CASES.filter((c) => c.key === key).map((c) => c.at.mode)
      expect(kinds.sort()).toEqual(['advanced', 'simple'])
      expect(setupNote(key, 'simple')).not.toEqual(setupNote(key, 'advanced'))
      expect(setupNote(key, 'advanced')).toBe(SETUP_NOTES[key])
    })

    test('a simple setup shows its own wording and not the advanced one', async () => {
      await show(STEP_5)

      expectPinned(setupNote(key, 'simple'))
      expect(numbersOf(SETUP_NOTES[key])).toEqual([])
    })

    test('an advanced setup shows the advanced wording and not the simple one', async () => {
      await show(STEP_5_ADVANCED)

      expectPinned(SETUP_NOTES[key])
      expect(numbersOf(setupNote(key, 'simple'))).toEqual([])
    })
  })
})
