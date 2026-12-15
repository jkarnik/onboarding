import { expect, test } from 'vitest'
import { initialState } from '../data/networkAgentStore'
import { SAMPLE_SECRET } from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { removeCluster } from './clusterEdits'
import { credentialsInForce } from './clusters'
import { keepCredential } from './credentials'
import { answeredTo } from './deviceCredentials'
import { devicesPolledBy } from './deviceStatus'
import { monitoredPingResponders } from './exclusions'
import { failMachine } from './failover'
import { problems } from './fleetAlerts'
import { joinMachine } from './joining'
import { monitoredLoads } from './load'
import { fillSampleMonitor, replaceCredential } from './monitor'
import { clusterMachines } from './places'
import { REPLACEMENT_TOKEN, joinReplacement, startReplacement } from './recovery'
import { roleOf } from './roles'
import {
  answeredToNow, cutSecretAccess, pollingMachine, rerunCommands, rerunGroups, rerunLine, rerunMachines,
  secretAlerts, secretSettingsKey, settleSecretAccess,
} from './secretAccess'
import {
  setSecretManagerKind, setSecretProjectId, setSecretVaultName,
} from './secretManagers'
import { startSetup } from './setup'
import { formatCount } from './targets'
import {
  connectInRegion, dcLive, filledSample, live, nameOf, secretLive, startedPingingFleet, testCluster,
  withCluster, withClustersLive,
} from './testStates'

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
  // The clusters are step 2's, since a group names only the clusters in force.
  const step2 = withCluster(
    withCluster(joinedFirst(), testCluster('data-center', 'Data center', '10.30.0.0/16')),
    testCluster('west', 'West', '10.40.0.0/16'),
  )
  const four = settled(settled(settled(step2, joinMachine), joinMachine), joinMachine)
  const clusters: Record<string, string[]> = {
    [ONE]: ['data-center'], [TWO]: ['west', 'data-center'], [THREE]: ['west'],
  }
  const named = {
    ...four, machines: four.machines.map((m) => ({ ...m, clusters: clusters[m.name] ?? [] })),
  }
  // The fill that keeps cred-2 in the manager, leaving the clusters the test set (filledSample): the
  // fill itself would put Acme's four clusters in their place.
  const listed = settled(named, filledSample)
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

// A machine that can't read the secret: which devices it polls, what they answer to, and the Demo's cut.
// The Acme fleet is live, advanced, with cred-2 kept in AWS Secrets Manager (secretLive); -01 polls
// the first devices of the data centers, which answer to cred-2.

// The devices of the state a machine polls now, in the order the setup found them.
const polledBy = (s: NetworkAgentState, name: string) =>
  monitoredLoads(s).map(({ device }) => device).filter((device) => pollingMachine(device, s) === name)

// What each of those devices answers to, as the credential's id, or null.
const answers = (s: NetworkAgentState, name: string): Array<string | null> =>
  polledBy(s, name).map((device) => answeredToNow(device, s)?.credentialId ?? null)

test('pollingMachine is the inverse of the devices each SNMP polling machine polls', () => {
  const s = startedPingingFleet()
  const loads = monitoredLoads(s)
  const [snmp, ping] = [loads.filter(({ mode }) => mode === 'snmp'), loads.filter(({ mode }) => mode === 'ping')]
  expect(snmp.length).toBeGreaterThan(0)
  expect(ping.length).toBeGreaterThan(0)
  for (const { device } of snmp) expect(s.fleet.roles.snmp).toContain(pollingMachine(device, s))
  // A device that is only pinged is on a Ping only machine, whose work is not SNMP's.
  for (const { device } of ping) expect(pollingMachine(device, s)).toBeNull()
  // So is a device that answers only ping, which the customer chose to monitor.
  for (const { id } of monitoredPingResponders(s)) expect(pollingMachine({ id }, s)).toBeNull()
  expect(devicesPolledBy(s, nameOf(1)).length).toBeGreaterThan(0)
  expect(polledBy(s, nameOf(1)).map(({ id }) => id)).toEqual(devicesPolledBy(s, nameOf(1)))
  expect(polledBy(s, nameOf(13))).toEqual([])
  expect(pollingMachine({ id: 'no-such-device' }, s)).toBeNull()
})

