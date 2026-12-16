import { isRecord } from '../data/normalizeHelpers'
import { DRAFT_MODELS, STANDARD_PROFILES, shippedMetricsOf } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import type { CustomizedProfile, NetworkAgentState, SavedSelection } from '../types'
import { foundDevices, isMerged, standardNameOf } from './discovery'
import { buildInventory } from './inventory'
import type { Device } from './inventory'
import { setupPath } from './setup'

// The profile editor: which profiles open in it, what it is opened with, and how a profile the
// customer has changed in it is kept. The editor itself is the page public/profile-editor/editor.html,
// which editor/ProfileEditorPage.tsx hosts in a frame and talks to with messages. Every function
// here is pure. A reducer takes the whole Network Agent state and gives back the next one. When
// nothing would change it gives back the very state it was handed, so the store can skip the save.

// An OID data file as the editor reads it: sections, each holding the OIDs of a MIB group. An OID is
// a device OID, or (`origin` is `extends` or `extends_available`) one of a base profile, which is
// named by its `extends_profile`. A section has more fields than the app reads.
export interface OidSection {
  oids: ReadonlyArray<Record<string, unknown>>
  [field: string]: unknown
}
export type OidData = ReadonlyArray<OidSection>

// True for a list of sections, each holding a list of OID objects, which is the editor's own check
// of the data it is sent.
export function isOidData(value: unknown): value is OidData {
  return (
    Array.isArray(value) &&
    value.every((section) => isRecord(section) && Array.isArray(section.oids) && section.oids.every(isRecord))
  )
}

const isBaseOid = (oid: Record<string, unknown>) => oid.origin === 'extends' || oid.origin === 'extends_available'

// The role the data suggests for an OID. The editor takes an OID with none as a metric.
const suggestedRoleOf = (oid: Record<string, unknown>): string =>
  typeof oid.suggested_role === 'string' && oid.suggested_role !== ''
    ? oid.suggested_role
    : 'metric'

// Whether the role the data suggests for an OID is `metric`.
const isMetricByData = (oid: Record<string, unknown>) => suggestedRoleOf(oid) === 'metric'

// The name of the base profile an OID belongs to, as the editor names it.
const profileOf = (oid: Record<string, unknown>) =>
  typeof oid.extends_profile === 'string' && oid.extends_profile !== '' ? oid.extends_profile : '(unknown)'

// Whether a device OID that a selection gives `role` is a metric. A role that is neither `metric` nor
// `metric_tag` is the one the data suggests, as the editor takes it when it opens a selection.
const isMetricAs = (role: unknown, oid: Record<string, unknown>) =>
  role === 'metric' || (role !== 'metric_tag' && isMetricByData(oid))

// The metrics a selection collects, each under a name that is the same in any selection of the same
// data: a device OID under its `oid`, and a metric of a base profile under where the data lists it.
// A device OID counts only if the data has it, and once however often the selection saves it (the last
// record of it gives its role, and the first row of it in the data is the one that is read). Every
// metric of a base profile counts when the profile is in `extends`.
function metricsCollected(oidData: OidData, selection: SavedSelection): Set<string> {
  const profiles = new Set(selection.extends)
  const roles = new Map<string, unknown>()
  for (const saved of selection.selected_oids) {
    if (typeof saved.oid === 'string') roles.set(saved.oid, saved.role)
  }
  const collected = new Set<string>()
  const seen = new Set<string>()
  oidData.forEach((section, s) => {
    section.oids.forEach((oid, i) => {
      if (isBaseOid(oid)) {
        if (isMetricByData(oid) && profiles.has(profileOf(oid))) collected.add(`base ${s}:${i}`)
      } else if (typeof oid.oid === 'string' && !seen.has(oid.oid)) {
        seen.add(oid.oid)
        if (roles.has(oid.oid) && isMetricAs(roles.get(oid.oid), oid)) collected.add(`device ${oid.oid}`)
      }
    })
  })
  return collected
}

