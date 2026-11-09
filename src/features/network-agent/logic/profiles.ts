import { DRAFT_MODELS, STANDARD_PROFILES } from '../data/profiles'
import type { DraftModelDef, ProfileDef } from '../data/profiles'
import type { CustomizedProfile, NetworkAgentState } from '../types'
import { foundDevices, standardNameOf } from './discovery'
import { exclusionOf } from './exclusions'
import type { Device } from './inventory'
import { oncePerState } from './memo'
import { overrideOf } from './polling'
import { LOCAL_SUFFIX, draftTurnedStandard, editorTargetFor, resetToStandard } from './profileEditor'
import { countOf } from './targets'

// The profiles in use, in step 5, and the rows of the Profiles table. A profile is Standard, from New
// Relic's public library, or Local, in the customer's account and used only by them. Customizing a
// standard profile makes a Local one that extends it, and a profile drafted for a device model that had
// none is Local until the library accepts it, if the customer has not changed it (a draft they changed
// stays Local, and a copy they save of one the library took customizes it, like any standard profile).
// How a profile polls is the setup's polling (polling.ts): the defaults, and the overrides set on the
// profile's row, which are settings and do not make a profile Local. Every function here is pure. A
// reducer takes the whole Network Agent state and gives back the next one. When nothing would change it
// gives back the very state it was handed, so the store can skip the save.

// The id of the profile a device uses: its standard profile, or, for a device of a model that has
// none yet, the id of its draft model, which stands for the profile being drafted. The inventory
// gives every device one or the other. The empty text, which is no profile's id, is for a device
// that has neither.
export function profileIdOf(device: Pick<Device, 'profileId' | 'draftModelId'>): string {
  return device.profileId ?? device.draftModelId ?? ''
}

// One row of the Profiles table. The profile is `name`, with the line under it where it has one,
// `detail`: what a Local profile extends or where it came from, or, on a greyed row, the Local profile
// that took its place. It is `type` Standard or Local, and used by `devices` devices: the devices it
// monitors, which are those discovery has found less the ones an exclusion rule removes and the ones
// the customer excluded. `metrics` is every metric it collects and `customMetrics` how many of them
// the customer added, none for a profile as it ships. `ping` and `snmp` are what the Ping and SNMP
// cells say: "Default" until the profile has an override of that kind, then its interval or "Off". A
// greyed row has no cells, so its two are empty. `greyed` is a standard profile the customer has
// customized, which stays in the table with 0 devices below the Local profile that has them now.
// `action` is the button that opens the profile in the editor, "Customize" on a Standard profile and
// "Edit" on a Local one. It is null for a profile the editor does not open, a greyed row, and a draft
// that is still being drafted. `resettable` is whether the row has "Reset to standard", which only a
// Local profile made by customizing has.
// The `id` is the profile's, the one its devices, its saved copy and its overrides go by, and the
// Local profile keeps it. The greyed row of the standard profile it extends has an id of its own, so
// that no two rows share one: whatever is kept by row id (the load of a profile's devices, in load.ts)
// finds the Local profile for the profile's devices, and not the standard profile that has none.
export interface ProfileRow {
  id: string
  name: string
  type: 'standard' | 'local'
  detail: string | null
  devices: number
  metrics: number
  customMetrics: number
  ping: string
  snmp: string
  greyed: boolean
  action: 'customize' | 'edit' | null
  resettable: boolean
}

// What the line under a draft's name says. A draft is made from an SNMP walk of one of its devices. It
// is used at once and proposed to New Relic's public library, and one the customer changed says so.
const BEING_DRAFTED = 'being drafted from an SNMP walk'
const DRAFTED = 'drafted for you from an SNMP walk'
const PROPOSED = `${DRAFTED} · proposed to New Relic's library`
const CHANGED = `${DRAFTED} · changed by you`

// The id of the greyed row of a customized standard profile. The Local profile keeps the profile's own
// id, so the greyed row needs another, and no profile's id has a colon.
const greyedIdOf = (profileId: string): string => `${profileId}:standard`

// An interval as a Ping or SNMP cell says it: in seconds up to 30 and in minutes from 60.
function everyText(seconds: number): string {
  return seconds < 60 ? `Every ${seconds} s` : `Every ${seconds / 60} min`
}

// The Ping and SNMP cells of a profile's row. They read the profile's overrides and not what it ends
// up doing, because a profile with none follows the defaults and says so until one is set. SNMP off
// says that its devices are only pinged.
function pollingCells(s: NetworkAgentState, profileId: string): Pick<ProfileRow, 'ping' | 'snmp'> {
  const ping = overrideOf(s, profileId)?.ping
  const snmp = overrideOf(s, profileId)?.snmp
  return {
    ping: ping === undefined ? 'Default' : ping === 'off' ? 'Off' : everyText(ping),
    snmp: snmp === undefined ? 'Default' : snmp === 'off' ? 'Off · Ping only' : everyText(snmp),
  }
}

// The row of a Standard profile as it ships, used by `devices` devices: one of the catalog, or a draft
// the library has accepted. It has Customize when the editor opens the profile.
function standardRow(
  s: NetworkAgentState,
  profile: Pick<ProfileDef, 'id' | 'name' | 'metrics'>,
  devices: number,
): ProfileRow {
  return {
    id: profile.id,
    name: profile.name,
    type: 'standard',
    detail: null,
    devices,
    metrics: profile.metrics,
    customMetrics: 0,
    ...pollingCells(s, profile.id),
    greyed: false,
    action: editorTargetFor(s, profile.id) === null ? null : 'customize',
    resettable: false,
  }
}