test('the failover machine that takes over polls the devices of the machine that failed', () => {
  const s = live()
  const before = polledBy(s, nameOf(2))
  expect(before.length).toBeGreaterThan(0)
  const failed = failMachine(s, nameOf(2))
  const [takeover] = failed.recovery.takeovers
  expect(takeover).toMatchObject({ failed: nameOf(2) })
  for (const device of before) expect(pollingMachine(device, failed)).toBe(takeover.by)
  expect(polledBy(failed, nameOf(2))).toEqual([])
  expect(polledBy(failed, takeover.by).map(({ id }) => id)).toEqual(before.map(({ id }) => id))
})

test('a failed cluster machine waits in no role, and the failover machine standing in polls its devices', () => {
  const s = dcLive()
  const [machine] = clusterMachines(s, 'data-center')
  const before = polledBy(s, machine)
  expect(before.length).toBeGreaterThan(0)
  const failed = failMachine(s, machine)
  const takeover = failed.recovery.takeovers.find(({ failed: name }) => name === machine)!
  expect(roleOf(failed, machine)).toBeNull()
  for (const device of before) expect(pollingMachine(device, failed)).toBe(takeover.by)
  expect(polledBy(failed, machine)).toEqual([])
})

test('cutting the secret off the first machine moves what its devices answer to', () => {
  const s = secretLive()
  expect(s.fleet.secretUnreadable).toEqual([])
  const before = answers(s, nameOf(1))
  expect(before.length).toBeGreaterThan(0)
  expect(new Set(before)).toEqual(new Set(['cred-2']))

  const cut = cutSecretAccess(s)
  expect(cut.fleet.secretUnreadable).toEqual([nameOf(1)])
  // Pressing it again is the same state, since one machine is cut off at a time.
  expect(cutSecretAccess(cut)).toBe(cut)
  // The state it was given is not changed.
  expect(s.fleet.secretUnreadable).toEqual([])
  // Every device -01 polls answered cred-2 and answers nothing now, since cred-1 is another kind of
  // credential, and answeredTo, which 07's and 09's alerts read, is what it was.
  expect(answers(cut, nameOf(1))).toEqual(before.map(() => null))
  for (const device of polledBy(cut, nameOf(1))) {
    expect(answeredTo(device, cut)).toEqual(answeredTo(device, s))
  }
  expect(credentialsInForce(cut)).toEqual(credentialsInForce(s))
})

test('with the SNMPv3 user dc-poller kept in New Relic too, they answer to it once cut', () => {
  const s = secretLive({ dcPoller: true })
  const kept = credentialsInForce(s).find(({ id }) => id === 'cred-3')
  expect(kept).toMatchObject({ version: 'v3', user: 'dc-poller' })
  expect(new Set(answers(s, nameOf(1)))).toEqual(new Set(['cred-2']))
  const cut = cutSecretAccess(s)
  expect(new Set(answers(cut, nameOf(1)))).toEqual(new Set(['cred-3']))
})

test('a device another machine polls still answers cred-2', () => {
  const s = secretLive()
  const cut = cutSecretAccess(s)
  const others = s.fleet.roles.snmp.filter((name) => name !== nameOf(1))
  const kept = others.flatMap((name) => polledBy(s, name)).map((d) => answeredToNow(d, cut)?.credentialId)
  const was = others.flatMap((name) => polledBy(s, name)).map((d) => answeredToNow(d, s)?.credentialId)
  expect(kept).toEqual(was)
  expect(kept).toContain('cred-2')
})

