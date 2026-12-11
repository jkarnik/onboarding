import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import type { NetworkAgentState } from '../types'
import { keepCredential } from './credentials'
import { joinMachine } from './joining'
import { fillSampleMonitor, replaceCredential } from './monitor'
import { REPLACEMENT_TOKEN, joinReplacement } from './recovery'
import {
  rerunCommands, rerunGroups, rerunLine, rerunMachines, secretSettingsKey, settleSecretAccess,
} from './secretAccess'
import {
  setSecretManagerKind, setSecretProjectId, setSecretVaultName,
} from './secretManagers'
import { startSetup } from './setup'
import { connectInRegion } from './testStates'

// Machines installed before the commands carried a secret manager's access settings (or carried other
// ones) must run their command again. The store settles the list after every change
// (settleSecretAccess), so each test lays its change over a state and settles the two.

const [ONE, TWO, THREE, FOUR] = [1, 2, 3, 4].map((n) => `nyc-netagent-0${n}`)

// An advanced setup whose first machine, nyc-netagent-01, has joined, with nothing kept in a secret
// manager yet: the machine ran a command with no access settings.
const joinedFirst = (): NetworkAgentState =>
  connectInRegion(startSetup({ ...initialState(), mode: 'advanced' }))

// `s` after `change`, settled as the store settles it.
const settled = (s: NetworkAgentState, change: (s: NetworkAgentState) => NetworkAgentState) =>
  settleSecretAccess(s, change(s))

// The fill keeps cred-2 in AWS Secrets Manager, so the commands now carry its access settings.
const kept = (s = joinedFirst()): NetworkAgentState => settled(s, fillSampleMonitor)

// The credential kept in New Relic again, as step 2's choice moves it.
const backInNewRelic = (s: NetworkAgentState): NetworkAgentState =>
  replaceCredential(s, keepCredential(s.monitor.credentials.find((c) => c.id === 'cred-2')!, 'new-relic'))

// A machine that is up to date, as the Demo's "Run the command again" leaves it.
const ranAgain = (s: NetworkAgentState): NetworkAgentState => settled(s, rerunCommands)

test('a machine that joined before the secret manager was kept must run its command again', () => {
  const before = joinedFirst()
  expect(rerunMachines(before)).toEqual([])

  const after = settleSecretAccess(before, fillSampleMonitor(before))
  expect(rerunMachines(after)).toEqual([ONE])
  // It ran the command made with no settings, and the record says so.
  expect(after.fleet.commandRerun).toEqual({ [ONE]: 'none' })
  expect(rerunLine(rerunMachines(after), [])).toBe(
    "Run the install command again on nyc-netagent-01. It was installed before the command had your secret manager's access settings.",
  )
})

test('a machine that joins afterwards ran the new command, so it is not listed', () => {
  const after = kept()
  const grown = settled(after, joinMachine)
  expect(grown.machines.map((m) => m.name)).toEqual([ONE, TWO])
  expect(rerunMachines(grown)).toEqual([ONE])
  expect(grown.fleet.commandRerun).toEqual({ [ONE]: 'none' })
})

test('no list is made when nothing the commands carry changes', () => {
  const before = joinedFirst()
  // Step 2 changes that reach no command change nothing, and the very state comes back.
  const other = { ...before, monitor: { ...before.monitor, targetsText: '10.10.0.0/16' } }
  expect(settleSecretAccess(before, other)).toBe(other)
  const after = kept(before)
  const renamed = setSecretVaultName(after, 'acme-netops')
  expect(settleSecretAccess(after, renamed)).toBe(renamed)
})

test('the credential back in New Relic empties the list, and in the manager again lists it again', () => {
  const after = kept()
  const back = settled(after, backInNewRelic)
  expect(secretSettingsKey(back)).toBe('none')
  expect(rerunMachines(back)).toEqual([])
  // The machine never ran a command with the settings, so it must once they are carried again.
  expect(rerunMachines(settled(back, fillSampleMonitor))).toEqual([ONE])
})

test('Azure lists every machine again, one that joined after the first change included', () => {
  const grown = settled(kept(), joinMachine)
  const azure = settled(grown, (s) => setSecretManagerKind(s, 'azure'))
  expect(secretSettingsKey(azure)).toBe('azure:')
  expect(rerunMachines(azure)).toEqual([ONE, TWO])
  // Each keeps the settings of the command it ran, so a machine that never re-ran stays on its first.
  expect(azure.fleet.commandRerun).toEqual({ [ONE]: 'none', [TWO]: 'aws' })
})

