import { DRAFT_MODELS } from '../data/profiles'
import type { DraftModelDef, DraftModelId } from '../data/profiles'
import { eventDevices } from '../data/scheduled'
import type { DraftProgress, DraftStage, NetworkAgentState } from '../types'
import { foundDevices, isMerged, profilesDrafted } from './discovery'
import { exclusionOf } from './exclusions'
import type { Device } from './inventory'

// Step 5, "Unrecognized devices": the automatic pipeline that gives a device model with no profile
// one. As soon as discovery has found a device of the model, New Relic pulls an SNMP walk from it
// (`walk`), drafts a profile from the walk with the SNMP profile creation skill (`draft`) and starts
// monitoring the model's devices with the draft while a pull request to the New Relic profile repo
// is open (`monitoring`). A scheduled discovery that finds a device of a new model starts it the same
// way, without waiting for the customer to add the device. Only each model's stage, the ticks it has
// done in it, whether its pull request has merged and whether the customer had changed the draft by
// then are saved (see DraftProgress in types.ts). `mergeDraftPr` sets `merged` and that record, which
// the Demo menu simulates, and the ticks here leave them as they are. The lines the screen shows are
// worked out from the stage and `merged`. Every reducer is pure. When nothing would change it gives
// back the very state it was handed, so the store can skip the save.

// The two stages that take time: how many ticks each lasts, and the stage that follows it. A model
// that is waiting is held up by discovery, not by ticks, and one that is monitoring stays there.
const TIMED_STAGES: Record<'walk' | 'draft', { ticks: number; next: DraftStage }> = {
  walk: { ticks: 4, next: 'draft' },
  draft: { ticks: 4, next: 'monitoring' },
}

// The most ticks a model can have done in a stage. A walk or a draft moves on as soon as it has done
// all the ticks it takes, so a model that is in one has done one tick fewer than that at most. The
// other two stages count none.
export function lastTickIn(stage: DraftStage): number {
  return stage === 'walk' || stage === 'draft' ? TIMED_STAGES[stage].ticks - 1 : 0
}

// The models with no profile that at least one of the devices is of.
function modelsOf(devices: ReadonlyArray<Readonly<Device>>): Set<DraftModelId> {
  const models = new Set<DraftModelId>()
  for (const device of devices) {
    if (device.draftModelId !== null) models.add(device.draftModelId)
  }
  return models
}

// The models the pipeline works on: those that discovery has found at least one device of so far, and
// those that the scheduled discovery has found one of, whether or not the customer has added it. The
// pipeline does not wait for the customer, so the profile of a new device type is drafted while they
// decide about its devices.
function modelsFound(s: NetworkAgentState): Set<DraftModelId> {
  const models = modelsOf(foundDevices(s))
  for (const id of modelsOf(eventDevices(s))) models.add(id)
  return models
}

// The devices found that a new device type is made of: all of them but the new devices the customer
// ignored in the review list and has not included again. An ignored device is found, excluded by the
// customer, and while that stands it gives its model no card on step 5 and no pull request for the Demo
// to merge. Included again in step 4 it counts like any device found. A device a rule excludes, or the
// customer excluded in step 4 without ignoring it, still counts. An ignore, then Include in step 4, then
// an exclusion by hand reads as a standing ignore, because the state cannot tell them apart.
export function foundForTypes(s: NetworkAgentState): ReadonlyArray<Readonly<Device>> {
  const { decisions } = s.scheduled
  return foundDevices(s).filter(
    (device) => decisions[device.id] !== 'ignored' || exclusionOf(s, device).kind !== 'you',
  )
}