test('nothing is cut off before go live, with nothing kept there, or in a simple setup', () => {
  const s = secretLive()
  const planned = { ...s, status: 'setup' as const, golive: { ...s.golive, started: false } }
  expect(cutSecretAccess(planned)).toBe(planned)
  // A live setup that keeps no credential in a secret manager (live() is a simple one).
  const simple = live()
  expect(cutSecretAccess(simple)).toBe(simple)
  const cred2 = s.monitor.credentials.find(({ id }) => id === 'cred-2')!
  const inNewRelic = replaceCredential(s, keepCredential(cred2, 'new-relic'))
  expect(cutSecretAccess(inNewRelic)).toBe(inNewRelic)
  const mode = { ...s, mode: 'simple' as const }
  expect(cutSecretAccess(mode)).toBe(mode)
})

test('it skips a machine that has failed, or is not connected, and cuts the next that polls such devices', () => {
  const s = secretLive()
  // -01 stops responding and the failover machine takes its slot: it is the first in the order now.
  const taken = failMachine(s, nameOf(1))
  const [{ by }] = taken.recovery.takeovers
  expect(cutSecretAccess(taken).fleet.secretUnreadable).toEqual([by])
  // With no failover machine -01 holds its slot and its work waits, so the next machine is cut off.
  const waiting = failMachine(live({ failover: false, advanced: true }), nameOf(1))
  expect(waiting.recovery.takeovers).toEqual([])
  expect(cutSecretAccess(waiting).fleet.secretUnreadable).toEqual([nameOf(2)])
  const machines = s.machines.map((m) => (m.name === nameOf(1) ? { ...m, status: 'offline' as const } : m))
  const offline = { ...s, machines }
  expect(cutSecretAccess(offline).fleet.secretUnreadable).toEqual([nameOf(2)])
})

// The alert of a machine that can't read the secret: one for the secret, whatever its devices do next.
// The sample's three lines for -01, whose devices answer cred-2 (the secret) and have no other credential
// they accept, so they answer none once it is cut off.

const HEADLINE = "nyc-netagent-01 can't read snmp/acme-retail-v3 from AWS Secrets Manager."
const CHECK = 'Check that the machine can reach AWS Secrets Manager and may read the secret, ' +
  'and that the secret still exists.'
const noneLine = (n: string) => `${n} of its devices answer to none of their other credentials: ` +
  "SNMP polling has stopped for them, and ping still shows whether they're online."

// The devices a machine polls that answer to the secret, cred-2, before any cut.
const secretDevices = (s: NetworkAgentState, name: string) =>
  polledBy(s, name).filter((device) => answeredTo(device, s)?.credentialId === 'cred-2')

test('a machine cut off from the secret raises one alert: the machine, the devices and what to check', () => {
  const s = secretLive()
  const n = secretDevices(s, nameOf(1)).length
  expect(n).toBeGreaterThan(0)
  expect(secretAlerts(s)).toEqual([])
  const cut = cutSecretAccess(s)
  expect(secretAlerts(cut)).toEqual([{
    credentialId: 'cred-2', machines: [nameOf(1)],
    lines: [HEADLINE, noneLine(String(n)), CHECK],
  }])
  // Worked out once for each state and kept.
  expect(secretAlerts(cut)).toBe(secretAlerts(cut))
})

test('the alert is one agent or machine problem, its headline, and nothing else changes', () => {
  const cut = cutSecretAccess(secretLive())
  const headline = {
    kind: 'agent', label: 'Agent or machine issue', text: HEADLINE,
  }
  // The same cause raises nothing from 07's or 09's per-device alerts: answeredTo is what it was.
  expect(problems(cut)).toEqual([...problems(secretLive()), headline])
  expect(problems(cut).filter((p) => p.label === 'Agent or machine issue')).toEqual([headline])
  for (const device of polledBy(cut, nameOf(1))) {
    expect(answeredTo(device, cut)?.credentialId).toBe('cred-2')
    expect(answeredToNow(device, cut)).toBeNull()
  }
})

test('with dc-poller kept in New Relic too, the devices switch to it and there is no none line', () => {
  const s = secretLive({ dcPoller: true })
  const n = secretDevices(s, nameOf(1)).length
  const [alert] = secretAlerts(cutSecretAccess(s))
  expect(alert.lines).toEqual([
    HEADLINE, `${n} of its devices now answer to SNMPv3 user dc-poller, which polling uses.`, CHECK,
  ])
  const agent = problems(cutSecretAccess(s)).filter((p) => p.kind === 'agent')
  expect(agent.map((p) => p.text)).toEqual([HEADLINE])
})

