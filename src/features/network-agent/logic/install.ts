import { FIRST_MACHINE } from '../data/sampleData'
export { commandAddress } from '../data/sampleData'
import type { InstallCommandOptions } from '../data/sampleData'
import type {
  DataRegion, ImageRegistry, Machine, NetworkAgentState, PreflightCheckId, PreflightStatus,
} from '../types'
import { joinReplacement } from './recovery'
import { commandSecrets } from './secretManagers'
import { machineName } from './setupNames'
import { AGENT_VERSION, UPGRADE_VERSION, upgradeFinished } from './upgrade'

// How many ticks the demo waits for the agent before its first machine shows up, counted from the press
// of Copy: the agent is not being installed until the command has been copied.
export const CONNECT_AFTER_TICKS = 12

// A machine's size as "1 vCPU / 1 GB", the way the machine summary and the resources check show it.
function machineSize(m: Machine): string {
  return `${m.vcpu} vCPU / ${m.memoryGb} GB`
}

// The line the registry check shows once it has passed: the two images found, at `version`, named the way
// step 1's list names them, kTranslate included, since the spec's list does.
const imagesFound = (version: string) => `Network Agent ${version} and kTranslate ${version} found`

// The preflight checklist, in the order it runs. `passDetail` is the line shown once a check
// passes. The Docker and resources lines describe the first machine, so they follow it. The registry
// check is the last and only runs with the company's registry (preflightChecks); its line here is at the
// version the machines came with, and passDetailOf gives the one for the version they run now.
export const PREFLIGHT_CHECKS: Array<{ id: PreflightCheckId; label: string; passDetail: string }> = [
  { id: 'docker', label: 'Docker version', passDetail: `Docker ${FIRST_MACHINE.dockerVersion}` },
  { id: 'permissions', label: 'Permission to start containers', passDetail: 'Docker socket is mounted' },
  { id: 'outbound', label: 'Outbound access to New Relic', passDetail: 'Reached New Relic over HTTPS' },
  { id: 'ports', label: 'Required ports free (UDP 162, 514, 9995)', passDetail: 'All three are free' },
  { id: 'resources', label: 'Enough CPU and memory', passDetail: machineSize(FIRST_MACHINE) },
  { id: 'clock', label: 'Clock set to UTC (needed for flow)', passDetail: 'UTC' },
  {
    id: 'registry', label: 'Images found in your registry',
    passDetail: imagesFound(AGENT_VERSION),
  },
]

// The checks this setup runs, in order: all of them with the company's registry, and without the registry
// check otherwise. The tick, the list and the done test all go by this, not by PREFLIGHT_CHECKS.
export function preflightChecks(s: NetworkAgentState): typeof PREFLIGHT_CHECKS {
  return s.install.registry.source === 'company'
    ? PREFLIGHT_CHECKS
    : PREFLIGHT_CHECKS.filter(({ id }) => id !== 'registry')
}

// The outbound check's line once passed, when the setup sends its data through a proxy: the checks
// reach New Relic through it.
export const OUTBOUND_VIA_PROXY = 'Reached New Relic over HTTPS through the proxy'

// The line a check shows once it has passed. It is the check's own, except that the outbound check says it
// went through the proxy when the setup has one, and the registry check names the version the setup's
// machines run now (installVersion), the one its image list and command are at.
export function passDetailOf(s: NetworkAgentState, check: { id: PreflightCheckId; passDetail: string }): string {
  if (check.id === 'outbound' && s.install.proxy.trim() !== '') return OUTBOUND_VIA_PROXY
  if (check.id === 'registry') return imagesFound(installVersion(s))
  return check.passDetail
}

// The one warning in the demo, shown beside the clock check, with the fix underneath.
export const CLOCK_WARNING = 'The clock is on America/New_York.'
export const CLOCK_FIX =
  "Flow records carry this machine's time, so a clock on another timezone shifts flow data. Change the machine's timezone to UTC, then re-check."

// The agent has connected once its first machine has appeared.
export function isAgentConnected(s: NetworkAgentState): boolean {
  return s.machines.length > 0
}

// Copy was pressed on the install command. From then on the agent is waited for: the ticks count it,
// and step 1 shows the connection panel. It is remembered. A press after the first has nothing to add,
// so the same state comes back and the store has nothing to write.
export function markCopied(s: NetworkAgentState): NetworkAgentState {
  if (s.install.copied) return s
  return { ...s, install: { ...s.install, copied: true } }
}

// The account and the data region chosen in step 1. Choosing what is chosen already has nothing to save.
export function setInstallAccount(s: NetworkAgentState, account: string): NetworkAgentState {
  if (account === s.install.account) return s
  return { ...s, install: { ...s.install, account } }
}

