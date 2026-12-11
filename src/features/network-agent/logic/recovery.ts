import { JOIN_TOKEN } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { takeWaitingWork } from './failover'
import { setupHistory } from './history'
import { isMachineFailed, upgradeOnJoin } from './machines'
import { clusterStandIns, handPlace } from './roles'
import { setupIdNumber } from './setupNames'
import { joinsOnNewVersion } from './upgrade'

// Recovering from a machine that stops responding (step 8): the customer replaces it, and the new
// machine takes its place from the setup saved in their New Relic account. Only what the customer did
// and how far it has come is saved (NetworkAgentState.recovery in types.ts); the rest is worked out
// from that. A machine failing, the failover machine taking over its work and the banners about it
// are in failover.ts. This file holds the replacement that takes a failed machine's place and what
// the screen says once it has joined, the constants of the replacement, the token that the install
// command for another machine carries (joinToken) and the Support switch. It must not import the
// store or the normalizers: the normalizer of the recovery state imports REPLACE_WAIT_TICKS and
// REPLACEMENT_TOKEN from here.

// How many ticks the new machine takes to join once the customer has asked to replace a failed one.
// A replacement is waiting for this many ticks and then joins, so the ticks of one that is waiting go
// from 0 up to one less than this, and at this count the machine has joined and there is no
// replacement.
export const REPLACE_WAIT_TICKS = 6

// The join token in the install command for a replacement machine. "Replace machine" gives the same
// command as the first install, with a new token, so this is not the token the first machine joined
// with (setupToken, below). The mocks have only this one, whichever setup the machine is replaced
// in. It is saved with the replacement (`replacing.token`), and the box hands that token to
// InstallCommand, which builds both the command it shows, masked, and the command it copies from it.
export const REPLACEMENT_TOKEN = 'nrjt-acme-2b6d90e4c1f7'

// How many characters at the end of the sample's token a setup's number takes the place of, which is
// also the fewest digits the number is written with.
const NUMBER_WIDTH = 2

// The token in the first install of a setup, so a machine joins the setup whose command it ran. The
// first setup keeps the sample's (JOIN_TOKEN in data/sampleData.ts). Another has the sample's with
// the setup's number in place of its last two characters: `…e802` for the second. Swapping only the
// last character would not do, because the sample ends in 4 and the fourth setup would get the
// first's token. An id that doesn't read as `setup-N`, which a saved id always does, has the
// first's, as it is named as the first (machineName in setupNames.ts).
function setupToken(s: NetworkAgentState): string {
  const seq = setupIdNumber(s.id)
  if (seq === null || seq === 1) return JOIN_TOKEN
  return `${JOIN_TOKEN.slice(0, -NUMBER_WIDTH)}${String(seq).padStart(NUMBER_WIDTH, '0')}`
}

// The token in the install command that adds a machine, wherever the screens show that command: the
// summary's Machines section, the capacity alert and step 6. It is the setup's own (setupToken)
// until a replacement is asked for. From then on it is the replacement's, while the new machine is on
// its way (`replacing`) and after it has joined (`replaced` lists it), because the old token no longer
// works. The box for the replacement itself takes the token the replacement holds (RecoveryPanel).
export function joinToken(s: NetworkAgentState): string {
  const { replacing, replaced } = s.recovery
  return replacing !== null || replaced.length > 0 ? REPLACEMENT_TOKEN : setupToken(s)
}

// "Replace machine": asks for a new machine to take the place of one that has stopped responding. It
// is waiting from no ticks, with the token of the replacement (REPLACEMENT_TOKEN), and joins when the
// wait is over (advanceReplacement) or at once (joinReplacement). The machine has to be a joined
// machine that has failed. The saved state holds one replacement, so none can be asked for while one
// waits. Anything else, and a replacement for the same machine twice, gives the same state back, so
// the store skips the save. Until the new machine joins the old one stays down. The last replacement
// that joined is forgotten (`restored`), so that its line does not show beside the wait of this one.
export function startReplacement(s: NetworkAgentState, name: string): NetworkAgentState {
  const joinedMachine = s.machines.some((machine) => machine.name === name)
  if (s.recovery.replacing !== null || !joinedMachine || !isMachineFailed(s, name)) return s
  return {
    ...s,
    recovery: {
      ...s.recovery, replacing: { name, token: REPLACEMENT_TOKEN, ticks: 0 }, restored: null,
    },
  }
}

