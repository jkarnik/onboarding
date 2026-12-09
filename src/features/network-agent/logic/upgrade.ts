import type { NetworkAgentState, UpgradeState } from '../types'
import { isMachineFailed, uncoveredFailures } from './machines'

// The rolling upgrade (step 7): the Network Agent on the machines moves to a newer version, one
// machine at a time. Only how far it has come is saved (NetworkAgentState.upgrade in types.ts); the
// version a machine runs and whether it is upgrading are worked out from that. Every function here
// is pure. A reducer takes the whole Network Agent state and gives back the next one, and when
// nothing would change it gives back the very state it was handed, so the store can skip the save.
// This file must not import the store or the normalizers: the normalizer of the upgrade state
// imports UPGRADE_TICKS from here. It reads which machines have stopped responding (step 8) from
// machines.ts, which in turn must not import this file.
//
// The roll passes over a machine that has stopped responding: it can't be upgraded, so it leaves
// the queue, or ends its turn if it was being upgraded, and it is not counted as done. Its
// replacement joins on the new version (joinReplacement, recovery.ts). And the roll waits while a
// failure is not covered, which is when a collector found no room on the other machines: taking
// another machine down would stop more collectors. A turn that has started finishes, and the next
// one starts once the failure is covered, when the machine is replaced or the others make room.

// The version every machine runs until it is upgraded.
export const AGENT_VERSION = '2.4.0'

// The version the Demo's "Offer an upgrade" makes available, and that a machine runs once it has
// been upgraded.
export const UPGRADE_VERSION = '2.4.1'

// How many ticks one machine takes to upgrade: 10 ticks of 500 ms, which is 5 seconds. It is
// upgrading for this many ticks and then runs UPGRADE_VERSION, so the ticks of the machine being
// upgraded go from 0 up to one less than this, and at this count the next machine in the queue
// starts. It has to be more than STARTING_TICKS (logic/golive.ts). A collector that moves to
// another machine while its own upgrades starts there at no ticks, and needs STARTING_TICKS of them
// to be running; when the upgrade is over it moves back and starts again. With fewer ticks than
// that it would never be running while its machine is away.
export const UPGRADE_TICKS = 10

// The names of the machines that have joined, in the order they joined.
function joinedNames(s: NetworkAgentState): string[] {
  return s.machines.map(({ name }) => name)
}

// The version a machine runs: the new one once it is done, which is when it has been upgraded, or
// when it joined after the new version was offered (addMachine, machines.ts), and the one it came
// with until then. It is worked out from the machines that are done, so it says nothing about
// whether the new version has been offered.
export function machineVersion(s: NetworkAgentState, name: string): string {
  return s.upgrade.done.includes(name) ? UPGRADE_VERSION : AGENT_VERSION
}

// Whether the upgrade has finished: there are machines, and every one of them is on the new version.
export function upgradeFinished(s: NetworkAgentState): boolean {
  const done = new Set(s.upgrade.done)
  return s.machines.length > 0 && s.machines.every(({ name }) => done.has(name))
}

// Where a machine is in the upgrade, which is what the fleet view shows beside it. `current`: it
// runs the newest version there is, because it has been upgraded, because it joined after the new
// version was offered, or because no new version has been offered. `upgrading`: it is being
// upgraded now. `queued`: it waits for its turn. `available`: a new version is offered, and the
// machine has not been upgraded, is not being upgraded and is not waiting, so it can be queued.
export type MachineUpgradeStatus = 'current' | 'upgrading' | 'queued' | 'available'

// The status of a machine, by the lists of the saved upgrade. A machine that is done comes first,
// as in the normalizer, so the version and the status of a machine always agree.
export function machineUpgradeStatus(s: NetworkAgentState, name: string): MachineUpgradeStatus {
  const { offered, queue, current, done } = s.upgrade
  if (done.includes(name)) return 'current'
  if (current === name) return 'upgrading'
  if (queue.includes(name)) return 'queued'
  return offered ? 'available' : 'current'
}

// The Demo's "Offer an upgrade": the new version (UPGRADE_VERSION) becomes available to the
// machines. It works once monitoring has started, which is when the customer has pressed "Start
// monitoring" in step 6 (`golive.started`; the status says only that setup is over), and only once,
// so the state comes back as it is before then and after the offer. No machine is queued by it: the
// customer chooses between upgrading all of them and upgrading one.
export function offerUpgrade(s: NetworkAgentState): NetworkAgentState {
  if (!s.golive.started || s.upgrade.offered) return s
  return { ...s, upgrade: { ...s.upgrade, offered: true } }
}

// Whether a machine can have a turn: it has joined, and it has not stopped responding.
function takesATurn(s: NetworkAgentState, name: string): boolean {
  return joinedNames(s).includes(name) && !isMachineFailed(s, name)
}

// Whether a failure is not covered once `upgrade` is the upgrade part of the state: a machine that
// has stopped responding has a collector that finds no machine (uncoveredFailures, machines.ts).
// Which machines can run collectors depends on the machine being upgraded and not on the queue, so
// the state is only built again when that is another machine than the state has now.
function failureIsUncovered(s: NetworkAgentState, upgrade: UpgradeState): boolean {
  if (s.recovery.failed.length === 0) return false
  const after = upgrade.current === s.upgrade.current ? s : { ...s, upgrade }
  return uncoveredFailures(after).length > 0
}

