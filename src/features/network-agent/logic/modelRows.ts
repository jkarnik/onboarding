import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelId } from '../data/profiles'
import type { NetworkAgentState } from '../types'
import { foundDevices, isMerged, standardNameOf } from './discovery'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { LOCAL_SUFFIX, draftTurnedStandard } from './profileEditor'
import { NO_PROFILE_CAN_BE_BUILT, isUnidentified, unidentifiedKindName } from './unidentified'

// Step 3's list of the devices found, by model: one row for each device model discovery has found a
// device of, with the devices of the model and the profile they are monitored with. A model with no
// profile is marked until the pull request that adds its drafted profile to the public library has
// merged. Every function here is pure.

// What the Profile cell of a model with no profile says, until its pull request merges (the draft is
// in use all that time, but it is not in the library yet).
export const NO_PROFILE_MARK = 'No profile · drafting one from an SNMP walk'

// One row of the list. `name` is the model's vendor and model, "RUCKUS ICX 8200-48PF", and no two
// rows have the same one. `draft` is the model's id when it is one of DRAFT_MODELS (a model that had
// no profile), whether or not its pull request has merged, and null for a model of the catalog.
// `noProfile` is whether the row still carries the mark. `unresolved` is whether the row is of devices
// discovery cannot identify (logic/unidentified.ts), which have no model: its name is "Identity not
// resolved" and the answer they give, and no profile can be built for them. `profile` is what the
// Profile cell says: the mark, or the profile's name and " · Standard" or " · Local", or that no profile
// can be built. `devices` are the model's devices found so far, in the order they were found.
export interface ModelRow {
  name: string
  draft: DraftModelId | null
  noProfile: boolean
  unresolved: boolean
  profile: string
  devices: ReadonlyArray<Readonly<Device>>
}

const PROFILE_NAMES = new Map(STANDARD_PROFILES.map((profile) => [profile.id, profile.name]))

// The order of the drafts' pull requests, which is the order the rows with the mark come in.
const PR_ORDER = new Map(DRAFT_MODELS.map((model, i) => [model.id, i]))

// A profile's name with its type: "Poly VVX phones · Standard", and once the customer has a copy of it,
// "Ruckus ICX switches (Acme) · Local".
const typed = (name: string, customized: boolean): string =>
  customized ? `${name}${LOCAL_SUFFIX} · Local` : `${name} · Standard`

// What the Profile cell of a model says, from the model's first device.
function profileCell(s: NetworkAgentState, device: Readonly<Device>): string {
  const customized = (id: string): boolean => s.profiles.customized[id] !== undefined
  if (device.profileId !== null) {
    return typed(PROFILE_NAMES.get(device.profileId) ?? device.profileId, customized(device.profileId))
  }
  const model = device.draftModelId
  if (model === null || !isMerged(s.drafts[model])) return NO_PROFILE_MARK
  // A draft the customer changed before the merge stays their Local profile, with the library's name.
  if (!draftTurnedStandard(s, model)) return `${standardNameOf(model)} · Local`
  return typed(standardNameOf(model), customized(model))
}

// The rows for a state: the models with the mark first, in the order of their pull requests so a
// presenter finds them, then the rows of devices that cannot be identified by name, then the model with
// the most devices first, a tie by name. The rows are worked out from the devices found so far, so they grow and may change places while a scan fills
// them in.
function buildRows(s: NetworkAgentState): ReadonlyArray<Readonly<ModelRow>> {
  const byName = new Map<string, Array<Readonly<Device>>>()
  for (const device of foundDevices(s)) {
    // A device discovery cannot identify has no vendor and model: it is listed by what it answers.
    const name = isUnidentified(device) ? unidentifiedKindName(device) : `${device.vendor} ${device.model}`
    const devices = byName.get(name)
    if (devices === undefined) byName.set(name, [device])
    else devices.push(device)
  }
  const rows: ModelRow[] = []
  for (const [name, devices] of byName) {
    const unresolved = isUnidentified(devices[0])
    const profile = unresolved ? NO_PROFILE_CAN_BE_BUILT : profileCell(s, devices[0])
    rows.push({
      name, draft: devices[0].draftModelId, noProfile: profile === NO_PROFILE_MARK, unresolved, profile,
      devices,
    })
  }
  const prOrder = (row: ModelRow) => (row.draft === null ? 0 : PR_ORDER.get(row.draft) ?? 0)
  return rows.sort((a, b) => {
    if (a.noProfile !== b.noProfile) return a.noProfile ? -1 : 1
    if (a.noProfile) return prOrder(a) - prOrder(b)
    if (a.unresolved !== b.unresolved) return a.unresolved ? -1 : 1
    if (a.unresolved) return a.name.localeCompare(b.name, 'en')
    return b.devices.length - a.devices.length || a.name.localeCompare(b.name, 'en')
  })
}

// The rows of the list for a state, worked out once for each state, as a screen asks on every render.
export const modelRows = oncePerState(buildRows)

// How many of the rows carry the mark.
export function noProfileModels(s: NetworkAgentState): number {
  return modelRows(s).filter((row) => row.noProfile).length
}

// The line under the list: that the models with no profile get one drafted, used at once and proposed
// to the public library. Null when no model has the mark.
export function noProfileLine(s: NetworkAgentState): string | null {
  const models = noProfileModels(s)
  if (models === 0) return null
  const raised = 'a pull request to the public profile library is raised automatically.'
  if (models === 1) {
    return `1 model has no profile. A profile is drafted for it from an SNMP walk and used at once, and ${raised}`
  }
  return `${models} models have no profile. For each, a profile is drafted from an SNMP walk and used at once, and ${raised}`
}