// What the Profiles table says about a Customized profile, worked out from the data the editor was
// opened with and the selection it saved. `metrics` is every metric the profile collects: the
// selected device OIDs whose role is `metric`, plus every `metric` OID of the base profiles that are
// in `extends`. `customMetrics` is how many of those the customer added, which are the ones the
// profile as it ships does not collect. A profile as it ships is the data's own start
// (startSelectionOf), so these are a device OID the data does not pick, or picks as a tag, that the
// customer made a metric, and the metrics of a base profile the data offers and does not apply.
// Taking something out of the start takes it out of `metrics` and adds nothing to `customMetrics`.
// These counts are of the data alone. A profile is saved with savedCounts, which measures them from
// what the profile ships with.
export function selectionCounts(
  oidData: OidData,
  selection: SavedSelection,
): { metrics: number; customMetrics: number } {
  const collected = metricsCollected(oidData, selection)
  const started = metricsCollected(oidData, startSelectionOf(oidData))
  let customMetrics = 0
  for (const metric of collected) {
    if (!started.has(metric)) customMetrics++
  }
  return { metrics: collected.size, customMetrics }
}

// What a profile is saved with: the counts the Profiles table shows and the load of its devices
// follows. Every standard profile opens on the same OID data, so the metrics that data selects are not
// the profile's own, and its count is worked out from what it ships with (data/profiles.ts): the
// metrics it ships with, plus the ones the selection collects beyond the data's start, less the ones
// it no longer collects. A save that changes nothing is the data's start, so it keeps the count the
// profile ships with, and adding or taking out n metrics moves the count by n. The count stops at 0
// for a selection that takes out more than the profile has. `customMetrics` is as selectionCounts
// gives it.
export function savedCounts(
  oidData: OidData,
  selection: SavedSelection,
  profileId: string,
): { metrics: number; customMetrics: number } {
  const { metrics, customMetrics } = selectionCounts(oidData, selection)
  const started = metricsCollected(oidData, startSelectionOf(oidData)).size
  const shipped = shippedMetricsOf(profileId) ?? started
  return { metrics: Math.max(0, shipped + metrics - started), customMetrics }
}

// The selection the editor starts from when a profile has none saved, which is the data's own: the
// device OIDs it picks itself (`auto_selected`), each with the role the data suggests, and the base
// profiles it applies (`origin` is `extends`). A profile as it ships collects what this selects, so
// selectionCounts of it is the profile's metric count, with none added by hand. An OID is picked
// once however often the data lists it, and an OID with no `oid` has nothing to pick. A record holds
// only what the count reads. The data does not say which device it is from, so `device` and
// `sys_object_id` are empty.
export function startSelectionOf(oidData: OidData): SavedSelection {
  const picks = new Map<string, Record<string, unknown>>()
  const applied = new Set<string>()
  for (const section of oidData) {
    for (const oid of section.oids) {
      if (isBaseOid(oid)) {
        if (oid.origin === 'extends') applied.add(profileOf(oid))
      } else if (oid.auto_selected === true && typeof oid.oid === 'string') {
        const role = suggestedRoleOf(oid)
        picks.set(oid.oid, { oid: oid.oid, name: oid.name, role, selected: true })
      }
    }
  }
  return {
    version: 1,
    device: '',
    sys_object_id: '',
    selected_oids: [...picks.values()],
    extends: [...applied],
    static_tags: [],
  }
}

// What a Local profile made by customizing a standard one ends with: "Ruckus ICX switches (Acme)" is
// the customer's profile that extends "Ruckus ICX switches" (Acme is the account the mocks are set
// in). The Profiles table names the row with it, and so does the editor, which opens that Local
// profile and not the standard one once the customer has saved a copy.
export const LOCAL_SUFFIX = ' (Acme)'

// What the editor page needs to open one profile. `name` is its title: a standard profile's own name,
// or the Local name once the customer has a copy of it, and a draft's, which ends with "(draft)" until
// its pull request has merged. `dataFile` is the OID data file to fetch, `device` is the device line
// of the editor (its name, and the detail after it: the sysObjectID of a draft or the walk a standard
// profile is drawn from) and `selection` is the profile's Customized selection, or null to start from
// the data's own: its picks and its applied base profiles. The device also names its `sysObjectId` on
// its own, which the editor puts in the selection it saves: a draft's OID, and "" for a standard
// profile, which is drawn from a walk and has none. `merged` is whether the profile is a draft model
// whose pull request has merged. From then on it has the standard name and the page says it is opening
// a profile and not a draft, while the data file and the device line stay the draft's.
export interface EditorTarget {
  profileId: string
  name: string
  dataFile: string
  device: { name: string; detail: string; sysObjectId: string }
  selection: SavedSelection | null
  merged: boolean
}

