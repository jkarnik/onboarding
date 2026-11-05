import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { CustomizedProfile, NetworkAgentState } from '../types'
import { foundDevices, isMerged, standardNameOf } from './discovery'
import { exclusionOf } from './exclusions'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { clearOverrides, overrideOf, profilePolling } from './polling'
import { editorTargetFor, resetToStandard } from './profileEditor'

// The profiles in use, in step 5, and the rows of the Profiles table. How a profile polls is the
// setup's polling (polling.ts): the defaults, and the overrides set on the profile's row. Every function
// here is pure. A reducer takes the whole Network Agent state and gives back the next one. When nothing
// would change it gives back the very state it was handed, so the store can skip the save.

// The id of the profile a device uses: its standard profile, or, for a device of a model that has
// none yet, the id of its draft model, which stands for the profile being drafted. The inventory
// gives every device one or the other. The empty text, which is no profile's id, is for a device
// that has neither.
export function profileIdOf(device: Pick<Device, 'profileId' | 'draftModelId'>): string {
  return device.profileId ?? device.draftModelId ?? ''
}

// Where a profile in the table comes from. `standard` ships in the catalog as it is. `customized` is
// the customer's own: they saved it from the profile editor, or set a polling override for it (round
// 1's rule, spec §4: "a different polling interval" is one of the customer's changes). `draft` is a
// profile built automatically for a device model that had none: it is being built until the model is
// monitoring with it, and after that its pull request is open. Once the pull request merges the
// profile is `standard`, or `customized` if the customer changed it.
export type ProfileSource = 'standard' | 'customized' | 'draft'

// One row of the Profiles table. The profile is `name`, used by `devices` devices of the model
// `model`: the devices it monitors, which are those discovery has found less the ones an exclusion
// rule removes and the ones the customer excluded. `metrics` is every metric it collects and
// `customMetrics` how many of them the customer added, which is none for a profile as it ships or
// with only a polling override set. `polling` is the seconds between its SNMP polls, null when SNMP is
// off for it and its devices are only pinged. `source` is what `sourceText` says in the Source
// column. A draft's `draftPr` is the number of its pull request, whether the customer has changed it
// or not, and `draftNote` is the line that names the pull request under a draft's "Customized · your
// account" (null for any other row). The pull request is open only once the model is monitoring with
// the draft. Until then the draft is being built: its `sourceText` is "Draft · being built", and it
// has no `draftPr`, no `draftNote` and no `action`. `action` is the button that opens the profile in
// the editor, "Customize" or "View draft", and is null for a profile the editor does not open.
// `reset` is what the customer can give the profile back to, the standard profile or its draft, and
// is null for a profile that is not the customer's own. A draft whose pull request has merged is a
// standard profile, and its row is one: it has the standard name and no `draftPr` or `draftNote`, its
// action is "Customize", and it resets to standard.
export interface ProfileRow {
  id: string
  name: string
  devices: number
  model: string
  metrics: number
  customMetrics: number
  polling: number | null
  source: ProfileSource
  draftPr: number | null
  sourceText: string
  draftNote: string | null
  action: 'customize' | 'view-draft' | null
  reset: 'standard' | 'draft' | null
}

// A profile in the table as the catalog has it: a standard profile, or the profile being drafted for
// a device model that has none (its id is the model's). `metrics` is what it collects as it ships,
// and `pr` the pull request of a draft, null for a standard profile. A draft is `building` until its
// model is monitoring with it, which is when its pull request is opened, so `pr` is a number from the
// start but is not shown until then.
interface CatalogProfile {
  id: string
  name: string
  model: string
  metrics: number
  pr: number | null
  building: boolean
}

const STANDARD_CATALOG: ReadonlyArray<CatalogProfile> = STANDARD_PROFILES.map(
  ({ id, name, model, metrics }) => ({ id, name, model, metrics, pr: null, building: false }),
)

// The profile of each device model that had none, as the state has it. Until the model is monitoring
// it is a draft being built, with the draft's name. From then on, while the pull request of its draft
// is open, it is a draft with the draft's name and the number of the pull request. Once the pull
// request has merged it is a standard profile like any other: it has the standard name and no pull
// request, and so the rest of the table treats it as one.
function draftCatalog(s: NetworkAgentState): CatalogProfile[] {
  return DRAFT_MODELS.map(({ id, draftName, model, metrics, pr }) =>
    isMerged(s.drafts[id])
      ? { id, name: standardNameOf(id), model, metrics, pr: null, building: false }
      : { id, name: draftName, model, metrics, pr, building: s.drafts[id].stage !== 'monitoring' })
}