// The new device types discovery has found so far: the models with no profile that at least one
// found device is of, in the order of DRAFT_MODELS and not in the order they were found. A device the
// scheduled discovery found counts only once the customer has added it, which is when it is among the
// devices found. One they ignored is found too, but excluded by them, and does not count while the
// ignore stands (see foundForTypes). Its model's card on step 5 and its row in the Profiles table wait
// for that, although the model's draft is built from the moment the device is found (see modelsFound).
export function newDeviceTypes(s: NetworkAgentState): Array<Readonly<DraftModelDef>> {
  const found = modelsOf(foundForTypes(s))
  return DRAFT_MODELS.filter(({ id }) => found.has(id))
}

// The one line step 3 shows where it used to have a panel of new device types: how many device models
// found so far have no profile, and that their profiles are being drafted and are to be found in step 5.
// It counts the models newDeviceTypes lists, so a model joins the count as soon as a device of it is
// found, whatever stage its draft is at. Null while there is none, when the step has nothing to say, and
// once the banner of the finished discovery says the profiles got drafted (profilesDrafted), because the
// line says they are being drafted and the two must not disagree.
export function newTypesLine(s: NetworkAgentState): string | null {
  const models = newDeviceTypes(s).length
  if (models === 0 || profilesDrafted(s)) return null
  if (models === 1) {
    return "1 device model has no profile. A profile is being drafted for it; you'll find it in step 5."
  }
  return (
    `${models} device models have no profile. Profiles are being drafted for them; ` +
    "you'll find them in step 5."
  )
}

// One tick of one model. `deviceFound` is whether discovery has found a device of the model. A
// model that is waiting starts its walk on the tick it is found, with none of the walk done yet; a
// stage that takes time moves on once it has done all its ticks; and `merged` is carried through.
function tickOf(progress: DraftProgress, deviceFound: boolean): DraftProgress {
  switch (progress.stage) {
    case 'waiting':
      return deviceFound ? { ...progress, stage: 'walk', ticksInStage: 0 } : progress
    case 'walk':
    case 'draft': {
      const { ticks, next } = TIMED_STAGES[progress.stage]
      const done = progress.ticksInStage + 1
      return done >= ticks
        ? { ...progress, stage: next, ticksInStage: 0 }
        : { ...progress, ticksInStage: done }
    }
    case 'monitoring':
      return progress
  }
}

// One tick of every model's pipeline, run after the tick of discovery so a device found on this tick
// starts its model's walk on this tick. Models are independent: each one is at its own stage, so a
// presenter's skip to the end of discovery leaves the ones under way where they are, and the ones
// still waiting start on the next tick. The devices found are read only while a model is waiting.
export function advanceDrafts(s: NetworkAgentState): NetworkAgentState {
  const anyWaiting = DRAFT_MODELS.some(({ id }) => s.drafts[id].stage === 'waiting')
  const found = anyWaiting ? modelsFound(s) : new Set<DraftModelId>()
  let drafts = s.drafts
  for (const { id } of DRAFT_MODELS) {
    const next = tickOf(s.drafts[id], found.has(id))
    if (next !== s.drafts[id]) drafts = { ...drafts, [id]: next }
  }
  return drafts === s.drafts ? s : { ...s, drafts }
}

// Whether a model's pull request has merged. The rule is written in discovery.ts, which needs it too
// and cannot import this file, and is exported from here for the rest of the code that reads a draft.
export { isMerged }

// The pull request of a model's draft merges (simulated by the Demo menu). A draft the customer did not
// change is a standard profile from then on, its devices on it and its Local copy gone; there is
// nothing to remove from the save for that, as an unchanged draft has no saved copy of the customer's.
// One they had changed keeps its copy and stays a Local profile in use, and the merge records that in
// `changedAtMerge`, because a copy saved after the merge is not that draft changed: it customizes the
// standard profile, and nothing else in the state can tell the two apart (draftTurnedStandard in
// profileEditor.ts reads the record). Its pull request is open only once the model is monitoring, so a
// model at any earlier stage has none to merge, and one that has merged has no pull request left to
// merge: the state comes back as it is in both cases. Everything else about the model is kept. What the
// current scan found is not asked here: the Demo menu chooses the model with `nextMergeable`, which
// leaves alone a model the current scan has not found, as that model has no card on step 5.
export function mergeDraftPr(s: NetworkAgentState, modelId: DraftModelId): NetworkAgentState {
  const progress = s.drafts[modelId]
  if (progress.stage !== 'monitoring' || isMerged(progress)) return s
  const merged = { ...progress, merged: true }
  const next = s.profiles.customized[modelId] === undefined ? merged : { ...merged, changedAtMerge: true }
  return { ...s, drafts: { ...s.drafts, [modelId]: next } }
}