const DATA_DIR = '/profile-editor/oid-data'

// The OID data every standard profile opens with: one list for all of them. Ruckus ICX is the one profile
// the sample has walked, so the walk of its 8200 draft is the data each standard profile uses, whatever its
// own devices are.
const STANDARD_DATA = 'ruckus-icx-8200-48pf'

// The device a standard profile's walk is pulled from: the first device found with that profile, in
// the order discovery found them. A page opened before discovery has found one (a saved link, or a
// demo that skipped ahead) walks from the first device of the inventory with the profile instead,
// so the profile still opens. Null when no device at all has the profile.
function walkSource(s: NetworkAgentState, profileId: string): Readonly<Device> | null {
  const has = (device: Readonly<Device>) => device.profileId === profileId
  return foundDevices(s).find(has) ?? buildInventory().find(has) ?? null
}

function standardTarget(s: NetworkAgentState, profileId: string): Omit<EditorTarget, 'selection'> | null {
  const profile = STANDARD_PROFILES.find(({ id }) => id === profileId)
  if (profile === undefined) return null
  const source = walkSource(s, profileId)
  if (source === null) return null
  return {
    profileId,
    name: customizedOf(s, profileId) === undefined ? profile.name : `${profile.name}${LOCAL_SUFFIX}`,
    dataFile: `${DATA_DIR}/${STANDARD_DATA}.json`,
    device: {
      name: `${profile.vendor} ${profile.model}`,
      detail: `walk from ${source.hostname} (${source.ip})`,
      sysObjectId: '',
    },
    merged: false,
  }
}

// A draft opens on its own data file, which is named for its model, and its device line gives the
// sysObjectID every device of the model answers with. Once the model's pull request has merged (see
// isMerged) the draft is named as the standard profile is, with no "(draft)" (an unchanged draft is a
// standard profile from then on, and one the customer changed stays Local under that name), and it
// still opens on the same data file and device line. A copy the customer saved after the merge is the
// Local profile that extends the standard one, so it has the Local name, as for any standard profile.
function draftTarget(s: NetworkAgentState, profileId: string): Omit<EditorTarget, 'selection'> | null {
  const model = DRAFT_MODELS.find(({ id }) => id === profileId)
  if (model === undefined) return null
  const merged = isMerged(s.drafts[model.id])
  const localCopy = draftTurnedStandard(s, model.id) && customizedOf(s, model.id) !== undefined
  const standardName = standardNameOf(model.id)
  return {
    profileId,
    name: !merged ? model.draftName : localCopy ? `${standardName}${LOCAL_SUFFIX}` : standardName,
    dataFile: `${DATA_DIR}/${model.id}.json`,
    device: {
      name: `${model.vendor} ${model.model}`,
      detail: `sysObjectID: ${model.sysObjectId}`,
      sysObjectId: model.sysObjectId,
    },
    merged,
  }
}

// The ids a Customized profile can be kept under: the profiles in use, the standard ones and the
// draft models. The reducers below pass over any other id, because it could not be kept, and the
// normalizer leaves it out of a save alike. That also keeps a name every object has, like
// "constructor" or "__proto__", from being taken for a profile.
const PROFILE_IDS: ReadonlySet<string> = new Set([
  ...STANDARD_PROFILES.map(({ id }) => id),
  ...DRAFT_MODELS.map(({ id }) => id),
])

export function isProfileId(id: string): boolean {
  return PROFILE_IDS.has(id)
}

// The Customized profile saved under an id, or undefined for a profile that is as it ships.
function customizedOf(s: NetworkAgentState, profileId: string): CustomizedProfile | undefined {
  return isProfileId(profileId) ? s.profiles.customized[profileId] : undefined
}

