import { expect, test } from 'vitest'
import { initialAccount } from '../data/initialState'
import { initialState } from '../data/networkAgentStore'
import {
  ACCOUNTS, DATA_REGIONS, FIRST_MACHINE, JOIN_TOKEN, MASKED_JOIN_TOKEN, installCommand, maskedToken,
} from '../data/sampleData'
import type { NetworkAgentState } from '../types'
import { failMachine } from './failover'
import {
  CLOCK_FIX,
  CLOCK_WARNING,
  CONNECT_AFTER_TICKS,
  PREFLIGHT_CHECKS,
  advanceInstall,
  commandOptions,
  connectAgentNow,
  imageList,
  installVersion,
  isAgentConnected,
  machineSummary,
  markCopied,
  passDetailOf,
  preflightChecks,
  preflightDone,
  recheckClock,
  regionLocked,
  registryAddressMissing,
  setInstallAccount,
  setInstallProxy,
  setInstallRegion,
  setRegistryAddress,
  setRegistrySource,
  waitingForRegion,
} from './install'
import { MACHINE_SIZE } from './sizing'
import { advanceReplacement, joinToken, startReplacement } from './recovery'
import { startSetup } from './setup'
import { pickedSetup, startNewSetup } from './setups'
import { advance } from './simulation'
import { live as liveState, running, secretLive, settle } from './testStates'
import { AGENT_VERSION, UPGRADE_VERSION, offerUpgrade, upgradeAll } from './upgrade'

// A setup with no region picked yet, which is how a new one is. No machine joins until one is, so most
// of the tests below start from `started`, the same setup with the region picked.
const noRegion = startSetup(initialState())
const started = setInstallRegion(noRegion, 'US')

// The same setup once the install command has been copied, which is when the agent starts to connect.
const copied = markCopied(started)

// Applies `n` ticks in a row.
function ticks(s: NetworkAgentState, n: number): NetworkAgentState {
  let next = s
  for (let i = 0; i < n; i++) next = advanceInstall(next)
  return next
}

// The six preflight statuses in checklist order, so one assertion can compare the whole list. A setup that
// sends its images from New Relic's registry has six checks: the registry check is only the company's.
const preflightOf = (s: NetworkAgentState) => preflightChecks(s).map(({ id }) => s.install.preflight[id])

// Ticks for the whole preflight list: one tick to show "Checking…", one for the result, per check.
const PREFLIGHT_TICKS = preflightChecks(started).length * 2

test('the agent connects CONNECT_AFTER_TICKS ticks after Copy, not before', () => {
  expect(CONNECT_AFTER_TICKS).toBe(12)

  // Before Copy the agent is not being installed, so no tick counts, however many pass. Each one hands
  // back the very state it was given, so the store has nothing to write.
  const idle = ticks(started, CONNECT_AFTER_TICKS * 2)
  expect(idle).toBe(started)
  expect(idle.install.waitTicks).toBe(0)
  expect(idle.machines).toEqual([])

  const waiting = ticks(copied, CONNECT_AFTER_TICKS - 1)
  expect(waiting.machines).toEqual([])
  expect(waiting.install.waitTicks).toBe(11)
  expect(isAgentConnected(waiting)).toBe(false)

  const connected = advanceInstall(waiting)
  expect(connected.machines).toEqual([FIRST_MACHINE])
  expect(connected.machines[0].name).toBe('nyc-netagent-01')
  // The state holds its own copy, so changing it can never change the sample data.
  expect(connected.machines[0]).not.toBe(FIRST_MACHINE)
  expect(connected.machines[0].clusters).not.toBe(FIRST_MACHINE.clusters)
  expect(isAgentConnected(connected)).toBe(true)
  // The connect tick only connects; the first check starts on the next tick.
  expect(preflightOf(connected)).toEqual(Array(6).fill('pending'))

  // The inputs are not changed.
  expect(copied.machines).toEqual([])
  expect(copied.install.waitTicks).toBe(0)
  expect(waiting.machines).toEqual([])
})

