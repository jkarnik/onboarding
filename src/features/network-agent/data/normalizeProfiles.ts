import { isProfileId } from '../logic/profileEditor'
import type { CustomizedProfile, ProfilesState, SavedSelection, SavedTag } from '../types'
import { isRecord } from './normalizeHelpers'

// The profiles part of the saved state: the profiles the customer has changed in the profile editor.
// The rules every normalizer follows are in normalize.ts. A profile is kept only under its own id
// (isProfileId), so any other key is left out. Round 1 kept the polling intervals the customer set in
// the Profiles table here too. They are the setup's polling now, and normalizePolling.ts reads them.

// A whole number from 0 up that can be counted on, or null for anything else. A saved -0 passes
// those checks, since JSON.parse keeps its sign and -0 is not below 0, but it would print as "-0".
// So it comes back as 0: adding 0 changes -0 and no other number.
function countOf(saved: unknown): number | null {
  return typeof saved === 'number' && Number.isSafeInteger(saved) && saved >= 0 ? saved + 0 : null
}

// The tag a saved value stands for, or null when it is not a name with a value, both text.
// Fields that are not part of a tag are not kept.
function normalizeTag(saved: unknown): SavedTag | null {
  if (!isRecord(saved) || typeof saved.tag !== 'string' || typeof saved.value !== 'string') return null
  return { tag: saved.tag, value: saved.value }
}

// The selection a saved value stands for, or null when it is not whole: not version 1, a device or
// a sys_object_id that is not text (it may be empty), or a list that is not a list. A selection is
// the editor's own save payload, which it opens again and drops what it cannot use, so a record in
// `selected_oids` is kept as it is. An entry of a list that is not of the kind the list holds is
// left out, one at a time, and fields that are not part of a selection are not kept. It is
// exported because the profile editor page checks the selection of every save with it.
export function normalizeSelection(saved: unknown): SavedSelection | null {
  if (!isRecord(saved) || saved.version !== 1) return null
  const { device, sys_object_id: sysObjectId, selected_oids: oids, extends: base, static_tags: tags } = saved
  if (typeof device !== 'string' || typeof sysObjectId !== 'string') return null
  if (!Array.isArray(oids) || !Array.isArray(base) || !Array.isArray(tags)) return null
  return {
    version: 1,
    device,
    sys_object_id: sysObjectId,
    selected_oids: oids.filter(isRecord),
    extends: base.filter((profile): profile is string => typeof profile === 'string'),
    static_tags: tags.map(normalizeTag).filter((tag): tag is SavedTag => tag !== null),
  }
}

// The profile a saved value stands for, built again from its known fields, or null when the value
// is not whole: a selection that is not valid, or a count that is not a whole number from 0 up.
function normalizeCustomized(saved: unknown): CustomizedProfile | null {
  if (!isRecord(saved)) return null
  const selection = normalizeSelection(saved.selection)
  const metrics = countOf(saved.metrics)
  const customMetrics = countOf(saved.customMetrics)
  if (selection === null || metrics === null || customMetrics === null) return null
  return { selection, metrics, customMetrics }
}

// The profiles the customer has changed. Each is repaired on its own, so one that is damaged is left
// out and the others are kept. A profile that is left out is as it ships. `initial` is returned
// when there is nothing to repair them from. It is exported because the account repairs the
// profiles its setups share with it (normalizeAccount.ts).
export function normalizeCustomizedProfiles(
  saved: unknown,
  initial: ProfilesState['customized'],
): ProfilesState['customized'] {
  if (!isRecord(saved)) return initial
  const customized: ProfilesState['customized'] = {}
  for (const [id, value] of Object.entries(saved)) {
    if (!isProfileId(id)) continue
    const profile = normalizeCustomized(value)
    if (profile !== null) customized[id] = profile
  }
  return customized
}

// A save from round 1 has the polling intervals here too. They are not read here (normalizePolling.ts
// reads them), and what comes back is the profiles the customer changed.
export function normalizeProfiles(saved: unknown, initial: ProfilesState): ProfilesState {
  if (!isRecord(saved)) return initial
  return { customized: normalizeCustomizedProfiles(saved.customized, initial.customized) }
}