// Whether a draft model's profile has turned Standard: its pull request has merged, and the customer had
// not changed the draft by then (mergeDraftPr records that in `changedAtMerge`). A draft they had
// changed stays their Local profile, merged or not. Once it has turned Standard, a copy they save of it
// customizes the Standard profile, which makes a Local profile that extends it, as for any other.
export function draftTurnedStandard(s: NetworkAgentState, modelId: DraftModelId): boolean {
  const progress = s.drafts[modelId]
  return isMerged(progress) && !(progress.changedAtMerge === true && customizedOf(s, modelId) !== undefined)
}

// What the editor opens for a profile, or null when the profile does not open in it. The profiles
// that do are every standard profile and the draft models, and any other id returns null (as does a
// standard profile no device has, which has no walk to open from). A profile the customer has changed
// opens from the selection they saved, and any other from the data's own start. A draft's Customized copy is kept under the draft's own id, and is still its
// copy after the draft's pull request has merged, when the draft opens under the standard name.
export function editorTargetFor(s: NetworkAgentState, profileId: string): EditorTarget | null {
  const target = standardTarget(s, profileId) ?? draftTarget(s, profileId)
  if (target === null) return null
  return { ...target, selection: customizedOf(s, profileId)?.selection ?? null }
}

// Whether two saved values hold the same thing: the same primitives, and objects and lists of the
// same keys and entries, all the way down. A selection is JSON, so this is all it needs. The setup
// history uses it too, to tell a profile saved again with a change from one saved as it was.
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]))
  )
}

// "Save to your account" in the editor: the profile is kept as the customer changed it, in place of
// any copy it had. When it is what is kept already, or the id is not a profile's, the state comes
// back as it is.
export function saveCustomizedProfile(
  s: NetworkAgentState,
  profileId: string,
  customized: CustomizedProfile,
): NetworkAgentState {
  if (!isProfileId(profileId)) return s
  const current = customizedOf(s, profileId)
  if (current !== undefined && sameValue(current, customized)) return s
  return {
    ...s,
    profiles: { ...s.profiles, customized: { ...s.profiles.customized, [profileId]: customized } },
  }
}

// Removes the customer's copy of a profile (its saved selection), so the profile starts again from
// the data's own: the Local profile made from a standard one is gone, and its devices are on the
// standard profile again. Only the copy goes. The intervals set for the profile are settings of its
// row, not a part of the copy, so they stay (resetProfile in profiles.ts is the same reset, for the
// screens). A draft that was changed at its merge has that record taken off with its copy, so a copy
// saved from then on is one saved after the merge. The state comes back as it is when the profile has
// no copy.
export function resetToStandard(s: NetworkAgentState, profileId: string): NetworkAgentState {
  if (customizedOf(s, profileId) === undefined) return s
  const customized = Object.fromEntries(
    Object.entries(s.profiles.customized).filter(([id]) => id !== profileId),
  )
  return withoutChangeAtMerge({ ...s, profiles: { ...s.profiles, customized } }, profileId)
}

// The state with the record of a change at the merge taken off a draft model, if it has one.
function withoutChangeAtMerge(s: NetworkAgentState, profileId: string): NetworkAgentState {
  const model = DRAFT_MODELS.find(({ id }) => id === profileId)
  if (model === undefined || s.drafts[model.id].changedAtMerge === undefined) return s
  const { stage, ticksInStage, merged } = s.drafts[model.id]
  return { ...s, drafts: { ...s.drafts, [model.id]: { stage, ticksInStage, merged } } }
}

const PROFILES_PATH = '/network-agent/profiles'

// The step of the setup that opens the editor, which is the page other than Profiles it leads back to.
const REVIEW_PATH = setupPath('review')

// The step that opens the drafted profile screen, which the editor opened from there leads back to
// through that screen, and which the screen itself leads back to.
const DISCOVER_PATH = setupPath('discover')

