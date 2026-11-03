import type { NetworkAgentState } from '../types'

// Recovering from a machine that stops responding (step 8): the customer replaces it, and the new
// machine takes over its collectors from the setup saved in their New Relic account. Only what the
// customer did and how far it has come is saved (NetworkAgentState.recovery in types.ts); the rest is
// worked out from that. For now this file holds the constants and the Support switch. It must not
// import the store or the normalizers: the normalizer of the recovery state imports
// REPLACE_WAIT_TICKS and REPLACEMENT_TOKEN from here.

// How many ticks the new machine takes to join once the customer has asked to replace a failed one.
// A replacement is waiting for this many ticks and then joins, so the ticks of one that is waiting go
// from 0 up to one less than this, and at this count the machine has joined and there is no
// replacement.
export const REPLACE_WAIT_TICKS = 6

// The join token in the install command for a replacement machine. "Replace machine" gives the same
// command as the first install, with a new token, so this is not the token the first machine joined
// with (JOIN_TOKEN in data/sampleData.ts). The mocks have only this one.
export const REPLACEMENT_TOKEN = 'nrjt-acme-2b6d90e4c1f7'

// "Share with New Relic Support": turns on, or off, read-only access for New Relic Support to the
// setup saved in the customer's account. It is off until they turn it on. The failed machines and the
// replacement are kept as they are. When the switch is that way already, the very state comes back,
// so the store skips the save.
export function setShareWithSupport(s: NetworkAgentState, on: boolean): NetworkAgentState {
  if (s.recovery.shareWithSupport === on) return s
  return { ...s, recovery: { ...s.recovery, shareWithSupport: on } }
}
