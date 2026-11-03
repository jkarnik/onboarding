import { LISTENER_IP } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { isMachineFailed, movedFrom } from './machines'
import { listOf } from './planText'
import { listenerNames } from './summary'
import { countOf } from './targets'

// Recovering from a machine that stops responding (step 8): the customer replaces it, and the new
// machine takes over its collectors from the setup saved in their New Relic account. Only what the
// customer did and how far it has come is saved (NetworkAgentState.recovery in types.ts); the rest is
// worked out from that: which machine shows Offline, where its collectors went (the placement in
// machines.ts, which treats a failed machine as one that can't run collectors) and what the screen
// says about it. For now this file holds a machine failing and the sentences about it, the constants
// of the replacement and the Support switch. It must not import the store or the normalizers: the
// normalizer of the recovery state imports REPLACE_WAIT_TICKS and REPLACEMENT_TOKEN from here.

// How many ticks the new machine takes to join once the customer has asked to replace a failed one.
// A replacement is waiting for this many ticks and then joins, so the ticks of one that is waiting go
// from 0 up to one less than this, and at this count the machine has joined and there is no
// replacement.
export const REPLACE_WAIT_TICKS = 6

// The join token in the install command for a replacement machine. "Replace machine" gives the same
// command as the first install, with a new token, so this is not the token the first machine joined
// with (JOIN_TOKEN in data/sampleData.ts). The mocks have only this one.
export const REPLACEMENT_TOKEN = 'nrjt-acme-2b6d90e4c1f7'

// The Demo's "Fail a machine": a machine stops responding. It works once monitoring has started, on
// a machine that is connected and has not failed already, and its name goes to the end of `failed`,
// which is the order the machines failed in. From then on the machine can't run collectors
// (isMachineAvailable in machines.ts), its collectors move to the machines that have room, and its
// row reads Offline. The version the last replacement was restored from is forgotten, because the
// message about it lasts until the next failure. The replacement that is on its way, the other
// machines and the Support switch are not touched. For any other name, or before the start, the same
// state comes back, so the store skips the save.
export function failMachine(s: NetworkAgentState, name: string): NetworkAgentState {
  const machine = s.machines.find((m) => m.name === name)
  if (!s.golive.started || machine?.status !== 'connected' || isMachineFailed(s, name)) return s
  return { ...s, recovery: { ...s.recovery, failed: [...s.recovery.failed, name], restored: null } }
}

// The banner for a machine that stopped responding while the others had room for all of its
// collectors: "nyc-netagent-02 stopped responding. Its 3 collectors moved to nyc-netagent-03 and
// nyc-netagent-04." The count and the names come from where the collectors run now: how many were
// the machine's, and the machines they went to, in the order those joined. It is for the newest
// failure whose collectors all found room, which is not always the newest failure. A machine that
// had no collector to move has nothing to say. With no such failure, or before monitoring has
// started, there is no banner: when a collector waits for lack of room the machine shows Offline and
// the Overview lists the problem instead.
export function failureBanner(s: NetworkAgentState): string | null {
  if (!s.golive.started) return null
  for (const name of [...s.recovery.failed].reverse()) {
    const went = movedFrom(s, name)
    if (went.length === 0 || went.includes(null)) continue
    const to = s.machines.map((machine) => machine.name).filter((machine) => went.includes(machine))
    return `${name} stopped responding. Its ${countOf(went.length, 'collector')} moved to ${listOf(to)}.`
  }
  return null
}

// What the customer is told when the machine that holds the listeners has stopped responding:
// "Your devices send flow and syslog to 10.20.0.15. Give the new machine this IP or point your DNS
// name at it." Devices that send flow or syslog there keep sending to that address, so the new
// machine needs it, or their DNS name has to point at the new machine. The first machine to join
// holds the listeners, and the note names the ones step 2 turned on. There is no note while that
// machine responds, while neither listener is on, or before monitoring has started.
export function listenerNote(s: NetworkAgentState): string | null {
  const names = listenerNames(s.monitor)
  const firstIsDown = s.machines.length > 0 && isMachineFailed(s, s.machines[0].name)
  if (!s.golive.started || !firstIsDown || names.length === 0) return null
  return (
    `Your devices send ${listOf(names)} to ${LISTENER_IP}. ` +
    'Give the new machine this IP or point your DNS name at it.'
  )
}

// "Share with New Relic Support": turns on, or off, read-only access for New Relic Support to the
// setup saved in the customer's account. It is off until they turn it on. The failed machines and the
// replacement are kept as they are. When the switch is that way already, the very state comes back,
// so the store skips the save.
export function setShareWithSupport(s: NetworkAgentState, on: boolean): NetworkAgentState {
  if (s.recovery.shareWithSupport === on) return s
  return { ...s, recovery: { ...s.recovery, shareWithSupport: on } }
}
