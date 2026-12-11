import type { NetworkAgentState, UpgradeState } from '../types'

// What the screens ask of the machines of a setup that does not depend on their roles: how full a
// machine is, whether it has stopped responding, and the upgrade part when one joins. Which machine
// holds which role is roles.ts and containers.ts, how many the plan needs is sizing.ts, and how a
// machine joins is joining.ts. Round 1's plan of collectors, which shared them over the machines,
// is gone. Every function here is pure.

// How much of what a machine has the work takes, as a fraction. A machine that has none of it is
// full as soon as anything is asked of it, and idle while nothing is. The rows of the machines
// (machineRows.ts) read a machine's CPU and memory with this too, so they stay in step with its
// load.
export function shareOf(takes: number, has: number): number {
  if (has > 0) return takes / has
  return takes > 0 ? 1 : 0
}

// Whether a machine has stopped responding: the customer failed it (step 8) and its replacement has
// not joined yet. It says nothing about whether the machine has joined.
export function isMachineFailed(s: NetworkAgentState, name: string): boolean {
  return s.recovery.failed.includes(name)
}

// The upgrade part when the machine `name` joins: one more machine (joinMachine, joining.ts, which
// the Demo's "Add a machine" runs), or the new machine that takes the place of one that stopped
// responding (joinReplacement, recovery.ts). `onNewVersion` is whether the machine's install command
// pulls the new version (joinsOnNewVersion, upgrade.ts): the command pulls the latest with New Relic's
// registry, so once a new version is on offer such a machine joins on it, done, and the offer does not
// come back for it; the company's registry pins the version the machines run now, so a machine joins
// on that one and is upgraded like the others, and the same upgrade part comes back. Before the offer
// there is no new version, and the same upgrade part comes back. So does a name that the upgrade holds
// already: the machine that a replacement takes the place of, if it was upgraded before it stopped
// responding, or in a save that was edited, a name before its machine joins. It keeps the place it has,
// as a name is in one place only.
export function upgradeOnJoin(upgrade: UpgradeState, name: string, onNewVersion: boolean): UpgradeState {
  const { offered, queue, current, done } = upgrade
  const held = queue.includes(name) || current === name || done.includes(name)
  return offered && onNewVersion && !held ? { ...upgrade, done: [...done, name] } : upgrade
}
