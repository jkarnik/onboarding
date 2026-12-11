import { MACHINE_ROLES } from '../logic/roles'
import { advancedInUse, isSetupStepKey, stepIndex } from '../logic/setup'
import { hasText, setupIdNumber } from '../logic/setupNames'
import type { AgentStatus, NetworkAgentState, SetupMode, SetupStepKey } from '../types'
import { normalizeDevices } from './normalizeDevices'
import { normalizeDiscovery } from './normalizeDiscovery'
import { normalizeDrafts } from './normalizeDrafts'
import { normalizeFleet } from './normalizeFleet'
import { normalizeGoLive } from './normalizeGoLive'
import { isOneOf } from './normalizeHelpers'
import { normalizeHistory } from './normalizeHistory'
import { normalizeInstall, normalizeMachines } from './normalizeInstall'
import { normalizeMonitor } from './normalizeMonitor'
import { normalizePolling } from './normalizePolling'
import { normalizeProfiles } from './normalizeProfiles'
import { normalizeRecovery } from './normalizeRecovery'
import { normalizeReview } from './normalizeReview'
import { normalizeScheduled } from './normalizeScheduled'
import { normalizeUpgrade } from './normalizeUpgrade'

// Repairs saved Network Agent state when it loads.
//
// A save can come from an older version of the mocks or from a hand edit, so any field can hold
// the wrong kind of value. Each slice is repaired on its own, field by field: a field that is not
// valid takes its value from `initial`, and the fields around it are kept. The store throws a
// whole save away if the normalizer throws, so nothing here may throw on a bad value, and every
// check takes `unknown`.
//
// Each slice of the state has a file of its own with its own `normalizeX`, which
// `normalizeNetworkAgent` calls: normalizeInstall.ts for the machines and the install step,
// normalizeMonitor.ts for step 2, normalizeDiscovery.ts for step 3, normalizeReview.ts for Review and
// customize, normalizeDrafts.ts for the profiles drafted for the device models that had none,
// normalizeProfiles.ts for the profiles the customer has changed in the profile editor,
// normalizePolling.ts for the Ping and SNMP defaults and the polling overrides of single profiles,
// normalizeGoLive.ts for step 6, whether monitoring has started, normalizeUpgrade.ts for step 7, how
// far a rolling upgrade has come, and
// normalizeScheduled.ts for the devices scheduled discovery found and the last discovery that ran,
// normalizeRecovery.ts for the machines that have failed and the one being replaced, and
// normalizeHistory.ts for the log of the versions of the saved setup, normalizeFleet.ts for
// which machine holds which role, and normalizeDevices.ts for what the Demo has made happen to
// devices. A later slice adds its own file the same way, and the checks the
// slices share are in normalizeHelpers.ts.
// A slice whose shape changes updates its normalizer in the same commit, so a save from before the
// change still loads, with defaults where it needs them.
//
// A rule that spans slices, for example "a saved step past step 2 needs a discovery snapshot" or
// "an upgrade is not under way before monitoring has started", can't be checked by one slice's
// normalizer, because each only sees its own slice. Such a rule belongs in
// `normalizeNetworkAgent`, after the slices are repaired, so that it works on values that are valid
// already. Like every check here, it must leave a state that is already valid unchanged.
//
// What comes back is valid and JSON-safe. update() saves it and the next load runs it through here
// again, so a state that is already valid has to come back from this file unchanged.

// The values a saved agent status may hold. The list is built from a record keyed by its type, so a
// status added to the type and left out of the record fails to compile. A list typed out by hand
// would still compile, and a demo saved with the new status would load back at its default. It is
// exported so a test can pin what it holds.
const AGENT_STATUS_MEMBERS: Record<AgentStatus, true> = { empty: true, setup: true, live: true }

export const AGENT_STATUSES: readonly AgentStatus[] =
  Object.keys(AGENT_STATUS_MEMBERS) as AgentStatus[]

// The setup modes are listed the same way, so a mode added to the type must be added here too.
const SETUP_MODE_MEMBERS: Record<SetupMode, true> = { simple: true, advanced: true }

export const SETUP_MODES: readonly SetupMode[] = Object.keys(SETUP_MODE_MEMBERS) as SetupMode[]

// The machine, preflight and discovery status lists, the draft stage list and the image registry
// sources are built the same way, in the file of the slice that checks them. They are exported from
// here too, so a test takes these five and the two lists above from one file.
export { MACHINE_STATUSES, PREFLIGHT_STATUSES, REGISTRY_SOURCES } from './normalizeInstall'
export { DISCOVERY_STATUSES } from './normalizeDiscovery'
export { DRAFT_STAGES } from './normalizeDrafts'

