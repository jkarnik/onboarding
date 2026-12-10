import { isDeviceId } from '../logic/devices'
import { ipToNumber } from '../logic/targets'
import type { DeviceEventsState } from '../types'
import { deviceIdsOr } from './normalizeDeviceIds'
import { isRecord, tickCountOr } from './normalizeHelpers'

// The devices part of the saved state: what the Demo has made happen to devices. The rules every
// normalizer follows are in normalize.ts. Every list is checked an entry at a time, so one that is
// damaged is left out and the others are kept.

// The devices whose credential was changed, with what came of it: 'switched' or 'none'. A device
// that isn't shaped `dev-<n>`, or whose answer is neither, is left out.
function normalizeCredentialChanged(
  saved: unknown,
  initial: DeviceEventsState['credentialChanged'],
): DeviceEventsState['credentialChanged'] {
  if (!isRecord(saved)) return initial
  const changed: DeviceEventsState['credentialChanged'] = {}
  for (const [id, result] of Object.entries(saved)) {
    if (isDeviceId(id) && (result === 'switched' || result === 'none')) changed[id] = result
  }
  return changed
}

// The trap count, a whole number from 0 up, and the addresses that sent traps without being a device
// of the setup: each once, in the order saved, and only when it reads as an IPv4 address.
function normalizeTraps(
  saved: unknown,
  initial: DeviceEventsState['traps'],
): DeviceEventsState['traps'] {
  if (!isRecord(saved)) return initial
  const today = tickCountOr(saved.today, initial.today)
  if (!Array.isArray(saved.unknownSenders)) return { today, unknownSenders: initial.unknownSenders }
  const senders = new Set<string>()
  for (const item of saved.unknownSenders) {
    if (typeof item === 'string' && ipToNumber(item) !== null) senders.add(item)
  }
  return { today, unknownSenders: [...senders] }
}

export function normalizeDevices(saved: unknown, initial: DeviceEventsState): DeviceEventsState {
  if (!isRecord(saved)) return initial
  return {
    offline: deviceIdsOr(saved.offline, initial.offline),
    snmpStopped: deviceIdsOr(saved.snmpStopped, initial.snmpStopped),
    pingBlocked: deviceIdsOr(saved.pingBlocked, initial.pingBlocked),
    credentialChanged: normalizeCredentialChanged(saved.credentialChanged, initial.credentialChanged),
    refuseFailover: deviceIdsOr(saved.refuseFailover, initial.refuseFailover),
    traps: normalizeTraps(saved.traps, initial.traps),
  }
}
