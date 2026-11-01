import { DEFAULT_SETTING, POLLING_CHOICES, isDefaultSetting, isDeviceId } from '../logic/devices'
import type { DeviceSetting, MonitorMode, PollingSeconds, ReviewState } from '../types'
import { booleanOr, isOneOf, isRecord } from './normalizeHelpers'

// The review part of the saved state: the customer's choices in step 4. The rules every normalizer
// follows are in normalize.ts.

// The values a saved mode may hold. The list is built from a record keyed by its type, so a mode
// added to the type and left out of the record fails to compile. A list typed out by hand would
// still compile, and a demo saved with the new mode would load back as SNMP. The list is exported
// so a test can pin what it holds.
const MONITOR_MODE_MEMBERS: Record<MonitorMode, true> = { snmp: true, ping: true, ignored: true }

export const MONITOR_MODES: readonly MonitorMode[] =
  Object.keys(MONITOR_MODE_MEMBERS) as MonitorMode[]

// The polling intervals are numbers, which isOneOf does not take, so they are checked against
// POLLING_CHOICES here. That list is built from a record keyed by its type in the same way.
function isPollingSeconds(v: unknown): v is PollingSeconds {
  return POLLING_CHOICES.some((seconds) => seconds === v)
}

// The setting a saved value stands for, built again from its known fields, or null when the value
// is not an object. Each field is repaired on its own: a mode that is not on the list becomes SNMP,
// an interval that is not a choice becomes null, the profile's own, and the other field is kept.
// Fields that are not part of a setting are not kept.
function normalizeSetting(saved: unknown): DeviceSetting | null {
  if (!isRecord(saved)) return null
  return {
    mode: isOneOf(MONITOR_MODES, saved.mode) ? saved.mode : DEFAULT_SETTING.mode,
    pollingSeconds: isPollingSeconds(saved.pollingSeconds)
      ? saved.pollingSeconds
      : DEFAULT_SETTING.pollingSeconds,
  }
}

// The settings that are kept, each repaired on its own. A key that is not a device id is left out,
// and so is a setting that is not an object or that repairs to the default, which is never kept.
function normalizeSettings(
  saved: unknown,
  initial: ReviewState['settings'],
): ReviewState['settings'] {
  if (!isRecord(saved)) return initial
  const settings: ReviewState['settings'] = {}
  for (const [id, value] of Object.entries(saved)) {
    if (!isDeviceId(id)) continue
    const setting = normalizeSetting(value)
    if (setting !== null && !isDefaultSetting(setting)) settings[id] = setting
  }
  return settings
}

export function normalizeReview(saved: unknown, initial: ReviewState): ReviewState {
  if (!isRecord(saved)) return initial
  return {
    settings: normalizeSettings(saved.settings, initial.settings),
    deferred: booleanOr(saved.deferred, initial.deferred),
  }
}