// The state with every device of `name` that answers to the secret but `keep` of them answering none, as
// the Demo's change to a device's credential leaves it, so one machine's alert counts few devices.
function leavingDevices(s: NetworkAgentState, name: string, keep: number): NetworkAgentState {
  const credentialChanged = { ...s.devices.credentialChanged }
  for (const device of secretDevices(s, name).slice(keep)) credentialChanged[device.id] = 'none'
  return { ...s, devices: { ...s.devices, credentialChanged } }
}

test('one device is counted as "1 of its devices", with the verb and pronoun that go with it', () => {
  const [alert] = secretAlerts(cutSecretAccess(leavingDevices(secretLive(), nameOf(1), 1)))
  expect(alert.lines).toEqual([
    HEADLINE,
    "1 of its devices answers to none of its other credentials: SNMP polling has stopped for it, " +
      "and ping still shows whether it's online.",
    CHECK,
  ])
  const withDc = leavingDevices(secretLive({ dcPoller: true }), nameOf(1), 1)
  const [switched] = secretAlerts(cutSecretAccess(withDc))
  expect(switched.lines[1]).toBe('1 of its devices now answers to SNMPv3 user dc-poller, which polling uses.')
  expect(switched.lines).toHaveLength(3)
})

test('several machines are named together, and their devices counted together', () => {
  const s = secretLive()
  const two = { ...s, fleet: { ...s.fleet, secretUnreadable: [nameOf(1), nameOf(2)] } }
  const n = secretDevices(s, nameOf(1)).length + secretDevices(s, nameOf(2)).length
  expect(secretDevices(s, nameOf(2)).length).toBeGreaterThan(0)
  // Over a thousand, so the count is read with its separator, as every count is.
  expect(n).toBeGreaterThan(999)
  expect(secretAlerts(two)).toEqual([{
    credentialId: 'cred-2', machines: [nameOf(1), nameOf(2)],
    lines: [
      "nyc-netagent-01 and nyc-netagent-02 can't read snmp/acme-retail-v3 from AWS Secrets Manager.",
      `${formatCount(n)} of their devices answer to none of their other credentials: SNMP polling has ` +
        "stopped for them, and ping still shows whether they're online.",
      CHECK.replace('the machine can', 'the machines can'),
    ],
  }])
  // Only the machines that poll a device answering to the secret are named.
  const idle = s.fleet.roles.snmp.find((name) => secretDevices(s, name).length === 0)!
  const mixed = { ...s, fleet: { ...s.fleet, secretUnreadable: [idle, nameOf(1)] } }
  expect(secretAlerts(mixed)[0].machines).toEqual([nameOf(1)])
})

// A machine that was cut off from the secret, then failed and was replaced: the replacement is a new
// machine that ran today's command, so it reads the secret, and nothing blames it. The cut button is off
// while a machine is cut off or has failed, and on again once the replacement stands in.
test('a replacement for a machine that was cut off reads the secret again', () => {
  const cut = cutSecretAccess(secretLive())
  expect(cut.fleet.secretUnreadable).toEqual([nameOf(1)])
  const failed = failMachine(cut, nameOf(1))
  // Cut off, then failed: still off, as one machine is cut off at a time.
  expect(failed.fleet.secretUnreadable).toEqual([nameOf(1)])
  expect(cutSecretAccess(failed)).toBe(failed)

  const waiting = startReplacement(failed, nameOf(1))
  expect(waiting.recovery.replacing).not.toBeNull()
  const joined = settleSecretAccess(waiting, joinReplacement(waiting))
  expect(joined.recovery.replaced).toEqual([nameOf(1)])
  expect(joined.fleet.secretUnreadable).toEqual([])
  // The Demo's cut is on again, and a machine that polls a device of the secret can be cut off.
  expect(cutSecretAccess(joined)).not.toBe(joined)

  // The replacement is the failover machine now. When -02 fails it takes over -02's devices, and
  // nothing blames it for a secret it reads.
  const next = failMachine(joined, nameOf(2))
  const [takeover] = next.recovery.takeovers
  expect(takeover).toMatchObject({ failed: nameOf(2), by: nameOf(1) })
  expect(secretAlerts(next)).toEqual([])
  expect(problems(next).some((p) => p.text.includes("can't read"))).toBe(false)
  // The alert still works for a machine cut off now, so the name was not just hidden.
  expect(secretAlerts(cutSecretAccess(joined))).toHaveLength(1)
})

