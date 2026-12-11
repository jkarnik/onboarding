import { DRAFT_MODELS } from '../data/profiles'
import type { DraftModelDef, DraftModelId } from '../data/profiles'
import { SCHEDULED_DEVICES } from '../data/scheduled'
import type { DraftProgress, NetworkAgentState } from '../types'
import { isMerged, standardNameOf } from './discovery'
import { buildInventory } from './inventory'
import { draftTurnedStandard } from './profileEditor'
import { profileRows } from './profiles'
import { countOf } from './targets'

// The drafted profile screen (review/DraftedProfilePage.tsx): what a profile drafted for a device model
// that had none says about itself, worked out from the model's stage and whether its pull request has
// merged. It is opened from step 3's list, from step 5 and from the Profiles table, and its address
// carries the page it was opened from. Every function here is pure.

// The draft model an id names, or null for a profile that is not one (a standard profile's id, or any
// other text), which has no such screen.
export function draftedModelOf(profileId: string): DraftModelId | null {
  return DRAFT_MODELS.find(({ id }) => id === profileId)?.id ?? null
}

// The screen's address, which `backTo` is the page it leads back to (read by backPathFrom, named by
// backLabelFor). It is no link of the navigation, so Profiles stays lit while it is open.
export function draftedProfilePath(profileId: string, backTo: string): string {
  return `/network-agent/profiles/${encodeURIComponent(profileId)}/draft?back=${encodeURIComponent(backTo)}`
}

// What the screen says. `working` is the line of a stage still under way, and `found` the line of the
// walk once the profile is drafted, with the first of its `metrics` and `moreMetrics` for the rest; each
// is null when the stage says otherwise. `inUse` is null until the draft is in use. `stages` are the
// four of the pull request's way, each done or not. `outcome` is what happens, or happened, when the
// pull request merges. `inUseNow` is that the draft is in use (the model is monitoring), which is when
// the screen offers Edit in profile builder, in an advanced setup only, and View pull request, in both.
// The `dialog` is what View pull request opens.
export interface DraftedProfileView {
  model: DraftModelId
  title: string
  from: string
  working: string | null
  found: string | null
  metrics: ReadonlyArray<{ name: string; mib: string }>
  moreMetrics: string | null
  inUse: string | null
  pullRequest: string
  stages: ReadonlyArray<{ label: string; done: boolean }>
  outcome: string
  inUseNow: boolean
  dialog: { title: string; lines: readonly string[] }
}

const NO_METRICS: DraftedProfileView['metrics'] = []

// The line of the walk: where it was pulled from, which is the model's first device with the profile
// being drafted for it, an address of the inventory or of the scheduled discovery. A host that is in
// neither is named by its address alone, which the data tests keep from happening.
function walkedFrom(model: Readonly<DraftModelDef>): string {
  const device = [...buildInventory(), ...SCHEDULED_DEVICES].find(({ ip }) => ip === model.walkHost)
  return `From an SNMP walk of ${device === undefined ? model.walkHost : `${device.hostname} (${device.ip})`}`
}

// The line about the profile in use, which says what the Profiles table says of the model's row that is
// not greyed: its type and its devices. While the draft stands that row is the Local draft; once its pull
// request merged unchanged (draftTurnedStandard) it is the Standard profile, until a copy saved after that
// makes a Local profile that has the devices, and the line follows them there. With no such row the
// profile is used by no device, and its type is the one it has now, Standard once it has turned so.
function inUseLine(s: NetworkAgentState, model: Readonly<DraftModelDef>): string {
  const row = profileRows(s).find(({ id, greyed }) => id === model.id && !greyed)
  const standard = row === undefined ? draftTurnedStandard(s, model.id) : row.type === 'standard'
  const type = standard ? 'Standard' : 'Local'
  const devices = row?.devices ?? 0
  return devices === 0
    ? `Not in use now · ${type} · no devices polled with it`
    : `In use now · ${type} · ${countOf(devices, 'device')} polled with it`
}

// The four stages of the pull request's way. The first three are done once the draft is in use, which
// is when the pull request is raised; the last when it has merged.
function stagesOf(progress: DraftProgress): DraftedProfileView['stages'] {
  const inUse = progress.stage === 'monitoring'
  return [
    { label: 'Drafted', done: inUse },
    { label: 'In use', done: inUse },
    { label: 'Pull request raised', done: inUse },
    { label: 'Merged', done: isMerged(progress) },
  ]
}

// What happens when the pull request merges: a draft nobody changed becomes Standard, and one the
// customer changed stays their Local profile (see draftTurnedStandard). A draft that merged unchanged
// and was customized after is Local again, as a copy of the Standard profile, which is the row that
// has its devices (inUseLine), so the line says that and not that the copy was removed. Before the
// merge a simple setup is told nothing of an edit, as the screen offers it none (Edit in profile
// builder is advanced's); the lines after the merge say what happened, so they are the same in both.
function outcomeOf(s: NetworkAgentState, model: Readonly<DraftModelDef>): string {
  if (!isMerged(s.drafts[model.id])) {
    const becomes = 'When it merges, this profile becomes Standard.'
    return s.mode === 'advanced' ? `${becomes} If you edit it, it stays Local and keeps working either way.` : becomes
  }
  if (!draftTurnedStandard(s, model.id)) {
    return 'Merged: you had edited this profile, so it stays Local and keeps working.'
  }
  return s.profiles.customized[model.id] === undefined
    ? 'Merged: this profile is Standard now, and its local copy was removed.'
    : 'Merged: this profile turned Standard, then you customized it, so it is Local again.'
}

// The screen of a profile drafted for a model, or null for an id no draft model has and for a model
// still waiting, whose walk discovery has not started because it has found no device of it.
export function draftedProfileView(s: NetworkAgentState, profileId: string): DraftedProfileView | null {
  const model = DRAFT_MODELS.find(({ id }) => id === profileId)
  if (model === undefined) return null
  const progress = s.drafts[model.id]
  if (progress.stage === 'waiting') return null
  const inUseNow = progress.stage === 'monitoring'
  const more = model.metrics - model.walkMetrics.length
  const status = isMerged(progress) ? 'Merged' : 'In review'
  const name = standardNameOf(model.id)
  return {
    model: model.id,
    title: `Drafted profile: ${name}`,
    from: walkedFrom(model),
    working:
      progress.stage === 'walk' ? 'Pulling the walk…'
        : progress.stage === 'draft' ? 'Drafting the profile from the walk…'
          : null,
    found: inUseNow
      ? 'Found in the walk: ' +
        `${countOf(model.walkMibs, 'MIB')} · ${countOf(model.metrics, 'metric')} · ${countOf(model.walkTags, 'tag')}`
      : null,
    metrics: inUseNow ? model.walkMetrics : NO_METRICS,
    moreMetrics: inUseNow && more > 0 ? `+ ${more.toLocaleString('en-US')} more` : null,
    inUse: inUseNow ? inUseLine(s, model) : null,
    pullRequest: inUseNow
      ? `Raised automatically · public profile library · #${model.pr} · ${status}`
      : 'A pull request is raised automatically once the draft is in use.',
    stages: stagesOf(progress),
    outcome: outcomeOf(s, model),
    inUseNow,
    dialog: {
      title: `Pull request #${model.pr}`,
      lines: [
        `Public profile library · ${status}`,
        `Adds the profile drafted for ${name} from an SNMP walk.`,
        'It holds only the profile, never the walk data or anything that identifies you.',
      ],
    },
  }
}