// The upgrade once the next machine of the queue has started, if nobody is being upgraded. The
// first name in the queue that is a machine that has joined and is responding leaves it and is
// upgraded from no ticks. The names before it that are not such machines are skipped when their
// turn comes, and leave the queue without being upgraded, and the names after it keep their places.
// If no name in the queue is such a machine, they are all skipped. While somebody is being
// upgraded, or nobody waits, or a failure is not covered (failureIsUncovered), the same upgrade
// comes back: the roll waits, and the machines stay in the queue.
function startNext(s: NetworkAgentState, upgrade: UpgradeState): UpgradeState {
  if (upgrade.current !== null || upgrade.queue.length === 0) return upgrade
  const at = upgrade.queue.findIndex((name) => takesATurn(s, name))
  if (at === -1) return { ...upgrade, queue: [] }
  if (failureIsUncovered(s, upgrade)) return upgrade
  return { ...upgrade, queue: upgrade.queue.slice(at + 1), current: upgrade.queue[at], ticks: 0 }
}

// Puts these machines at the end of the queue, in the order given, and starts the first of the
// queue if nobody is being upgraded and no failure waits for room. Nothing is queued or started
// before the new version is offered. When nothing is added and nothing starts, the same state
// comes back.
function queueUp(s: NetworkAgentState, names: ReadonlyArray<string>): NetworkAgentState {
  const before = s.upgrade
  if (!before.offered) return s
  const queued = names.length === 0 ? before : { ...before, queue: [...before.queue, ...names] }
  const upgrade = startNext(s, queued)
  return upgrade === before ? s : { ...s, upgrade }
}

// Whether a machine can be queued: it has joined, it is responding, a new version is on offer for
// it, and it is not done, being upgraded or waiting.
function canBeQueued(s: NetworkAgentState, name: string): boolean {
  return takesATurn(s, name) && machineUpgradeStatus(s, name) === 'available'
}

// "Upgrade all": every machine that has joined and can be upgraded joins the queue, in the order
// they joined, after the ones that are waiting already. A machine that is done, being upgraded or
// waiting is left as it is, so nothing is upgraded twice, and neither is a machine that joined
// after the new version was offered, which is on it already, or one that has stopped responding,
// which can't be upgraded. The first of the queue starts if nobody is being upgraded and no failure
// waits for room, and the others follow one at a time: this is the rolling upgrade. The state comes
// back as it is when there is nothing to queue or start.
export function upgradeAll(s: NetworkAgentState): NetworkAgentState {
  return queueUp(s, joinedNames(s).filter((name) => canBeQueued(s, name)))
}

// A machine's own "Upgrade": the same for one machine. It goes to the end of the queue, and starts
// if nobody is being upgraded and no failure waits for room. A name that is no machine that has
// joined, a machine that has stopped responding, and a machine that is done, being upgraded or
// waiting already, change nothing.
export function upgradeMachine(s: NetworkAgentState, name: string): NetworkAgentState {
  return canBeQueued(s, name) ? queueUp(s, [name]) : s
}

// One tick of the upgrade. The machine being upgraded has one more tick. At UPGRADE_TICKS it is
// done: it joins the machines on the new version, and the next machine of the queue starts from no
// ticks, so the machines are upgraded one after the other. With nobody being upgraded and nobody
// waiting, or before the new version is offered, the same state comes back, so the store skips the
// write.
//
// A machine that has stopped responding is passed over. At every tick it leaves the queue, and if
// it is the machine being upgraded its turn ends at once, without it being done: it was not
// upgraded, and its replacement joins on the new version. When a turn ends, or nobody is being
// upgraded, the next machine does not start while a failure is not covered (failureIsUncovered):
// the roll waits, with the machines in the queue, and goes on at the first tick that finds it
// covered.
//
// The save is only repaired when it loads, so this keeps the rules itself. A name is in one place:
// the machine that starts leaves the queue, and the one that is done leaves `current`. The ticks go
// back to 0 when a machine starts or nobody is being upgraded. A queue that is saved with nobody
// being upgraded starts at its head on the next tick, and a name that is not a machine that has
// joined is skipped when its turn comes: in the queue, and as the machine being upgraded too, which
// is dropped and not counted as done.
export function advanceUpgrade(s: NetworkAgentState): NetworkAgentState {
  const { offered, queue, current, ticks, done } = s.upgrade
  if (!offered) return s
  const upgrading = current !== null && takesATurn(s, current)

  // The machines that have stopped responding leave the queue, whoever is being upgraded.
  const waiting = queue.filter((name) => !isMachineFailed(s, name))
  const upgrade: UpgradeState =
    waiting.length === queue.length ? s.upgrade : { ...s.upgrade, queue: waiting }
  if (upgrading && ticks + 1 < UPGRADE_TICKS) {
    return { ...s, upgrade: { ...upgrade, ticks: ticks + 1 } }
  }

  // Nobody is being upgraded now, or the turn of the machine that was has just ended.
  const over: UpgradeState =
    current === null
      ? upgrade
      : {
          ...upgrade,
          current: null,
          ticks: 0,
          done: upgrading ? [...done, current] : done,
        }
  const next = startNext(s, over)
  return next === s.upgrade ? s : { ...s, upgrade: next }
}