// The Local profile the customer made by customizing a standard one, and the greyed row the standard
// profile keeps below it. The Local profile has the standard one's devices and the metrics the customer
// saved, and extends the standard profile with the ones they added. The greyed row has none of either.
function customizedRows(
  s: NetworkAgentState,
  profile: Pick<ProfileDef, 'id' | 'name' | 'metrics'>,
  saved: CustomizedProfile,
  devices: number,
): [ProfileRow, ProfileRow] {
  const local: ProfileRow = {
    id: profile.id,
    name: `${profile.name}${LOCAL_SUFFIX}`,
    type: 'local',
    detail: `extends ${profile.name} · +${countOf(saved.customMetrics, 'metric')}`,
    devices,
    metrics: saved.metrics,
    customMetrics: saved.customMetrics,
    ...pollingCells(s, profile.id),
    greyed: false,
    action: editorTargetFor(s, profile.id) === null ? null : 'edit',
    resettable: true,
  }
  const standard: ProfileRow = {
    id: greyedIdOf(profile.id),
    name: profile.name,
    type: 'standard',
    detail: `customized as ${local.name}`,
    devices: 0,
    metrics: profile.metrics,
    customMetrics: 0,
    ping: '',
    snmp: '',
    greyed: true,
    action: null,
    resettable: false,
  }
  return [local, standard]
}

// The row of a draft, which is a Local profile named for its model. Until the model is monitoring the
// profile is being drafted and there is nothing to edit yet. From then on it is in use, proposed to the
// library and open in the editor, and it says so when the customer has changed it. The metrics are the
// draft's own, or the ones saved with the customer's change.
function draftRow(
  s: NetworkAgentState,
  model: Readonly<DraftModelDef>,
  saved: CustomizedProfile | undefined,
  devices: number,
): ProfileRow {
  const monitoring = s.drafts[model.id].stage === 'monitoring'
  return {
    id: model.id,
    name: standardNameOf(model.id),
    type: 'local',
    detail: !monitoring ? BEING_DRAFTED : saved === undefined ? PROPOSED : CHANGED,
    devices,
    metrics: saved?.metrics ?? model.metrics,
    customMetrics: saved?.customMetrics ?? 0,
    ...pollingCells(s, model.id),
    greyed: false,
    action: monitoring ? 'edit' : null,
    resettable: false,
  }
}

// The rows of the Profiles table: every profile with a device it monitors, and every Local profile the
// customer made or changed even if it monitors none now (a narrower scan, or a rule that removes its
// devices or the customer excluding them, say), so that their changes do not drop out of sight. A
// profile is used by the devices it monitors: those found that nothing excludes, no rule and not the
// customer, the same test `effectiveMonitoring` makes in deviceRows.ts (which imports this file, so it
// is made here again). The Local profiles come first, the drafts in the order of DRAFT_MODELS and then
// the ones made by customizing, the one used by the most devices first, each followed by the greyed row
// of the standard profile it extends. The Standard profiles follow, the one used by the most devices
// first and a tie by name. A draft is Local until the library accepts it, and one the customer had not
// changed is a Standard profile like any other from then on: its row moves among the Standard ones, and
// a copy saved after that customizes it like any standard profile. A draft the customer had changed
// stays a Local draft where it is, whatever is saved of it later (see draftTurnedStandard).
function buildRows(s: NetworkAgentState): ReadonlyArray<Readonly<ProfileRow>> {
  const devicesOf = new Map<string, number>()
  for (const device of foundDevices(s)) {
    if (exclusionOf(s, device).kind !== 'monitored') continue
    const id = profileIdOf(device)
    devicesOf.set(id, (devicesOf.get(id) ?? 0) + 1)
  }
  const byDevices = (a: ProfileRow, b: ProfileRow) =>
    b.devices - a.devices || a.name.localeCompare(b.name, 'en')

  const drafts: ProfileRow[] = []
  const customized: Array<[ProfileRow, ProfileRow]> = []
  const standard: ProfileRow[] = []
  for (const model of DRAFT_MODELS) {
    const saved: CustomizedProfile | undefined = s.profiles.customized[model.id]
    const devices = devicesOf.get(model.id) ?? 0
    if (!draftTurnedStandard(s, model.id)) {
      if (saved !== undefined || devices > 0) drafts.push(draftRow(s, model, saved, devices))
      continue
    }
    const accepted = { id: model.id, name: standardNameOf(model.id), metrics: model.metrics }
    if (saved !== undefined) customized.push(customizedRows(s, accepted, saved, devices))
    else if (devices > 0) standard.push(standardRow(s, accepted, devices))
  }
  for (const profile of STANDARD_PROFILES) {
    const saved: CustomizedProfile | undefined = s.profiles.customized[profile.id]
    const devices = devicesOf.get(profile.id) ?? 0
    if (saved !== undefined) customized.push(customizedRows(s, profile, saved, devices))
    else if (devices > 0) standard.push(standardRow(s, profile, devices))
  }
  customized.sort(([a], [b]) => byDevices(a, b))
  return [...drafts, ...customized.flat(), ...standard.sort(byDevices)]
}

// The table's rows for a state. They are worked out once for each state, so a screen that asks on
// every render does not pass over the devices found again.
export const profileRows = oncePerState(buildRows)

// "Reset to standard": the customer's copy of the profile goes, and with it the Local profile made from
// a standard one, whose devices are on the standard profile again. The intervals set for the profile
// stay, being settings of its row and not a part of the copy. The state comes back as it is when the
// profile has no copy, or when the id is not a profile's.
export function resetProfile(s: NetworkAgentState, profileId: string): NetworkAgentState {
  return resetToStandard(s, profileId)
}