test('a new vault name lists the machines that ran the command with the last one', () => {
  const azure = ranAgain(settled(kept(), (s) =>
    setSecretVaultName(setSecretManagerKind(s, 'azure'), 'acme-netops')))
  expect(rerunMachines(azure)).toEqual([])
  const other = settled(azure, (s) => setSecretVaultName(s, 'acme-prod'))
  expect(rerunMachines(other)).toEqual([ONE])
  // The same goes for a GCP project.
  const gcp = ranAgain(settled(other, (s) =>
    setSecretProjectId(setSecretManagerKind(s, 'gcp'), 'acme-net-prod')))
  expect(rerunMachines(gcp)).toEqual([])
  expect(rerunMachines(settled(gcp, (s) => setSecretProjectId(s, 'acme-net-dev')))).toEqual([ONE])
})

test('a renamed secret changes no command, so it lists nobody', () => {
  const current = ranAgain(kept())
  const renamed = settled(current, (s) => replaceCredential(s, {
    id: 'cred-2', version: 'v3', secretName: 'snmp/acme-retail-v3-new',
  }))
  expect(rerunMachines(renamed)).toEqual([])
})

test('a vault name typed while on another cloud, and a space at either end, list nobody', () => {
  const aws = ranAgain(kept())
  // A vault is typed while the setup is on AWS and a project while it is on Azure: neither reaches a
  // command.
  const typed = settled(aws, (s) => setSecretProjectId(setSecretVaultName(s, 'acme-netops'), 'acme-net-prod'))
  expect(rerunMachines(typed)).toEqual([])

  const azure = ranAgain(settled(typed, (s) => setSecretManagerKind(s, 'azure')))
  expect(rerunMachines(settled(azure, (s) => setSecretProjectId(s, 'other-project')))).toEqual([])
  // The command reads the name trimmed, so a trailing space is the same vault.
  const spaced = settled(azure, (s) => setSecretVaultName(s, 'acme-netops '))
  expect(secretSettingsKey(spaced)).toBe('azure:acme-netops')
  expect(rerunMachines(spaced)).toEqual([])
})

test('Azure and then back to AWS lists nobody who ran the AWS command', () => {
  const aws = ranAgain(kept())
  const azure = settled(aws, (s) => setSecretManagerKind(s, 'azure'))
  expect(rerunMachines(azure)).toEqual([ONE])
  const back = settled(azure, (s) => setSecretManagerKind(s, 'aws'))
  expect(rerunMachines(back)).toEqual([])
})

// The failed machine `name` is replaced and the new machine joins, as the store settles it.
const replaced = (s: NetworkAgentState, name: string): NetworkAgentState => {
  const waiting: NetworkAgentState = {
    ...s,
    machines: s.machines.map((m) => (m.name === name ? { ...m, status: 'offline' as const } : m)),
    recovery: { ...s.recovery, failed: [name], replacing: { name, token: REPLACEMENT_TOKEN, ticks: 0 } },
  }
  return settleSecretAccess(waiting, joinReplacement(waiting))
}

// Two machines that must run their command again.
const twoListed = (): NetworkAgentState =>
  settled(settled(kept(), joinMachine), (s) => setSecretManagerKind(s, 'azure'))

test('a replacement for a listed machine ran the new command, so it leaves the list', () => {
  const listed = twoListed()
  expect(rerunMachines(listed)).toEqual([ONE, TWO])
  const joined = replaced(listed, TWO)
  expect(joined.recovery.replaced).toEqual([TWO])
  expect(rerunMachines(joined)).toEqual([ONE])
  expect(joined.fleet.commandRerun).toEqual({ [ONE]: 'none' })
})

test('a machine replaced again after a later change is listed again, and leaves again', () => {
  const once = replaced(twoListed(), TWO)
  const gcp = settled(once, (s) => setSecretProjectId(setSecretManagerKind(s, 'gcp'), 'acme-net-prod'))
  expect(rerunMachines(gcp)).toEqual([ONE, TWO])
  const twice = replaced(gcp, TWO)
  expect(twice.recovery.replaced).toEqual([TWO, TWO])
  expect(rerunMachines(twice)).toEqual([ONE])
})

