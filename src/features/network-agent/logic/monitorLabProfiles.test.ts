import { expect, test } from 'vitest'
import { initialState } from '../data/initialState'
import type { DraftModelId } from '../data/profiles'
import type { NetworkAgentAccount, NetworkAgentState } from '../types'
import { skipDiscovery, startDiscovery } from './discovery'
import { mergeDraftPr, nextMergeable } from './drafts'
import { connectAgentNow } from './install'
import { fillSampleMonitor } from './monitor'
import { draftTurnedStandard, resetToStandard, saveCustomizedProfile } from './profileEditor'
import { profileRows } from './profiles'
import { pickedSetup, setupView, startNewSetup, withSetup } from './setups'
import { accountOf, customizedOf, settle, startedFleet } from './testStates'

// What the Lab shares with Production beside it: the account keeps one copy of each Local profile,
// but each setup has its own drafts, and so its own record of whether a draft was changed at its
// merge (`changedAtMerge`). The Lab sample finds no device of a draft model, so these tests ask what
// happens to the Lab's drafts and rows when Production has customized one.

const RUCKUS: DraftModelId = 'ruckus-icx-8200-48pf'

// Built once and shared: no test changes a state in place.
let fleet: NetworkAgentState | undefined
const production = (): NetworkAgentState => (fleet ??= startedFleet())

// Production's view with its copy of the Ruckus 8200 draft saved, as the editor's save leaves it.
const customizedProduction = (): NetworkAgentState =>
  saveCustomizedProfile(production(), RUCKUS, customizedOf(113, 3))

// The Lab: the second setup of an account, filled in and discovered, with the account holding the
// copy Production saved. The view of the Lab as the rest of the app sees it, and the account.
function accountWithCopy(): NetworkAgentAccount {
  const added = startNewSetup(accountOf(production()))
  const lab = setupView(added, pickedSetup(added))
  const discovered = settle(skipDiscovery(startDiscovery(fillSampleMonitor(connectAgentNow(lab)))))
  const both = { ...added, setups: [added.setups[0], discovered] }
  return withSetup(both, customizedProduction())
}

const labOf = (a: NetworkAgentAccount): NetworkAgentState => setupView(a, a.setups[1])
const productionOf = (a: NetworkAgentAccount): NetworkAgentState => setupView(a, a.setups[0])

test("Production's copy of a draft is the account's, and the filled Lab has no draft to merge", () => {
  const a = accountWithCopy()
  const lab = labOf(a)

  expect(a.localProfiles[RUCKUS]).toEqual(customizedOf(113, 3))
  // None of the Lab's 68 devices is of a draft model, so every draft of the Lab is still waiting
  // and the Demo's "Merge a draft profile's PR" has nothing to merge there.
  expect(Object.values(lab.drafts).map(({ stage }) => stage)).toEqual([
    'waiting', 'waiting', 'waiting', 'waiting',
  ])
  expect(nextMergeable(lab)).toBeNull()
  expect(mergeDraftPr(lab, RUCKUS)).toBe(lab)
  // The copy is no change of the Lab's draft: nothing is recorded in it.
  expect(lab.drafts[RUCKUS]).toEqual(initialState().drafts[RUCKUS])
  expect(draftTurnedStandard(lab, RUCKUS)).toBe(false)
})

// The Lab's draft of the Ruckus 8200 at the stage where its pull request can merge, as the Lab would
// have if its ranges held one of the model's devices.
const monitoring = (s: NetworkAgentState): NetworkAgentState => ({
  ...s, drafts: { ...s.drafts, [RUCKUS]: { stage: 'monitoring', ticksInStage: 0, merged: false } },
})

test("a merge in the Lab leaves Production's draft and the shared copy as they are", () => {
  const a = accountWithCopy()
  const merged = withSetup(a, mergeDraftPr(monitoring(labOf(a)), RUCKUS))

  expect(productionOf(merged).drafts).toEqual(productionOf(a).drafts)
  expect(merged.localProfiles).toBe(a.localProfiles)
  expect(merged.setups[0]).toBe(a.setups[0])
})

test('a Lab draft that merges beside the shared copy shows the same Local row as Production', () => {
  const a = accountWithCopy()
  const lab = mergeDraftPr(monitoring(labOf(a)), RUCKUS)
  const production = mergeDraftPr(monitoring(productionOf(a)), RUCKUS)
  const row = (s: NetworkAgentState) => profileRows(s).find(({ id }) => id === RUCKUS)

  // The account shares its Local profiles, so the copy is the Local profile in the Lab too, and it
  // stays one when the draft merges there, as it does in Production. The rows say the same, apart
  // from the devices and the polling, which are each setup's own.
  expect(lab.drafts[RUCKUS]).toMatchObject({ merged: true, changedAtMerge: true })
  expect(row(lab)).toMatchObject({ type: 'local', metrics: 113, devices: 0 })
  const say = (r: ReturnType<typeof row>) => ({
    name: r?.name, type: r?.type, detail: r?.detail, metrics: r?.metrics, customMetrics: r?.customMetrics,
  })
  expect(say(row(lab))).toEqual(say(row(production)))
})

test("once the copy is gone, the Lab's merged draft is a Standard profile again", () => {
  const a = accountWithCopy()
  const lab = withSetup(a, mergeDraftPr(monitoring(labOf(a)), RUCKUS))
  expect(draftTurnedStandard(labOf(lab), RUCKUS)).toBe(false)

  // Reset to standard in Production takes the account's copy away, in every setup.
  const reset = withSetup(lab, resetToStandard(productionOf(lab), RUCKUS))
  expect(reset.localProfiles[RUCKUS]).toBeUndefined()
  expect(draftTurnedStandard(labOf(reset), RUCKUS)).toBe(true)
  expect(profileRows(labOf(reset)).some(({ id }) => id === RUCKUS)).toBe(false)
})