// The decision list of scheduled discovery is built the same way, and is exported from here too.
export { SCHEDULED_DECISIONS } from './normalizeScheduled'

// Step 3 works from a snapshot of step 2 taken when discovery starts, so a save that is past step 2
// without one has nothing for the later steps to stand on. It reopens on step 2, where discovery
// can be started again. Only the step moves; the rest of the state is kept. A save that is on step
// 2 or earlier, or that has a snapshot, comes back as it is. This reads the discovery slice after it
// is repaired, so a snapshot that was not whole has already become none.
function stopAtStep2WithoutSnapshot(state: NetworkAgentState): NetworkAgentState {
  const pastStep2 = stepIndex(state.currentStep) > stepIndex('monitor')
  return pastStep2 && state.discovery.snapshot === null ? { ...state, currentStep: 'monitor' } : state
}

// An upgrade can't be under way before monitoring has started, because the Demo offers the new
// version only after "Start monitoring" (offerUpgrade in logic/upgrade.ts). A save that says
// monitoring has not started, or whose `started` was damaged and so loads as not started, can
// still hold a machine being upgraded or waiting, and the ticker would keep the upgrade going. So
// it loads with nobody waiting or being upgraded and no ticks. What was offered, and what is done,
// are kept, as they are for an offer that says false. A save that is started, or whose upgrade has
// nothing under way, comes back as it is. This reads the go-live and upgrade slices after both are
// repaired.
function stopUpgradeBeforeStart(state: NetworkAgentState): NetworkAgentState {
  const { queue, current } = state.upgrade
  if (state.golive.started || (queue.length === 0 && current === null)) return state
  return { ...state, upgrade: { ...state.upgrade, queue: [], current: null, ticks: 0 } }
}

// A run of discovery the customer started can't be in progress before monitoring has started, nor with
// no snapshot of a discovery to look at again, because "Run discovery now" works only when both hold
// (canRunDiscoveryNow in logic/scheduled.ts). A save that says monitoring has not started, or whose
// `started` was damaged and so loads as not started, or that has no snapshot, can still hold a run, and
// the ticker would carry it on to an end that finds devices nobody asked for. So it loads with no run.
// Whether the event has happened, what was decided and the last discovery are kept. A save that has
// both, or that has no run in progress, comes back as it is. This reads the go-live, discovery and
// scheduled slices after all three are repaired.
function stopRunWithoutStartOrSnapshot(state: NetworkAgentState): NetworkAgentState {
  const { golive, discovery, scheduled } = state
  if (scheduled.running === null || (golive.started && discovery.snapshot !== null)) return state
  return { ...state, scheduled: { ...scheduled, running: null } }
}

// No container runs before monitoring has started, because the containers come up with the start
// (startRoles in logic/containers.ts). A save that says monitoring has not started, or whose
// `started` was damaged and so loads as not started, can still hold containers, and the logic
// would count them as if they had begun to come up. So it loads with none. The roles, joining and
// the flow volume are kept: they are about machines and the plan, not about the start. A save that
// is started, or that holds no container, comes back as it is. This reads the go-live and fleet
// slices after both are repaired.
function stopContainersBeforeStart(state: NetworkAgentState): NetworkAgentState {
  if (state.golive.started || Object.keys(state.fleet.containers).length === 0) return state
  return { ...state, fleet: { ...state.fleet, containers: {} } }
}

// A machine holds a role, so every name in a role has to be a machine of the save. The fleet slice
// can't check that, because it doesn't see the machines, so it is decided here once both are
// repaired: a machine that was dropped for being damaged is not a saved machine, so its role goes
// with it. A name that no machine has is taken out of its role, and the names beside it keep their
// order. Joining and the flow volume are not about machines, so they are kept. A save whose names
// are all machines comes back as it is.
function dropRoleNamesOfUnsavedMachines(state: NetworkAgentState): NetworkAgentState {
  const machineNames = new Set(state.machines.map(({ name }) => name))
  const isMachine = (name: string) => machineNames.has(name)
  const { roles } = state.fleet
  if (MACHINE_ROLES.every((role) => roles[role].every(isMachine))) return state
  const kept = { ...roles }
  for (const role of MACHINE_ROLES) kept[role] = roles[role].filter(isMachine)
  return { ...state, fleet: { ...state.fleet, roles: kept } }
}