test('markCopied remembers that Copy was pressed and changes nothing else', () => {
  expect(started.install.copied).toBe(false)

  const pressed = markCopied(started)
  expect(pressed.install.copied).toBe(true)
  expect(pressed).toEqual({ ...started, install: { ...started.install, copied: true } })
  expect(started.install.copied).toBe(false) // the input is not changed

  // A second press has nothing to remember, so the store has nothing to write.
  expect(markCopied(pressed)).toBe(pressed)
})

test('does nothing before setup starts', () => {
  const empty = initialState()
  expect(advanceInstall(empty)).toBe(empty)
  // Nor does one with Copy remembered: the demo has to be in setup.
  const pressed = markCopied(empty)
  expect(advanceInstall(pressed)).toBe(pressed)

  // Nor once the demo is live: the install is over, so a saved install state stays as it was.
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(advanceInstall(live)).toBe(live)
})

test('runs preflight line by line and warns about the clock', () => {
  const connected = ticks(copied, CONNECT_AFTER_TICKS)

  // Each check shows "Checking…" for one tick, then its result, and the next check waits its turn.
  expect(preflightOf(ticks(connected, 1))).toEqual(['running', ...Array(5).fill('pending')])
  const afterTwo = ticks(connected, 2)
  expect(afterTwo.install.preflight.docker).toBe('pass')
  expect(afterTwo.install.preflight.permissions).toBe('pending')
  expect(preflightDone(afterTwo)).toBe(false)

  // One tick short of the end the clock is still being checked, so the list is not done.
  const almost = ticks(connected, PREFLIGHT_TICKS - 1)
  expect(preflightOf(almost)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'running'])
  expect(preflightDone(almost)).toBe(false)

  // Ten more ticks after the second finish the list. The clock is the one warning.
  const done = ticks(afterTwo, 10)
  expect(preflightOf(done)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'warn'])
  expect(preflightDone(done)).toBe(true)
  expect(done.install.clockRechecked).toBe(false)
  expect(done.machines).toEqual([FIRST_MACHINE])
  // Nothing is left to run, so a further tick returns the same object and the store skips the write.
  expect(advanceInstall(done)).toBe(done)

  // The inputs are not changed.
  expect(preflightOf(connected)).toEqual(Array(6).fill('pending'))
  expect(preflightOf(afterTwo)).toEqual(['pass', ...Array(5).fill('pending')])
})

test('re-check turns the clock green', () => {
  const warned = ticks(copied, CONNECT_AFTER_TICKS + PREFLIGHT_TICKS)
  expect(warned.install.preflight.clock).toBe('warn')

  const checking = recheckClock(warned)
  expect(checking.install.preflight.clock).toBe('running')
  expect(checking.install.clockRechecked).toBe(true)
  expect(preflightDone(checking)).toBe(false)
  expect(warned.install.preflight.clock).toBe('warn') // the input is not changed

  const green = advanceInstall(checking)
  expect(preflightOf(green)).toEqual(Array(6).fill('pass'))
  expect(preflightDone(green)).toBe(true)
  expect(advanceInstall(green)).toBe(green)
})

test('re-check changes nothing unless the clock is warning during setup', () => {
  // Before it has warned: waiting for the agent, before the first check, mid-check, or already green.
  const connected = ticks(copied, CONNECT_AFTER_TICKS)
  for (const s of [started, copied, connected, ticks(connected, PREFLIGHT_TICKS - 1)]) {
    expect(recheckClock(s)).toBe(s)
  }
  const green = advanceInstall(recheckClock(ticks(connected, PREFLIGHT_TICKS)))
  expect(recheckClock(green)).toBe(green)

  // A warning that is left over after setup has no tick to finish it, so it must not start.
  const warned = ticks(connected, PREFLIGHT_TICKS)
  const live: NetworkAgentState = { ...warned, status: 'live' }
  expect(recheckClock(live)).toBe(live)
})

test('connectAgentNow connects once, and only during setup', () => {
  const connected = connectAgentNow(copied)
  expect(connected.machines).toEqual([FIRST_MACHINE])
  expect(isAgentConnected(connected)).toBe(true)
  expect(copied.machines).toEqual([]) // the input is not changed

  // Skipping the wait leaves the same state as waiting it out, even partway through.
  expect(connected).toEqual(ticks(copied, CONNECT_AFTER_TICKS))
  expect(connectAgentNow(ticks(copied, 5))).toEqual(ticks(copied, CONNECT_AFTER_TICKS))
  // The preflight list then starts on the next tick.
  expect(preflightOf(advanceInstall(connected))).toEqual(['running', ...Array(5).fill('pending')])

  // A second call, an empty demo and a live demo all come back as the same object.
  expect(connectAgentNow(connected)).toBe(connected)
  const empty = initialState()
  expect(connectAgentNow(empty)).toBe(empty)
  const live: NetworkAgentState = { ...initialState(), status: 'live' }
  expect(connectAgentNow(live)).toBe(live)
})

