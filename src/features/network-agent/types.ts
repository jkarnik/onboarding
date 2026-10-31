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

export interface NetworkAgentState {
  status: AgentStatus
  currentStep: SetupStepKey
  machines: Machine[]
  install: InstallState
  monitor: MonitorState
  discovery: DiscoveryState
}