// The machine that can't get an image is one of the save's machines, so a name that no machine has
// is not kept: it loads as nobody. The upgrade slice can't check that, because it doesn't see the
// machines, so it is decided here once both are repaired, the same way as for the roles. The rest of
// the upgrade is kept. A save whose failed pull is nobody, or a saved machine, comes back as it is.
function dropFailedPullOfUnsavedMachine(state: NetworkAgentState): NetworkAgentState {
  const { pullFailed } = state.upgrade
  if (pullFailed === null || state.machines.some(({ name }) => name === pullFailed)) return state
  return { ...state, upgrade: { ...state.upgrade, pullFailed: null } }
}

// A setup's id is kept when it reads as `setup-N`, and its name when it is text with something in it
// besides spaces. Anything else comes out at the default. The name is kept as it was typed, spaces
// and all, because what is valid has to come back unchanged. This looks at one setup alone: whether
// another setup has the same id or name is for the account to check (normalizeAccount.ts).
function setupIdOr(saved: unknown, fallback: string): string {
  return typeof saved === 'string' && setupIdNumber(saved) !== null ? saved : fallback
}

function setupNameOr(saved: unknown, fallback: string): string {
  return hasText(saved) ? saved : fallback
}

// A saved step is kept when it is one of the setup steps. An older version had a fifth step,
// "Unrecognized devices", between Review and customize and Go live. It is gone and Review and
// customize is the fifth step now, so a save left on the old one loads there. Anything else that is
// not a step comes out at the default.
function setupStepOr(saved: unknown, fallback: SetupStepKey): SetupStepKey {
  if (saved === 'unrecognized') return 'review'
  return typeof saved === 'string' && isSetupStepKey(saved) ? saved : fallback
}

// A save whose mode is simple loads as advanced when the setup uses an advanced part (advancedInUse).
// Until going back to simple was refused, a setup could be switched to simple with clusters, the company
// registry or polling overrides still in use, and loading it as simple would hide what the customer set
// up, as for a save with no mode. A simple save with nothing advanced in use stays simple. This reads the
// setup once the rest of it is normalized, so a cluster the normalizer drops doesn't count.
function advancedWhenPartsInUse(s: NetworkAgentState): NetworkAgentState {
  return s.mode === 'simple' && advancedInUse(s).length > 0 ? { ...s, mode: 'advanced' } : s
}

// The normalizer for one saved setup. The store runs normalizeAccount (normalizeAccount.ts), which calls
// this once for each setup in a saved account, and once for the lone setup of a save from round 1.
// `initial` is initialState(), so a field that is missing or not valid comes out at its default. A
// top-level key that is not part of the state is not kept.
export function normalizeNetworkAgent(
  saved: Record<string, unknown>,
  initial: NetworkAgentState,
): NetworkAgentState {
  const machines = normalizeMachines(saved.machines, initial.machines)
  const monitor = normalizeMonitor(saved.monitor, initial.monitor)
  const repaired: NetworkAgentState = {
    id: setupIdOr(saved.id, initial.id),
    name: setupNameOr(saved.name, initial.name),
    status: isOneOf(AGENT_STATUSES, saved.status) ? saved.status : initial.status,
    // A save with no mode, or one that is not a mode, is advanced and not `initial.mode`, which is
    // simple: a setup made before there were modes may use anything an advanced one shows, and
    // loading it as simple would hide what the customer set up.
    mode: isOneOf(SETUP_MODES, saved.mode) ? saved.mode : 'advanced',
    currentStep: setupStepOr(saved.currentStep, initial.currentStep),
    machines,
    install: normalizeInstall(saved.install, initial.install, machines),
    monitor,
    discovery: normalizeDiscovery(saved.discovery, initial.discovery, monitor.traps),
    review: normalizeReview(saved.review, initial.review),
    drafts: normalizeDrafts(saved.drafts, initial.drafts),
    profiles: normalizeProfiles(saved.profiles, initial.profiles),
    // Round 1 kept its polling intervals in the profiles part, so that part is read for them too.
    polling: normalizePolling(saved.polling, initial.polling, saved.profiles),
    golive: normalizeGoLive(saved.golive, initial.golive),
    upgrade: normalizeUpgrade(saved.upgrade, initial.upgrade),
    scheduled: normalizeScheduled(saved.scheduled, initial.scheduled),
    recovery: normalizeRecovery(saved.recovery, initial.recovery),
    history: normalizeHistory(saved.history, initial.history),
    fleet: normalizeFleet(saved.fleet, initial.fleet),
    devices: normalizeDevices(saved.devices, initial.devices),
  }
  const loaded = dropFailedPullOfUnsavedMachine(
    dropRoleNamesOfUnsavedMachines(
      stopContainersBeforeStart(
        stopRunWithoutStartOrSnapshot(stopUpgradeBeforeStart(stopAtStep2WithoutSnapshot(repaired))),
      ),
    ),
  )
  return advancedWhenPartsInUse(loaded)
}