// The Demo's button does not wait for Copy: the machine is there, and step 1 shows it. Copy is left as
// it was, because nobody pressed it.
test('connectAgentNow connects a setup whose Copy was never pressed', () => {
  const connected = connectAgentNow(started)

  expect(connected.machines).toEqual([FIRST_MACHINE])
  expect(connected.install.copied).toBe(false)
  expect(preflightOf(advanceInstall(connected))).toEqual(['running', ...Array(5).fill('pending')])
})

// Each setup names its own machines, and the machine card in step 1 shows the first one. The first
// setup is the account's own; the Lab is the second, which Add a setup or the catalog's tile starts. Each
// has its own step 1, so each picks its region before its machine joins.
const production = setInstallRegion(pickedSetup(startNewSetup(initialAccount())), 'US')
const lab = setInstallRegion(pickedSetup(startNewSetup(startNewSetup(initialAccount()))), 'US')

test('the first setup keeps nyc-netagent-01', () => {
  expect(production.id).toBe('setup-1')

  // Waiting out the ticks and skipping the wait both connect the sample's first machine.
  const waited = ticks(markCopied(production), CONNECT_AFTER_TICKS)
  expect(waited.machines).toEqual([FIRST_MACHINE])
  expect(connectAgentNow(production).machines).toEqual([FIRST_MACHINE])
  expect(machineSummary(waited.machines[0])).toBe('nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected')
})

test("the Lab's first machine is lab-netagent-01", () => {
  expect(lab.id).toBe('setup-2')

  // The same machine as the first setup's, in the Lab's name, whether the ticks run out or the wait is
  // skipped. The state holds its own copy, so the sample's machine keeps its name.
  const waited = ticks(markCopied(lab), CONNECT_AFTER_TICKS)
  expect(waited.machines).toEqual([{ ...FIRST_MACHINE, name: 'lab-netagent-01' }])
  expect(connectAgentNow(markCopied(lab))).toEqual(waited)
  expect(machineSummary(waited.machines[0])).toBe('lab-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected')
  expect(FIRST_MACHINE.name).toBe('nyc-netagent-01')
})

// The command in step 1 carries the setup's own join token, so a machine that runs it joins that
// setup and no other. The first setup keeps the sample's token. On the screen every token is masked
// the same way, so the box reads alike for every setup and only the copied command tells them apart.
test("each setup's install command carries its own token", () => {
  const command = (s: NetworkAgentState): string => installCommand(joinToken(s))

  expect(command(production)).toBe(installCommand(JOIN_TOKEN))
  expect(command(lab)).toBe(installCommand('nrjt-acme-7f3a91c2e802'))
  expect(command(lab)).not.toContain(JOIN_TOKEN)
  expect(command(lab)).not.toBe(command(production))
  expect(maskedToken(joinToken(lab))).toBe(MASKED_JOIN_TOKEN)
})

test('the account and the data region are kept as they are chosen', () => {
  expect(noRegion.install).toMatchObject({ account: ACCOUNTS[0], region: null })

  const staging = setInstallAccount(noRegion, ACCOUNTS[1])
  expect(staging).toEqual({ ...noRegion, install: { ...noRegion.install, account: ACCOUNTS[1] } })
  const europe = setInstallRegion(staging, DATA_REGIONS[2])
  expect(europe).toEqual({ ...staging, install: { ...staging.install, region: 'EU' } })
  expect(noRegion.install.account).toBe(ACCOUNTS[0]) // the inputs are not changed
  expect(staging.install.region).toBeNull()

  // Choosing what is chosen already has nothing to save.
  expect(setInstallAccount(staging, ACCOUNTS[1])).toBe(staging)
  expect(setInstallRegion(europe, 'EU')).toBe(europe)
})

