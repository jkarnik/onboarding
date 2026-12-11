import type { NetworkAgentState } from '../types'
import { managerParts } from './discovery'
import { listOf } from './planText'
import { commandSecrets } from './secretManagers'

// The machines that were installed before the install command carried the setup's secret manager's
// access settings, or carried other ones, and so must run their command again. A machine that joined
// after the change ran the new command, and one that joined before is told apart by the settings of
// the command it ran, which `fleet.commandRerun` keeps for it. Every function here is pure.

// The settings key of a command that carries no secret manager's access settings.
const NO_SETTINGS = 'none'

// How the lines of rerunLine name what the commands now carry.
const SETTINGS = "secret manager's access settings"

// The settings the commands carry as a key: `none`, or the manager's kind and the one trimmed name
// that kind's command reads (`aws`, `azure:acme-netops`, `gcp:acme-net-prod`), as the credentials'
// fingerprint tells one manager from another (managerParts, discovery.ts). So a vault name typed while
// on GCP, a space at the end of a name or a renamed secret is no change, and no machine is told to run
// a command that would be the same.
export function secretSettingsKey(s: NetworkAgentState): string {
  const manager = commandSecrets(s)
  return manager === null ? NO_SETTINGS : managerParts(manager).join(':')
}

// The key of the settings the machine's command was made with, or null when the machine has no record,
// which is a machine that ran today's command. Only the machine's own entry counts: a name that
// objects have, such as `toString`, is no record.
function keyOf(s: NetworkAgentState, name: string): string | null {
  const record = s.fleet.commandRerun
  return Object.prototype.hasOwnProperty.call(record, name) ? record[name] : null
}

// The state with each machine of `prev` that has no record given the key of the settings it ran, so a
// machine that never ran the command again keeps the command it first ran. A name that no machine has is
// left as it is, as a save can hold one. The very state comes back when every machine has a record.
function recordSettings(
  prev: NetworkAgentState, next: NetworkAgentState, key: string,
): NetworkAgentState {
  const unrecorded = prev.machines.filter(({ name }) => keyOf(next, name) === null)
  if (unrecorded.length === 0) return next
  const record = { ...next.fleet.commandRerun }
  for (const { name } of unrecorded) record[name] = key
  return { ...next, fleet: { ...next.fleet, commandRerun: record } }
}

// The state with the machines replaced by `next` given no record, as a replacement ran today's command.
// `replaced` only grows, so the names it gained are the ones at its end.
function withoutReplaced(prev: NetworkAgentState, next: NetworkAgentState): NetworkAgentState {
  const gained = next.recovery.replaced.slice(prev.recovery.replaced.length)
  if (!gained.some((name) => keyOf(next, name) !== null)) return next
  const record = { ...next.fleet.commandRerun }
  for (const name of gained) delete record[name]
  return { ...next, fleet: { ...next.fleet, commandRerun: record } }
}

// What the store does to every state a change makes (changeSetup), since many reducers change the
// settings of the commands and none should have to say who must run them again. When `next`'s settings
// differ from `prev`'s, each machine of `prev` that has no record is given `prev`'s key, so it is on the
// list while today's settings are not its own. A machine that joined in `next` has none, as it ran the
// new command. Names `next` replaced leave the record. Where the settings are the very ones a machine
// ran, as when a cloud is chosen and then the first one again, nobody is listed. A record that `next`
// holds is kept, so a state laid over the setup as a whole keeps the list it was saved with. With
// nothing to settle `next` itself comes back.
export function settleSecretAccess(
  prev: NetworkAgentState, next: NetworkAgentState,
): NetworkAgentState {
  const before = secretSettingsKey(prev)
  const settled = before === secretSettingsKey(next) ? next : recordSettings(prev, next, before)
  return withoutReplaced(prev, settled)
}

// The machines that must run their command again, in the order they joined: the saved machines whose
// command was made with settings other than today's, while today's carry any. A key that is empty or
// is no settings of any command reads as settings that aren't today's, and a name that is no saved
// machine is skipped. With nothing kept in a secret manager nobody has to, since a command without the
// settings does no harm to a machine that has them.
export function rerunMachines(s: NetworkAgentState): string[] {
  const today = secretSettingsKey(s)
  if (today === NO_SETTINGS) return []
  return s.machines.map(({ name }) => name).filter((name) => {
    const key = keyOf(s, name)
    return key !== null && key !== today
  })
}

// One group of the machines that must run a command again: the ids of the clusters it is named for
// (`-e NR_CLUSTERS=`, none for the setup's own) and the machines, in the order they joined.
export interface RerunGroup {
  clusters: readonly string[]
  machines: string[]
}

// The listed machines by the clusters they are named for, since a cluster's machine runs its cluster's
// command: the setup's own machines first, then the groups in the order the first machine of each joined.
export function rerunGroups(s: NetworkAgentState): RerunGroup[] {
  const listed = new Set(rerunMachines(s))
  const groups = new Map<string, RerunGroup>()
  for (const { name, clusters } of s.machines) {
    if (!listed.has(name)) continue
    const key = clusters.join(',')
    const group = groups.get(key)
    if (group === undefined) groups.set(key, { clusters, machines: [name] })
    else group.machines.push(name)
  }
  return [...groups.values()].sort((a, b) => Number(a.clusters.length > 0) - Number(b.clusters.length > 0))
}

// What the customer is told to do about a group, as step 1 and the Overview say it: "Run the install
// command again on nyc-netagent-01. It was installed before the command had your secret manager's
// access settings." for one machine, and for several the count and the names. A cluster's group names
// the clusters it is for ("the install command for Data center"). Nothing for no machine.
export function rerunLine(machines: readonly string[], clusterNames: readonly string[]): string {
  if (machines.length === 0) return ''
  const command = clusterNames.length === 0
    ? 'the install command' : `the install command for ${listOf(clusterNames)}`
  if (machines.length === 1) {
    return `Run ${command} again on ${machines[0]}. ` +
      `It was installed before the command had your ${SETTINGS}.`
  }
  return `Run ${command} again on ${machines.length} machines installed before it had your ` +
    `${SETTINGS}: ${machines.join(', ')}.`
}

// The Demo's "Run the command again on the listed machines": each listed machine ran today's command,
// so it has no record. The same state comes back when none is listed, so the store skips the save.
export function rerunCommands(s: NetworkAgentState): NetworkAgentState {
  const listed = rerunMachines(s)
  if (listed.length === 0) return s
  const record = { ...s.fleet.commandRerun }
  for (const name of listed) delete record[name]
  return { ...s, fleet: { ...s.fleet, commandRerun: record } }
}