// The Source column for a profile: the customer's own, a standard one, or a draft. `draftNote` is
// the line that says a draft's pull request is open, null for a standard profile and for a draft
// that is still being built, which has no pull request yet and says so instead.
function sourceOf(
  customized: boolean,
  draftNote: string | null,
  building: boolean,
): Pick<ProfileRow, 'source' | 'sourceText'> {
  if (customized) return { source: 'customized', sourceText: 'Customized · your account' }
  if (building) return { source: 'draft', sourceText: 'Draft · being built' }
  if (draftNote === null) return { source: 'standard', sourceText: 'Standard' }
  return { source: 'draft', sourceText: `${draftNote} · your account` }
}

// The row of one profile, used by `devices` of the devices monitored. The counts of a profile the
// customer saved are the ones saved with it, and any other profile has the counts it ships with. A
// draft that is still being built has no pull request, and nothing to open in the editor yet.
function rowFor(s: NetworkAgentState, profile: CatalogProfile, devices: number): ProfileRow {
  const saved: CustomizedProfile | undefined = s.profiles.customized[profile.id]
  const polling = profilePolling(s, profile.id).snmp
  const customized = saved !== undefined || overrideOf(s, profile.id) !== undefined
  const isDraft = profile.pr !== null
  const draftPr = profile.building ? null : profile.pr
  const draftNote = draftPr === null ? null : `Draft · PR #${draftPr} open`
  const opensInEditor = !profile.building && editorTargetFor(s, profile.id) !== null
  return {
    id: profile.id,
    name: profile.name,
    devices,
    model: profile.model,
    metrics: saved?.metrics ?? profile.metrics,
    customMetrics: saved?.customMetrics ?? 0,
    polling,
    ...sourceOf(customized, draftNote, profile.building),
    draftPr,
    draftNote: customized ? draftNote : null,
    action: !opensInEditor ? null : isDraft ? 'view-draft' : 'customize',
    reset: !customized ? null : isDraft ? 'draft' : 'standard',
  }
}

// The rows of the Profiles table: every profile with a device it monitors, and every profile the
// customer changed even if it monitors none now (a narrower scan, or a rule that removes its devices
// or the customer excluding them, say), so that their changes do not drop out of sight. A profile is
// used by the devices it monitors: those found that nothing excludes, no rule and not the customer,
// the same test `effectiveMonitoring` makes in deviceRows.ts (which imports this file, so it is made
// here again). The profiles of the draft models come first, in the order of DRAFT_MODELS, and stay
// there when their pull requests merge: a merge changes what the row says, and does not move it. The
// standard profiles follow, the one used by the most devices first and a tie by name.
function buildRows(s: NetworkAgentState): ReadonlyArray<Readonly<ProfileRow>> {
  const devicesOf = new Map<string, number>()
  for (const device of foundDevices(s)) {
    if (exclusionOf(s, device).kind !== 'monitored') continue
    const id = profileIdOf(device)
    devicesOf.set(id, (devicesOf.get(id) ?? 0) + 1)
  }
  const listed = (profiles: ReadonlyArray<CatalogProfile>): ProfileRow[] =>
    profiles
      .map((profile) => rowFor(s, profile, devicesOf.get(profile.id) ?? 0))
      .filter((row) => row.devices > 0 || row.source === 'customized')
  const byDevices = (a: ProfileRow, b: ProfileRow) =>
    b.devices - a.devices || a.name.localeCompare(b.name, 'en')
  return [...listed(draftCatalog(s)), ...listed(STANDARD_CATALOG).sort(byDevices)]
}

// The table's rows for a state. They are worked out once for each state, so a screen that asks on
// every render does not pass over the devices found again.
export const profileRows = oncePerState(buildRows)

// Gives a profile back as it ships ("Reset to standard", or "Reset to draft" for a draft): the
// customer's saved selection and the polling overrides they set are both removed. The state comes back
// as it is when the profile has neither, or when the id is not a profile's.
export function resetProfile(s: NetworkAgentState, profileId: string): NetworkAgentState {
  return clearOverrides(resetToStandard(s, profileId), profileId)
}
