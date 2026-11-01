import type { NetworkAgentState, PollingSeconds } from '../types'
import { POLLING_CHOICES } from './devices'
import type { Device } from './inventory'
import { isProfileId } from './profileEditor'

// The profiles in use and how they poll, in step 4. The customer can set the polling interval of a
// profile in the Profiles table, and every device of the profile polls at it unless the device has
// an interval of its own, which is set in the Devices table and wins. The intervals set are all that
// is saved (NetworkAgentState.profiles.polling). Every function here is pure. A reducer takes the
// whole Network Agent state and gives back the next one. When nothing would change it gives back
// the very state it was handed, so the store can skip the save.

// What a profile polls at until the customer sets another interval. It is the one interval that is
// never kept, so the save holds only the profiles that differ.
export const DEFAULT_PROFILE_POLLING: PollingSeconds = 60

// Whether a value is one of the polling intervals to choose from. The check is made against
// POLLING_CHOICES, which is built from a record keyed by its type, so an interval added to the type
// is a choice here too. It takes `unknown` because the check on a saved state uses it.
export function isPollingSeconds(v: unknown): v is PollingSeconds {
  return POLLING_CHOICES.some((seconds) => seconds === v)
}

// The id of the profile a device uses: its standard profile, or, for a device of a model that has
// none yet, the id of its draft model, which stands for the profile being drafted. The inventory
// gives every device one or the other. The empty text, which is no profile's id, is for a device
// that has neither.
export function profileIdOf(device: Pick<Device, 'profileId' | 'draftModelId'>): string {
  return device.profileId ?? device.draftModelId ?? ''
}

// The seconds between the polls of a profile: the interval the customer set for it, or 60 when they
// have set none. Only the id of a profile can have an interval, which also keeps a name every
// object has, like "constructor", from being found on the object that holds them.
export function profilePolling(s: NetworkAgentState, profileId: string): PollingSeconds {
  const set = isProfileId(profileId) ? s.profiles.polling[profileId] : undefined
  return set ?? DEFAULT_PROFILE_POLLING
}

// The interval a profile polls at, set in the Profiles table, or null to give it back to the
// default. Setting 60 seconds takes the entry out too, because the save does not keep the default.
// An id that is not a profile's, or an interval that is not one of the choices, could not be kept
// and is passed over.
export function setProfilePolling(
  s: NetworkAgentState,
  profileId: string,
  seconds: PollingSeconds | null,
): NetworkAgentState {
  if (!isProfileId(profileId) || (seconds !== null && !isPollingSeconds(seconds))) return s
  const kept = seconds === DEFAULT_PROFILE_POLLING ? null : seconds
  if ((s.profiles.polling[profileId] ?? null) === kept) return s
  const polling = { ...s.profiles.polling }
  if (kept === null) delete polling[profileId]
  else polling[profileId] = kept
  return { ...s, profiles: { ...s.profiles, polling } }
}