// Once a machine has connected, whether or not it has failed since, the machines are registered in the
// region, so it can no longer be changed.
export function regionLocked(s: NetworkAgentState): boolean {
  return s.machines.length > 0
}

export function setInstallRegion(s: NetworkAgentState, region: DataRegion): NetworkAgentState {
  if (regionLocked(s) || region === s.install.region) return s
  return { ...s, install: { ...s.install, region } }
}

// The proxy the setup's machines send their data through, kept as typed: it is trimmed where it is used
// (installCommand), so a space typed after the address is not lost from the field. Unlike the region it
// is not locked once a machine has connected. Typing what is there already has nothing to save.
export function setInstallProxy(s: NetworkAgentState, text: string): NetworkAgentState {
  if (text === s.install.proxy) return s
  return { ...s, install: { ...s.install, proxy: text } }
}

// Where the machines pull the agent's images from: New Relic's registry or the company's. Choosing what
// is chosen has nothing to save. The address is kept when the choice goes back to New Relic's, so a
// switch back and forth loses nothing; it is only read for the company's registry.
export function setRegistrySource(s: NetworkAgentState, source: ImageRegistry['source']): NetworkAgentState {
  if (source === s.install.registry.source) return s
  return { ...s, install: { ...s.install, registry: { ...s.install.registry, source } } }
}

// The company registry's address, kept as typed and trimmed where it is used (installCommand), like the
// proxy.
export function setRegistryAddress(s: NetworkAgentState, text: string): NetworkAgentState {
  if (text === s.install.registry.address) return s
  return { ...s, install: { ...s.install, registry: { ...s.install.registry, address: text } } }
}

// Whether the setup uses the company's registry and has no address for it yet. The image is named by the
// address, so there is no command to show or copy until one is typed: step 1 and the Overview's capacity
// alerts both say so (REGISTRY_NEEDED) and give no command, so no caller hands out a wrong image.
export function registryAddressMissing(s: NetworkAgentState): boolean {
  const { source, address } = s.install.registry
  return source === 'company' && address.trim() === ''
}

// The version the setup's machines run now, which is the new one once the upgrade has finished and the
// one the machines came with until then. It is what the install command and the company registry's image
// list are built at.
export function installVersion(s: NetworkAgentState): string {
  return upgradeFinished(s) ? UPGRADE_VERSION : AGENT_VERSION
}

// The two images a company copies into its registry first, one a line, at `version`: what "Copy the
// list" copies. The image line names kTranslate because the spec's list does.
export function imageList(version: string): string {
  return `newrelic/network-agent:${version}\nnewrelic/ktranslate:${version}`
}

// What the install command takes from the setup: its proxy and registry, and the version its machines
// run now (installVersion), and its secret manager's settings while a credential in force is kept in one
// (commandSecrets), so every command carries them: step 1's, step 6's, each cluster's, the Overview's and a
// replacement's. A machine set up for clusters takes their ids, which only the caller that knows the machine
// has, so they come in as `clusters` and are left out when none are given.
export function commandOptions(s: NetworkAgentState, clusters?: readonly string[]): InstallCommandOptions {
  const { proxy, registry } = s.install
  const secrets = commandSecrets(s)
  return {
    proxy, registry, version: installVersion(s),
    ...(clusters === undefined ? {} : { clusters }),
    ...(secrets === null ? {} : { secrets }),
  }
}

// A setup in step 1 that has no machine and no region yet. No machine joins until a region is picked,
// or the region would lock with none chosen (ruled 2026-12-09): the wait after Copy does not count its
// ticks and the Demo's "Connect the agent now" has nothing to do, and the Demo says why with
// REGION_FIRST.
export function waitingForRegion(s: NetworkAgentState): boolean {
  return s.status === 'setup' && !isAgentConnected(s) && s.install.region === null
}

// Why the Demo's "Connect the agent now" is off while the region is not picked.
export const REGION_FIRST = 'Choose a data region first'

// What step 1's Continue says while the company's registry has no address (registryAddressMissing): the
// command and the registry check both wait for it.
export const REGISTRY_ADDRESS_FIRST = "Enter your registry's address first."

// What a field of the registry's address says under it while it is blank once the setup is live, and
// why Save is off in the summary's Edit address: a live setup keeps an address, so a blank is not saved.
export const REGISTRY_ADDRESS_NEEDED = "Enter your registry's address."

// Adds the first machine. Waiting out the ticks and skipping the wait both end here, so both
// leave the same state behind, and neither changes whether Copy was pressed. The machine is named
// for the setup it joins, nyc-netagent-01 in the first setup and lab-netagent-01 in the Lab
// (machineName), and the machine card in step 1 shows that name.
function addFirstMachine(s: NetworkAgentState): NetworkAgentState {
  return {
    ...s,
    // A copy, with its own list of clusters, so the saved state never shares an object with the
    // sample data.
    machines: [{ ...FIRST_MACHINE, name: machineName(s, 1), clusters: [] }],
    install: { ...s.install, waitTicks: CONNECT_AFTER_TICKS },
  }
}