// The address of a drafted profile's screen: /network-agent/profiles/<draft id>/draft, with a query or
// a hash or nothing after it. The screen is in review/DraftedProfilePage.tsx, and its address is made
// by draftedProfilePath in draftedProfile.ts, which imports this file and so cannot be imported here.
const DRAFTED_PROFILE_ADDRESS = /^\/network-agent\/profiles\/[^/?#]+\/draft(?:[?#]|$)/

// The editor's address for a profile, and the page it leads back to: the one the screen that opens it
// is on. The Profiles table and the drafted profile screen both open the editor with it.
export function editorPath(profileId: string, backTo: string): string {
  return `/network-agent/profiles/${encodeURIComponent(profileId)}/edit?back=${encodeURIComponent(backTo)}`
}

// The most times an address is decoded to see what is inside it. A legitimate address changes once at
// most, and an address that still changes after this many is not one.
const MAX_DECODES = 4

// Whether the path of an address has a `..` segment, which would climb out of the Network Agent's
// pages. It is read as the browser reads it: tabs and line breaks are dropped, a backslash is a slash,
// `%2e` is a dot in any case, and the query and the hash are not the path. What is coded twice
// (`%252e`) is decoded again. An address that cannot be decoded cannot be read, so it counts as
// climbing.
function climbsOut(address: string): boolean {
  let path = address.replace(/[\t\n\r]/g, '').split(/[?#]/, 1)[0]
  for (let decodes = 0; decodes <= MAX_DECODES; decodes++) {
    if (path.split(/[/\\]/).includes('..')) return true
    let decoded: string
    try {
      decoded = decodeURIComponent(path)
    } catch {
      return true
    }
    if (decoded === path) return false
    path = decoded
  }
  return true
}

// The address without a `tab` in its query. Step 5 and the Profiles page have no tabs now and no link
// makes a `?tab=`, but an editor opened before that, from a bookmark or an entry of the history, may
// still be asked to lead back to an address that has one. Neither page reads it, so the address
// leads to the same page without it. The rest of the query and the hash stay as they were, and an
// address with no `tab` comes back as it is.
function withoutTab(address: string): string {
  const hashAt = address.indexOf('#')
  const hash = hashAt === -1 ? '' : address.slice(hashAt)
  const beforeHash = address.slice(0, address.length - hash.length)
  const queryAt = beforeHash.indexOf('?')
  if (queryAt === -1) return address
  const query = new URLSearchParams(beforeHash.slice(queryAt + 1))
  if (!query.has('tab')) return address
  query.delete('tab')
  const rest = query.toString()
  return beforeHash.slice(0, queryAt) + (rest === '' ? '' : `?${rest}`) + hash
}

// Where the editor's back link leads: the page the editor was opened from, when it was given and is a
// page of the Network Agent, else Profiles. The table that opens the editor is on step 5 or on the
// Profiles page and passes its own address, so the editor leads back to the one it was opened from,
// and the query of the address is part of it, less a `tab` (withoutTab). An address outside the
// Network Agent is never followed, nor one that climbs out of it with a `..` segment, written
// plainly or coded.
export function backPathFrom(back: string | null): string {
  return back !== null && back.startsWith('/network-agent/') && !climbsOut(back)
    ? withoutTab(back)
    : PROFILES_PATH
}

// What the editor's back link says, for the address backPathFrom gave it. The link names the page it
// was opened from, whatever the query of the address: "Back to Review and customize" from that step,
// "Back to Discover" from step 3 and "Back to drafted profile" from a drafted profile's screen. An
// address anywhere else, the Profiles page among them, is "Back to profiles".
export function backLabelFor(path: string): string {
  if (path.startsWith(REVIEW_PATH)) return 'Back to Review and customize'
  if (path.startsWith(DISCOVER_PATH)) return 'Back to Discover'
  if (DRAFTED_PROFILE_ADDRESS.test(path)) return 'Back to drafted profile'
  return 'Back to profiles'
}

// What the frame says until the editor has been opened. A standard profile is drawn from an SNMP
// walk of one of its devices, so it says it is pulling one. A draft just opens: it says it is
// opening a draft, and a profile once the draft's pull request has merged.
export function loadingLine(target: EditorTarget): string {
  if (target.merged) return 'Opening the profile…'
  const isDraft = DRAFT_MODELS.some(({ id }) => id === target.profileId)
  return isDraft ? 'Opening the draft…' : `Pulling an SNMP ${target.device.detail}…`
}