// A save, or a test's state, can hold names and keys the logic never writes. A name that is no saved
// machine is skipped, and a key that is empty or no key of today's reads as other settings.
test('skips a name that is no saved machine and reads an empty or unknown key as other settings', () => {
  const grown = settled(kept(ranAgain(kept())), joinMachine)
  const odd = (commandRerun: Record<string, string>): NetworkAgentState =>
    ({ ...grown, fleet: { ...grown.fleet, commandRerun } })
  expect(rerunMachines(odd({ ghost: 'none', [TWO]: 'none' }))).toEqual([TWO])
  expect(rerunMachines(odd({ [ONE]: '', [TWO]: 'azure:acme-netops' }))).toEqual([ONE, TWO])
  expect(rerunMachines(odd({ [ONE]: 'aws' }))).toEqual([])
  // A name every object has is no record of a machine that happens to be called that.
  const named = { ...odd({}), machines: grown.machines.map((m) => ({ ...m, name: 'toString' })) }
  expect(rerunMachines(named)).toEqual([])
})

test('lists nobody while nothing is kept in a secret manager, whatever the record holds', () => {
  const back = settled(kept(), backInNewRelic)
  expect(back.fleet.commandRerun).toEqual({ [ONE]: 'none' })
  expect(rerunMachines({ ...back, fleet: { ...back.fleet, commandRerun: { [ONE]: 'aws' } } })).toEqual([])
})

// The re-run list by the clusters each machine is named for: the setup's own machines first, then
// each cluster's in the order the groups first appear. A machine named for two clusters is a group of
// its own, as it runs one command for both.
test('groups the machines by their clusters, the setup\'s own first', () => {
  const four = settled(settled(settled(joinedFirst(), joinMachine), joinMachine), joinMachine)
  const clusters: Record<string, string[]> = {
    [ONE]: ['data-center'], [TWO]: ['west', 'data-center'], [THREE]: ['west'],
  }
  const named = {
    ...four, machines: four.machines.map((m) => ({ ...m, clusters: clusters[m.name] ?? [] })),
  }
  const listed = settled(named, fillSampleMonitor)
  expect(rerunGroups(listed)).toEqual([
    { clusters: [], machines: [FOUR] },
    { clusters: ['data-center'], machines: [ONE] },
    { clusters: ['west', 'data-center'], machines: [TWO] },
    { clusters: ['west'], machines: [THREE] },
  ])
  // Machines of one group are together, in join order, and a machine that is up to date is in none.
  const more = {
    ...listed,
    machines: listed.machines.map((m) => (m.name === FOUR ? { ...m, clusters: ['west'] } : m)),
  }
  expect(rerunGroups(more).map((g) => g.machines)).toEqual([[ONE], [TWO], [THREE, FOUR]])
  expect(rerunGroups(ranAgain(listed))).toEqual([])
})

test('says what to run again, for one machine and for several, and for a cluster\'s command', () => {
  expect(rerunLine([ONE], [])).toBe(
    "Run the install command again on nyc-netagent-01. It was installed before the command had your secret manager's access settings.",
  )
  expect(rerunLine([ONE, TWO, THREE], [])).toBe(
    "Run the install command again on 3 machines installed before it had your secret manager's access settings: nyc-netagent-01, nyc-netagent-02, nyc-netagent-03.",
  )
  expect(rerunLine(['a', 'b', 'c'], ['Data center'])).toBe(
    "Run the install command for Data center again on 3 machines installed before it had your secret manager's access settings: a, b, c.",
  )
  expect(rerunLine(['a'], ['Data center', 'West'])).toBe(
    "Run the install command for Data center and West again on a. It was installed before the command had your secret manager's access settings.",
  )
  expect(rerunLine([], [])).toBe('')
})

test('running the commands again empties the list, and is the same state when it is empty', () => {
  const listed = settled(settled(kept(), joinMachine), (s) => setSecretManagerKind(s, 'azure'))
  expect(rerunMachines(listed)).toEqual([ONE, TWO])
  const done = rerunCommands(listed)
  expect(rerunMachines(done)).toEqual([])
  // Each machine now ran today's command, and so no record of it is kept.
  expect(done.fleet.commandRerun).toEqual({})
  expect(rerunCommands(done)).toBe(done)
  expect(rerunCommands(joinedFirst())).toEqual(joinedFirst())
  // The listed state is not changed.
  expect(listed.fleet.commandRerun).toEqual({ [ONE]: 'none', [TWO]: 'aws' })
  // Only the machines listed are dropped: a name of no machine stays where it is.
  const record = { ...listed.fleet.commandRerun, ghost: 'none' }
  const ghost = { ...listed, fleet: { ...listed.fleet, commandRerun: record } }
  expect(rerunCommands(ghost).fleet.commandRerun).toEqual({ ghost: 'none' })
  const noMachine = joinedFirst()
  expect(rerunCommands(noMachine)).toBe(noMachine)
})