// The model whose pull request the Demo menu merges next: the first of the models the current scan has
// found a device of (see newDeviceTypes), in the order of DRAFT_MODELS, that is monitoring and has not
// merged. A model the current scan has not found has no card on step 5, even when an earlier scan left
// it monitoring, so merging it would change nothing on the screen and the Demo leaves it alone. Null
// when there is none.
export function nextMergeable(s: NetworkAgentState): DraftModelId | null {
  const next = newDeviceTypes(s).find(({ id }) => {
    const progress = s.drafts[id]
    return progress.stage === 'monitoring' && !isMerged(progress)
  })
  return next === undefined ? null : next.id
}

export type DraftLineStatus = 'done' | 'running' | 'pending'

// One line of a model's list on the screen: the words, and whether the stage is finished, under way
// or yet to start.
export interface DraftStageLine {
  label: string
  status: DraftLineStatus
}

// How far along each of the three lines is at each stage, in the order walk, draft, monitoring. The
// lines before the stage are done, the line of the stage is running and the ones after are pending.
// Monitoring is somewhere to stay and not a task to run, so its line goes straight to done.
const LINE_STATUSES: Record<DraftStage, [DraftLineStatus, DraftLineStatus, DraftLineStatus]> = {
  waiting: ['pending', 'pending', 'pending'],
  walk: ['running', 'pending', 'pending'],
  draft: ['done', 'running', 'pending'],
  monitoring: ['done', 'done', 'done'],
}

// The three lines of a model's list for step 5, with the model's own vendor, model, host, OID counts
// and pull request. A line that has not started says what will happen, one that is under way says
// what is happening, and a finished walk or draft adds what it found. The last line has no running
// state, and it names the pull request only once it is done: before that none has been opened. Once
// the pull request has merged it says so, and that the profile is a standard one now. A model that is
// not in DRAFT_MODELS has none.
export function draftStages(modelId: DraftModelId, progress: DraftProgress): DraftStageLine[] {
  const model = DRAFT_MODELS.find(({ id }) => id === modelId)
  if (model === undefined) return []
  const [walk, draft, monitoring] = LINE_STATUSES[progress.stage]
  const where = `${model.vendor} ${model.model} at ${model.walkHost}`
  const walking = `Pulling an SNMP walk from a ${where}…`
  const drafting = 'Drafting a profile with the SNMP profile creation skill…'
  const walkWords: Record<DraftLineStatus, string> = {
    pending: `Pull an SNMP walk from a ${where}`,
    running: walking,
    done: `${walking} ${model.oidsAnswered} OIDs answered`,
  }
  const draftWords: Record<DraftLineStatus, string> = {
    pending: 'Draft a profile with the SNMP profile creation skill',
    running: drafting,
    done: `${drafting} ${model.oidsPicked} OIDs picked`,
  }
  const monitoringDone = isMerged(progress)
    ? `PR #${model.pr} merged · now a standard profile`
    : `Monitoring now with the draft · PR #${model.pr} opened to the New Relic profile repo`
  return [
    { label: walkWords[walk], status: walk },
    { label: draftWords[draft], status: draft },
    {
      label: monitoring === 'done'
        ? monitoringDone
        : 'Monitor with the draft and open a pull request to the New Relic profile repo',
      status: monitoring,
    },
  ]
}