test('the region is locked once a machine has connected, even if it fails later', () => {
  const s = { ...initialState(), install: { ...initialState().install, region: 'EU' as const } }
  expect(regionLocked(s)).toBe(false)
  const joined = { ...s, machines: [{ ...FIRST_MACHINE, status: 'offline' as const }] }
  expect(regionLocked(joined)).toBe(true)
  // Choosing another region once locked changes nothing, and hands back the same state.
  expect(setInstallRegion(joined, 'US')).toBe(joined)
  expect(setInstallRegion(joined, 'US').install.region).toBe('EU')
})

// A machine must not join before a region is picked, or the region would lock with none chosen (ruled
// 2026-12-09). So neither the wait after Copy nor the Demo's "Connect the agent now" brings one.
test('no machine joins until a region is picked', () => {
  const pressed = markCopied(noRegion)
  expect(waitingForRegion(noRegion)).toBe(true)
  expect(waitingForRegion(started)).toBe(false)

  // The ticks after Copy are not counted, however many pass, and hand back the very state they were given.
  expect(ticks(pressed, CONNECT_AFTER_TICKS * 2)).toBe(pressed)
  expect(pressed.install.waitTicks).toBe(0)
  // The Demo's button has nothing to do either.
  expect(connectAgentNow(noRegion)).toBe(noRegion)
  expect(connectAgentNow(pressed)).toBe(pressed)

  // Once the region is picked the wait goes on as it always did, from the first tick.
  const picked = setInstallRegion(pressed, 'EU')
  expect(connectAgentNow(picked).machines).toEqual([FIRST_MACHINE])
  expect(ticks(picked, CONNECT_AFTER_TICKS).machines).toEqual([FIRST_MACHINE])
  expect(ticks(picked, CONNECT_AFTER_TICKS - 1).install.waitTicks).toBe(CONNECT_AFTER_TICKS - 1)
})

test('only a demo in setup with no machine is waiting for a region', () => {
  expect(waitingForRegion(initialState())).toBe(false)
  expect(waitingForRegion({ ...noRegion, status: 'live' })).toBe(false)
  // A machine that has joined means the region was picked, or loaded as US, so nothing waits.
  expect(waitingForRegion({ ...noRegion, machines: [{ ...FIRST_MACHINE }] })).toBe(false)
})

// The Demo's "Connect the agent now" also skips the wait for a replacement machine (step 8): the
// machine that replaces a failed one joins at once, as it would when the ticks ran out.
const SECOND = 'nyc-netagent-02'

test('connectAgentNow also joins a replacement that is waiting, at once', () => {
  // Three machines are running, the second has stopped responding, and its replacement has waited
  // for two ticks.
  const failed = advance(failMachine(running(), SECOND))
  const waiting = advance(advance(startReplacement(failed, SECOND)))
  expect(waiting.recovery.replacing).toMatchObject({ name: SECOND, ticks: 2 })
  expect(waiting.recovery.failed).toEqual([SECOND])

  const joined = connectAgentNow(waiting)
  expect(joined).not.toBe(waiting)
  expect(joined.recovery).toEqual({
    failed: [], replacing: null, shareWithSupport: false, restored: { version: 8, machine: SECOND },
    replaced: [SECOND], takeovers: [],
  })
  expect(joined.machines.map(({ name }) => name)).toEqual(waiting.machines.map(({ name }) => name))
  expect(joined.machines.map(({ status }) => status)).toEqual(['connected', 'connected', 'connected'])

  // It leaves the state that waiting out the rest of the ticks leaves.
  let waited = waiting
  while (waited.recovery.replacing !== null) waited = advanceReplacement(waited)
  expect(joined).toEqual(waited)
  // The Demo's button is disabled when the state would not change, so with nothing left to join it is.
  expect(connectAgentNow(joined)).toBe(joined)
})

test('connectAgentNow changes nothing for a running fleet with no replacement waiting', () => {
  const fleet = running()
  const failed = advance(failMachine(fleet, SECOND))

  expect(connectAgentNow(fleet)).toBe(fleet)
  // A failed machine is not joined until its replacement has been asked for.
  expect(connectAgentNow(failed)).toBe(failed)
  expect(connectAgentNow(startReplacement(failed, SECOND)).recovery.failed).toEqual([])
})

