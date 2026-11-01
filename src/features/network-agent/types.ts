import type { DraftModelId } from './data/profiles'
import type { SnmpCredential } from './logic/credentials'

export type SetupStepKey = 'install' | 'monitor' | 'discover' | 'review' | 'unrecognized' | 'go-live'

export type AgentStatus = 'empty' | 'setup' | 'live'

export interface Machine {
  name: string
  vcpu: number
  memoryGb: number
  dockerVersion: string
  status: 'connected' | 'offline'
}

export type PreflightCheckId = 'docker' | 'permissions' | 'outbound' | 'ports' | 'resources' | 'clock'

export type PreflightStatus = 'pending' | 'running' | 'pass' | 'warn'

export interface InstallState {
  waitTicks: number
  preflight: Record<PreflightCheckId, PreflightStatus>
  clockRechecked: boolean
}

// What the customer has told us in step 2, "Tell us what to monitor". The two texts are what was
// typed, one entry per line. Credentials are tried in list order, and each one's id comes from the
// counter: `cred-${nextCredentialSeq}`. Flow and syslog are the two yes/no questions, and each
// "yes" starts a listener. The extra flow listener is for Cisco ASA, NBAR and Palo Alto flow and
// can only be on while flow is.
export interface MonitorState {
  targetsText: string
  neverScanText: string
  credentials: SnmpCredential[]
  nextCredentialSeq: number
  flow: boolean
  syslog: boolean
  extraFlowListener: boolean
}

// What step 3 works from: step 2 as it stood when Start discovery was pressed, so editing step 2
// afterwards leaves a discovery that has started alone. `credentialIds` are the ids of the
// credentials that were complete, in the order they are tried. `flow` and `syslog` are the two
// yes/no answers, because they decide which senders the discovery screen counts.
export interface DiscoverySnapshot {
  targetsText: string
  neverScanText: string
  credentialIds: string[]
  flow: boolean
  syslog: boolean
}

// Step 3's progress, and nothing else is saved: the devices found are worked out from the snapshot
// and the tick count each time they are shown. `idle` is before Start discovery, with no snapshot
// and no ticks. `ticks` counts the ticks done, and a discovery is `done` once it has made all the
// ticks its size needs, which the snapshot decides.
export interface DiscoveryState {
  status: 'idle' | 'running' | 'done'
  ticks: number
  snapshot: DiscoverySnapshot | null
}

// How the customer has chosen to monitor a device found by discovery, in step 4. `snmp` monitors it
// with its profile, `ping` only checks that it answers, and `ignored` leaves it alone.
export type MonitorMode = 'snmp' | 'ping' | 'ignored'

// The seconds between polls a customer can choose for a device in place of its profile's.
export type PollingSeconds = 30 | 60 | 120 | 300

// One device's choices. `pollingSeconds` is null when the device keeps the polling interval of its
// profile, 60 seconds today. A device the customer has not touched is `snmp` with null, and that
// setting is not kept in `settings`.
export interface DeviceSetting {
  mode: MonitorMode
  pollingSeconds: PollingSeconds | null
}

// What the customer has chosen in step 4, "Review and customize", and nothing else is saved: the
// table of devices is worked out from the devices found and these choices. `settings` is keyed by
// device id (`dev-1`) and holds only the devices whose setting is not the default, so the save
// stays small beside 9,870 devices. `deferred` is whether the customer pressed "Do this later".
export interface ReviewState {
  settings: Record<string, DeviceSetting>
  deferred: boolean
}

// Where one device model with no profile is in the automatic pipeline that gives it one (step 5).
// `waiting` is until discovery finds one of its devices. Then come `walk` (pulling an SNMP walk from
// one of them), `draft` (drafting a profile from the walk with the SNMP profile creation skill) and
// `monitoring` (monitoring with the draft while its pull request is open), where it stays.
export type DraftStage = 'waiting' | 'walk' | 'draft' | 'monitoring'

// One model's progress, and nothing else about it is saved: its vendor, host, counts and pull
// request are fixed data (DRAFT_MODELS), and what the stage lines say is worked out from the stage.
// `ticksInStage` counts the ticks done in `walk` or `draft` and is 0 in the other two stages.
// `merged` is whether its pull request has been merged. The ticks leave it as it is.
export interface DraftProgress {
  stage: DraftStage
  ticksInStage: number
  merged: boolean
}

export interface NetworkAgentState {
  status: AgentStatus
  currentStep: SetupStepKey
  machines: Machine[]
  install: InstallState
  monitor: MonitorState
  discovery: DiscoveryState
  review: ReviewState
  drafts: Record<DraftModelId, DraftProgress>
}
