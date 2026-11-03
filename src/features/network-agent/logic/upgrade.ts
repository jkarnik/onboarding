import type { NetworkAgentState, UpgradeState } from '../types'

// The rolling upgrade (step 7): the Network Agent on the machines moves to a newer version, one
// machine at a time. Only how far it has come is saved (NetworkAgentState.upgrade in types.ts); the
// version a machine runs and whether it is upgrading are worked out from that. Every function here
// is pure. A reducer takes the whole Network Agent state and gives back the next one, and when
// nothing would change it gives back the very state it was handed, so the store can skip the save.
// This file must not import the store or the normalizers: the normalizer of the upgrade state
// imports UPGRADE_TICKS from here.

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

// The upgrade once the next machine of the queue has started, if nobody is being upgraded. The
// first name in the queue that is a machine that has joined leaves it and is upgraded from no
// ticks. The names before it that are not machines are skipped when their turn comes, and leave the
// queue without being upgraded, and the names after it keep their places. If no name in the queue
// is a machine, they are all skipped. While somebody is being upgraded, or nobody waits, the same
// upgrade comes back.
function startNext(upgrade: UpgradeState, joined: ReadonlyArray<string>): UpgradeState {
  if (upgrade.current !== null || upgrade.queue.length === 0) return upgrade
  const at = upgrade.queue.findIndex((name) => joined.includes(name))
  if (at === -1) return { ...upgrade, queue: [] }
  return { ...upgrade, queue: upgrade.queue.slice(at + 1), current: upgrade.queue[at], ticks: 0 }
}

// Puts these machines at the end of the queue, in the order given, and starts the first of the
// queue if nobody is being upgraded. Nothing is queued or started before the new version is
// offered. When nothing is added and nothing starts, the same state comes back.
function queueUp(s: NetworkAgentState, names: ReadonlyArray<string>): NetworkAgentState {
  const before = s.upgrade
  if (!before.offered) return s
  const queued = names.length === 0 ? before : { ...before, queue: [...before.queue, ...names] }
  const upgrade = startNext(queued, joinedNames(s))
  return upgrade === before ? s : { ...s, upgrade }
}

// "Upgrade all": every machine that has joined and can be upgraded joins the queue, in the order
// they joined, after the ones that are waiting already. A machine that is done, being upgraded or
// waiting is left as it is, so nothing is upgraded twice, and neither is a machine that joined
// after the new version was offered, which is on it already. The first of the queue starts if
// nobody is being upgraded, and the others follow one at a time: this is the rolling upgrade. The
// state comes back as it is when there is nothing to queue or start.
export function upgradeAll(s: NetworkAgentState): NetworkAgentState {
  const available = joinedNames(s).filter((name) => machineUpgradeStatus(s, name) === 'available')
  return queueUp(s, available)
}

// A machine's own "Upgrade": the same for one machine. It goes to the end of the queue, and starts
// if nobody is being upgraded. A name that is no machine that has joined, and a machine that is
// done, being upgraded or waiting already, change nothing.
export function upgradeMachine(s: NetworkAgentState, name: string): NetworkAgentState {
  const canBeQueued = joinedNames(s).includes(name) && machineUpgradeStatus(s, name) === 'available'
  return canBeQueued ? queueUp(s, [name]) : s
}

// One tick of the upgrade. The machine being upgraded has one more tick. At UPGRADE_TICKS it is
// done: it joins the machines on the new version, and the next machine of the queue starts from no
// ticks, so the machines are upgraded one after the other. With nobody being upgraded and nobody
// waiting, or before the new version is offered, the same state comes back, so the store skips the
// write.
//
// The save is only repaired when it loads, so this keeps the rules itself. A name is in one place:
// the machine that starts leaves the queue, and the one that is done leaves `current`. The ticks go
// back to 0 when a machine starts or nobody is being upgraded. A queue that is saved with nobody
// being upgraded starts at its head on the next tick, and a name that is not a machine that has
// joined is skipped when its turn comes: in the queue, and as the machine being upgraded too, which
// is dropped and not counted as done.
export function advanceUpgrade(s: NetworkAgentState): NetworkAgentState {
  const { offered, current, ticks, done } = s.upgrade
  if (!offered) return s
  const joined = joinedNames(s)
  const upgrading = current !== null && joined.includes(current)
  if (upgrading && ticks + 1 < UPGRADE_TICKS) {
    return { ...s, upgrade: { ...s.upgrade, ticks: ticks + 1 } }
  }

  // Nobody is being upgraded now, or the upgrade of the machine that was has just ended.
  const over: UpgradeState =
    current === null
      ? s.upgrade
      : {
          ...s.upgrade,
          current: null,
          ticks: 0,
          done: upgrading ? [...done, current] : done,
        }
  const upgrade = startNext(over, joined)
  return upgrade === s.upgrade ? s : { ...s, upgrade }
}