// Skips the wait for the agent: the Demo's "Connect the agent now". A demo in setup that has not
// connected yet and has a region picked gets its first machine, whether or not Copy was pressed, and
// step 1 shows the panel for the machine that is there. A replacement machine that is waiting to take
// the place of a failed one (step 8) joins at once, and leaves the state that waiting out its ticks
// leaves. For any other demo, and for a setup with no region yet, the same state comes back.
export function connectAgentNow(s: NetworkAgentState): NetworkAgentState {
  if (waitingForRegion(s)) return s
  if (s.status === 'setup' && !isAgentConnected(s)) return addFirstMachine(s)
  return joinReplacement(s)
}

// A check that has not reached its result yet. A tick works on the first one, and the list
// is done when none is left.
function isOpen(status: PreflightStatus): boolean {
  return status === 'pending' || status === 'running'
}

// What a check shows once its "Checking…" tick is over. The clock warns until the customer
// has asked for a re-check; every other check passes.
function resultOf(id: PreflightCheckId, clockRechecked: boolean): PreflightStatus {
  return id === 'clock' && !clockRechecked ? 'warn' : 'pass'
}

// One step of one check: from waiting to "Checking…", then to its result.
function advanceCheck(s: NetworkAgentState, id: PreflightCheckId): NetworkAgentState {
  const { preflight, clockRechecked } = s.install
  const next = preflight[id] === 'pending' ? 'running' : resultOf(id, clockRechecked)
  return { ...s, install: { ...s.install, preflight: { ...preflight, [id]: next } } }
}

// One tick of the install step. The install is over once setup is, with one exception: step 1 stays open
// from the setup summary, so a company registry picked or changed there still has its check to run, and
// the registry check goes on being ticked (the other checks and the wait for the agent are not, so a save
// stays as it was) or step 1 would wait on it for good. While setup is running: until the agent
// connects, a tick counts the wait, once Copy has been pressed and a region is picked: before that
// nothing is being installed, so no tick counts and the state comes back as it is. After the agent has
// connected, a tick moves the checklist along one line: the first check that is not finished goes from
// waiting to "Checking…", then to its result. The registry check is the exception in both: with the
// company's registry and no address typed it has nowhere to look, so it is not ticked and stays waiting
// (the list is not done, so Continue stays off) until an address is there.
export function advanceInstall(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup') {
    const registryOpen =
      isAgentConnected(s) && s.install.registry.source === 'company' && isOpen(s.install.preflight.registry) &&
      !registryAddressMissing(s)
    return registryOpen ? advanceCheck(s, 'registry') : s
  }

  if (!isAgentConnected(s)) {
    if (!s.install.copied || waitingForRegion(s)) return s
    const waitTicks = s.install.waitTicks + 1
    if (waitTicks >= CONNECT_AFTER_TICKS) return addFirstMachine(s)
    return { ...s, install: { ...s.install, waitTicks } }
  }

  // The registry check has no address to look in until one is typed, so it is not ticked: it stays
  // waiting, and the list is not done (preflightDone) until the address is there and the check has run.
  const { preflight } = s.install
  const open = preflightChecks(s).find(({ id }) =>
    isOpen(preflight[id]) && !(id === 'registry' && registryAddressMissing(s)))
  return open === undefined ? s : advanceCheck(s, open.id) // none open: every check has its result
}

// The "Re-check" button: a clock that is warning goes back to "Checking…", and the next tick
// turns it green. Anything else comes back unchanged, including a warning left over after setup,
// which has no tick left to finish it.
export function recheckClock(s: NetworkAgentState): NetworkAgentState {
  if (s.status !== 'setup' || s.install.preflight.clock !== 'warn') return s
  const preflight = { ...s.install.preflight, clock: 'running' as const }
  return { ...s, install: { ...s.install, clockRechecked: true, preflight } }
}

// Every check has its result, a pass or a warning. A warning does not hold this back.
export function preflightDone(s: NetworkAgentState): boolean {
  return preflightChecks(s).every(({ id }) => !isOpen(s.install.preflight[id]))
}

const MACHINE_STATUS_LABEL: Record<Machine['status'], string> = {
  connected: 'Connected',
  offline: 'Offline',
}

// A machine on one line: "nyc-netagent-01 · 1 vCPU / 1 GB · Docker 26.1 · Connected".
export function machineSummary(m: Machine): string {
  return [m.name, machineSize(m), `Docker ${m.dockerVersion}`, MACHINE_STATUS_LABEL[m.status]].join(' · ')
}