test('machineSummary describes a machine on one line', () => {
  expect(machineSummary(FIRST_MACHINE)).toBe('nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected')
  expect(machineSummary({ ...FIRST_MACHINE, status: 'offline' })).toBe(
    'nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Offline',
  )
})

// Every machine is the same small host, the first one too: its card and the preflight's resources line
// say 1 vCPU / 1 GB, the size the machines that join after it have (MACHINE_SIZE, sizing.ts).
test("-01's card and preflight say 1 vCPU / 1 GB", () => {
  expect(FIRST_MACHINE).toMatchObject(MACHINE_SIZE)
  expect(PREFLIGHT_CHECKS.find(({ id }) => id === 'resources')?.passDetail).toBe('1 vCPU / 1 GB')
})

test('lists the seven preflight checks in order, with the copy for each', () => {
  expect(PREFLIGHT_CHECKS).toEqual([
    { id: 'docker', label: 'Docker version', passDetail: 'Docker 26.1' },
    { id: 'permissions', label: 'Permission to start containers', passDetail: 'Docker socket is mounted' },
    // No region in the line: the Region select on the same screen also offers EU.
    { id: 'outbound', label: 'Outbound access to New Relic', passDetail: 'Reached New Relic over HTTPS' },
    { id: 'ports', label: 'Required ports free (UDP 162, 514, 9995)', passDetail: 'All three are free' },
    { id: 'resources', label: 'Enough CPU and memory', passDetail: '1 vCPU / 1 GB' },
    { id: 'clock', label: 'Clock set to UTC (needed for flow)', passDetail: 'UTC' },
    // Only with the company's registry (preflightChecks).
    {
      id: 'registry', label: 'Images found in your registry',
      passDetail: 'Network Agent 2.4.0 and kTranslate 2.4.0 found',
    },
  ])
  // Every check the state tracks has a row, so no check can be skipped by the tick or the done test.
  expect(PREFLIGHT_CHECKS.map(({ id }) => id).sort()).toEqual(Object.keys(initialState().install.preflight).sort())

  expect(CLOCK_WARNING).toBe('The clock is on America/New_York.')
  expect(CLOCK_FIX).toBe(
    "Flow records carry this machine's time, so a clock on another timezone shifts flow data. Change the machine's timezone to UTC, then re-check.",
  )
})

test('the proxy is kept as typed, and typing what is there already has nothing to save', () => {
  expect(noRegion.install.proxy).toBe('')
  const typed = setInstallProxy(noRegion, ' http://proxy.acme.com:3128 ')
  expect(typed).toEqual({ ...noRegion, install: { ...noRegion.install, proxy: ' http://proxy.acme.com:3128 ' } })
  expect(noRegion.install.proxy).toBe('') // the input is not changed
  expect(setInstallProxy(typed, ' http://proxy.acme.com:3128 ')).toBe(typed)
  // The proxy is not tied to the region, and it can change once a machine has connected.
  const joined = connectAgentNow(typed)
  expect(setInstallProxy(joined, '').install.proxy).toBe('')
})

test("the command's options are the setup's proxy, its registry and the version its machines run", () => {
  expect(commandOptions(started)).toEqual({
    proxy: '', registry: { source: 'new-relic', address: '' }, version: AGENT_VERSION,
  })
  const proxied = setInstallProxy(started, 'http://proxy.acme.com:3128')
  const registry = { source: 'company' as const, address: 'artifactory.acme.com/netops-mirror' }
  const set = { ...proxied, install: { ...proxied.install, registry } }
  expect(commandOptions(set)).toEqual({ proxy: 'http://proxy.acme.com:3128', registry, version: AGENT_VERSION })
  // Clusters come from the machine the command is for, so only a caller that has them passes them.
  expect(commandOptions(set, ['stores-north']).clusters).toEqual(['stores-north'])
  expect('clusters' in commandOptions(set)).toBe(false)
})

