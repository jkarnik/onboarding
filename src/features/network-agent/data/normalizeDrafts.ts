import { lastTickIn } from '../logic/drafts'
import type { DraftProgress, DraftStage, NetworkAgentState } from '../types'
import { booleanOr, isFiniteNumber, isOneOf, isRecord } from './normalizeHelpers'
import { DRAFT_MODELS } from './profiles'

// The drafts part of the saved state: where each model with no profile is in the automatic profile
// pipeline of step 5. The rules every normalizer follows are in normalize.ts.

// The values a saved stage may hold. The list is built from a record keyed by its type, so a stage
// added to the type and left out of the record fails to compile. A list typed out by hand would
// still compile, and a demo saved with the new stage would load back as waiting. The list is
// exported so a test can pin what it holds.
const DRAFT_STAGE_MEMBERS: Record<DraftStage, true> = {
  waiting: true, walk: true, draft: true, monitoring: true,
}

export const DRAFT_STAGES: readonly DraftStage[] =
  Object.keys(DRAFT_STAGE_MEMBERS) as DraftStage[]

// A whole number from 0 up.
function isTickCount(v: unknown): v is number {
  return isFiniteNumber(v) && Number.isInteger(v) && v >= 0
}

// The progress a saved value stands for, built again from its known fields. A field that is missing
// or of the wrong kind comes out at its default, and fields that are not part of the progress are
// not kept. A model is never further along in a stage than the stage allows: a walk or a draft that
// has done every tick it takes has moved on already, and the other two stages count no ticks. So a
// count that is too high is taken as the last tick the stage has.
function normalizeProgress(saved: unknown, initial: DraftProgress): DraftProgress {
  if (!isRecord(saved)) return initial
  const stage = isOneOf(DRAFT_STAGES, saved.stage) ? saved.stage : initial.stage
  const ticks = isTickCount(saved.ticksInStage) ? saved.ticksInStage : initial.ticksInStage
  return {
    stage,
    ticksInStage: Math.min(ticks, lastTickIn(stage)),
    merged: booleanOr(saved.merged, initial.merged),
  }
}

// Each model is repaired on its own, so one that is damaged takes its default and the others are
// kept. The models are the ones in DRAFT_MODELS: a model that is not one of them is not kept.
export function normalizeDrafts(
  saved: unknown,
  initial: NetworkAgentState['drafts'],
): NetworkAgentState['drafts'] {
  if (!isRecord(saved)) return initial
  const drafts = { ...initial }
  for (const { id } of DRAFT_MODELS) drafts[id] = normalizeProgress(saved[id], initial[id])
  return drafts
}