test('a replacement leaves another machine that was cut off cut off, and no one cut off changes nothing', () => {
  const s = secretLive()
  const two = { ...s, fleet: { ...s.fleet, secretUnreadable: [nameOf(1), nameOf(2)] } }
  const failed = failMachine(two, nameOf(1))
  const waiting = startReplacement(failed, nameOf(1))
  const joined = settleSecretAccess(waiting, joinReplacement(waiting))
  // -02 was cut off and was not replaced, so it still can't read the secret.
  expect(joined.fleet.secretUnreadable).toEqual([nameOf(2)])
  // Nobody was cut off and no machine has a record, so the very state the join made comes back.
  const waitingPlain = startReplacement(failMachine(secretLive(), nameOf(1)), nameOf(1))
  const joinedPlain = joinReplacement(waitingPlain)
  expect(settleSecretAccess(waitingPlain, joinedPlain)).toBe(joinedPlain)
})

test('a machine that has failed, or whose devices answer to nothing kept there, raises no alert', () => {
  const cut = cutSecretAccess(secretLive())
  // The failover machine that took its place reads the secret, so its devices answer as they did.
  const taken = failMachine(cut, nameOf(1))
  expect(taken.recovery.takeovers).toHaveLength(1)
  expect(secretAlerts(taken)).toEqual([])
  // With no failover machine -01's work waits and it still holds its slot, but it has failed: the
  // banner about it says so, and one cause is not two alerts.
  const lone = cutSecretAccess(live({ failover: false, advanced: true }))
  expect(secretAlerts(lone)).toHaveLength(1)
  const waiting = failMachine(lone, nameOf(1))
  expect(waiting.fleet.secretUnreadable).toEqual([nameOf(1)])
  expect(secretAlerts(waiting)).toEqual([])
  expect(problems(waiting).some((p) => p.text.includes("can't read"))).toBe(false)
  // A machine none of whose devices answer to the secret has nothing to say.
  const s = secretLive()
  const idle = s.fleet.roles.snmp.find((name) => secretDevices(s, name).length === 0)!
  expect(secretAlerts({ ...s, fleet: { ...s.fleet, secretUnreadable: [idle] } })).toEqual([])
})

// A cluster removed after go live leaves its id on the machines set up for it (removeCluster), and the
// Overview tells them to run the setup's own command without a cluster (the removed-machine problem,
// fleetAlerts.ts). So a rerun command names only the clusters in force a machine is named for, a machine
// left with none runs the setup's own command, and its group is the setup's.
test('a machine named for a cluster removed since runs the command of the clusters in force it has left', () => {
  // -02 is named for West alone, -03 for West and North, and West is removed after go live, before the
  // secret manager is kept: the machines ran a command with no access settings.
  const joined = joinMachine(joinMachine(withClustersLive(), { clusters: ['west'] }), { clusters: ['west', 'north'] })
  const [one, two, three] = joined.machines.map(({ name }) => name)
  const gone = removeCluster(joined, 'west')
  expect(gone.fleet.removedClusters).toHaveProperty('west')
  expect(gone.machines.map(({ clusters }) => clusters)).toEqual([[], ['west'], ['west', 'north']])

  const kept = settled(gone, (s) => replaceCredential(s, { id: 'cred-2', version: 'v3', secretName: SAMPLE_SECRET.name }))
  expect(rerunMachines(kept)).toEqual([one, two, three])
  expect(rerunGroups(kept)).toEqual([
    { clusters: [], machines: [one, two] },
    { clusters: ['north'], machines: [three] },
  ])
})