// A credential in force that is kept in the setup's secret manager adds its access settings to every
// command, step 1's and a cluster's alike, and one kept in New Relic adds nothing.
test('every command of a setup that keeps a secret carries them, a cluster\'s too', () => {
  const s = secretLive()
  expect(commandOptions(s).secrets).toEqual({ kind: 'aws', vaultName: '', projectId: '' })
  expect(installCommand('t', commandOptions(s))).toContain('  -e AWS_REGION=$YOUR_AWS_REGION \\')
  const cluster = installCommand('t', commandOptions(s, ['data-center'])).split('\n')
  expect(cluster).toContain('  -e NR_CLUSTERS=data-center \\')
  expect(cluster).toContain('  -e AWS_REGION=$YOUR_AWS_REGION \\')
  expect(cluster.indexOf('  -e NR_CLUSTERS=data-center \\')).toBeLessThan(cluster.indexOf('  -e AWS_REGION=$YOUR_AWS_REGION \\'))
  expect(installCommand('t', commandOptions(liveState()))).not.toContain('AWS_')
  expect('secrets' in commandOptions(liveState())).toBe(false)
})

test('the command names the new version only once the upgrade has finished', () => {
  const live = running(2)
  expect(commandOptions(live).version).toBe(AGENT_VERSION)
  const offered = offerUpgrade(live)
  expect(commandOptions(offered).version).toBe(AGENT_VERSION)
  const underWay = upgradeAll(offered)
  expect(commandOptions(underWay).version).toBe(AGENT_VERSION)
  expect(commandOptions(settle(underWay)).version).toBe(UPGRADE_VERSION)
})

// A setup whose machines pull from the company's registry, with its address typed.
const COMPANY_ADDRESS = 'artifactory.acme.com/netops-mirror'
const company = setRegistryAddress(setRegistrySource(started, 'company'), COMPANY_ADDRESS)

test("the registry check's line names the version the setup's machines run, as the command and the image list do", () => {
  const registryCheck = PREFLIGHT_CHECKS.find(({ id }) => id === 'registry')!
  expect(passDetailOf(company, registryCheck)).toBe('Network Agent 2.4.0 and kTranslate 2.4.0 found')
  // Once the upgrade has finished the machines run 2.4.1, and a registry picked then holds those images.
  const upgraded = settle(upgradeAll(offerUpgrade(running(2))))
  expect(installVersion(upgraded)).toBe(UPGRADE_VERSION)
  const picked = setRegistryAddress(setRegistrySource(upgraded, 'company'), COMPANY_ADDRESS)
  expect(passDetailOf(picked, registryCheck)).toBe('Network Agent 2.4.1 and kTranslate 2.4.1 found')
  // Every other check's line is its own.
  const docker = PREFLIGHT_CHECKS.find(({ id }) => id === 'docker')!
  expect(passDetailOf(picked, docker)).toBe(docker.passDetail)
})

test("the registry check runs only with the company's registry", () => {
  const s = initialState()
  expect(preflightChecks(s).map((c) => c.id)).not.toContain('registry')
  const withRegistry = { ...s, install: { ...s.install, registry: { source: 'company' as const, address: 'r' } } }
  const list = preflightChecks(withRegistry)
  expect(list[list.length - 1]).toMatchObject({ id: 'registry', label: 'Images found in your registry' })
})

test('the registry check is the last one: it runs after the clock and the list is not done before it', () => {
  const connected = ticks(markCopied(company), CONNECT_AFTER_TICKS)
  const sixDone = ticks(connected, PREFLIGHT_TICKS)
  expect(preflightChecks(sixDone)).toHaveLength(7)
  expect(preflightOf(sixDone)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'warn', 'pending'])
  expect(preflightDone(sixDone)).toBe(false)
  const done = ticks(sixDone, 2)
  expect(preflightOf(done)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'warn', 'pass'])
  expect(preflightDone(done)).toBe(true)
  expect(advanceInstall(done)).toBe(done)
  // Going back to New Relic's registry puts the check away: the list is done without its result.
  expect(preflightDone(setRegistrySource(sixDone, 'new-relic'))).toBe(true)
})

test("choosing the company's registry after the other checks ran starts the registry check", () => {
  const done = ticks(copied, CONNECT_AFTER_TICKS + PREFLIGHT_TICKS)
  expect(preflightDone(done)).toBe(true)
  const switched = setRegistryAddress(setRegistrySource(done, 'company'), COMPANY_ADDRESS)
  expect(preflightDone(switched)).toBe(false)
  expect(preflightDone(ticks(switched, 2))).toBe(true)
})