// The new machine joins, in the place of the old one and under its name. It is connected, it leaves
// `failed`, and there is no replacement waiting. Once a new version of the Network Agent is on offer it
// joins on that version, as any machine that joins does (upgradeOnJoin, machines.ts): it is done, though
// the machine it replaces was not upgraded, unless the company's registry pins the old version. A rolling
// upgrade that waited for the failure to be covered goes on (advanceUpgrade). Its name goes to the end of
// `replaced`, and the screen is told which version of the saved setup it was restored from
// (restoredText): the newest one saved before the replacement, which is the last version of the history
// of the state as it is before the join. The version for the replacement itself, "Replaced
// nyc-netagent-02", is saved after it, by the store, so no later version moves the one cited.
// On the roles it comes back where the failed machine was. After a takeover that is the failover list,
// so it is the new failover machine, and the record of the takeover goes. Without one it is the
// machine's own slot, whose work waited for it. A cluster's machine never takes failover: while the
// failover machine stands in at its place (clusterStandIns, roles.ts) it takes the place back in the
// same update, with the addresses the place holds, and the failover machine goes back to the end of
// the failover list (handPlace), free. Once another of the cluster's machines has taken the place it
// comes back in no role, and settling gives it whatever its cluster is short of then (settleRoles). A
// failover machine that comes back free takes any work still waiting at once (takeWaitingWork,
// failover.ts), restored from the version the replacement is restored from: the newest one saved
// before the join.
// A replacement for a name that no machine has joined under, which only a save edited by hand has, has
// nobody to take the place of: it ends and nothing else changes. With no replacement waiting the same
// state comes back.
export function joinReplacement(s: NetworkAgentState): NetworkAgentState {
  const { replacing } = s.recovery
  if (replacing === null) return s
  const at = s.machines.findIndex((machine) => machine.name === replacing.name)
  if (at === -1) return { ...s, recovery: { ...s.recovery, replacing: null } }
  const standIn = clusterStandIns(s).find(({ failed }) => failed === replacing.name)
  return takeWaitingWork({
    ...s,
    fleet: standIn === undefined
      ? s.fleet : { ...s.fleet, roles: handPlace(s.fleet.roles, standIn, replacing.name) },
    machines: s.machines.map((machine, i) =>
      i === at ? { ...machine, status: 'connected' as const } : machine,
    ),
    upgrade: upgradeOnJoin(s.upgrade, replacing.name, joinsOnNewVersion(s)),
    recovery: {
      ...s.recovery,
      failed: s.recovery.failed.filter((name) => name !== replacing.name),
      replacing: null,
      restored: { version: setupHistory(s).length, machine: replacing.name },
      replaced: [...s.recovery.replaced, replacing.name],
      takeovers: s.recovery.takeovers.filter(({ failed }) => failed !== replacing.name),
    },
  }, s)
}

// One tick of the replacement that is waiting: one more tick of its wait, and at REPLACE_WAIT_TICKS the
// new machine joins (joinReplacement). With no replacement waiting the same state comes back, so the
// store skips the write.
export function advanceReplacement(s: NetworkAgentState): NetworkAgentState {
  const { replacing } = s.recovery
  if (replacing === null) return s
  const ticks = replacing.ticks + 1
  if (ticks >= REPLACE_WAIT_TICKS) return joinReplacement(s)
  return { ...s, recovery: { ...s.recovery, replacing: { ...replacing, ticks } } }
}

// What the screen says once a replacement has joined: "Restored from your saved setup (version 6,
// saved 2 days ago). No re-discovery needed." The version is the one the replacement was restored
// from, and when it was saved is what the history says for that version (setupHistory in history.ts),
// so the two always agree. Once monitoring is live the history is a log that only grows, so a version
// keeps its place and its date, and the sentence stays the same whatever is saved after the
// replacement. It lasts until the next failure. With no replacement to tell about, and for a version
// the history does not have, which cannot be said to have been saved at any time, it is null.
export function restoredText(s: NetworkAgentState): string | null {
  const { restored } = s.recovery
  if (restored === null) return null
  const saved = setupHistory(s).find(({ version }) => version === restored.version)
  if (saved === undefined) return null
  return (
    `Restored from your saved setup (version ${saved.version}, saved ${saved.when}). ` +
    'No re-discovery needed.'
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