test("the registry check waits for the company registry's address: it stays pending however many ticks pass", () => {
  const blank = setRegistrySource(copied, 'company')
  expect(registryAddressMissing(blank)).toBe(true)
  const sixDone = ticks(blank, CONNECT_AFTER_TICKS + PREFLIGHT_TICKS)
  expect(preflightOf(sixDone)).toEqual(['pass', 'pass', 'pass', 'pass', 'pass', 'warn', 'pending'])
  const later = ticks(sixDone, 20)
  expect(later).toBe(sixDone)
  expect(preflightDone(later)).toBe(false)
  // A blank made of spaces is no address either.
  const spaces = setRegistryAddress(sixDone, '   ')
  expect(advanceInstall(spaces)).toBe(spaces)
  // Once an address is typed the check runs and the list is done.
  const typed = setRegistryAddress(later, COMPANY_ADDRESS)
  expect(preflightOf(advanceInstall(typed)).slice(-1)).toEqual(['running'])
  const done = ticks(typed, 2)
  expect(done.install.preflight.registry).toBe('pass')
  expect(preflightDone(done)).toBe(true)
})

test("the registry source and address are saved as chosen and typed, and the address is kept for a later switch", () => {
  expect(started.install.registry).toEqual({ source: 'new-relic', address: '' })
  const chosen = setRegistrySource(started, 'company')
  expect(chosen.install.registry).toEqual({ source: 'company', address: '' })
  expect(started.install.registry.source).toBe('new-relic') // the input is not changed
  expect(setRegistrySource(chosen, 'company')).toBe(chosen)
  const typed = setRegistryAddress(chosen, ' artifactory.acme.com/netops-mirror ')
  expect(typed.install.registry.address).toBe(' artifactory.acme.com/netops-mirror ')
  expect(setRegistryAddress(typed, ' artifactory.acme.com/netops-mirror ')).toBe(typed)
  expect(setRegistrySource(typed, 'new-relic').install.registry)
    .toEqual({ source: 'new-relic', address: ' artifactory.acme.com/netops-mirror ' })
})

test('the image list is the two images at the version, one a line', () => {
  expect(imageList('2.4.0')).toBe('newrelic/network-agent:2.4.0\nnewrelic/ktranslate:2.4.0')
})

// Step 1 stays open once monitoring has started, so a registry picked there is checked like any other.
const liveChecked = { ...ticks(copied, CONNECT_AFTER_TICKS + PREFLIGHT_TICKS), status: 'live' as const }

test('a registry picked after go live is checked too, so step 1 is never left waiting on it', () => {
  expect(preflightDone(liveChecked)).toBe(true)
  const picked = setRegistrySource(liveChecked, 'company')
  expect(preflightDone(picked)).toBe(false)
  // With no address typed there is nothing to look for, so the check waits, as it does in setup.
  expect(advanceInstall(picked)).toBe(picked)
  const typed = setRegistryAddress(picked, COMPANY_ADDRESS)
  expect(preflightOf(advanceInstall(typed)).slice(-1)).toEqual(['running'])
  const done = ticks(typed, 2)
  expect(done.install.preflight.registry).toBe('pass')
  expect(preflightDone(done)).toBe(true)
  // Nothing is left to run, so a further tick has nothing to write.
  expect(advanceInstall(done)).toBe(done)
})

test('after go live only the registry check runs: the other checks and the wait for the agent stay as saved', () => {
  // A live save whose Docker check never ran stays so, with New Relic's registry and with the company's.
  const stale = { ...liveChecked, install: { ...liveChecked.install, preflight: { ...liveChecked.install.preflight, docker: 'pending' as const } } }
  expect(advanceInstall(stale)).toBe(stale)
  const company = setRegistryAddress(setRegistrySource(stale, 'company'), COMPANY_ADDRESS)
  const ran = ticks(company, 2)
  expect(ran.install.preflight).toEqual({ ...stale.install.preflight, registry: 'pass' })
  // No machine has connected, so there is nothing to check yet, whatever the status says.
  const none = { ...setRegistrySource(initialState(), 'company'), status: 'live' as const }
  expect(advanceInstall(none)).toBe(none)
})
